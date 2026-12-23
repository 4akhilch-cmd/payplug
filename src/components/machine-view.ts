/**
 * @module components/machine-view
 * Turns the simulated machine, or a separate box's session, into what the drawing shows.
 */
import { getMachineProfile, type MachineKind } from '../core/machines';
import type { Session } from '../core/session';
import type { TwinState } from '../device/twin';

/** Everything the machine drawing needs. */
export interface MachineView {
  readonly kind: MachineKind;
  readonly noun: string;
  readonly label: string;
  readonly isTurning: boolean;
  readonly isPluggedIn: boolean;
  readonly isRelayOn: boolean;
  readonly isFaulty: boolean;
  /** Share of the bought time that was proven, 0 to 1. */
  readonly deliveredShare: number;
  readonly minutesLeft: number;
  readonly isSettled: boolean;
}

interface KindCopy {
  readonly noun: string;
  readonly running: string;
  readonly jammed: string;
  readonly unplugged: string;
}

const KIND_COPY: Record<MachineKind, KindCopy> = {
  washer: {
    noun: 'Washing machine',
    running: 'Motor running',
    jammed: 'Motor jammed',
    unplugged: 'Machine unplugged',
  },
  dryer: {
    noun: 'Dryer',
    running: 'Dryer running',
    jammed: 'Dryer overloaded',
    unplugged: 'Dryer unplugged',
  },
  'ev-charger': {
    noun: 'Two-wheeler charger',
    running: 'Charging',
    jammed: 'Charger overloaded',
    unplugged: 'Charger unplugged',
  },
};

function describeTwin(twin: TwinState, copy: KindCopy): string {
  if (!twin.hasPower) return 'Power cut';
  if (!twin.isPluggedIn) return copy.unplugged;
  if (twin.isJammed) return copy.jammed;
  return twin.isRelayOn ? copy.running : 'Locked until paid';
}

function readTwin(twin: TwinState, copy: KindCopy) {
  return {
    label: describeTwin(twin, copy),
    isTurning: twin.isRelayOn && twin.isPluggedIn && !twin.isJammed,
    isPluggedIn: twin.isPluggedIn,
    isRelayOn: twin.isRelayOn,
    isFaulty: !twin.hasPower || !twin.isPluggedIn || twin.isJammed,
  };
}

/** With a separate box the page only knows what the server was told. */
function readSession(session: Session | null) {
  const isRunning = session?.status === 'running';
  return {
    label: isRunning ? 'Running on the separate box' : 'Locked until paid',
    isTurning: isRunning && session.idleMinutes === 0,
    isPluggedIn: true,
    isRelayOn: isRunning,
    isFaulty: false,
  };
}

/** Builds the drawing's state for one machine. */
export function buildMachineView(
  machineId: string,
  twin: TwinState | null,
  session: Session | null,
): MachineView {
  const { kind, minutes } = getMachineProfile(machineId);
  const copy = KIND_COPY[kind];
  const bought = session?.boughtMinutes ?? minutes;
  const delivered = session?.deliveredMinutes ?? 0;
  return {
    kind,
    noun: copy.noun,
    ...(twin ? readTwin(twin, copy) : readSession(session)),
    deliveredShare: Math.min(1, delivered / bought),
    minutesLeft: bought - delivered,
    isSettled: session?.status === 'settled',
  };
}
