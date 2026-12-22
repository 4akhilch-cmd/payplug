/**
 * @module hooks/useAsk
 * State for one question-and-answer round trip. Components render from this
 * state and never call the network themselves.
 */
import { useCallback, useState } from 'react';
import { askQuestion, type FetchLike } from '../lib/api-client';

/** Where the request is: nothing asked yet, waiting, answered, or failed. */
export type AskState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'done'; readonly answer: string }
  | { readonly status: 'error' };

/** What `useAsk` returns to components. */
export interface UseAsk {
  readonly state: AskState;
  readonly ask: (question: string) => Promise<void>;
}

/**
 * Manages asking a question and tracking the answer.
 * @param fetchFn Optional fetch implementation, injected in tests.
 * @returns The current state and an `ask` function.
 */
export function useAsk(fetchFn?: FetchLike): UseAsk {
  const [state, setState] = useState<AskState>({ status: 'idle' });

  const ask = useCallback(
    async (question: string): Promise<void> => {
      setState({ status: 'loading' });
      try {
        const res = await askQuestion(question, fetchFn);
        setState({ status: 'done', answer: res.answer });
      } catch {
        setState({ status: 'error' });
      }
    },
    [fetchFn],
  );

  return { state, ask };
}
