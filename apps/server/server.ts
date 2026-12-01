import express from 'express';
import { createServer } from 'node:http';
import { randomBytes, randomInt, randomUUID, createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { Server, type Socket } from 'socket.io';
import { assertConservation, clone, editDraft, endTurn, getPlayerView, newGame, startGame, TURN_MS, type Game } from '../../packages/game-core/index';
import { enterSchema, envelopeSchema, type Reply } from '../../packages/protocol/index';
import type { Rooms, Store } from './store';
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const code = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('');
export async function createGameServer(store: Store) {
  let rooms = await store.load();
  for (const room of Object.values(rooms)) if (room.game.phase === 'playing') {
    room.game.deadline = Date.now() + TURN_MS; room.game.version++;
    room.game.log.unshift('Server recovered. The active player has a fresh minute.');
  }
  await store.save(rooms);
  const app = express(); app.disable('x-powered-by');
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use(express.static(resolve('dist')));
  app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')));
  const http = createServer(app);
  const io = new Server(http, { maxHttpBufferSize: 16_384, allowRequest(req, callback) {
    const origin = req.headers.origin;
    const allowed = !origin || origin === process.env.APP_ORIGIN || origin === `http://${req.headers.host}` || origin === `https://${req.headers.host}` || (process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1):5173$/.test(origin));
    callback(null, allowed);
  } });
  let queue = Promise.resolve();
  const serial = (work: () => Promise<void>) => { queue = queue.then(work).catch(error => console.error('Room operation failed:', error instanceof Error ? error.message : 'unknown')); return queue; };
  const owners = new Map<string, Socket>();
  const attempts = new Map<string, { count: number; until: number }>();
  function rate(key: string, limit: number) {
    const now = Date.now(); let entry = attempts.get(key);
    if (!entry || entry.until < now) { entry = { count: 0, until: now + 60_000 }; attempts.set(key, entry); }
    if (++entry.count > limit) throw new Error('Too many requests. Please wait a minute.');
  }
  async function persist(next: Rooms) { await store.save(next); rooms = next; }
  function publish(roomCode: string) {
    const room = rooms[roomCode];
    for (const player of room.game.players) owners.get(`${roomCode}:${player.id}`)?.emit('state', getPlayerView(room.game, player.id, Date.now()));
  }
  async function expire(roomCode: string) {
    const g = rooms[roomCode]?.game;
    if (g?.phase === 'playing' && g.deadline <= Date.now()) {
      const next = clone(rooms); next[roomCode].game = endTurn(g, 'timeout', Date.now()); assertConservation(next[roomCode].game);
      await persist(next); publish(roomCode);
    }
  }
  io.on('connection', socket => {
    socket.on('enter', (raw: unknown, ack: (reply: Reply) => void) => {
      if (typeof ack !== 'function') return;
      void serial(async () => { try {
        rate(`enter:${socket.handshake.address}`, 40);
        if (socket.data.playerId) throw new Error('This connection already has a seat.');
        const input = enterSchema.parse(raw); let token: string | undefined; let roomCode: string; let playerId: string;
        const next = clone(rooms);
        if (input.type === 'resume') {
          roomCode = input.code; const room = next[roomCode];
          playerId = room?.seats[hash(input.token)];
          if (!playerId) throw new Error('This saved seat is no longer available.');
        } else {
          playerId = randomUUID(); token = randomBytes(32).toString('hex');
          if (input.type === 'create') {
            do { roomCode = code(); } while (next[roomCode]);
            next[roomCode] = { game: newGame(roomCode, { id: playerId, name: input.name }), seats: {}, receipts: {} };
          } else {
            roomCode = input.code; const g = next[roomCode]?.game;
            if (!g) throw new Error('Room not found. Check the six-character code.');
            if (g.phase !== 'lobby' || g.players.length >= 4) throw new Error('This room is full or has already started.');
            if (g.players.some(p => p.name.toLowerCase() === input.name.toLowerCase())) throw new Error('Choose a different name in this room.');
            g.players.push({ id: playerId, name: input.name, rack: [], opened: false, ready: false, score: 0, wins: 0 }); g.version++;
          }
          next[roomCode].seats[hash(token)] = playerId; next[roomCode].receipts[playerId] = [];
        }
        await persist(next);
        const ownerKey = `${roomCode}:${playerId}`;
        const previous = owners.get(ownerKey);
        if (previous && previous.id !== socket.id) { previous.emit('replaced'); previous.disconnect(true); }
        socket.data.roomCode = roomCode; socket.data.playerId = playerId; owners.set(ownerKey, socket);
        await expire(roomCode); publish(roomCode);
        ack({ ok: true, view: getPlayerView(rooms[roomCode].game, playerId, Date.now()), ...(token ? { token } : {}) });
      } catch (error) { ack({ ok: false, error: publicError(error) }); } });
    });
    socket.on('command', (raw: unknown, ack: (reply: Reply) => void) => {
      if (typeof ack !== 'function') return;
      void serial(async () => { try {
        rate(`commands:${socket.id}`, 240);
        const { roomCode, playerId } = socket.data as { roomCode?: string; playerId?: string };
        if (!roomCode || !playerId || owners.get(`${roomCode}:${playerId}`)?.id !== socket.id) throw new Error('Reconnect to your seat first.');
        const envelope = envelopeSchema.parse(raw);
        await expire(roomCode);
        const current = rooms[roomCode];
        if (current.receipts[playerId]?.includes(envelope.id)) { ack({ ok: true, view: getPlayerView(current.game, playerId, Date.now()) }); return; }
        if (envelope.version !== current.game.version || envelope.turn !== current.game.turn) { socket.emit('state', getPlayerView(current.game, playerId, Date.now())); throw new Error('The table changed. Your view has been refreshed; try again.'); }
        const next = clone(rooms), room = next[roomCode]; let g = room.game;
        const command = envelope.command;
        if (command.type === 'ready') {
          if (g.phase !== 'lobby' && g.phase !== 'finished') throw new Error('Ready is only available between games.');
          g.players.find(p => p.id === playerId)!.ready = command.ready; g.version++;
        } else if (command.type === 'start') {
          if (g.players[0].id !== playerId) throw new Error('Only the host can start.');
          if (!g.players.every(p => p.ready)) throw new Error('Everyone must be ready.');
          g = startGame(g, randomInt, Date.now());
        } else if (command.type === 'abandon') {
          if (g.phase === 'abandoned') throw new Error('This game has already ended.');
          g.phase = 'abandoned'; g.deadline = 0; g.version++; g.log.unshift('A player left. This game ended without scoring.');
        } else {
          if (g.phase !== 'playing' || g.players[g.active].id !== playerId) throw new Error('Wait for your turn.');
          g = command.type === 'edit' ? editDraft(g, command.edit) : endTurn(g, command.type, Date.now());
        }
        assertConservation(g); room.game = g;
        room.receipts[playerId] = [...(room.receipts[playerId] ?? []), envelope.id].slice(-500);
        await persist(next); publish(roomCode); ack({ ok: true, view: getPlayerView(g, playerId, Date.now()) });
      } catch (error) { ack({ ok: false, error: publicError(error) }); } });
    });
    socket.on('disconnect', () => { const key = `${socket.data.roomCode}:${socket.data.playerId}`; if (owners.get(key)?.id === socket.id) owners.delete(key); });
  });
  const timer = setInterval(() => void serial(async () => {
    for (const key of Object.keys(rooms)) await expire(key);
    for (const [key, entry] of attempts) if (entry.until < Date.now()) attempts.delete(key);
  }), 500);
  timer.unref();
  return { http, io, async close() { clearInterval(timer); await queue; await new Promise<void>(resolve => io.close(() => resolve())); await store.close(); } };
}
function publicError(error: unknown): string {
  if (error instanceof Error && error.name === 'ZodError') return 'Invalid request. Check your input and try again.';
  if (error instanceof Error && !('code' in error)) return error.message;
  console.error('Storage operation failed.'); return 'Could not save your move. Please retry; the table has not changed.';
}
