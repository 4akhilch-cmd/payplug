/**
 * @module components/MachinePanel
 * The dark half of the stage: the washer, its current and what just happened.
 */
import type { ReactElement } from 'react';
import type { Demo, DemoSnapshot } from '../device/demo';
import { ActivityLog } from './ActivityLog';
import { BreakIt } from './BreakIt';
import { CurrentChart } from './CurrentChart';
import { QrCode } from './QrCode';
import { Washer } from './Washer';

/** Props for {@link MachinePanel}. */
export interface MachinePanelProps {
  readonly demo: Demo;
  readonly machineId: string;
  readonly snapshot: DemoSnapshot;
}

/** Shows the simulated washer, or only its readings when a separate ESP32 is used. */
export function MachinePanel({ demo, machineId, snapshot }: MachinePanelProps): ReactElement {
  const { events, session, twin } = snapshot;
  const samples = twin?.trace ?? session?.samples ?? [];
  const milliamps = twin?.milliamps ?? samples.at(-1) ?? 0;
  const machineUrl = `${window.location.origin}/?machine=${encodeURIComponent(machineId)}`;
  return (
    <div className="machine">
      {twin && <Washer twin={twin} machineId={machineId} />}
      <CurrentChart
        samples={samples}
        milliamps={milliamps}
        machineId={machineId}
        session={session}
      />
      {twin && <BreakIt demo={demo} twin={twin} machineId={machineId} />}
      <QrCode machineId={machineId} url={machineUrl} />
      <ActivityLog events={events} />
    </div>
  );
}
