/**
 * @module components/MachinePanel
 * The meter under the machine: its current, ways to break it and what just happened.
 */
import type { ReactElement } from 'react';
import type { Demo, DemoSnapshot } from '../device/demo';
import { ActivityLog } from './ActivityLog';
import { BreakIt } from './BreakIt';
import { CurrentChart } from './CurrentChart';

/** Props for {@link MachinePanel}. */
export interface MachinePanelProps {
  readonly demo: Demo;
  readonly machineId: string;
  readonly snapshot: DemoSnapshot;
}

/** Shows the readings, and the sabotage buttons when the machine is simulated here. */
export function MachinePanel({ demo, machineId, snapshot }: MachinePanelProps): ReactElement {
  const { events, session, twin } = snapshot;
  const samples = twin?.trace ?? session?.samples ?? [];
  const milliamps = twin?.milliamps ?? samples.at(-1) ?? 0;
  return (
    <div className="meter">
      <CurrentChart
        samples={samples}
        milliamps={milliamps}
        machineId={machineId}
        session={session}
      />
      <div className="meter-side">
        {twin && <BreakIt demo={demo} twin={twin} machineId={machineId} />}
        <ActivityLog events={events} />
      </div>
    </div>
  );
}
