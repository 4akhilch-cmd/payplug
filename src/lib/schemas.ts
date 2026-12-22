/**
 * @module lib/schemas
 * Strict shapes for everything that reaches the API from outside.
 */
import { z } from 'zod';
import { WASH } from '../config';

const MAX_MILLIAMPS = 100_000;

const id = z.string().regex(/^[A-Za-z0-9_-]{4,64}$/);
const signature = z.string().regex(/^[0-9a-f]{64}$/);

/** Body of `POST /api/orders`. */
export const orderSchema = z.strictObject({ machineId: id });

/** Body of `POST /api/simulate-payment`. */
export const simulateSchema = z.strictObject({ orderId: id });

/** Body of `POST /api/confirm`. */
export const proofSchema = z.strictObject({ orderId: id, paymentId: id, signature });

/** Body of `POST /api/poll`. */
export const challengeSchema = z.strictObject({ machineId: id, nonce: id });

/** Body of `POST /api/report`. */
export const reportSchema = z.strictObject({
  machineId: id,
  sessionId: id,
  seq: z.int().positive(),
  samples: z.array(z.int().min(0).max(MAX_MILLIAMPS)).min(1).max(WASH.minutes),
  signature,
});

/** Query of `GET /api/session`. */
export const sessionQuerySchema = z.object({ id });
