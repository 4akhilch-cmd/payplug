/**
 * @module components/HowItWorks
 * The mechanism, and an honest list of what is simulated.
 */
import type { ReactElement } from 'react';

const STEPS = [
  {
    title: 'Pay',
    text: 'The resident scans the QR and pays by UPI. The server checks the payment signature.',
  },
  {
    title: 'Unlock',
    text: 'The box sends a random challenge. Only the server can sign it, and only once.',
  },
  {
    title: 'Prove',
    text: 'A current sensor reads the motor every wash minute and signs each batch.',
  },
  {
    title: 'Settle',
    text: 'The server counts the minutes the motor ran and refunds the rest.',
  },
] as const;

/** Explains the four steps and what is simulated. */
export function HowItWorks({ isConnected }: { readonly isConnected: boolean }): ReactElement {
  return (
    <section className="how" id="how" aria-labelledby="how-title">
      <h2 id="how-title">How it knows</h2>
      <ol className="steps">
        {STEPS.map(({ title, text }) => (
          <li key={title}>
            <h3>{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ol>
      <div className="care-label">
        <h3>What is simulated here</h3>
        <p>
          {isConnected
            ? 'The washer is an ESP32 running our firmware in the Wokwi simulator, with a slider standing in for the current sensor. Payments never use real money.'
            : 'The washer, its sensor and the payments on this page are simulated, and one wash minute takes under half a second. The signatures, metering, refund and ledger code is the same code the server runs.'}
        </p>
      </div>
    </section>
  );
}
