/**
 * @module config
 * Every tunable constant lives here, so no other file has magic numbers.
 */

/** HTTP and rate-limit constants. */
export const API = {
  maxBodyBytes: 16 * 1024,
  rateLimitMaxRequests: 240,
  rateLimitWindowMs: 60_000,
  rateLimitMaxIps: 1000,
  upstreamTimeoutMs: 8000,
  /** The page and the software box drop a stalled request after this long, then retry. */
  clientTimeoutMs: 8000,
} as const;

/** App identity shown in the UI. */
export const APP = {
  name: 'PayPlug',
  tagline: 'Pay for the outcome, not the button press',
} as const;

/**
 * What a resident buys. One "wash minute" is one current sample, so a
 * 40-minute wash can be demonstrated in seconds.
 */
export const WASH = {
  minutes: 40,
  pricePaise: 2000,
} as const;

/** How current readings are judged. Tuned per machine model on installation. */
export const METER = {
  /** Below this the motor is not turning. */
  runMinMilliamps: 500,
  /** Above this the motor is jammed or shorted. */
  overloadMilliamps: 6000,
  /** Hard-coded hardware safety ceiling enforced regardless of unlock payload. */
  absoluteMaxMilliamps: 16_000,
  /** Consecutive idle minutes before a washer counts as stopped (estimate until measured on hardware). */
  idleLimitMinutes: 12,
  /** Total idle minutes allowed across a whole washer cycle before stopping (prevents repeated-pause abuse). */
  maxTotalIdleMinutes: 16,
} as const;

/** Deterministic rules for machine health warnings (no AI). */
export const HEALTH = {
  /** Minimum washes with running current before checking drift. */
  minDriftWashes: 4,
  /** Number of recent washes compared against the earlier baseline. */
  recentWindow: 3,
  /** Percentage current drift from baseline that triggers a warning. */
  driftPercent: 25,
  /** Number of recent washes inspected for repeated early stops. */
  cutShortWindow: 5,
  /** Early stops inside the window that trigger a warning. */
  cutShortMin: 3,
} as const;

/** Payment limits. */
export const MONEY = {
  /** Razorpay rejects refunds below INR 1.00. */
  minRefundPaise: 100,
} as const;

/** How long the server waits before it settles without hearing from the device. */
export const TIMEOUT = {
  heartbeatMs: 90_000,
  pickupMs: 120_000,
  /** The browser demo has no network, so it can give up sooner. */
  demoHeartbeatMs: 4000,
  /** Box cuts the relay if no server acknowledgement arrives within this window (always < heartbeatMs). */
  deviceAckLimitMs: 75_000,
  /** Show "Waiting for the box" on the page after this much silence. */
  waitingBoxMs: 20_000,
  /** Minimum wall-clock milliseconds per reported wash minute (0 disables in tests). */
  minSampleMs: 100,
} as const;

/** Storage lifetimes and list sizes. */
export const STORAGE = {
  sessionTtlSeconds: 7 * 24 * 3600,
  lockTtlSeconds: 20,
  lockRetryMs: 60,
  lockAttempts: 40,
  recentSessions: 25,
} as const;

/** Behaviour of the simulated washer in the browser. */
export const TWIN = {
  tickMs: 400,
  batchSize: 4,
  pollEveryTicks: 2,
  noiseMilliamps: 12,
  baseMilliamps: 1900,
  swingMilliamps: 420,
  jamMilliamps: 9200,
  /** Wash minute at which the guided demo pulls the plug. */
  guidedPlugPullMinute: 32,
  /** Amount stolen from a refund when demonstrating ledger tampering. */
  tamperPaise: 100,
  /** Maximum tick delay between report retries while reconnecting. */
  maxBackoffTicks: 4,
} as const;

/** Browser polling interval for session progress during an active wash. */
export const SESSION_POLL_MS = 500;

/** Browser polling interval in connected mode while no wash is active. */
export const IDLE_POLL_MS = 5000;

/** The machine simulated in Wokwi. */
export const WOKWI_MACHINE = 'WASHER-01';

/** Defaults for the standalone device CLI process. */
export const DEVICE_CLI = {
  defaultServer: 'http://localhost:5173',
} as const;

/**
 * Public on purpose: it belongs to the simulated machines, whose source is open.
 * A real device gets its own secret at installation (see `deviceKeyFor`).
 */
export const DEMO_DEVICE_KEY = 'payplug-public-demo-device-key';
