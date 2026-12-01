# Tile & Table

A TypeScript implementation of classic tile rummy for private groups of 2–4 players. React/Vite provides the table editor; an authoritative Node/Socket.IO server handles rules, hidden hands, clocks, scoring and recovery. Original visual design; no official branding or artwork.

## Run locally

Requires Node.js 22.12+ (Node 24 recommended).

```sh
npm install
npm run dev
```

Open http://localhost:5173. Create a room, then open another browser tab and join using the code. Each tab has its own guest seat, stored in session storage. Refreshing recovers that seat. Invite friends on a hosted deployment; a localhost invitation only works on the same computer.

```sh
npm test
npm run build
npm start
```

After building, the production server serves both the web application and Socket.IO at http://localhost:3001.

## Included

- Private rooms, guest seats, ready checks, 2–4 players, multi-game series.
- Unique physical tiles, cryptographic shuffle, starting draws with tie redraws.
- Rack-only 30-point openings, groups/runs, rearrangement and explicit joker release/reuse.
- Click/tap/keyboard tile selection, positional insertion, undo/redo/reset, zoom and rack sorting.
- Server-owned 60-second deadlines, rollback and penalties, automatic scoring.
- Redacted player views, command schemas, stale-command rejection, deduplication, per-seat ownership.
- Persist-before-acknowledgment state, reconnect recovery, fresh turn window after restart.
- Atomic local file storage or PostgreSQL storage selected by `DATABASE_URL`.

## Hosting

### GitHub Pages

The `Publish GitHub Pages` workflow publishes the frontend on pushes to `main`, or on manual dispatch. Set the repository's Pages source to **GitHub Actions**. The build derives its asset base path from GitHub's Pages configuration, including project subpaths and custom domains.

GitHub Pages cannot run the Node multiplayer server. Without a backend, the published interface shows an explicit notice, keeps room controls disabled, and does not attempt socket connections. To enable multiplayer later, host the server below and set the GitHub Actions repository variable `VITE_GAME_SERVER_URL` to its public HTTPS origin. Set that server's `APP_ORIGIN` to `https://nahiphog.github.io`, then rerun the Pages workflow. The browser uses WebSocket transport for the separate backend. This URL is public configuration, not a secret.

### Multiplayer server

Use a persistent Node service with WebSocket support, not a short-lived function. Build with `npm ci && npm run build`; run `npm start`. Set `HOST=0.0.0.0`, `NODE_ENV=production`, `PORT` as provided by the platform, and `APP_ORIGIN` to the exact HTTPS web origin. The included Dockerfile is another deployment option.

Default storage is `data/rooms.json`. Mount `data/` on a persistent volume, **or** provide `DATABASE_URL` for PostgreSQL. Never expose that variable to the browser. PostgreSQL creates one state table and takes a server-wide advisory lock. Run exactly one application replica; multi-instance room ownership is intentionally not implemented. The file backend likewise requires a single process and must not be placed on ephemeral production storage.

Environment options:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | HTTP/WebSocket port |
| `HOST` | `127.0.0.1` | Listen address |
| `APP_ORIGIN` | Same host | Allowed browser origin; set behind a reverse proxy |
| `DATA_FILE` | `data/rooms.json` | Local durable state path |
| `DATABASE_URL` | unset | PostgreSQL connection URL |

The reverse proxy must forward WebSocket upgrades and use HTTPS. Back up the state database/volume. No credentials are required for local development.

## Rules and deliberate adaptations

See [docs/rules.md](docs/rules.md). The in-game **How to play** dialog summarizes the same rules. Room rules are immutable (`classic-online-v1`). Table tiles may be temporarily arranged into invalid sets, but the server accepts only a complete valid final board. Runs are ordered; a joker's position resolves its represented run value.

To free a table joker, first move the surrounding tiles so the rest of the board is valid without it, then select the joker and click **Release joker**. It appears in your staging rack and must be put in a new set before submitting. Releasing and immediately reinserting into an old set is disallowed.

The empty-pool ending uses a full cycle of voluntary passes, not an exhaustive proof that no legal move exists. Shared winners split points and each get a game win. This is a casual online ruleset.

## Structure

```text
apps/web/             React table, lobby, help and results
apps/server/          Authoritative room commands, clocks and stores
packages/game-core/   Pure rules, immutable transitions and redaction
packages/protocol/    Runtime-validated network messages
tests/                Engine and real Socket.IO integration tests
```

## Current boundaries

- No bots, hint solver, chat, matchmaking, public rankings, spectators, or alternate editions.
- Guest seats are bearer credentials saved per browser tab; losing tab storage loses the seat. Reopening the same seat replaces its previous socket.
- A player can abandon a room, ending the unfinished game without scoring. Disconnection alone leaves the seat and timer intact.
- Draft undo is limited to 150 edits; deduplication retains 500 recent command IDs per seat. Old requests still fail version/turn checks.
- The single-process store writes the room collection per mutation. It is intended for small private deployments; add per-room storage and retention before operating a large public service.
- Browser interaction uses selection and placement rather than drag-and-drop. Rack sorting is by color or number.
- PostgreSQL requires a separately provisioned database; local development uses the file backend.

## Verification

`npm test` exercises deck conservation, openings, joker release, rearrangement, scoring, timeouts, hidden information, real multiplayer commands, retry deduplication and server restart recovery. `npm run build` performs strict TypeScript checking and produces the frontend bundle.

After building, `npm run test:e2e` launches an isolated fixture server and tests the browser flows in installed Microsoft Edge. Set `PLAYWRIGHT_CHANNEL=chrome` to use installed Chrome instead. Browser tests cover room creation/joining, readiness, draws, refresh recovery, opening melds, undo/redo, joker release/reuse, and mobile overflow. Test screenshots and failure traces are saved in ignored `test-results/`.
