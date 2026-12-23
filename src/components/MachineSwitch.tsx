/**
 * @module components/MachineSwitch
 * Lets the visitor switch between washer, dryer, and two-wheeler charger.
 */
import type { ReactElement } from 'react';
import { getMachineProfile, listMachineProfiles } from '../core/machines';

/** Props for {@link MachineSwitch}. */
export interface MachineSwitchProps {
  readonly currentMachineId: string;
  readonly onSelect?: (machineId: string) => void;
}

const SHORT_LABEL: Record<string, string> = {
  washer: 'Washer',
  dryer: 'Dryer',
  'ev-charger': 'Charger',
};

/** Renders machine switcher buttons in browser demo mode, or `?machine=` links in connected mode. */
export function MachineSwitch({ currentMachineId, onSelect }: MachineSwitchProps): ReactElement {
  const activeKind = getMachineProfile(currentMachineId).kind;
  const profiles = listMachineProfiles();
  return (
    <nav className="machine-switch" aria-label="Choose machine">
      {profiles.map((profile) => {
        const label = SHORT_LABEL[profile.kind] ?? profile.name;
        const isCurrent = profile.kind === activeKind;
        if (onSelect) {
          return (
            <button
              key={profile.id}
              type="button"
              className={isCurrent ? 'switch-btn switch-active' : 'switch-btn'}
              aria-pressed={isCurrent}
              onClick={() => {
                onSelect(profile.id);
              }}
            >
              {label}
            </button>
          );
        }
        return (
          <a
            key={profile.id}
            href={`/?machine=${encodeURIComponent(profile.id)}`}
            className={isCurrent ? 'switch-btn switch-active' : 'switch-btn'}
            aria-current={isCurrent ? 'page' : undefined}
          >
            {label}
          </a>
        );
      })}
    </nav>
  );
}
