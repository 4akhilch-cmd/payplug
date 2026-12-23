// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encode } from 'uqr';
import { App } from '../../src/App';
import { buildQrPath, QrCode } from '../../src/components/QrCode';
import { createBrowserDemo, createConnectedDemo } from '../../src/device/create-demo';
import { collectPayment } from '../../src/lib/checkout';
import type { Backend } from '../../src/service/backend';
import { createWorld, JAM } from './helpers';

/** Lets `ms` pass, including Web Crypto work that fake timers can't see. */
async function pass(ms: number): Promise<void> {
  for (let elapsed = 0; elapsed < ms; elapsed += 100) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    });
  }
}

/** Ticks until the text shows up. */
async function passUntil(text: string | RegExp): Promise<void> {
  for (let i = 0; i < 100 && screen.queryAllByText(text).length === 0; i += 1) await pass(400);
  expect(screen.getAllByText(text).length).toBeGreaterThan(0);
}

const click = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole('button', { name }));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('App with the in-page washer', () => {
  it('guided demo ends in a ₹4.00 refund, and the ledger shows tampering', async () => {
    render(<App setup={createBrowserDemo()} />);
    expect(screen.getByText('No washes settled yet.')).toBeTruthy();
    click('Watch a wash get cut short');
    await passUntil('Washing');
    expect(screen.getByRole('button', { name: 'Machine in use' })).toHaveProperty('disabled', true);
    await passUntil('Every entry checks out.');
    const phone = screen.getByLabelText("Resident's phone");
    expect(within(phone).getByText('₹4.00')).toBeTruthy();
    expect(within(phone).getByText('32 of 40 min')).toBeTruthy();
    click('Secretly edit the first refund');
    await passUntil(/Tampering found at entry 1/);
  }, 15_000);

  it('hides the tamper button when no entry has a refund', async () => {
    render(<App setup={createBrowserDemo()} />);
    click(/^Pay ₹20/);
    await passUntil('Every entry checks out.');
    expect(screen.queryByRole('button', { name: 'Secretly edit the first refund' })).toBeNull();
  });

  it('lets a visitor break the wash in every way', async () => {
    render(<App setup={createBrowserDemo()} />);
    click('Hack a free wash');
    await passUntil(/Forged unlock rejected/);
    click(/^Pay ₹20/);
    await passUntil('Motor running');
    click('Pay twice');
    await passUntil(/Someone else paid/);
    click('Cut the power');
    await passUntil('Power cut');
    expect(screen.getByText('0.00 A')).toBeTruthy();
    click('Restore power');
    await passUntil('Motor running');
    click('Jam the motor');
    await passUntil('Motor jammed');
    await passUntil(/^Settled/);
    click(/^Pay ₹20/);
    await passUntil('Motor running');
    await pass(400);
    click('Pull the plug');
    await passUntil('Machine stopped early');
  });
});

describe('App with a separate ESP32', () => {
  it('shows the wash from the server and no simulated washer', async () => {
    const world = createWorld();
    const answers: Record<string, () => Promise<unknown>> = {
      orders: () => world.backend.createOrder('WASHER-01'),
      ledger: () => world.backend.getLedger(),
      health: () => world.backend.getHealth(),
    };
    const fetchFn = async (path: string, init?: RequestInit): Promise<Response> => {
      const name = path.replace('/api/', '').split('?')[0] ?? '';
      const body = init ? (JSON.parse(init.body as string) as never) : null;
      if (name === 'simulate-payment') {
        return Response.json(
          await world.backend.simulatePayment((body as unknown as { orderId: string }).orderId),
        );
      }
      if (name === 'confirm') return Response.json(await world.backend.confirmPayment(body!));
      if (name === 'session') {
        return Response.json(await world.backend.getSession(path.split('=')[1] ?? ''));
      }
      if (name === 'machine') {
        return Response.json(await world.backend.getMachineSession(path.split('=')[1] ?? ''));
      }
      return Response.json(await answers[name]?.());
    };
    const setup = createConnectedDemo('WASHER-01', fetchFn);
    render(<App setup={setup} />);
    await pass(500);
    expect(screen.queryByRole('group', { name: 'Break the wash' })).toBeNull();
    expect(screen.getByText(/ESP32 running our firmware/)).toBeTruthy();
    expect(screen.getByText(/Temporary storage is active/)).toBeTruthy();
    expect(screen.getByRole('img', { name: /QR code to open WASHER-01/ })).toBeTruthy();
    click(/^Pay ₹20/);
    await passUntil(/Unlocking/);
    await world.report(setup.demo.getSnapshot().session!, 1, [2000, 0, JAM]);
    await passUntil('Motor jammed');
  });

  it('discovers an active wash started by another screen', async () => {
    const world = createWorld();
    const order = await world.backend.createOrder('WASHER-01');
    const paid = await world.backend.confirmPayment(
      await world.backend.simulatePayment(order.orderId),
    );
    const fetchFn = async (path: string): Promise<Response> => {
      if (path.startsWith('/api/machine')) {
        return Response.json(await world.backend.getMachineSession('WASHER-01'));
      }
      if (path.startsWith('/api/session')) {
        return Response.json(await world.backend.getSession(paid.id));
      }
      return Response.json(await world.backend.getLedger());
    };
    render(<App setup={createConnectedDemo('WASHER-01', fetchFn)} />);
    await passUntil(/Unlocking/);
  });

  it('renders an SVG QR whose dark modules match the generator matrix', () => {
    const url = 'http://localhost:5173/?machine=WASHER-01';
    const expected = encode(url, { ecc: 'M', border: 2 });
    const { container } = render(<QrCode machineId="WASHER-01" url={url} />);
    const svg = screen.getByRole('img', { name: 'QR code to open WASHER-01 on your phone' });
    expect(svg.getAttribute('viewBox')).toBe(
      `0 0 ${String(expected.size)} ${String(expected.size)}`,
    );
    const pathEl = container.querySelector('path.qr-fg');
    expect(pathEl?.getAttribute('d')).toBe(buildQrPath(expected.data));
    const link = screen.getByRole('link', { name: url });
    expect(link.getAttribute('href')).toBe(url);
  });

  it('shows reconnecting instead of a raw HTTP code when session lookup temporarily fails', async () => {
    const world = createWorld();
    const order = await world.backend.createOrder('WASHER-01');
    const paid = await world.backend.confirmPayment(
      await world.backend.simulatePayment(order.orderId),
    );
    let failSession = true;
    const fetchFn = async (path: string): Promise<Response> => {
      if (path.startsWith('/api/health')) {
        return Response.json({ ok: true, gateway: 'sandbox', persistent: true });
      }
      if (path.startsWith('/api/machine')) {
        return Response.json(await world.backend.getMachineSession('WASHER-01'));
      }
      if (path.startsWith('/api/session')) {
        if (failSession) return new Response('not found', { status: 404 });
        return Response.json(await world.backend.getSession(paid.id));
      }
      return Response.json(await world.backend.getLedger());
    };
    render(<App setup={createConnectedDemo('WASHER-01', fetchFn)} />);
    await passUntil(/Unlocking/);
    await passUntil('Reconnecting to server…');
    expect(screen.queryByRole('alert')).toBeNull();
    failSession = false;
    await pass(600);
    expect(screen.queryByText('Reconnecting to server…')).toBeNull();
  });

  it('pauses connected polling while the tab is hidden and resumes on visibilitychange', async () => {
    let machineCalls = 0;
    const fetchFn = (path: string): Promise<Response> => {
      if (path.startsWith('/api/machine')) {
        machineCalls += 1;
        return Promise.resolve(Response.json(null));
      }
      if (path.startsWith('/api/health')) {
        return Promise.resolve(Response.json({ ok: true, gateway: 'sandbox', persistent: true }));
      }
      return Promise.resolve(Response.json({ entries: [], brokenAt: null }));
    };
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    render(<App setup={createConnectedDemo('WASHER-01', fetchFn)} />);
    await pass(6000);
    expect(machineCalls).toBe(0);
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    });
    expect(machineCalls).toBe(1);
  });

  it('shows an error when the server is down', async () => {
    const fetchFn = (): Promise<Response> => Promise.reject(new Error('Server is offline'));
    render(<App setup={createConnectedDemo('WASHER-01', fetchFn)} />);
    click(/^Pay ₹20/);
    await passUntil('Server is offline');
    expect(screen.getByRole('alert').textContent).toBe('Server is offline');
  });
});

describe('Razorpay checkout', () => {
  const order = {
    sessionId: 's',
    orderId: 'order_1',
    amountPaise: 2000,
    gateway: 'razorpay',
    keyId: 'rzp_test_a',
  } as const;
  const scope = window as unknown as Record<string, unknown>;
  const pay = (): Promise<unknown> => collectPayment({} as Backend, order);

  afterEach(() => {
    delete scope['Razorpay'];
    document.head.replaceChildren();
  });

  /** Installs a fake Razorpay that calls back as soon as it opens. */
  const install = (finish: 'pays' | 'cancels'): void => {
    scope['Razorpay'] = class {
      private readonly options: {
        handler: (result: object) => void;
        modal: { ondismiss: () => void };
      };
      constructor(options: never) {
        this.options = options;
      }
      open(): void {
        if (finish === 'cancels') this.options.modal.ondismiss();
        else {
          this.options.handler({ razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' });
        }
      }
    };
  };

  it('loads the script once and returns the signed result', async () => {
    const result = pay();
    install('pays');
    document.querySelector('script')?.dispatchEvent(new Event('load'));
    const proof = { orderId: 'order_1', paymentId: 'pay_1', signature: 'sig' };
    expect(await result).toEqual(proof);
    expect(await pay()).toEqual(proof);
    expect(document.querySelectorAll('script')).toHaveLength(1);
  });

  it('reports a cancelled payment and a script that fails to load', async () => {
    install('cancels');
    await expect(pay()).rejects.toThrow('cancelled');
    for (const event of ['error', 'load']) {
      delete scope['Razorpay'];
      document.head.replaceChildren();
      const result = pay();
      document.querySelector('script')?.dispatchEvent(new Event(event));
      await expect(result).rejects.toThrow('could not load');
    }
  });
});

describe('Receipt refund status', () => {
  const baseSession = {
    id: 's1',
    machineId: 'WASHER-01',
    orderId: 'o1',
    paymentId: 'p1',
    status: 'settled' as const,
    paidPaise: 2000,
    boughtMinutes: 40,
    deliveredMinutes: 32,
    idleMinutes: 0,
    lastSeq: 1,
    samples: [],
    createdAt: 0,
    lastSeenAt: 0,
    endReason: 'machine-stopped' as const,
    settlement: { keptPaise: 1600, refundPaise: 400 },
    refundId: 'rfnd_1',
  };

  it('shows the 5-7 working day wait only for real Razorpay refunds, and flags failed refunds', async () => {
    const { Receipt } = await import('../../src/components/Receipt');
    const { rerender } = render(
      <Receipt
        session={{ ...baseSession, gateway: 'razorpay', refundStatus: 'pending' }}
        settlement={baseSession.settlement}
      />,
    );
    expect(screen.getByText(/Refund started\. Banks usually take 5-7 working days\./)).toBeTruthy();

    rerender(
      <Receipt
        session={{ ...baseSession, gateway: 'sandbox', refundStatus: 'processed' }}
        settlement={baseSession.settlement}
      />,
    );
    expect(screen.getByText(/no money moves/i)).toBeTruthy();
    expect(screen.queryByText(/5-7 working days/)).toBeNull();

    rerender(
      <Receipt
        session={{ ...baseSession, gateway: 'razorpay', refundStatus: 'processed' }}
        settlement={baseSession.settlement}
      />,
    );
    expect(screen.getByText(/Refund processed to your UPI account\./)).toBeTruthy();

    rerender(
      <Receipt
        session={{ ...baseSession, gateway: 'razorpay', refundStatus: 'failed', refundId: null }}
        settlement={baseSession.settlement}
      />,
    );
    expect(screen.getByRole('alert').textContent).toContain('Refund failed');
    expect(screen.queryByText(/back to you/i)).toBeNull();
  });
});

describe('CurrentChart money view', () => {
  it('shows running spend, paused notice, and settled refund labels at 1, 20, 32, and 39 minutes', async () => {
    const { CurrentChart } = await import('../../src/components/CurrentChart');
    const { settle } = await import('../../src/core/settlement');
    const runningSession = {
      id: 's1',
      machineId: 'WASHER-01',
      orderId: 'o1',
      paymentId: 'p1',
      status: 'running' as const,
      paidPaise: 2000,
      boughtMinutes: 40,
      deliveredMinutes: 16,
      idleMinutes: 0,
      lastSeq: 4,
      samples: Array.from({ length: 16 }, () => 1900),
      createdAt: 0,
      lastSeenAt: 0,
      endReason: null,
      settlement: null,
      refundId: null,
    };
    const { rerender, container } = render(
      <CurrentChart
        samples={runningSession.samples}
        milliamps={1900}
        machineId="WASHER-01"
        session={runningSession}
      />,
    );
    expect(screen.getByText(/₹8\.00 used/)).toBeTruthy();

    rerender(
      <CurrentChart
        samples={[...runningSession.samples, 0, 0]}
        milliamps={0}
        machineId="WASHER-01"
        session={{ ...runningSession, idleMinutes: 2 }}
      />,
    );
    expect(screen.getByText(/Paused\. Not charged unless it restarts\./)).toBeTruthy();

    for (const delivered of [1, 20, 32, 39]) {
      const split = settle({ paidPaise: 2000, boughtMinutes: 40, deliveredMinutes: delivered });
      rerender(
        <CurrentChart
          samples={Array.from({ length: delivered }, () => 1900)}
          milliamps={0}
          machineId="WASHER-01"
          session={{
            ...runningSession,
            status: 'settled',
            deliveredMinutes: delivered,
            endReason: 'machine-stopped',
            settlement: split,
          }}
        />,
      );
      expect(container.querySelector('.refund-block')).toBeTruthy();
      expect(
        screen.getByRole('img', { name: new RegExp(`${String(delivered)} of 40`) }),
      ).toBeTruthy();
    }
  });

  it('renders the hero comparison with settlement-computed amounts', async () => {
    const { HeroCompare } = await import('../../src/components/HeroCompare');
    render(<HeroCompare />);
    expect(screen.getByText('Ordinary UPI switch')).toBeTruthy();
    expect(screen.getByText('₹0.00 back')).toBeTruthy();
    expect(screen.getByText('PayPlug')).toBeTruthy();
    expect(screen.getByText('₹4.00 back')).toBeTruthy();
  });

  it('switches between washer, dryer, and charger in browser mode and shows Break it hint', () => {
    render(<App setup={createBrowserDemo()} />);
    expect(screen.getByRole('heading', { name: 'Break it' })).toBeTruthy();
    expect(screen.getByText('Start a wash first.')).toBeTruthy();
    click('Dryer');
    expect(screen.getByText('DRYER-01')).toBeTruthy();
    expect(screen.getByText('Dryer current')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Pay ₹30\.00 by UPI/ })).toBeTruthy();
    click('Charger');
    expect(screen.getByText('CHARGER-01')).toBeTruthy();
    expect(screen.getByText('Charging current')).toBeTruthy();
    expect(screen.queryByText(/Motor current/i)).toBeNull();
    expect(screen.getByRole('button', { name: /Pay ₹15\.00 by UPI/ })).toBeTruthy();
  });

  it('renders the real-washer evidence section computed from the iAWE trace', async () => {
    const { WasherEvidence } = await import('../../src/components/WasherEvidence');
    const { container } = render(<WasherEvidence />);
    expect(
      screen.getByRole('heading', { name: "Tested on a real washing machine's power data" }),
    ).toBeTruthy();
    expect(screen.getByText(/21 of 24 stretches counted right through/)).toBeTruthy();
    expect(container.querySelectorAll('.ev-cut')).toHaveLength(3);
    expect(screen.getByRole('link', { name: '10.5281/zenodo.24361973' })).toBeTruthy();
  });

  it('shows "Waiting for the box" after 20 seconds of silence during an active wash', async () => {
    const { Phone } = await import('../../src/components/Phone');
    const now = Date.now();
    render(
      <Phone
        machineId="WASHER-01"
        session={{
          id: 's-wait',
          machineId: 'WASHER-01',
          orderId: 'o1',
          paymentId: 'p1',
          status: 'running',
          paidPaise: 2000,
          boughtMinutes: 40,
          deliveredMinutes: 4,
          idleMinutes: 0,
          lastSeq: 1,
          samples: [1900, 1900, 1900, 1900],
          createdAt: now - 30_000,
          lastSeenAt: now - 25_000,
          endReason: null,
          settlement: null,
          refundId: null,
        }}
        isPaying={false}
        error={null}
        onPay={() => undefined}
      />,
    );
    expect(screen.getByRole('status').textContent).toBe('Waiting for the box');
  });
});
