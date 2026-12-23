/**
 * @module lib/api-client
 * {@link Backend} over HTTP. The only place the screens touch the network.
 */
import { API } from '../config';
import type { Backend } from '../service/backend';
import type { FetchLike } from './fetch-like';

/** Reaches the PayPlug server through `/api`. */
export function createApiBackend(fetchFn: FetchLike, baseUrl = ''): Backend {
  const prefix = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const response = await fetchFn(`${prefix}/api/${path}`, {
      ...init,
      signal: AbortSignal.timeout(API.clientTimeoutMs),
    });
    if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
    return (await response.json()) as T;
  };
  const send = <T>(path: string, body: unknown): Promise<T> =>
    request<T>(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  return {
    createOrder: (machineId) => send('orders', { machineId }),
    simulatePayment: (orderId) => send('simulate-payment', { orderId }),
    confirmPayment: (proof) => send('confirm', proof),
    getSession: (id) => request(`session?id=${encodeURIComponent(id)}`),
    getMachineSession: (id) => request(`machine?id=${encodeURIComponent(id)}`),
    getLedger: () => request('ledger'),
    getHealth: () => request('health'),
    poll: (challenge) => send('poll', challenge),
    report: (report) => send('report', report),
  };
}
