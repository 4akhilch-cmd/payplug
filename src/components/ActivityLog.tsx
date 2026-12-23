/**
 * @module components/ActivityLog
 * Newest-first list of what the box and the server just did.
 */
import type { ReactElement } from 'react';
import type { LoggedEvent } from '../device/demo';

/** Renders the latest events. */
export function ActivityLog({ events }: { readonly events: readonly LoggedEvent[] }): ReactElement {
  return (
    <section className="log" aria-label="What just happened" tabIndex={0}>
      {events.length === 0 ? (
        <p>The machine is locked. Pay to start it.</p>
      ) : (
        <ol>
          {events.map(({ id, tone, text }) => (
            <li key={id} className={`log-${tone}`}>
              {text}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
