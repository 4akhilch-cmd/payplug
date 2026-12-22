/**
 * @module lib/server-deps
 * Picks real or simulated services from the server's environment variables.
 */
import { DEMO_DEVICE_KEY, TIMEOUT } from '../config';
import type { PaymentGateway, ServiceDeps, Store } from '../service/ports';
import type { FetchLike } from './fetch-like';
import { MemoryStore } from './memory-store';
import { createRazorpayGateway } from './razorpay-gateway';
import { createSandboxGateway } from './sandbox-gateway';
import { createUpstashStore } from './upstash-store';

/** Environment variables by name. */
export type Env = Readonly<Record<string, string | undefined>>;

/** Short random id that is safe in URLs and signed text. */
export function newId(): string {
  return crypto.randomUUID().replaceAll('-', '').slice(0, 16);
}

/** Reads Redis REST credentials from either Upstash or Vercel KV env names. */
function redisCredentials(env: Env): { readonly url: string; readonly token: string } | null {
  const url = env['UPSTASH_REDIS_REST_URL'] ?? env['KV_REST_API_URL'];
  const token = env['UPSTASH_REDIS_REST_TOKEN'] ?? env['KV_REST_API_TOKEN'];
  return url && token ? { url, token } : null;
}

/** True when washes survive a server restart. */
export function hasPersistentStore(env: Env): boolean {
  return redisCredentials(env) !== null;
}

/** Upstash/KV when configured, otherwise memory. */
function pickStore(env: Env, fetchFn: FetchLike): Store {
  const creds = redisCredentials(env);
  return creds ? createUpstashStore({ ...creds, fetchFn }) : new MemoryStore();
}

/** Razorpay when configured, otherwise the sandbox. Live keys are refused. */
function pickGateway(env: Env, fetchFn: FetchLike): PaymentGateway {
  const keyId = env['RAZORPAY_KEY_ID'];
  const keySecret = env['RAZORPAY_KEY_SECRET'];
  if (!keyId || !keySecret) return createSandboxGateway(newId);
  if (!keyId.startsWith('rzp_test_')) throw new Error('Only Razorpay test keys are allowed.');
  return createRazorpayGateway({
    keyId,
    keySecret,
    webhookSecret: env['RAZORPAY_WEBHOOK_SECRET'] ?? null,
    fetchFn,
  });
}

function parseMinSampleMs(raw: string | undefined): number {
  if (raw === undefined) return TIMEOUT.minSampleMs;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : TIMEOUT.minSampleMs;
}

/** Builds the server's dependencies. */
export function createServerDeps(env: Env, fetchFn: FetchLike): ServiceDeps {
  return {
    store: pickStore(env, fetchFn),
    gateway: pickGateway(env, fetchFn),
    now: Date.now,
    newId,
    deviceKey: env['DEVICE_KEY'] ?? DEMO_DEVICE_KEY,
    silence: { ...TIMEOUT, minSampleMs: parseMinSampleMs(env['MIN_SAMPLE_MS']) },
  };
}
