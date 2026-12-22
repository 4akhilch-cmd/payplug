/**
 * @file Vite build and dev-server configuration.
 * In `npm run dev`, mounts the Vercel function in `api/` at
 * `/api/*` and loads server-only `.env` keys into `process.env`, so local
 * development works without the Vercel CLI.
 */
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { WebHandler } from './src/lib/http';

const SERVER_ENV_KEYS = [
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'DEVICE_KEY',
  'OWNER_TOKEN',
] as const;

/** Hydrates server-only env vars from `.env` files without overriding shell env. */
function hydrateServerEnv(mode: string): void {
  const loaded = loadEnv(mode, process.cwd(), '');
  for (const key of SERVER_ENV_KEYS) {
    if (!process.env[key] && loaded[key]) process.env[key] = loaded[key];
  }
}

/** Converts a Node request to the web-standard one Vercel passes. */
async function toWebRequest(req: IncomingMessage): Promise<Request> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of req) chunks.push(chunk as Uint8Array);
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) headers.set(name, String(value));
  const method = req.method ?? 'GET';
  return new Request(new URL(req.url ?? '/', 'http://localhost'), {
    method,
    headers,
    ...(method === 'GET' ? {} : { body: Buffer.concat(chunks) }),
  });
}

/** Runs the handler and copies its answer to the Node response. */
async function serve(
  handler: WebHandler,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const response = await handler(await toWebRequest(req));
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(await response.text());
}

/** Mounts `api/[action].ts` at `/api/*` during `npm run dev`. */
function localApiPlugin(mode: string): Plugin {
  return {
    name: 'local-api',
    configureServer(server) {
      hydrateServerEnv(mode);
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/')) {
          next();
          return;
        }
        server
          .ssrLoadModule('/api/[action].ts')
          .then((module) => serve(module['POST'] as WebHandler, req, res))
          .catch(next);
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
