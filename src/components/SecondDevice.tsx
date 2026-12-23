/**
 * @module components/SecondDevice
 * Ways to run the demo beyond this page: a phone, or a separate ESP32.
 */
import type { ReactElement } from 'react';
import { WOKWI_MACHINE } from '../config';
import { QrCode } from './QrCode';

/** Props for {@link SecondDevice}. */
export interface SecondDeviceProps {
  readonly machineId: string;
  readonly isConnected: boolean;
  readonly isPersistent: boolean | null;
}

function ModeSwitch({
  isConnected,
  isPersistent,
}: Omit<SecondDeviceProps, 'machineId'>): ReactElement {
  return isConnected ? (
    <p>
      Connected to a separate ESP32 through the server.{' '}
      {isPersistent === false && 'Temporary storage is active; washes may not survive a restart. '}
      <a href="/">Use the in-page washer</a>
    </p>
  ) : (
    <p>
      Everything above runs in this page. To run the box as a separate device,{' '}
      <a href={`/?machine=${WOKWI_MACHINE}`}>use the ESP32 in Wokwi instead</a>.
    </p>
  );
}

/** Shows the QR code and the link between in-page and separate-box modes. */
export function SecondDevice(props: SecondDeviceProps): ReactElement {
  const { machineId, isConnected, isPersistent } = props;
  const url = `${window.location.origin}/?machine=${encodeURIComponent(machineId)}`;
  return (
    <section className="second" aria-labelledby="second-title">
      <div className="second-copy">
        <h2 id="second-title">Run it on a second device</h2>
        <ModeSwitch isConnected={isConnected} isPersistent={isPersistent} />
      </div>
      <QrCode machineId={machineId} url={url} />
    </section>
  );
}
