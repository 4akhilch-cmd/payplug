/**
 * @module api/[action]
 * Every PayPlug endpoint, as one function. The rules live in `src/service`.
 */
import { z } from 'zod';
import { constantTimeEqual } from '../src/core/crypto';
import { createRouter, get, post, readText, type WebHandler } from '../src/lib/http';
import { parseCapturedEvent } from '../src/lib/razorpay-gateway';
import {
  challengeSchema,
  orderSchema,
  proofSchema,
  receiptQuerySchema,
  reportSchema,
  sessionQuerySchema,
  simulateSchema,
} from '../src/lib/schemas';
import { createServerDeps, hasPersistentStore, type Env } from '../src/lib/server-deps';
import type { FetchLike } from '../src/lib/fetch-like';
import { createBackend } from '../src/service/backend';
import { getMachineHealth } from '../src/service/health';
import { verifyLedgerReceipt } from '../src/service/ledger';
import { handleWebhook } from '../src/service/payments';
import { ServiceError } from '../src/service/ports';

function readOwnerToken(request: Request): string {
  const auth = request.headers.get('authorization');
  if (auth?.startsWith('Bearer ')) return auth.slice('Bearer '.length);
  return request.headers.get('x-owner-token') ?? '';
}

function handleHealthReport(env: Env, deps: ReturnType<typeof createServerDeps>, request: Request) {
  const expected = env['OWNER_TOKEN'];
  const supplied = readOwnerToken(request);
  if (!expected || !constantTimeEqual(expected, supplied)) {
    throw new ServiceError(401, 'Owner token required.');
  }
  const query = sessionQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
  return getMachineHealth(deps.store, query.id);
}

async function handleReceipt(deps: ReturnType<typeof createServerDeps>, id: string, hash?: string) {
  const raw = await deps.store.get(`session:${id}`);
  const session =
    raw === null
      ? null
      : (JSON.parse(raw) as { ledgerIndex?: number | null; ledgerHash?: string | null });
  if (session === null && hash === undefined) throw new ServiceError(404, 'Wash not found.');
  return verifyLedgerReceipt(deps.store, {
    sessionId: id,
    index: session?.ledgerIndex ?? null,
    hash: hash ?? session?.ledgerHash ?? null,
  });
}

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
    receipt: get(receiptQuerySchema, ({ id, hash }) => handleReceipt(deps, id, hash)),
    'health-report': { method: 'GET', handle: (request) => handleHealthReport(env, deps, request) },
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
