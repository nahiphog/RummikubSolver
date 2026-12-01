import { createStore } from './store';
import { createGameServer } from './server';
const server = await createGameServer(await createStore());
const port = Number(process.env.PORT ?? 3001);
server.http.listen(port, process.env.HOST ?? '127.0.0.1', () => console.log(`Tile & Table server: http://localhost:${port}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void server.close().then(() => process.exit(0)); });
