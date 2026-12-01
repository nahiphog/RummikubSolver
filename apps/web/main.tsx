import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';
import { boardIds, validateMeld, type PlayerView, type Tile, type Meld } from '../../packages/game-core/index';
import type { Command, Enter, Reply } from '../../packages/protocol/index';
import './styles.css';

const backendUrl = import.meta.env.VITE_GAME_SERVER_URL?.trim();
const staticPreview = import.meta.env.VITE_STATIC_HOST === 'true' && !backendUrl;
const socket = io(backendUrl || undefined, { autoConnect: false, ...(backendUrl ? { transports: ['websocket'] } : {}) });
interface Seat { code: string; token: string }
const STORAGE = 'tile-table-seat-v1';
function readSeat(): Seat | null { try { return JSON.parse(sessionStorage.getItem(STORAGE) ?? 'null'); } catch { return null; } }
const symbols = { red: '◆', blue: '●', black: '♠', orange: '✦' };

function TileButton({ tile, selected = false, onClick, disabled = false, mini = false }: { tile: Tile; selected?: boolean; onClick?: () => void; disabled?: boolean; mini?: boolean }) {
  const label = tile.kind === 'joker' ? 'Joker' : `${tile.color} ${tile.value}`;
  return <button type="button" className={`tile ${tile.kind === 'joker' ? 'joker' : tile.color} ${selected ? 'selected' : ''} ${mini ? 'mini' : ''}`} aria-label={label} aria-pressed={selected} disabled={disabled} onClick={onClick}>
    <span className="tile-value">{tile.kind === 'joker' ? '★' : tile.value}</span><span className="tile-symbol" aria-hidden="true">{tile.kind === 'joker' ? 'WILD' : symbols[tile.color]}</span>
  </button>;
}
function Rules({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} onCancel={close} aria-labelledby="rules-title"><div className="dialog-heading"><span className="eyebrow">THE HOUSE RULES</span><button className="icon-button" onClick={close} aria-label="Close rules">×</button></div><h2 id="rules-title">A little order.<br/>A lot of possibility.</h2>
    <p>Make groups of 3–4 equal numbers in different colors, or ordered runs of 3+ consecutive numbers in one color. Runs stay between 1 and 13.</p>
    <h3>Your first move</h3><p>Lay separate sets worth 30+ points using your rack only. A joker takes the value it represents. Rearrange the existing table on later turns.</p>
    <h3>Working the table</h3><p>Select tiles, then create a set or place them into an existing set. Choose the insertion position to order a run. You can leave temporary gaps while editing, but every set must be valid when you submit. Table tiles stay on the table.</p>
    <h3>Freeing a joker</h3><p>First rearrange the surrounding tiles so all sets will be valid without the joker. Select the joker and choose Release. Put it in a new set on this turn, and play at least one tile from your rack. Two jokers may share a valid set.</p>
    <h3>The clock</h3><p>You have 60 seconds. Drawing ends your turn. Reset your draft before drawing. On timeout, unsubmitted work is rolled back: an incomplete draft draws three tiles; otherwise one. If the pool is short, draw what remains. Disconnecting does not pause the clock.</p>
    <h3>Scoring and the series</h3><p>Empty your rack to win. Opponents lose their remaining tile values; you gain that total. A joker left in a rack is worth 30. One series contains one game per player; most wins takes the series, with cumulative score breaking ties.</p>
    <h3>Online adaptations · v1</h3><p>With an empty pool, a full cycle of passes ends the game. Lowest rack value wins; others lose the difference. Tied winners split the positive score and each receive a win. Starting draws exclude jokers; high ties redraw. A server restart grants the active player a fresh minute. Leaving ends a game without scoring.</p>
    <p className="muted">Based on the <a href="https://rummikub.com/wp-content/uploads/2025/06/4600-0236-0013-EN-_rummikub-Classic.pdf" target="_blank" rel="noreferrer">Classic rules</a>. An independent tile game with original artwork.</p><button className="primary wide" onClick={close}>Back to the table</button>
  </dialog>;
}
function App() {
  const [view, setView] = useState<PlayerView | null>(null), viewRef = useRef<PlayerView | null>(null);
  const [connected, setConnected] = useState(false), [busy, setBusy] = useState(false), busyRef = useRef(false);
  const [error, setError] = useState(''), [name, setName] = useState(''), [code, setCode] = useState(() => new URLSearchParams(location.search).get('room') ?? '');
  const [rules, setRules] = useState(false), [selected, setSelected] = useState<string[]>([]), [sort, setSort] = useState<'color' | 'number'>('color');
  const [clock, setClock] = useState(Date.now()), offset = useRef(0), [zoom, setZoom] = useState(1);
  const [leaveConfirm, setLeaveConfirm] = useState(false), [copied, setCopied] = useState(false);
  function receive(next: PlayerView) {
    if (viewRef.current && next.code === viewRef.current.code && next.version < viewRef.current.version) return;
    if (viewRef.current?.turn !== next.turn) setSelected([]);
    offset.current = next.serverNow - Date.now(); viewRef.current = next; setView(next);
  }
  async function request(event: string, payload: unknown): Promise<Reply> {
    try { return await socket.timeout(8000).emitWithAck(event, payload) as Reply; }
    catch { return { ok: false, error: 'Connection interrupted. Reconnect to restore your table before retrying.' }; }
  }
  useEffect(() => {
    if (staticPreview) return;
    const onConnect = async () => {
      setConnected(true); setError(''); const seat = readSeat();
      if (seat) { const reply = await request('enter', { type: 'resume', ...seat }); if (reply.ok) receive(reply.view); else setError(reply.error); }
    };
    const onDisconnect = () => setConnected(false);
    const onReplaced = () => { setError('This seat was opened in another tab. Close that tab before reconnecting here.'); setConnected(false); };
    const onError = () => { setConnected(false); setError('Cannot reach the game server. Reconnecting…'); };
    socket.on('connect', onConnect); socket.on('disconnect', onDisconnect); socket.on('state', receive); socket.on('replaced', onReplaced); socket.on('connect_error', onError); socket.connect();
    const interval = setInterval(() => setClock(Date.now()), 250);
    return () => { clearInterval(interval); socket.off('connect', onConnect); socket.off('disconnect', onDisconnect); socket.off('state', receive); socket.off('replaced', onReplaced); socket.off('connect_error', onError); socket.disconnect(); };
  }, []);
  async function enter(type: 'create' | 'join') {
    if (busyRef.current) return; busyRef.current = true; setBusy(true); setError('');
    const input: Enter = type === 'create' ? { type, name } : { type, name, code: code.trim().toUpperCase() };
    const reply = await request('enter', input);
    if (reply.ok) { if (reply.token) sessionStorage.setItem(STORAGE, JSON.stringify({ token: reply.token, code: reply.view.code })); receive(reply.view); }
    else setError(reply.error);
    busyRef.current = false; setBusy(false);
  }
  async function send(command: Command): Promise<boolean> {
    const current = viewRef.current; if (!current || !socket.connected) return false;
    const reply = await request('command', { id: crypto.randomUUID(), turn: current.turn, version: current.version, command });
    if (reply.ok) { receive(reply.view); return true; } setError(reply.error); return false;
  }
  async function act(command: Command) {
    if (busyRef.current) return; busyRef.current = true; setBusy(true); setError('');
    await send(command); busyRef.current = false; setBusy(false);
  }
  async function move(target: string | null, before?: string) {
    if (busyRef.current || !selected.length) return; busyRef.current = true; setBusy(true); setError('');
    for (const tile of selected) if (!await send({ type: 'edit', edit: { type: 'move', tile, target, ...(before ? { before } : {}) } })) break;
    setSelected([]); busyRef.current = false; setBusy(false);
  }
  function toggle(id: string) { setSelected(current => current.includes(id) ? current.filter(t => t !== id) : [...current, id]); }
  function leave() { sessionStorage.removeItem(STORAGE); socket.disconnect(); viewRef.current = null; setView(null); setSelected([]); setError(''); setLeaveConfirm(false); socket.connect(); }
  const myTurn = !!view && view.phase === 'playing' && view.active === view.me;
  const editable = myTurn && connected && !busy;
  const board = view?.draft?.board ?? view?.board ?? [];
  const used = new Set(boardIds(board));
  const rack = view ? [...view.rack.filter(id => !used.has(id)), ...(view.draft?.released.filter(id => !used.has(id)) ?? [])] : [];
  rack.sort((a, b) => {
    const x = view!.tiles[a], y = view!.tiles[b]; if (x.kind === 'joker') return 1; if (y.kind === 'joker') return -1;
    return sort === 'color' ? x.color.localeCompare(y.color) || x.value - y.value : x.value - y.value || x.color.localeCompare(y.color);
  });
  const me = view?.players.find(p => p.id === view.me);
  const seconds = view ? Math.max(0, Math.ceil((view.deadline - clock - offset.current) / 1000)) : 0;
  const canRelease = selected.length === 1 && view?.tiles[selected[0]]?.kind === 'joker' && boardIds(view.board).includes(selected[0]) && !view.draft?.released.includes(selected[0]);
  const pristine = view && JSON.stringify(board) === JSON.stringify(view.board) && !view.draft?.released.length;
  return <div className="app-shell">
    <header className="topbar"><a className="brand" href={import.meta.env.BASE_URL} onClick={event => { if (view) { event.preventDefault(); setLeaveConfirm(true); } }}><span className="brand-mark" aria-hidden="true">t<span>t</span></span><span>tile <i>&</i> table</span></a><div className="header-right"><span className={`connection ${connected ? '' : 'offline'}`}><span/>{staticPreview ? 'Interface preview' : connected ? 'Connected' : 'Connecting'}</span><button className="text-button" onClick={() => setRules(true)}>How to play</button>{view && <button className="text-button" onClick={() => setLeaveConfirm(true)}>Leave</button>}</div></header>
    {staticPreview && <div className="hosting-notice" role="status"><strong>Multiplayer is not connected yet.</strong> This is the published interface. Creating and joining tables will be available once a game server is connected. You can explore How to play now.</div>}
    {error && <div className="error-banner" role="alert">{error}<button onClick={() => setError('')} aria-label="Dismiss error">×</button></div>}
    {!view ? <main className="welcome"><section className="welcome-story"><span className="eyebrow">GOOD COMPANY. CLEVER MOVES.</span><h1>There’s always<br/>another <em>way.</em></h1><p>A familiar game of numbers, colors, and seeing things differently. Pull up a chair. Make the table your own.</p><div className="hero-tiles" aria-hidden="true">{[7, 8, 9].map(value => <TileButton key={value} tile={{ id: `hero-${value}`, kind: 'number', color: 'red', value }} disabled/>)}<span className="hero-divider"/><TileButton tile={{ id: 'hero-joker', kind: 'joker' }} disabled/></div><div className="welcome-facts"><span>2–4 friends</span><span>60-second turns</span><span>Endless possibilities</span></div></section><section className="entry-card"><span className="eyebrow">YOUR NEXT GAME STARTS HERE</span><h2>Take a seat.</h2><p className="muted">A private table, just for your people.</p><label htmlFor="name">What should we call you?</label><input id="name" placeholder="Your name" autoComplete="nickname" maxLength={24} value={name} onChange={e => setName(e.target.value)}/><button className="primary wide" disabled={!connected || busy || !name.trim()} onClick={() => void enter('create')}>Create a table</button><div className="or"><span/>or join your friends<span/></div><label htmlFor="room-code">Room code</label><div className="join-row"><input id="room-code" className="code-input" placeholder="ABC234" autoCapitalize="characters" maxLength={6} value={code} onChange={e => setCode(e.target.value.toUpperCase())}/><button className="secondary" disabled={!connected || busy || !name.trim() || code.length !== 6} onClick={() => void enter('join')}>Join table</button></div><p className="entry-note">No account needed. Share the code and settle in.</p>{readSeat() && <button className="text-button" onClick={leave}>Clear saved seat and start fresh</button>}</section><footer className="welcome-footer"><span>THE SIMPLE JOY OF A WELL-PLAYED TILE.</span><span>An independent tile game</span></footer></main> : <main className="game-layout">
      <section className="table-heading"><div><span className="eyebrow">YOUR PRIVATE TABLE</span><h1>{view.phase === 'lobby' ? 'Room for a good game.' : view.phase === 'finished' ? 'Well played.' : view.phase === 'abandoned' ? 'The table is closed.' : myTurn ? 'Make your move.' : `${view.players.find(p => p.id === view.active)?.name} is thinking.`}</h1></div><button className="room-code" title="Copy invitation link" onClick={() => { void navigator.clipboard.writeText(`${location.origin}${import.meta.env.BASE_URL}?room=${view.code}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => setError(`Share this room code: ${view.code}`)); }}><span>{copied ? 'LINK COPIED' : 'INVITE FRIENDS'}</span><strong>{view.code}</strong><span aria-hidden="true">⧉</span></button></section>
      <div className="players">{view.players.map((p, index) => <div key={p.id} className={`player ${view.phase === 'playing' && p.id === view.active ? 'active' : ''}`}><span className="avatar">{p.name.slice(0, 1).toUpperCase()}</span><div><strong>{p.name} {p.id === view.me && <small>(you)</small>}</strong><span>{view.phase === 'lobby' || view.phase === 'finished' ? (p.ready ? 'Ready to play' : 'Taking a seat') : `${p.count} tiles · ${p.opened ? 'Opened' : 'Opening needed'}`}</span></div><span className="player-score">{p.score > 0 ? '+' : ''}{Number(p.score.toFixed(2))}<small>{p.wins} wins</small></span></div>)}{Array.from({ length: 4 - view.players.length }, (_, i) => <div className="player empty-player" key={i}><span className="avatar">+</span><span>Waiting for a friend</span></div>)}</div>
      {view.phase === 'lobby' ? <section className="lobby-table"><div className="small-tile-stack" aria-hidden="true">▥</div><span className="eyebrow">ALL GOOD GAMES START WITH FRIENDS</span><h2>Your table is ready.</h2><p>Share <strong>{view.code}</strong> with a friend, then everyone marks ready.<br/>The host starts when two to four players have joined.</p><div className="lobby-actions"><button className="secondary light" disabled={busy} onClick={() => void act({ type: 'ready', ready: !me?.ready })}>{me?.ready ? 'Not ready yet' : 'I’m ready'}</button>{view.me === view.host && <button className="primary" disabled={busy || view.players.length < 2 || !view.players.every(p => p.ready)} onClick={() => void act({ type: 'start' })}>Start the game</button>}</div><p className="lobby-rule-note">Classic online v1 · 60 seconds · 30-point opening<br/>One series = one game per player</p></section> : view.phase === 'abandoned' ? <section className="lobby-table"><h2>Until the next game.</h2><p>A player left. The unfinished game was not scored.</p><button className="primary" onClick={leave}>Find a new table</button></section> : <>
      {view.phase === 'finished' && <section className="results"><div><span className="eyebrow">{view.result?.reason === 'blocked' ? 'THE POOL IS EMPTY · EVERYONE PASSED' : 'AN EMPTY RACK, A FULL VICTORY'}</span><h2>{view.result?.winners.map(id => view.players.find(p => p.id === id)?.name).join(' & ')} {view.result?.winners.length === 1 ? 'wins' : 'win'}.</h2><p>{view.players.map(p => `${p.name}: ${view.result!.deltas[p.id] > 0 ? '+' : ''}${Number(view.result!.deltas[p.id].toFixed(2))}`).join(' · ')}</p>{view.gameNumber >= view.gamesTotal && <p><strong>Series winner: {view.players.filter(p => p.wins === Math.max(...view.players.map(p => p.wins))).filter((p, _, contenders) => p.score === Math.max(...contenders.map(c => c.score))).map(p => p.name).join(' & ')}</strong></p>}</div><div className="lobby-actions"><button className="secondary" disabled={busy} onClick={() => void act({ type: 'ready', ready: !me?.ready })}>{me?.ready ? 'Ready ✓' : 'Ready for next game'}</button>{view.me === view.host && <button className="primary" disabled={busy || !view.players.every(p => p.ready)} onClick={() => void act({ type: 'start' })}>{view.gameNumber >= view.gamesTotal ? 'New series' : 'Next game'}</button>}</div></section>}
      <section className="board-section"><div className="board-toolbar"><div><span className="eyebrow">THE SHARED TABLE</span><span className="board-meta">Game {view.gameNumber} / {view.gamesTotal} <span>·</span> {view.poolCount} in pool</span></div><div className="board-tools"><button aria-label="Zoom out" disabled={zoom <= .7} onClick={() => setZoom(z => Math.max(.7, z - .1))}>−</button><span>{Math.round(zoom * 100)}%</span><button aria-label="Zoom in" disabled={zoom >= 1.3} onClick={() => setZoom(z => Math.min(1.3, z + .1))}>+</button>{view.phase === 'playing' && <span className={`timer ${seconds <= 10 ? 'urgent' : ''}`}>{String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}</span>}</div></div><div className="board-scroll"><div className="board" style={{ '--tile-scale': zoom } as React.CSSProperties}>
        {!board.length && <div className="board-empty"><span className="outline-set" aria-hidden="true">▯ ▯ ▯</span><h3>A blank table. A fresh start.</h3><p>{myTurn ? 'Select tiles from your rack to build your opening sets.' : 'The first sets will appear here.'}</p></div>}
        {board.map(meld => <MeldView key={meld.id} meld={meld} tiles={view.tiles} selected={selected} editable={editable} toggle={toggle} move={move} isNew={!view.board.some(m => m.id === meld.id)}/>)}
      </div></div><div className="table-status"><span>{myTurn ? `${selected.length ? `${selected.length} selected · ` : ''}${me?.opened ? 'Rearrange, combine, make it yours.' : 'Your opening needs 30 points from your rack.'}` : view.phase === 'finished' ? 'The final table' : 'The committed board stays visible while your friend plans.'}</span>{myTurn && <button className="new-set" disabled={!editable || !selected.length} onClick={() => void move(crypto.randomUUID())}>+ New set</button>}</div></section>
      {view.phase === 'playing' && <section className="rack-section"><div className="rack-heading"><div><span className="eyebrow">YOUR RACK</span><span className="muted">{rack.length} tiles {myTurn && '· Select tiles in the order you want to play them'}</span></div><div className="sort-control"><label htmlFor="rack-sort">Sort by</label><select id="rack-sort" value={sort} onChange={e => setSort(e.target.value as 'color' | 'number')}><option value="color">Color</option><option value="number">Number</option></select></div></div><div className="rack">{rack.map(id => <TileButton key={id} tile={view.tiles[id]} selected={selected.includes(id)} disabled={!editable} onClick={() => toggle(id)}/>)}{!rack.length && <p>Ready to clear your rack? Submit your move.</p>}</div><div className="action-bar"><div className="edit-actions"><button className="secondary" disabled={!editable || !view.draft?.history.length} onClick={() => { setSelected([]); void act({ type: 'edit', edit: { type: 'undo' } }); }}>Undo</button><button className="text-button" disabled={!editable || !view.draft?.future.length} onClick={() => { setSelected([]); void act({ type: 'edit', edit: { type: 'redo' } }); }}>Redo</button><button className="text-button" disabled={!editable || !!pristine} onClick={() => { setSelected([]); void act({ type: 'edit', edit: { type: 'reset' } }); }}>Reset</button>{selected.length > 0 && <button className="text-button" onClick={() => setSelected([])}>Clear selection</button>}{canRelease && <button className="secondary" disabled={!editable} onClick={() => { void act({ type: 'edit', edit: { type: 'release', tile: selected[0] } }); setSelected([]); }}>Release joker</button>}{selected.length > 0 && selected.every(id => view.rack.includes(id)) && <button className="text-button" disabled={!editable} onClick={() => void move(null)}>Return to rack</button>}</div><div className="turn-actions"><button className="secondary" disabled={!editable || !pristine} onClick={() => void act({ type: 'draw' })}>{view.poolCount ? 'Draw a tile' : 'Pass turn'}</button><button className="primary" disabled={!editable || !view.validation?.valid} onClick={() => { setSelected([]); void act({ type: 'submit' }); }}>{busy ? 'Saving…' : 'Submit move'}</button></div></div>{myTurn && <p className={`validation ${view.validation?.valid ? 'valid' : ''}`} role="status">{view.validation?.valid ? `Ready to play ${view.validation.played.length} tile${view.validation.played.length === 1 ? '' : 's'}${!me?.opened ? ` · ${view.validation.openingPoints} opening points` : ''}.` : pristine ? 'Select a tile, then create a new set or choose where to place it.' : view.validation?.error}</p>}</section>}
      {view.phase === 'finished' && <section className="revealed-racks">{view.players.map(p => <div key={p.id}><h3>{p.name} <span className="muted">{view.result?.values[p.id]} points remaining</span></h3><div className="rack">{p.rack?.map(tile => <TileButton key={tile.id} tile={tile} disabled mini/>)}</div></div>)}</section>}
      <details className="activity"><summary>Table journal <span>{view.log[0]}</span></summary><ol>{view.log.map((line, i) => <li key={i}>{line}</li>)}</ol><p className="muted">Starting draws: {view.startingDraws.map(d => `${d.name} ${d.value}`).join(' · ')}</p></details>
      </>}
    </main>}
    {rules && <Rules close={() => setRules(false)}/>}
    {leaveConfirm && <LeaveDialog busy={busy} close={() => setLeaveConfirm(false)} leave={() => { void (async () => { if (view?.phase === 'playing' || view?.phase === 'lobby') { if (!await send({ type: 'abandon' })) return; } leave(); })(); }}/>} 
  </div>;
}
function MeldView({ meld, tiles, selected, editable, toggle, move, isNew }: { meld: Meld; tiles: Record<string, Tile>; selected: string[]; editable: boolean; toggle: (id: string) => void; move: (target: string, before?: string) => Promise<void>; isNew: boolean }) {
  const [before, setBefore] = useState(''); const validation = validateMeld(meld, tiles);
  return <div className={`meld ${validation.valid ? '' : 'invalid'} ${isNew ? 'new-meld' : ''}`}><div className="meld-tiles">{meld.tiles.map(id => <TileButton key={id} tile={tiles[id]} selected={selected.includes(id)} disabled={!editable} onClick={() => toggle(id)}/>)}</div>{editable && selected.length > 0 && <div className="meld-actions"><select aria-label="Insertion position" value={before} onChange={e => setBefore(e.target.value)}><option value="">At end</option>{meld.tiles.filter(id => !selected.includes(id)).map(id => <option key={id} value={id}>Before {tiles[id].kind === 'joker' ? 'joker' : `${(tiles[id] as Extract<Tile, { kind: 'number' }>).value}`}</option>)}</select><button onClick={() => void move(meld.id, before || undefined)}>Place selected</button></div>}{!validation.valid && <span className="meld-warning" title={validation.reason}>Needs arranging</span>}</div>;
}
function LeaveDialog({ close, leave, busy }: { close: () => void; leave: () => void; busy: boolean }) {
  const ref = useRef<HTMLDialogElement>(null); useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} onCancel={close} aria-labelledby="leave-title"><h2 id="leave-title">Leave this table?</h2><p>Leaving a running game closes it for everyone, without scoring. Refreshing or briefly disconnecting keeps your seat.</p><div className="lobby-actions"><button className="secondary" onClick={close}>Stay here</button><button className="primary" disabled={busy} onClick={leave}>Leave table</button></div></dialog>;
}
createRoot(document.getElementById('root')!).render(<App/>);
