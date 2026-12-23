/**
 * @module App
 * Page composition. State lives in {@link useDemo}; rules live in `src/core`.
 */
import { useState, type ReactElement } from 'react';
import { HeroCompare } from './components/HeroCompare';
import { HowItWorks } from './components/HowItWorks';
import { Ledger } from './components/Ledger';
import { MachinePanel } from './components/MachinePanel';
import { MachineSwitch } from './components/MachineSwitch';
import { Phone } from './components/Phone';
import { WasherEvidence } from './components/WasherEvidence';
import { WOKWI_MACHINE } from './config';
import { createBrowserDemo, type DemoSetup } from './device/create-demo';
import { useDemo } from './hooks/useDemo';

/** Headline, action button, and 32-of-40 unplug comparison. */
function Hero({
  onStart,
  isDisabled,
}: {
  readonly onStart: (() => void) | null;
  readonly isDisabled: boolean;
}): ReactElement {
  return (
    <header className="hero">
      <div className="hero-copy">
        <p className="brand">PayPlug</p>
        <h1>Pay for the wash, not the button press.</h1>
        <p className="hero-lead">
          PayPlug puts UPI on any shared machine. If the machine stops early, it sends back the
          money for the minutes you didn&apos;t get.
        </p>
        {onStart && (
          <button type="button" className="start" disabled={isDisabled} onClick={onStart}>
            Watch a wash get cut short
          </button>
        )}
      </div>
      <HeroCompare />
    </header>
  );
}

/** Links between the in-browser machine and the separate ESP32. */
function ModeSwitch({
  isConnected,
  isPersistent,
}: {
  readonly isConnected: boolean;
  readonly isPersistent: boolean | null;
}): ReactElement {
  return isConnected ? (
    <p className="mode">
      Connected to a separate ESP32 through the server.{' '}
      {isPersistent === false && 'Temporary storage is active; washes may not survive a restart. '}
      <a href="/">Use the in-page washer</a>
    </p>
  ) : (
    <p className="mode">
      Everything runs in this page.{' '}
      <a href={`/?machine=${WOKWI_MACHINE}`}>Use the ESP32 in Wokwi instead</a>
    </p>
  );
}

/** Renders the whole page. */
export function App({ setup }: { readonly setup: DemoSetup }): ReactElement {
  const [activeSetup, setActiveSetup] = useState(setup);
  const { demo, machineId, tamper } = activeSetup;
  const snapshot = useDemo(demo);
  const { session, twin, ledger, isPaying, isReconnecting, isPersistent, error } = snapshot;
  const isIdle = !isPaying && (session === null || session.status === 'settled');
  const start = (): void => {
    void demo.pay(true);
    document.getElementById('demo')?.scrollIntoView({ block: 'start' });
  };
  const selectMachine = tamper
    ? (nextId: string): void => {
        setActiveSetup(createBrowserDemo(Date.now, nextId));
      }
    : undefined;
  return (
    <>
      <Hero onStart={twin ? start : null} isDisabled={!isIdle} />
      <section className="stage" id="demo" aria-label="Live machine">
        <div className="phone-col">
          <MachineSwitch currentMachineId={machineId} onSelect={selectMachine} />
          <Phone
            machineId={machineId}
            session={session}
            isPaying={isPaying}
            isReconnecting={isReconnecting}
            error={error}
            onPay={() => void demo.pay()}
          />
        </div>
        <MachinePanel demo={demo} machineId={machineId} snapshot={snapshot} />
      </section>
      <ModeSwitch isConnected={twin === null} isPersistent={isPersistent} />
      <Ledger ledger={ledger} onTamper={tamper && (() => void tamper())} />
      <WasherEvidence />
      <HowItWorks isConnected={twin === null} />
    </>
  );
}
