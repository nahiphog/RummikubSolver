import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertConservation, boardIds, editDraft, endTurn, getPlayerView, makeTiles, newGame, rackValue, scoreGame, startGame, validateMeld, validateTurn, type Game, type Meld } from '../packages/game-core/index';

const tiles = makeTiles();
const meld = (...ids: string[]): Meld => ({ id: 'set', tiles: ids });
function rng(seed = 17) { return (max: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % max; }; }
function game(count = 2) {
  const g = newGame('ABC234', { id: 'a', name: 'Alice' });
  for (let i = 1; i < count; i++) g.players.push({ id: String(i), name: `Player ${i}`, rack: [], opened: false, ready: true, score: 0, wins: 0 });
  return startGame(g, rng(), 1000);
}
function arrange(board: Meld[], rack: string[], opened = true): Game {
  const g = game(); g.active = 0; g.board = board; g.draft = { board: structuredClone(board), released: [], history: [], future: [] };
  g.players[0].rack = rack; g.players[0].opened = opened; g.players[1].rack = ['orange-13-1'];
  const used = [...boardIds(board), ...g.players.flatMap(p => p.rack)];
  g.pool = Object.keys(g.tiles).filter(id => !used.includes(id)); return g;
}
test('the deck has exactly two of each numbered tile and two jokers', () => {
  assert.equal(Object.keys(tiles).length, 106); assert.equal(Object.values(tiles).filter(t => t.kind === 'joker').length, 2);
  for (const color of ['red', 'blue', 'black', 'orange']) for (let value = 1; value <= 13; value++) assert.equal(Object.values(tiles).filter(t => t.kind === 'number' && t.color === color && t.value === value).length, 2);
});
test('groups allow distinct colors and reject duplicate colors or five tiles', () => {
  assert.ok(validateMeld(meld('red-7-0', 'blue-7-0', 'black-7-0'), tiles).valid);
  assert.ok(!validateMeld(meld('red-7-0', 'red-7-1', 'black-7-0'), tiles).valid);
  assert.ok(!validateMeld(meld('red-7-0', 'blue-7-0', 'black-7-0', 'orange-7-0', 'joker-0'), tiles).valid);
});
test('runs require order, color, and bounded values including joker ends', () => {
  for (const ids of [['red-1-0','red-2-0','red-3-0'], ['red-11-0','joker-0','red-13-0'], ['joker-0','red-2-0','joker-1']]) assert.ok(validateMeld(meld(...ids), tiles).valid);
  for (const ids of [['red-12-0','red-13-0','red-1-0'], ['joker-0','red-1-0','red-2-0'], ['red-12-0','red-13-0','joker-0'], ['red-2-0','red-1-0','red-3-0'], ['red-1-0','blue-2-0','red-3-0']]) assert.ok(!validateMeld(meld(...ids), tiles).valid);
});
test('unknown IDs and reused physical IDs are invalid', () => {
  assert.ok(!validateMeld(meld('nope','red-1-0','red-2-0'), tiles).valid);
  assert.ok(!validateMeld(meld('red-7-0','red-7-0','joker-0'), tiles).valid);
});
test('dealing and draw-only games conserve every tile for 2, 3, and 4 players', () => {
  for (const count of [2,3,4]) { let g = game(count); assert.equal(g.pool.length,106 - count * 14);
    for (const p of g.players) assert.equal(p.rack.length,14);
    let turns = 0; while (g.phase === 'playing' && turns++ < 120) { assertConservation(g); g = endTurn(g, 'draw', 1000 + turns); }
    assert.equal(g.phase,'finished'); assert.equal(g.result?.reason,'blocked'); assertConservation(g);
    assert.ok(Math.abs(Object.values(g.result!.deltas).reduce((a,b) => a+b,0)) < 1e-9);
  }
});
test('opening must reach 30 from rack tiles, and multiple sets can contribute', () => {
  let g = arrange([], ['red-9-0','blue-9-0','black-9-0','red-1-0','red-2-0','red-3-0'], false);
  for (const tile of g.players[0].rack.slice(0,3)) g = editDraft(g,{ type:'move', tile, target:'one' });
  assert.equal(validateTurn(g).openingPoints,27); assert.ok(!validateTurn(g).valid);
  for (const tile of g.players[0].rack.slice(3)) g = editDraft(g,{ type:'move', tile, target:'two' });
  assert.equal(validateTurn(g).openingPoints,33); assert.ok(validateTurn(g).valid);
  g = endTurn(g,'submit',2000); assert.equal(g.phase,'finished'); assertConservation(g);
});
test('exactly 30 including a joker opens successfully', () => {
  let g = arrange([],['red-10-0','blue-10-0','joker-0'],false);
  for (const tile of g.players[0].rack) g = editDraft(g,{type:'move',tile,target:'new'});
  assert.equal(validateTurn(g).openingPoints,30); assert.ok(validateTurn(g).valid);
});
test('unopened players cannot modify or add to the existing table', () => {
  const g = arrange([meld('red-1-0','red-2-0','red-3-0')],['red-4-0'],false);
  assert.throws(() => editDraft(g,{type:'move',tile:'red-1-0',target:'other'}),/Open/);
  assert.throws(() => editDraft(g,{type:'move',tile:'red-4-0',target:'set'}),/separate/);
});
test('a table tile cannot return to rack and foreign tiles cannot enter a draft', () => {
  const g = arrange([meld('red-1-0','red-2-0','red-3-0')],['red-4-0']);
  assert.throws(() => editDraft(g,{type:'move',tile:'red-1-0',target:null}),/cannot return/);
  assert.throws(() => editDraft(g,{type:'move',tile:'blue-9-0',target:'set'}),/unavailable/);
});
test('split a run using a duplicate numbered tile', () => {
  let g = arrange([meld('red-4-0','red-5-0','red-6-0','red-7-0','red-8-0')],['red-6-1']);
  for (const tile of ['red-6-1','red-7-0','red-8-0']) g = editDraft(g,{type:'move',tile,target:'split'});
  assert.ok(validateTurn(g).valid); assertConservation(endTurn(g,'submit',2000));
});
test('undo and redo restore exact draft state; reset is itself undoable', () => {
  const original = arrange([],['red-1-0']);
  const edited = editDraft(original,{type:'move',tile:'red-1-0',target:'new'});
  const undone = editDraft(edited,{type:'undo'}); assert.deepEqual(undone.draft.board,original.draft.board);
  const redone = editDraft(undone,{type:'redo'}); assert.deepEqual(redone.draft.board,edited.draft.board);
  assert.deepEqual(editDraft(editDraft(redone,{type:'reset'}),{type:'undo'}).draft.board,edited.draft.board);
  assert.deepEqual(original.draft.board,[]);
});
test('invalid submission does not mutate the source game', () => {
  const g = arrange([],['red-1-0']); const snapshot = structuredClone(g);
  assert.throws(() => endTurn(g,'submit',2000)); assert.deepEqual(g,snapshot);
});
test('ordinary timeout draws one; incomplete draft draws three and rolls back', () => {
  const original = arrange([meld('red-1-0','red-2-0','red-3-0')],['red-4-0','blue-1-0']);
  const normal = endTurn(original,'timeout',2000); assert.equal(normal.players[0].rack.length,3);
  const incomplete = editDraft(original,{type:'move',tile:'red-3-0',target:'new'});
  const timedOut = endTurn(incomplete,'timeout',2000); assert.equal(timedOut.players[0].rack.length,5);
  assert.deepEqual(timedOut.board,original.board); assertConservation(timedOut);
  assert.throws(() => endTurn(incomplete,'draw',2000),/Reset/);
});
test('a penalty with a short pool draws only remaining tiles', () => {
  let g = arrange([],['red-1-0']); g.players[1].rack.push(...g.pool.splice(1));
  g = editDraft(g,{type:'move',tile:'red-1-0',target:'new'});
  g = endTurn(g,'timeout',2000); assert.equal(g.pool.length,0); assert.equal(g.players[0].rack.length,2); assertConservation(g);
});
test('joker release requires a valid remaining board and reuse in a new set', () => {
  let g = arrange([meld('red-6-0','red-7-0','joker-0')],['red-5-0','blue-10-0','black-10-0']);
  assert.throws(() => editDraft(g,{type:'release',tile:'joker-0'}),/remain valid/);
  assert.throws(() => editDraft(g,{type:'move',tile:'joker-0',target:'new'}),/Release/);
  g = editDraft(g,{type:'move',tile:'red-5-0',target:'set',before:'red-6-0'});
  g = editDraft(g,{type:'release',tile:'joker-0'}); assert.ok(!validateTurn(g).valid);
  for (const tile of ['joker-0','blue-10-0','black-10-0']) g = editDraft(g,{type:'move',tile,target:'new'});
  assert.ok(validateTurn(g).valid); assertConservation(endTurn(g,'submit',2000));
});
test('normal and blocked scoring stay zero-sum; jokers cost 30', () => {
  const g = arrange([],['joker-0']); assert.equal(rackValue(g.players[0].rack,g.tiles),30);
  const normal = scoreGame(g,'a'); assert.equal(normal.deltas.a,13); assert.equal(normal.deltas['1'],-13);
  const blocked = scoreGame(g); assert.deepEqual(blocked.winners,['1']); assert.equal(blocked.deltas.a,-17); assert.equal(blocked.deltas['1'],17);
});
test('blocked ties split the positive points', () => {
  const g = game(3); g.players[0].rack=['red-1-0']; g.players[1].rack=['blue-1-0']; g.players[2].rack=['black-6-0'];
  const result = scoreGame(g); assert.equal(result.winners.length,2); assert.equal(result.deltas[g.players[0].id],2.5); assert.equal(result.deltas[g.players[2].id],-5);
});
test('player views do not expose opponents, pool, or another player’s draft', () => {
  let g = game(); const owner = g.players[g.active]; g = editDraft(g,{type:'move',tile:owner.rack[0],target:'new'});
  const other = g.players.find(p => p.id !== owner.id)!; const view = getPlayerView(g,other.id,1500);
  assert.equal(view.draft,undefined); assert.equal(view.tiles[owner.rack[0]],undefined); assert.equal(view.tiles[g.pool[0]],undefined);
  assert.ok(view.players.every(p => !p.rack)); assert.equal(Object.keys(view.tiles).length,14);
});
test('fuzzed deck setups preserve uniqueness over 200 seeds', () => {
  for (let seed=1; seed<=200; seed++) { const g = newGame('ABC234',{id:'a',name:'Alice'}); g.players.push({id:'b',name:'Bob',rack:[],opened:false,ready:false,score:0,wins:0}); const started=startGame(g,rng(seed),1000); assertConservation(started); assert.ok(started.active>=0 && started.active<2); }
});
