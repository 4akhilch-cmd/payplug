/**
 * @module components/MachinePanel
 * The dark half of the stage: the washer, its current and what just happened.
 */
import type { ReactElement } from 'react';
import type { Demo, DemoSnapshot } from '../device/demo';
import { ActivityLog } from './ActivityLog';
import { BreakIt } from './BreakIt';
import { CurrentChart } from './CurrentChart';
import { Washer } from './Washer';

/** Props for {@link MachinePanel}. */
export interface MachinePanelProps {
  readonly demo: Demo;
  readonly snapshot: DemoSnapshot;
}

/** Shows the simulated washer, or only its readings when a separate ESP32 is used. */
export function MachinePanel({ demo, snapshot }: MachinePanelProps): ReactElement {
  const { events, session, twin } = snapshot;
  const samples = twin?.trace ?? session?.samples ?? [];
  const milliamps = twin?.milliamps ?? samples.at(-1) ?? 0;
  return (
    <div className="machine">
      {twin && <Washer twin={twin} />}
      <CurrentChart samples={samples} milliamps={milliamps} />
      {twin && <BreakIt demo={demo} twin={twin} />}
      <ActivityLog events={events} />
    </div>
  );
}
