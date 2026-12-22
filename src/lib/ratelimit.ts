/**
 * @module lib/ratelimit
 * Per-IP sliding-window rate limiter.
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

/** Best-effort client IP. Vercel sets these headers itself. */
export function extractClientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded ?? headers.get('x-real-ip') ?? 'unknown';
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
