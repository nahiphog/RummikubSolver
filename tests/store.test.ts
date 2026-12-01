import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createStore, type Rooms } from '../apps/server/store';
import { newGame } from '../packages/game-core/index';
test('file storage survives reopening and replaces previous state atomically', async () => {
  const directory=await mkdtemp(join(tmpdir(),'tile-table-test-'));
  const oldPath=process.env.DATA_FILE, oldDatabase=process.env.DATABASE_URL;
  process.env.DATA_FILE=join(directory,'rooms.json'); delete process.env.DATABASE_URL;
  try {
    const first=await createStore(); assert.deepEqual(await first.load(),{});
    const rooms:Rooms={ABC234:{game:newGame('ABC234',{id:'a',name:'Alice'}),seats:{hash:'a'},receipts:{a:[]}}};
    await first.save(rooms); await first.close();
    const second=await createStore(); assert.deepEqual(await second.load(),rooms);
    rooms.ABC234.game.players[0].ready=true; await second.save(rooms);
    assert.equal(JSON.parse(await readFile(process.env.DATA_FILE!,'utf8')).ABC234.game.players[0].ready,true); await second.close();
  } finally {
    if (oldPath===undefined) delete process.env.DATA_FILE; else process.env.DATA_FILE=oldPath;
    if (oldDatabase===undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL=oldDatabase;
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    await rm(directory,{recursive:true,force:true});
  }
});
