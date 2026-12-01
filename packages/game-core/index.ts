export type Color = 'red' | 'blue' | 'black' | 'orange';
export type Tile = { id: string; kind: 'number'; color: Color; value: number } | { id: string; kind: 'joker' };
export interface Meld { id: string; tiles: string[] }
export interface Player { id: string; name: string; rack: string[]; opened: boolean; ready: boolean; score: number; wins: number }
export interface Draft { board: Meld[]; released: string[]; history: { board: Meld[]; released: string[] }[]; future: { board: Meld[]; released: string[] }[] }
export interface Result { reason: 'empty-rack' | 'blocked'; winners: string[]; deltas: Record<string, number>; values: Record<string, number> }
export interface Game {
  code: string; rules: 'classic-online-v1'; phase: 'lobby' | 'playing' | 'finished' | 'abandoned';
  players: Player[]; tiles: Record<string, Tile>; pool: string[]; board: Meld[];
  active: number; turn: number; version: number; deadline: number; draft: Draft;
  passes: number; gameNumber: number; gamesTotal: number; result?: Result;
  log: string[]; startingDraws: { name: string; value: number }[];
}
export type Edit = { type: 'move'; tile: string; target: string | null; before?: string } | { type: 'release'; tile: string } | { type: 'undo' | 'redo' | 'reset' };
export const COLORS: Color[] = ['red', 'blue', 'black', 'orange'];
export const TURN_MS = 60_000;
export const clone = <T>(value: T): T => structuredClone(value);
function requireRule(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
export function makeTiles(): Record<string, Tile> {
  const tiles: Record<string, Tile> = {};
  for (const color of COLORS) for (let value = 1; value <= 13; value++) for (let copy = 0; copy < 2; copy++) {
    const id = `${color}-${value}-${copy}`; tiles[id] = { id, kind: 'number', color, value };
  }
  for (let i = 0; i < 2; i++) tiles[`joker-${i}`] = { id: `joker-${i}`, kind: 'joker' };
  return tiles;
}
export function shuffle<T>(values: T[], randomInt: (max: number) => number): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) { const j = randomInt(i + 1); [result[i], result[j]] = [result[j], result[i]]; }
  return result;
}
// Evaluate all legal assignments. The maximum value resolves ambiguous opening jokers.
export function validateMeld(meld: Meld, tiles: Record<string, Tile>): { valid: boolean; points: number; reason: string } {
  const fail = (reason: string) => ({ valid: false, points: 0, reason });
  if (meld.tiles.length < 3) return fail('A set needs at least three tiles.');
  if (new Set(meld.tiles).size !== meld.tiles.length) return fail('The same tile appears twice.');
  const items = meld.tiles.map(id => tiles[id]);
  if (items.some(t => !t)) return fail('Unknown tile.');
  const natural = items.filter((t): t is Extract<Tile, { kind: 'number' }> => t.kind === 'number');
  if (!natural.length) return fail('A set needs a numbered tile.');
  if (items.length <= 4 && natural.every(t => t.value === natural[0].value) && new Set(natural.map(t => t.color)).size === natural.length) {
    return { valid: true, points: natural[0].value * items.length, reason: '' };
  }
  if (items.length > 13 || !natural.every(t => t.color === natural[0].color)) return fail('Use equal numbers in different colors, or a consecutive run in one color.');
  // Order is significant for runs: joker placement explicitly chooses its value.
  const firstIndex = items.findIndex(t => t.kind === 'number');
  const start = natural[0].value - firstIndex;
  if (start < 1 || start + items.length - 1 > 13 || items.some((t, i) => t.kind === 'number' && t.value !== start + i)) return fail('A run must be consecutive, ordered, and stay between 1 and 13.');
  return { valid: true, points: items.length * (2 * start + items.length - 1) / 2, reason: '' };
}
export const boardIds = (board: Meld[]) => board.flatMap(m => m.tiles);
export const rackValue = (rack: string[], tiles: Record<string, Tile>) => rack.reduce((sum, id) => sum + (tiles[id].kind === 'joker' ? 30 : (tiles[id] as Extract<Tile, { kind: 'number' }>).value), 0);
export function newGame(code: string, host: { id: string; name: string }): Game {
  return { code, rules: 'classic-online-v1', phase: 'lobby', players: [{ ...host, rack: [], opened: false, ready: false, score: 0, wins: 0 }], tiles: makeTiles(), pool: [], board: [], active: 0, turn: 0, version: 0, deadline: 0, draft: { board: [], released: [], history: [], future: [] }, passes: 0, gameNumber: 0, gamesTotal: 0, log: [], startingDraws: [] };
}
export function startGame(game: Game, randomInt: (max: number) => number, now: number): Game {
  const g = clone(game);
  requireRule(g.players.length >= 2 && g.players.length <= 4, 'Two to four players are required.');
  requireRule(g.phase === 'lobby' || g.phase === 'finished', 'A game is already running.');
  if (g.phase === 'lobby' || g.gameNumber >= g.gamesTotal) {
    g.gameNumber = 0; g.gamesTotal = g.players.length;
    g.players.forEach(p => { p.score = 0; p.wins = 0; });
  }
  // Unique physical draws per attempt; ties redraw only among the leaders.
  let candidates = g.players.map((_, i) => i); g.startingDraws = [];
  while (candidates.length > 1) {
    const draws = shuffle(Object.values(g.tiles).filter(t => t.kind === 'number'), randomInt);
    const values = candidates.map((index, i) => ({ index, value: (draws[i] as Extract<Tile, { kind: 'number' }>).value }));
    g.startingDraws.push(...values.map(d => ({ name: g.players[d.index].name, value: d.value })));
    const highest = Math.max(...values.map(d => d.value)); candidates = values.filter(d => d.value === highest).map(d => d.index);
  }
  g.active = candidates[0]; g.pool = shuffle(Object.keys(g.tiles), randomInt); g.board = [];
  g.players.forEach(p => { p.rack = g.pool.splice(0, 14); p.opened = false; p.ready = false; });
  g.phase = 'playing'; g.gameNumber++; g.turn++; g.version++; g.deadline = now + TURN_MS;
  g.draft = { board: [], released: [], history: [], future: [] }; g.passes = 0; delete g.result;
  g.log = [`Game ${g.gameNumber}: ${g.players[g.active].name} drew highest and starts.`];
  return g;
}
export function editDraft(game: Game, edit: Edit): Game {
  const g = clone(game), d = g.draft, player = g.players[g.active];
  requireRule(g.phase === 'playing', 'The game is not running.');
  const snapshot = () => ({ board: clone(d.board), released: [...d.released] });
  if (edit.type === 'undo' || edit.type === 'redo') {
    const source = edit.type === 'undo' ? d.history : d.future;
    const target = edit.type === 'undo' ? d.future : d.history;
    const previous = source.pop(); requireRule(previous, 'Nothing to undo or redo.');
    target.push(snapshot()); d.board = previous.board; d.released = previous.released;
  } else {
    const previous = snapshot();
    if (edit.type === 'reset') { d.board = clone(g.board); d.released = []; }
    if (edit.type === 'move') {
      const startIds = boardIds(g.board);
      requireRule(player.rack.includes(edit.tile) || startIds.includes(edit.tile), 'That tile is unavailable.');
      requireRule(player.opened || !startIds.includes(edit.tile), 'Open with your own rack before rearranging the table.');
      if (startIds.includes(edit.tile) && g.tiles[edit.tile].kind === 'joker') requireRule(d.released.includes(edit.tile), 'Release this joker before moving it.');
      const old = d.board.find(m => m.tiles.includes(edit.tile));
      const dest = d.board.find(m => m.id === edit.target);
      if (!player.opened) requireRule(!g.board.some(m => m.id === edit.target), 'Your opening sets must be separate from the table.');
      requireRule(edit.target !== null || !startIds.includes(edit.tile), 'Table tiles cannot return to your rack.');
      if (old) old.tiles = old.tiles.filter(id => id !== edit.tile);
      if (edit.target !== null) {
        if (dest) {
          const position = edit.before ? dest.tiles.indexOf(edit.before) : -1;
          dest.tiles.splice(position < 0 ? dest.tiles.length : position, 0, edit.tile);
        } else d.board.push({ id: edit.target, tiles: [edit.tile] });
      }
      d.board = d.board.filter(m => m.tiles.length);
    }
    if (edit.type === 'release') {
      requireRule(player.opened && g.tiles[edit.tile]?.kind === 'joker' && boardIds(g.board).includes(edit.tile), 'Only an opened player can release a table joker.');
      requireRule(!d.released.includes(edit.tile), 'This joker is already released.');
      const source = d.board.find(m => m.tiles.includes(edit.tile)); requireRule(source, 'Joker is not on the table.');
      source.tiles = source.tiles.filter(id => id !== edit.tile);
      d.board = d.board.filter(m => m.tiles.length);
      requireRule(d.board.every(m => validateMeld(m, g.tiles).valid), 'First rearrange the other tiles so that all sets remain valid without this joker.');
      d.released.push(edit.tile);
    }
    d.history.push(previous); d.history = d.history.slice(-150); d.future = [];
  }
  g.version++;
  return g;
}
export function validateTurn(g: Game): { valid: boolean; error: string; played: string[]; openingPoints: number } {
  const player = g.players[g.active], finalIds = boardIds(g.draft.board), original = boardIds(g.board);
  const played = finalIds.filter(id => player.rack.includes(id));
  const fail = (error: string) => ({ valid: false, error, played, openingPoints: 0 });
  if (new Set(g.draft.board.map(m => m.id)).size !== g.draft.board.length || new Set(finalIds).size !== finalIds.length) return fail('A set or tile appears twice.');
  if (finalIds.some(id => !original.includes(id) && !player.rack.includes(id))) return fail('The board contains an unavailable tile.');
  if (original.some(id => !finalIds.includes(id))) return fail('All table tiles, including released jokers, must be used.');
  for (const meld of g.draft.board) { const result = validateMeld(meld, g.tiles); if (!result.valid) return fail(result.reason); }
  if (!played.length) return fail('Play at least one tile from your rack, or draw.');
  let openingPoints = 0;
  if (!player.opened) {
    if (g.board.some(old => !g.draft.board.some(m => m.id === old.id && JSON.stringify(m.tiles) === JSON.stringify(old.tiles)))) return fail('Keep the existing table unchanged during your opening.');
    const additions = g.draft.board.filter(m => !g.board.some(old => old.id === m.id));
    if (additions.some(m => m.tiles.some(id => !player.rack.includes(id)))) return fail('Open using only your own tiles.');
    openingPoints = additions.reduce((sum, m) => sum + validateMeld(m, g.tiles).points, 0);
    if (openingPoints < 30) return { ...fail(`Your opening needs 30 points; you have ${openingPoints}.`), openingPoints };
  }
  for (const joker of g.draft.released) {
    const meld = g.draft.board.find(m => m.tiles.includes(joker));
    if (!meld || g.board.some(old => old.id === meld.id || (old.tiles.length === meld.tiles.length && old.tiles.every(id => meld.tiles.includes(id))))) return fail('Place a released joker in a new set this turn.');
  }
  return { valid: true, error: '', played, openingPoints };
}
export function scoreGame(g: Game, winnerId?: string): Result {
  const values = Object.fromEntries(g.players.map(p => [p.id, rackValue(p.rack, g.tiles)]));
  const min = Math.min(...Object.values(values));
  const winners = winnerId ? [winnerId] : g.players.filter(p => values[p.id] === min).map(p => p.id);
  const deltas: Record<string, number> = {}; let pot = 0;
  for (const p of g.players) if (!winners.includes(p.id)) { deltas[p.id] = -(values[p.id] - (winnerId ? 0 : min)); pot -= deltas[p.id]; }
  winners.forEach(id => { deltas[id] = pot / winners.length; });
  return { reason: winnerId ? 'empty-rack' : 'blocked', values, winners, deltas };
}
function finish(g: Game, winnerId?: string) {
  g.result = scoreGame(g, winnerId); g.phase = 'finished'; g.deadline = 0;
  g.players.forEach(p => { p.score += g.result!.deltas[p.id]; if (g.result!.winners.includes(p.id)) p.wins++; });
  g.log.unshift(`${g.result.winners.map(id => g.players.find(p => p.id === id)!.name).join(' & ')} won the game.`);
}
export function endTurn(game: Game, action: 'submit' | 'draw' | 'timeout', now: number): Game {
  const g = clone(game), p = g.players[g.active]; requireRule(g.phase === 'playing', 'The game is not running.');
  if (action === 'submit') {
    const check = validateTurn(g); requireRule(check.valid, check.error);
    g.board = clone(g.draft.board); p.rack = p.rack.filter(id => !check.played.includes(id)); p.opened = true; g.passes = 0;
    g.log.unshift(`${p.name} played ${check.played.length} tile${check.played.length === 1 ? '' : 's'}.`);
    if (!p.rack.length) finish(g, p.id);
  } else {
    const changed = JSON.stringify(g.draft.board) !== JSON.stringify(g.board) || g.draft.released.length > 0;
    const incomplete = changed && !validateTurn(g).valid;
    const count = action === 'timeout' && incomplete ? 3 : 1;
    // Drawing voluntarily must not bypass the incomplete-manipulation penalty.
    requireRule(action !== 'draw' || !changed, 'Reset your draft before drawing.');
    const drawn = g.pool.splice(0, count); p.rack.push(...drawn);
    g.passes = drawn.length ? 0 : g.passes + 1;
    g.log.unshift(`${p.name} ${drawn.length ? `drew ${drawn.length} tile${drawn.length === 1 ? '' : 's'}` : 'passed'}${action === 'timeout' ? ' (time expired)' : ''}.`);
    if (!g.pool.length && g.passes >= g.players.length) finish(g);
  }
  g.version++; g.turn++; g.draft = { board: clone(g.board), released: [], history: [], future: [] };
  if (g.phase === 'playing') { g.active = (g.active + 1) % g.players.length; g.deadline = now + TURN_MS; }
  g.log = g.log.slice(0, 30); return g;
}
export function assertConservation(g: Game) {
  if (!['playing', 'finished'].includes(g.phase)) return;
  const ids = [...g.pool, ...g.players.flatMap(p => p.rack), ...boardIds(g.board)];
  requireRule(ids.length === 106 && new Set(ids).size === 106 && ids.every(id => !!g.tiles[id]), 'Tile conservation failed.');
}
export interface PlayerView {
  code: string; rules: string; phase: Game['phase']; me: string; host: string;
  players: { id: string; name: string; count: number; opened: boolean; ready: boolean; score: number; wins: number; rack?: Tile[] }[];
  board: Meld[]; tiles: Record<string, Tile>; rack: string[]; poolCount: number; active: string;
  turn: number; version: number; deadline: number; serverNow: number; gameNumber: number; gamesTotal: number;
  draft?: Draft; validation?: ReturnType<typeof validateTurn>; result?: Result; log: string[]; startingDraws: Game['startingDraws'];
}
export function getPlayerView(g: Game, id: string, now: number): PlayerView {
  const me = g.players.find(p => p.id === id); requireRule(me, 'Seat not found.');
  const active = g.players[g.active].id;
  const visible = new Set([...boardIds(g.board), ...me.rack]);
  if (g.phase === 'finished') g.players.forEach(p => p.rack.forEach(t => visible.add(t)));
  return {
    code: g.code, rules: g.rules, phase: g.phase, me: id, host: g.players[0].id,
    players: g.players.map(p => ({ id: p.id, name: p.name, count: p.rack.length, opened: p.opened, ready: p.ready, score: p.score, wins: p.wins, ...(g.phase === 'finished' ? { rack: p.rack.map(t => g.tiles[t]) } : {}) })),
    board: clone(g.board), tiles: Object.fromEntries([...visible].map(t => [t, g.tiles[t]])), rack: [...me.rack], poolCount: g.pool.length, active,
    turn: g.turn, version: g.version, deadline: g.deadline, serverNow: now, gameNumber: g.gameNumber, gamesTotal: g.gamesTotal,
    ...(active === id && g.phase === 'playing' ? { draft: clone(g.draft), validation: validateTurn(g) } : {}),
    result: g.result, log: [...g.log], startingDraws: g.startingDraws,
  };
}
