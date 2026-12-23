import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { createApi } from '../../api/[action]';
import { DEMO_DEVICE_KEY, DEVICE_CLI, TWIN, WOKWI_MACHINE } from '../../src/config';
import { createDeviceRunner, handleDeviceKey, parseDeviceArgs } from '../../src/device/runner';
import { createApiBackend } from '../../src/lib/api-client';
import type { FetchLike } from '../../src/lib/fetch-like';
import type { WebHandler } from '../../src/lib/http';

const noFetch: FetchLike = () => Promise.reject(new Error('no network'));
const httpFetch: FetchLike = (input, init) => fetch(input, init);

async function toRequest(req: IncomingMessage, origin: string): Promise<Request> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of req) chunks.push(chunk as Uint8Array);
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  const method = req.method ?? 'GET';
  return new Request(new URL(req.url ?? '/', origin), {
    method,
    headers,
    ...(method === 'GET' ? {} : { body: Buffer.concat(chunks) }),
  });
}

async function startHttpApi(api: WebHandler): Promise<{ url: string; close: () => Promise<void> }> {
  let origin = 'http://127.0.0.1';
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const response = await api(await toRequest(req, origin));
      res.statusCode = response.status;
      response.headers.forEach((value, name) => res.setHeader(name, value));
      res.end(await response.text());
    })();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  origin = `http://127.0.0.1:${String(port)}`;
  return {
    url: origin,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      }),
  };
}

describe('parseDeviceArgs', () => {
  it('uses defaults when no flags are given', () => {
    expect(parseDeviceArgs([])).toEqual({
      server: DEVICE_CLI.defaultServer,
      machine: WOKWI_MACHINE,
      deviceKey: DEMO_DEVICE_KEY,
      tickMs: TWIN.tickMs,
      pullAt: null,
    });
  });

  it('parses all flags and falls back cleanly on invalid numbers', () => {
    expect(
      parseDeviceArgs(
        [
          '--server',
          'http://127.0.0.1:4173',
          '--machine',
          'W-09',
          '--key',
          'k',
          '--tick-ms',
          '50',
          '--pull-at',
          '32',
        ],
        'env-key',
      ),
    ).toEqual({
      server: 'http://127.0.0.1:4173',
      machine: 'W-09',
      deviceKey: 'k',
      tickMs: 50,
      pullAt: 32,
    });
    expect(parseDeviceArgs(['--tick-ms', '0', '--pull-at', 'nope'], 'env-key')).toMatchObject({
      deviceKey: 'env-key',
      tickMs: TWIN.tickMs,
      pullAt: null,
    });
  });
});

describe('handleDeviceKey', () => {
  it('routes unplug, jam, power toggle, repair and quit keys', () => {
    const lines: string[] = [];
    const runner = createDeviceRunner({
      args: parseDeviceArgs([]),
      fetchFn: noFetch,
      write: (line) => lines.push(line),
    });
    const onQuit = vi.fn();
    handleDeviceKey('p', runner.twin, onQuit);
    expect(runner.twin.state.isPluggedIn).toBe(false);
    handleDeviceKey('j', runner.twin, onQuit);
    expect(runner.twin.state.isJammed).toBe(true);
    handleDeviceKey('c', runner.twin, onQuit);
    expect(runner.twin.state.hasPower).toBe(false);
    handleDeviceKey('c', runner.twin, onQuit);
    expect(runner.twin.state.hasPower).toBe(true);
    handleDeviceKey('r', runner.twin, onQuit);
    expect(runner.twin.state).toMatchObject({ isPluggedIn: true, isJammed: false, hasPower: true });
    handleDeviceKey('x', runner.twin, onQuit);
    expect(onQuit).not.toHaveBeenCalled();
    handleDeviceKey('q', runner.twin, onQuit);
    handleDeviceKey('\u0003', runner.twin, onQuit);
    expect(onQuit).toHaveBeenCalledTimes(2);
  });
});

describe('createDeviceRunner', () => {
  it('logs errors, ignores overlapping steps, and starts/stops its timer', async () => {
    vi.useFakeTimers();
    const lines: string[] = [];
    let call = 0;
    const runner = createDeviceRunner({
      args: parseDeviceArgs(['--tick-ms', '100']),
      fetchFn: () => {
        call += 1;
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        return call === 1 ? Promise.reject(new Error('down')) : Promise.reject('offline');
      },
      write: (line) => lines.push(line),
    });
    const stop = runner.start();
    await vi.advanceTimersByTimeAsync(100);
    stop();
    vi.useRealTimers();
    await Promise.all([runner.step(), runner.step()]);
    await runner.step();
    await runner.step();
    expect(lines.some((line) => line.includes('polling'))).toBe(true);
    expect(lines.some((line) => line.includes('error: down'))).toBe(true);
    expect(lines.some((line) => line.includes('error: offline'))).toBe(true);
  });

  it('runs against a real HTTP server, pulls the plug at minute 32, and refunds 400 paise', async () => {
    const server = await startHttpApi(createApi({ MIN_SAMPLE_MS: '0' }, noFetch));
    try {
      const lines: string[] = [];
      const client = createApiBackend(httpFetch, server.url);
      const runner = createDeviceRunner({
        args: parseDeviceArgs([
          '--server',
          `${server.url}/`,
          '--machine',
          'WASHER-01',
          '--pull-at',
          '32',
        ]),
        fetchFn: httpFetch,
        write: (line) => lines.push(line),
        random: () => 0.5,
      });

      const order = await client.createOrder('WASHER-01');
      const paid = await client.confirmPayment(await client.simulatePayment(order.orderId));

      for (let tick = 0; tick < 50; tick += 1) {
        await runner.step();
      }

      const settled = await client.getSession(paid.id);
      expect(settled).toMatchObject({
        status: 'settled',
        endReason: 'machine-stopped',
        deliveredMinutes: 32,
        settlement: { keptPaise: 1600, refundPaise: 400 },
      });

      const ledger = await client.getLedger();
      expect(ledger.brokenAt).toBeNull();
      expect(ledger.entries).toHaveLength(1);
      expect(ledger.entries[0]?.record.refundPaise).toBe(400);
      expect(lines.some((line) => line.includes('min 32 |'))).toBe(true);
      expect(lines.some((line) => line.includes('Machine unplugged'))).toBe(true);
    } finally {
      await server.close();
    }
  });

  it('runs DRYER-01 and CHARGER-01 end to end with their own prices, limits, and refunds', async () => {
    const server = await startHttpApi(createApi({ MIN_SAMPLE_MS: '0' }, noFetch));
    try {
      const client = createApiBackend(httpFetch, server.url);
      const cases = [
        { machine: 'DRYER-01', pullAt: 15, expectedRefund: 1500, ticks: 25 },
        { machine: 'CHARGER-01', pullAt: 30, expectedRefund: 750, ticks: 48 },
      ] as const;
      for (const c of cases) {
        const runner = createDeviceRunner({
          args: parseDeviceArgs([
            '--server',
            server.url,
            '--machine',
            c.machine,
            '--pull-at',
            String(c.pullAt),
          ]),
          fetchFn: httpFetch,
          write: () => undefined,
          random: () => 0.5,
        });
        const order = await client.createOrder(c.machine);
        const paid = await client.confirmPayment(await client.simulatePayment(order.orderId));
        for (let t = 0; t < c.ticks; t += 1) await runner.step();
        const settled = await client.getSession(paid.id);
        expect(settled).toMatchObject({
          status: 'settled',
          endReason: 'machine-stopped',
          deliveredMinutes: c.pullAt,
          settlement: { refundPaise: c.expectedRefund },
        });
      }
    } finally {
      await server.close();
    }
  });
});

describe('stalled requests', () => {
  it('gives up on a report that never answers, resends it, and still settles the right refund', async () => {
    const server = await startHttpApi(createApi({ MIN_SAMPLE_MS: '0' }, noFetch));
    const giveUp = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      const controller = new AbortController();
      setTimeout(() => {
        controller.abort(new DOMException('timed out', 'TimeoutError'));
      }, 200);
      return controller.signal;
    });
    try {
      let reports = 0;
      const stallOnce: FetchLike = (input, init) => {
        if (String(input).endsWith('/api/report')) reports += 1;
        if (reports !== 3) return httpFetch(input, init);
        reports += 1;
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason as Error);
          });
        });
      };
      const client = createApiBackend(httpFetch, server.url);
      const runner = createDeviceRunner({
        args: parseDeviceArgs(['--server', server.url, '--machine', 'DRYER-01', '--pull-at', '15']),
        fetchFn: stallOnce,
        write: () => undefined,
        random: () => 0.5,
      });
      const order = await client.createOrder('DRYER-01');
      const paid = await client.confirmPayment(await client.simulatePayment(order.orderId));
      for (let tick = 0; tick < 25; tick += 1) await runner.step();
      expect(reports).toBeGreaterThan(4);
      expect(await client.getSession(paid.id)).toMatchObject({
        status: 'settled',
        endReason: 'machine-stopped',
        deliveredMinutes: 15,
        settlement: { refundPaise: 1500 },
      });
    } finally {
      giveUp.mockRestore();
      await server.close();
    }
  });
});
