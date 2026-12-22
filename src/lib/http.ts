/**
 * @module lib/http
 * Turns a table of routes into one web-standard request handler with method
 * checks, a body cap, rate limiting, strict validation and safe errors.
 */
import type { z } from 'zod';
import { API } from '../config';
import { ServiceError } from '../service/ports';
import { extractClientIp, SlidingWindowRateLimiter } from './ratelimit';

/** Web-standard request handler, as Vercel functions expect. */
export type WebHandler = (request: Request) => Promise<Response>;

/** One endpoint. */
export interface Route {
  readonly method: 'GET' | 'POST';
  readonly handle: (request: Request) => Promise<unknown>;
}

const JSON_HEADERS: Readonly<Record<string, string>> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

/** Builds a JSON response. */
function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...JSON_HEADERS, ...headers },
  });
}

/** Reads the body as text, refusing oversized ones. */
export async function readText(request: Request): Promise<string> {
  if (Number(request.headers.get('content-length')) > API.maxBodyBytes) {
    throw new ServiceError(413, 'Request body is too large.');
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > API.maxBodyBytes) {
    throw new ServiceError(413, 'Request body is too large.');
  }
  return text;
}

/** Checks data against a schema or refuses with 400. */
function validate<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw new ServiceError(400, 'Invalid request.');
  return result.data;
}

/** Parses JSON or refuses with 400. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ServiceError(400, 'Invalid JSON.');
  }
}

/** A POST endpoint with a validated JSON body. */
export function post<T>(schema: z.ZodType<T>, handle: (input: T) => Promise<unknown>): Route {
  return {
    method: 'POST',
    handle: async (request) => handle(validate(schema, parseJson(await readText(request)))),
  };
}

/** A GET endpoint with a validated query string. */
export function get<T>(schema: z.ZodType<T>, handle: (input: T) => Promise<unknown>): Route {
  return {
    method: 'GET',
    handle: (request) => {
      const query = new URL(request.url).searchParams;
      return handle(validate(schema, Object.fromEntries(query)));
    },
  };
}

/** Maps any failure to a response that leaks nothing. */
function toErrorResponse(error: unknown): Response {
  if (error instanceof ServiceError) return json(error.status, { error: error.message });
  console.error(error);
  return json(500, { error: 'Something went wrong.' });
}

/** Serves `/api/<name>` from a table of routes. */
export function createRouter(
  routes: Readonly<Record<string, Route>>,
  limiter = new SlidingWindowRateLimiter(),
): WebHandler {
  const table = new Map(Object.entries(routes));
  return async (request) => {
    const verdict = limiter.check(extractClientIp(request.headers));
    if (!verdict.allowed) {
      const retryAfter = String(Math.ceil(verdict.resetMs / 1000));
      return json(429, { error: 'Too many requests.' }, { 'Retry-After': retryAfter });
    }
    const route = table.get(new URL(request.url).pathname.replace('/api/', ''));
    if (!route) return json(404, { error: 'Not found.' });
    if (request.method !== route.method) {
      return json(405, { error: 'Method not allowed.' }, { Allow: route.method });
    }
    try {
      return json(200, await route.handle(request));
    } catch (error) {
      return toErrorResponse(error);
    }
  };
}
