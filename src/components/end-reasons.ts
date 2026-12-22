/**
 * @module components/end-reasons
 * Plain-language reasons shown to residents and owners.
 */
import type { EndReason } from '../core/session';

/** What each end reason means to a person. */
export const END_REASON_TEXT: Readonly<Record<EndReason, string>> = {
  completed: 'Wash finished',
  'machine-stopped': 'Machine stopped early',
  overload: 'Motor jammed',
  'device-lost': 'Power cut',
  'never-started': 'Machine never started',
  'machine-busy': 'Machine was busy',
};
