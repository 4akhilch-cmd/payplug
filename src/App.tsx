/**
 * @module App
 * Root component: page heading plus the ask flow. Composition only; state
 * lives in hooks and markup lives in components.
 */
import type { ReactElement } from 'react';
import { AnswerStatus } from './components/AnswerStatus';
import { AskForm } from './components/AskForm';
import { APP } from './config';
import { useAsk } from './hooks/useAsk';
import type { FetchLike } from './lib/api-client';

/** Props for {@link App}; `fetchFn` is injected only in tests. */
export interface AppProps {
  readonly fetchFn?: FetchLike;
}

/**
 * Renders the whole app.
 * @param props See {@link AppProps}.
 * @returns The app tree.
 */
export function App({ fetchFn }: AppProps = {}): ReactElement {
  const { state, ask } = useAsk(fetchFn);
  return (
    <>
      <h1>{APP.name}</h1>
      <p>{APP.tagline}</p>
      <AskForm
        busy={state.status === 'loading'}
        onAsk={(question) => {
          void ask(question);
        }}
      />
      <AnswerStatus state={state} />
    </>
  );
}
