import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({ base: process.env.PAGES_BASE_PATH ?? '/', plugins: [react()], server: { proxy: { '/socket.io': { target: 'http://127.0.0.1:3001', ws: true }, '/api': 'http://127.0.0.1:3001' } }, build: { outDir: 'dist' } });
