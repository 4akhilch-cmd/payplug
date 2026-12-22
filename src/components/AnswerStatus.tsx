/**
 * @module components/AnswerStatus
 * Live region that announces the answer. React escapes all text, so model
 * output can never inject markup.
 */
import type { ReactElement } from 'react';
import type { AskState } from '../hooks/useAsk';

/** Messages for each request state (kept here so tests and UI agree). */
export const STATUS_TEXT = {
  idle: '',
  loading: 'Thinking…',
  error: 'Something went wrong. Please try again.',
} as const;

/**
 * Picks the text to announce for a request state.
 * @param state Current request state.
 * @returns The text shown in the live region.
 */
export function statusText(state: AskState): string {
  return state.status === 'done' ? state.answer : STATUS_TEXT[state.status];
}

/**
 * Renders the polite live region with the current answer or status.
 * @param props The current request state.
 * @returns The status paragraph.
 */
export function AnswerStatus({ state }: { readonly state: AskState }): ReactElement {
  return (
    <p className="answer" role="status" aria-live="polite">
      {statusText(state)}
    </p>
  );
}
