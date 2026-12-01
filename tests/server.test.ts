import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { io, type Socket } from 'socket.io-client';
import { createGameServer } from '../apps/server/server';
import type { Rooms, Store } from '../apps/server/store';
import type { Command, Reply } from '../packages/protocol/index';
import type { PlayerView } from '../packages/game-core/index';
test('private room flow: ready, start, authority, draw retry, reconnect, durable restart', async () => {
  let saved: Rooms = {};
  const store: Store = { async load(){return structuredClone(saved);}, async save(next){saved=structuredClone(next);}, async close(){} };
  let server = await createGameServer(store); const clients: Socket[]=[];
  const listen = async () => { await new Promise<void>(resolve => server.http.listen(0,'127.0.0.1',resolve)); return `http://127.0.0.1:${(server.http.address() as {port:number}).port}`; };
  let url=await listen();
  const connect = async () => { const client=io(url,{transports:['websocket'],forceNew:true,reconnection:false}); clients.push(client); await new Promise<void>((resolve,reject)=>{client.once('connect',resolve);client.once('connect_error',reject);}); return client; };
  const request = async (client: Socket,event:string,payload:unknown) => client.timeout(3000).emitWithAck(event,payload) as Promise<Reply>;
  const success = (reply:Reply) => { assert.ok(reply.ok, !reply.ok ? reply.error : ''); return reply; };
  try {
    const a=await connect(), b=await connect(); let av: PlayerView;
    const created=success(await request(a,'enter',{type:'create',name:'Alice'})); av=created.view;
    const joined=success(await request(b,'enter',{type:'join',name:'Bob',code:av.code})); let bv=joined.view;
    a.on('state',v=>{av=v;}); b.on('state',v=>{bv=v;});
    const send = async (client:Socket, command:Command, view:PlayerView) => request(client,'command',{id:randomUUID(),turn:view.turn,version:view.version,command});
    // Refresh the creator to acquire the post-join version deterministically.
    a.disconnect(); const ar=await connect(); const resumed=success(await request(ar,'enter',{type:'resume',code:av.code,token:created.token})); av=resumed.view; ar.on('state',v=>{av=v;});
    success(await send(ar,{type:'ready',ready:true},av));
    // Use saved state only to coordinate versions; views remain server-redacted.
    bv.version=saved[av.code].game.version; success(await send(b,{type:'ready',ready:true},bv));
    av.version=saved[av.code].game.version; const started=success(await send(ar,{type:'start'},av)); av=started.view;
    const g=saved[av.code].game; assert.equal(g.phase,'playing'); assert.equal(g.pool.length,78);
    const active=g.players[g.active].id; const client=active===av.me?ar:b; const inactive=active===av.me?b:ar;
    const state=active===av.me?av:{...bv,turn:g.turn,version:g.version};
    assert.ok(!(await send(inactive,{type:'draw'},{...state})).ok);
    const envelope={id:randomUUID(),turn:g.turn,version:g.version,command:{type:'draw'}};
    const drawn=success(await request(client,'command',envelope)); assert.equal(drawn.view.poolCount,77);
    const retry=success(await request(client,'command',envelope)); assert.equal(retry.view.poolCount,77);
    const persisted=saved[av.code].game;
    assert.equal(persisted.players.find(p=>p.id===active)!.rack.length,15);
    const other=persisted.players.find(p=>p.id!==active)!;
    assert.ok(other.rack.every(id=>!drawn.view.tiles[id]));
    assert.ok(!(await request(client,'command',{...envelope,id:randomUUID()})).ok);
    clients.forEach(c=>c.disconnect()); await server.close();
    server=await createGameServer(store); url=await listen();
    const recovered=await connect(); const recovery=success(await request(recovered,'enter',{type:'resume',code:av.code,token:created.token}));
    assert.equal(recovery.view.poolCount,77); assert.equal(recovery.view.turn,persisted.turn); assert.ok(recovery.view.deadline>Date.now()+50_000);
    const bad=await connect(); assert.ok(!(await request(bad,'enter',{type:'resume',code:av.code,token:'0'.repeat(64)})).ok);
  } finally {clients.forEach(c=>c.disconnect()); await server.close();}
});
