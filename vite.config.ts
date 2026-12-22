/**
 * @file Vite build and dev-server configuration.
 * In `npm run dev`, mounts the Vercel serverless handlers in `api/` at
 * `/api/*` and loads server-only `.env` keys into `process.env`, so local
 * development works without the Vercel CLI.
 */
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import type { ApiHandler } from './src/lib/http';

/** Add every new `api/<name>.ts` route here so `npm run dev` serves it. */
const API_ROUTES = new Set(['ask', 'health']);

const SERVER_ENV_KEYS = ['GEMINI_API_KEY', 'GEMINI_MODEL', 'GEMINI_EMBED_MODEL'] as const;

/** Hydrates server-only env vars from `.env` files without overriding shell env. */
function hydrateServerEnv(mode: string): void {
  const loaded = loadEnv(mode, process.cwd(), '');
  for (const key of SERVER_ENV_KEYS) {
    if (!process.env[key] && loaded[key]) {
      process.env[key] = loaded[key];
    }
  }
}

/** Vite dev plugin that mounts `api/<route>.ts` at `/api/<route>`. */
function localApiPlugin(mode: string): Plugin {
  return {
    name: 'local-api',
    configureServer(server) {
      hydrateServerEnv(mode);
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0] ?? '';
        if (!pathname.startsWith('/api/')) {
          next();
          return;
        }
        const route = pathname.slice('/api/'.length);
        if (!API_ROUTES.has(route)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Not found.' }));
          return;
        }
        void (async () => {
          try {
            const mod = (await server.ssrLoadModule(`/api/${route}.ts`)) as {
              default?: ApiHandler;
            };
            if (typeof mod.default !== 'function') {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ error: 'API handler unavailable.' }));
              return;
            }
            await mod.default(req, res);
          } catch {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Internal server error.' }));
          }
        })();
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), localApiPlugin(mode)],
  build: {
    target: 'es2022',
    sourcemap: false,
    // Keep everything as external files so the strict CSP (no inline scripts) holds.
    assetsInlineLimit: 0,
  },
}));
