/**
 * @module lib/ratelimit
 * Per-IP sliding-window rate limiter (SPEC section 5: 20 requests/min).
 */
import { API } from '../config';

/** Configuration options for {@link SlidingWindowRateLimiter}. */
export interface RateLimiterOptions {
  readonly maxRequests?: number;
  readonly windowMs?: number;
  readonly maxTrackedIps?: number;
  readonly now?: () => number;
}

/** Result of evaluating a request against the sliding window. */
export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly resetMs: number;
}

type HeaderMap = Readonly<Record<string, string | string[] | undefined>>;

/** First comma-separated, trimmed value of a header, or '' when absent. */
function firstHeaderValue(headers: HeaderMap, name: string): string {
  const raw = headers[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value?.split(',')[0]?.trim() ?? '';
}

/** Extracts the best-effort client IP address from request headers or socket info. */
export function extractClientIp(headers: HeaderMap, remoteAddress?: string): string {
  const candidates = [
    firstHeaderValue(headers, 'x-forwarded-for'),
    firstHeaderValue(headers, 'x-real-ip'),
    remoteAddress?.trim() ?? '',
  ];
  return candidates.find((ip) => ip.length > 0) ?? 'unknown';
}

/** In-memory per-IP sliding-window rate limiter with bounded IP tracking. */
export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxTrackedIps: number;
  private readonly now: () => number;
  private readonly buckets = new Map<string, number[]>();

  /** Creates a new per-IP sliding-window rate limiter. */
  constructor(options: RateLimiterOptions = {}) {
    this.maxRequests = Math.max(1, options.maxRequests ?? API.rateLimitMaxRequests);
    this.windowMs = Math.max(1, options.windowMs ?? API.rateLimitWindowMs);
    this.maxTrackedIps = Math.max(1, options.maxTrackedIps ?? API.rateLimitMaxIps);
    this.now = options.now ?? (() => Date.now());
  }

  /** Checks and records one request for `ip`, returning remaining quota. */
  check(ip: string): RateLimitResult {
    const now = this.now();
    const cutoff = now - this.windowMs;
    const active = (this.buckets.get(ip) ?? []).filter((ts) => ts > cutoff);
    if (active.length >= this.maxRequests) {
      this.buckets.set(ip, active);
      const oldest = active[0] ?? now;
      return { allowed: false, remaining: 0, resetMs: Math.max(0, oldest + this.windowMs - now) };
    }
    this.pruneBuckets(ip, cutoff);
    active.push(now);
    this.buckets.set(ip, active);
    return {
      allowed: true,
      remaining: this.maxRequests - active.length,
      resetMs: this.windowMs,
    };
  }

  /** Clears all rate-limit history. */
  clear(): void {
    this.buckets.clear();
  }

  /** Bounds tracked IP map size so untrusted traffic cannot exhaust memory. */
  private pruneBuckets(incomingIp: string, cutoff: number): void {
    if (this.buckets.has(incomingIp) || this.buckets.size < this.maxTrackedIps) return;
    for (const [key, timestamps] of this.buckets) {
      if (timestamps.every((ts) => ts <= cutoff)) this.buckets.delete(key);
    }
    while (this.buckets.size >= this.maxTrackedIps) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }
}
