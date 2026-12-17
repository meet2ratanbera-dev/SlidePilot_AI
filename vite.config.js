import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const remoteLanEnabled = process.env.REMOTE_LAN_ENABLED !== 'false';

function remoteShortUrlPlugin() {
  const rewriteRemote = (req, _res, next) => {
    if (req.url === '/remote' || req.url === '/remote/') {
      req.url = '/remote.html';
    } else if (req.url?.startsWith('/remote?')) {
      req.url = req.url.replace('/remote?', '/remote.html?');
    }
    next();
  };
  return {
    name: 'slidepilot-remote-rewrite',
    configureServer(server) {
      server.middlewares.use(rewriteRemote);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewriteRemote);
    },
  };
}

export default defineConfig({
  plugins: [remoteShortUrlPlugin()],
  server: {
    host: remoteLanEnabled ? true : '127.0.0.1',
    port: Number(process.env.VITE_PORT || 5173),
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:8787',
        ws: true,
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: remoteLanEnabled ? true : '127.0.0.1',
    port: 4173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:8787',
        ws: true,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        present: resolve(import.meta.dirname, 'present.html'),
        remote: resolve(import.meta.dirname, 'remote.html'),
      },
    },
  },
});
