import { createHash } from 'node:crypto';
import { createGameServer } from '../apps/server/server';
import { newGame, boardIds, TURN_MS, type Game } from '../packages/game-core/index';
import type { Rooms } from '../apps/server/store';
function fixture(code: string, joker: boolean): Game {
  const g = newGame(code, { id: 'alice', name: 'Alice' });
  g.players.push({ id: 'bob', name: 'Bob', rack: ['orange-13-1'], opened: false, ready: false, score: 0, wins: 0 });
  g.players[0].rack = joker ? ['red-5-0','blue-10-0','black-10-0','red-12-0'] : ['red-10-0','blue-10-0','black-10-0','red-12-0'];
  g.players[0].opened = joker;
  g.board = joker ? [{ id: 'original', tiles: ['red-6-0','red-7-0','joker-0'] }] : [];
  g.draft.board = structuredClone(g.board);
  const used = [...boardIds(g.board), ...g.players.flatMap(p => p.rack)]; g.pool = Object.keys(g.tiles).filter(id => !used.includes(id));
  g.phase = 'playing'; g.turn = 1; g.version = 1; g.gameNumber = 1; g.gamesTotal = 2; g.deadline = Date.now() + TURN_MS;
  return g;
}
let rooms: Rooms = Object.fromEntries([['TEST23',false],['JOKER2',true]].map(([code,joker]) => [code, { game: fixture(code as string,joker as boolean), seats: { [createHash('sha256').update('a'.repeat(64)).digest('hex')]: 'alice' }, receipts: { alice: [], bob: [] } }]));
const server = await createGameServer({ async load(){return structuredClone(rooms);}, async save(next){rooms=structuredClone(next);}, async close(){} });
server.http.listen(3011,'127.0.0.1');
for (const signal of ['SIGINT','SIGTERM'] as const) process.once(signal,()=>{ void server.close().then(()=>process.exit(0)); });
