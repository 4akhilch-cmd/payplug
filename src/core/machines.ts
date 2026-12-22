/**
 * @module core/machines
 * Typed registry of shared machines PayPlug can meter. All pricing, duration,
 * and current thresholds come from the machine's profile rather than one washer.
 */
import { METER, WASH } from '../config';

/** Supported classes of shared machines. */
export type MachineKind = 'washer' | 'dryer' | 'ev-charger';

/** Current and idle limits used to judge whether a machine is running. */
export interface MeterLimits {
  readonly runMinMilliamps: number;
  readonly overloadMilliamps: number;
  readonly idleLimitMinutes: number;
  readonly maxTotalIdleMinutes: number;
}

/** Full configuration for one shared machine. */
export interface MachineProfile extends MeterLimits {
  readonly id: string;
  readonly name: string;
  readonly kind: MachineKind;
  readonly cycleLabel: string;
  readonly runningLabel: string;
  readonly pricePaise: number;
  readonly minutes: number;
}

const WASHER_DEFAULTS: Omit<MachineProfile, 'id' | 'name'> = {
  kind: 'washer',
  cycleLabel: 'wash',
  runningLabel: 'Washing',
  pricePaise: WASH.pricePaise,
  minutes: WASH.minutes,
  runMinMilliamps: METER.runMinMilliamps,
  overloadMilliamps: METER.overloadMilliamps,
  idleLimitMinutes: METER.idleLimitMinutes,
  maxTotalIdleMinutes: METER.maxTotalIdleMinutes,
};

const REGISTRY: readonly MachineProfile[] = [
  { id: 'WASHER-01', name: 'Hostel Washer 1', ...WASHER_DEFAULTS },
  {
    id: 'DRYER-01',
    name: 'Hostel Dryer 1',
    kind: 'dryer',
    cycleLabel: 'dry cycle',
    runningLabel: 'Drying',
    pricePaise: 3000,
    minutes: 30,
    runMinMilliamps: 3000,
    overloadMilliamps: 12_000,
    idleLimitMinutes: 3,
    maxTotalIdleMinutes: 6,
  },
  {
    id: 'CHARGER-01',
    name: 'Two-Wheeler Charger 1',
    kind: 'ev-charger',
    cycleLabel: 'charge',
    runningLabel: 'Charging',
    pricePaise: 1500,
    minutes: 60,
    runMinMilliamps: 200,
    overloadMilliamps: 4500,
    idleLimitMinutes: 10,
    maxTotalIdleMinutes: 15,
  },
];

/** Returns all registered machine profiles. */
export function listMachineProfiles(): readonly MachineProfile[] {
  return REGISTRY;
}

/** Looks up a machine's profile, falling back to washer defaults for ad-hoc IDs. */
export function getMachineProfile(machineId: string): MachineProfile {
  const exact = REGISTRY.find((entry) => entry.id === machineId);
  if (exact) return exact;
  return { id: machineId, name: machineId, ...WASHER_DEFAULTS };
}
