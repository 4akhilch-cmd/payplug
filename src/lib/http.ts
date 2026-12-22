/**
 * @module lib/http
 * Shared HTTP utilities for Vercel serverless functions and local Vite dev
 * middleware (SPEC sections 5 and 7): method guards, 16 KB body cap (413),
 * JSON & strict Zod validation (400), per-IP rate limiting (429), TTL+LRU
 * caching, security headers, and stack-free 500 handling.
 */
import type { z } from 'zod';
import { API } from '../config';
import { hashCacheKey, TtlLruCache } from './cache';
import { extractClientIp, SlidingWindowRateLimiter } from './ratelimit';
import type { ResponseSource } from './schemas';

/** Minimal HTTP request surface compatible with Node IncomingMessage and VercelRequest. */
export interface ApiRequest {
  readonly method?: string;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly socket?: { readonly remoteAddress?: string };
  readonly body?: unknown;
  [Symbol.asyncIterator]?: () => AsyncIterator<Buffer | Uint8Array | string>;
}

/** Minimal HTTP response surface compatible with Node ServerResponse and VercelResponse. */
export interface ApiResponse {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(chunk?: string): unknown;
}

/** Signature of every Vercel / Vite dev API handler. */
export type ApiHandler = (req: ApiRequest, res: ApiResponse) => Promise<void>;

/** Every AI-backed endpoint payload must identify its source. */
export interface SourcedResponse {
  readonly source: ResponseSource;
}

/** Options for {@link createPostHandler}. */
export interface PostHandlerOptions<TReq, TRes extends SourcedResponse> {
  readonly namespace: string;
  readonly schema: z.ZodType<TReq>;
  readonly handler: (input: TReq) => Promise<TRes>;
  readonly cache?: TtlLruCache<TRes>;
  readonly rateLimiter?: SlidingWindowRateLimiter;
  readonly maxBodyBytes?: number;
}

/** Options for {@link createGetHandler}. */
export interface GetHandlerOptions<TRes> {
  readonly handler: () => TRes | Promise<TRes>;
  readonly rateLimiter?: SlidingWindowRateLimiter;
}

/** Error thrown when a request body exceeds `API.maxBodyBytes`. */
export class BodyTooLargeError extends Error {
  /** Creates a 413 body-too-large error. */
  constructor() {
    super('Request body too large');
    this.name = 'BodyTooLargeError';
  }
}

/** Security headers attached to every API response. */
export const API_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
};

/** Writes a JSON response with security headers and no stack traces. */
export function sendJson(
  res: ApiResponse,
  status: number,
  body: unknown,
  extraHeaders?: Readonly<Record<string, string>>,
): void {
  res.statusCode = status;
  for (const [key, value] of Object.entries(API_SECURITY_HEADERS)) {
    res.setHeader(key, value);
  }
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      res.setHeader(key, value);
    }
  }
  res.end(JSON.stringify(body));
}

/** Serialises a body the platform already parsed (string, Buffer or JSON value). */
function preParsedBodyToString(body: unknown): string {
  if (typeof body === 'string') return body;
  if (Buffer.isBuffer(body)) return body.toString('utf8');
  return JSON.stringify(body);
}

/** Reads and byte-caps the request body from either a pre-parsed object or an async stream. */
export async function readRawBody(
  req: ApiRequest,
  maxBytes: number = API.maxBodyBytes,
): Promise<string> {
  if (req.body !== undefined && req.body !== null) {
    const raw = preParsedBodyToString(req.body);
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) throw new BodyTooLargeError();
    return raw;
  }
  return readBodyStream(req, maxBytes);
}

/** Reads an async request stream, failing fast once it exceeds `maxBytes`. */
async function readBodyStream(req: ApiRequest, maxBytes: number): Promise<string> {
  if (!req[Symbol.asyncIterator]) return '';
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req as AsyncIterable<Buffer | Uint8Array | string>) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) throw new BodyTooLargeError();
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Checks per-IP rate limit and responds 429 if exceeded; returns true when allowed. */
function enforceRateLimit(
  req: ApiRequest,
  res: ApiResponse,
  limiter: SlidingWindowRateLimiter,
): boolean {
  const ip = extractClientIp(req.headers, req.socket?.remoteAddress);
  const verdict = limiter.check(ip);
  if (verdict.allowed) return true;
  const retryAfter = String(Math.max(1, Math.ceil(verdict.resetMs / 1000)));
  sendJson(
    res,
    429,
    { error: 'Too many requests. Please wait a minute and try again.' },
    {
      'Retry-After': retryAfter,
    },
  );
  return false;
}

/** Parses and validates a POST JSON body, writing 413/400 on failure. */
async function parseValidatedBody<TReq>(
  req: ApiRequest,
  res: ApiResponse,
  schema: z.ZodType<TReq>,
  maxBodyBytes: number,
): Promise<TReq | null> {
  let raw: string;
  try {
    raw = await readRawBody(req, maxBodyBytes);
  } catch (error: unknown) {
    if (error instanceof BodyTooLargeError) {
      sendJson(res, 413, { error: 'Request body exceeds 16 KB limit.' });
      return null;
    }
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON body.' });
    return null;
  }
  const checked = schema.safeParse(parsed);
  if (!checked.success) {
    sendJson(res, 400, { error: 'Invalid request payload.' });
    return null;
  }
  return checked.data;
}

/** Wraps a typed POST endpoint with method guard, rate limit, validation, caching and safe 500. */
export function createPostHandler<TReq, TRes extends SourcedResponse>(
  options: PostHandlerOptions<TReq, TRes>,
): ApiHandler {
  const limiter = options.rateLimiter ?? new SlidingWindowRateLimiter();
  const cache = options.cache ?? new TtlLruCache<TRes>();
  const maxBodyBytes = options.maxBodyBytes ?? API.maxBodyBytes;

  return async (req: ApiRequest, res: ApiResponse): Promise<void> => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'POST' });
      return;
    }
    if (!enforceRateLimit(req, res, limiter)) return;
    try {
      const validated = await parseValidatedBody(req, res, options.schema, maxBodyBytes);
      if (validated === null) return;
      const cacheKey = hashCacheKey(options.namespace, validated);
      const cached = cache.get(cacheKey);
      if (cached !== undefined) {
        sendJson(res, 200, cached);
        return;
      }
      const result = await options.handler(validated);
      if (result.source === 'ai') cache.set(cacheKey, result);
      sendJson(res, 200, result);
    } catch {
      sendJson(res, 500, { error: 'Internal server error.' });
    }
  };
}

/** Wraps a GET endpoint with method guard, rate limit and safe 500 handling. */
export function createGetHandler<TRes>(options: GetHandlerOptions<TRes>): ApiHandler {
  const limiter = options.rateLimiter ?? new SlidingWindowRateLimiter();
  return async (req: ApiRequest, res: ApiResponse): Promise<void> => {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET' });
      return;
    }
    if (!enforceRateLimit(req, res, limiter)) return;
    try {
      const payload = await options.handler();
      sendJson(res, 200, payload);
    } catch {
      sendJson(res, 500, { error: 'Internal server error.' });
    }
  };
}
