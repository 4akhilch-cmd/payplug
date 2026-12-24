/**
 * @module App
 * Page composition. State lives in {@link useDemo}; rules live in `src/core`.
 */
import { useState, type ReactElement } from 'react';
import { HeroCompare } from './components/HeroCompare';
import { HowItWorks } from './components/HowItWorks';
import { Ledger } from './components/Ledger';
import { MachinePanel, type MachinePanelProps } from './components/MachinePanel';
import { MachineSwitch } from './components/MachineSwitch';
import { Phone } from './components/Phone';
import { SecondDevice } from './components/SecondDevice';
import { Washer } from './components/Washer';
import { WasherEvidence } from './components/WasherEvidence';
import { buildMachineView } from './components/machine-view';
import { createBrowserDemo, type DemoSetup } from './device/create-demo';
import { useDemo } from './hooks/useDemo';

/** Headline and the button that runs the guided wash. */
function Pitch({
  onStart,
  isDisabled,
}: {
  readonly onStart: (() => void) | null;
  readonly isDisabled: boolean;
}): ReactElement {
  return (
    <div className="pitch">
      <h1>Pay for the wash, not the button press.</h1>
      <p className="pitch-lead">
        PayPlug is a small box between the socket and the machine. You pay by UPI. If the machine
        stops early, the unused money comes back by itself.
      </p>
      {onStart && (
        <button type="button" className="start" disabled={isDisabled} onClick={onStart}>
          Watch a wash get cut short
        </button>
      )}
    </div>
  );
}

/** The machine and the resident's phone, side by side. */
function Stage({ demo, machineId, snapshot }: MachinePanelProps): ReactElement {
  const { session, twin, isPaying, isReconnecting, error } = snapshot;
  return (
    <section className="stage" id="demo" aria-label="Live machine">
      <Washer view={buildMachineView(machineId, twin, session)} />
      <Phone
        machineId={machineId}
        session={session}
        isPaying={isPaying}
        isReconnecting={isReconnecting}
        error={error}
        onPay={() => void demo.pay()}
      />
    </section>
  );
}

/** Renders the whole page. */
export function App({ setup }: { readonly setup: DemoSetup }): ReactElement {
  const [activeSetup, setActiveSetup] = useState(setup);
  const { demo, machineId, tamper } = activeSetup;
  const snapshot = useDemo(demo);
  const { session, twin, ledger, isPaying, isPersistent } = snapshot;
  const isIdle = !isPaying && (session === null || session.status === 'settled');
  const start = (): void => {
    void demo.pay(true);
    document.getElementById('demo')?.scrollIntoView({ block: 'nearest' });
  };
  const selectMachine = tamper
    ? (nextId: string): void => {
        setActiveSetup(createBrowserDemo(Date.now, nextId));
      }
    : undefined;
  return (
    <>
      <header className="topbar">
        <p className="brand">PayPlug</p>
        <MachineSwitch currentMachineId={machineId} onSelect={selectMachine} />
      </header>
      <div className="room">
        <Pitch onStart={twin ? start : null} isDisabled={!isIdle} />
        <Stage demo={demo} machineId={machineId} snapshot={snapshot} />
      </div>
      <MachinePanel demo={demo} machineId={machineId} snapshot={snapshot} />
      <HeroCompare />
      <SecondDevice machineId={machineId} isConnected={!twin} isPersistent={isPersistent} />
      <Ledger ledger={ledger} onTamper={tamper && (() => void tamper())} />
      <WasherEvidence />
      <HowItWorks isConnected={!twin} />
    </>
  );
}
