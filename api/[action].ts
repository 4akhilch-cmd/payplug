/**
 * @module api/[action]
 * Every PayPlug endpoint, as one function. The rules live in `src/service`.
 */
import { z } from 'zod';
import { createRouter, get, post, readText, type WebHandler } from '../src/lib/http';
import { parseCapturedEvent } from '../src/lib/razorpay-gateway';
import {
  challengeSchema,
  orderSchema,
  proofSchema,
  reportSchema,
  sessionQuerySchema,
  simulateSchema,
} from '../src/lib/schemas';
import { createServerDeps, hasPersistentStore, type Env } from '../src/lib/server-deps';
import type { FetchLike } from '../src/lib/fetch-like';
import { createBackend } from '../src/service/backend';
import { handleWebhook } from '../src/service/payments';

/** Builds the API for the given environment. */
export function createApi(env: Env, fetchFn: FetchLike): WebHandler {
  const deps = createServerDeps(env, fetchFn);
  const backend = createBackend(deps);
  return createRouter({
    health: get(z.object({}), () =>
      Promise.resolve({
        ok: true,
        gateway: deps.gateway.name,
        persistent: hasPersistentStore(env),
      }),
    ),
    orders: post(orderSchema, ({ machineId }) => backend.createOrder(machineId)),
    'simulate-payment': post(simulateSchema, ({ orderId }) => backend.simulatePayment(orderId)),
    confirm: post(proofSchema, (proof) => backend.confirmPayment(proof)),
    session: get(sessionQuerySchema, ({ id }) => backend.getSession(id)),
    machine: get(sessionQuerySchema, ({ id }) => backend.getMachineSession(id)),
    ledger: get(z.object({}), () => backend.getLedger()),
    poll: post(challengeSchema, (challenge) => backend.poll(challenge)),
    report: post(reportSchema, (report) => backend.report(report)),
    webhook: {
      method: 'POST',
      handle: async (request) => {
        const signature = request.headers.get('x-razorpay-signature') ?? '';
        await handleWebhook(deps, await readText(request), {
          signature,
          parse: parseCapturedEvent,
        });
        return { ok: true };
      },
    },
  });
}

const handler = createApi(process.env, (input, init) => fetch(input, init));

export { handler as GET, handler as POST };
