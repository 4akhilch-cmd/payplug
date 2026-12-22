/**
 * @module components/AskForm
 * Labelled question form. Pure presentation: it reports the question upward
 * and disables itself while a request is in flight.
 */
import { useId, useState, type ReactElement, type SubmitEvent } from 'react';
import { API } from '../config';

/** Props for {@link AskForm}. */
export interface AskFormProps {
  /** Called with the trimmed question when the form is submitted. */
  readonly onAsk: (question: string) => void;
  /** True while an answer is loading. */
  readonly busy: boolean;
}

/**
 * Renders the question input and submit button.
 * @param props See {@link AskFormProps}.
 * @returns The form element.
 */
export function AskForm({ onAsk, busy }: AskFormProps): ReactElement {
  const [question, setQuestion] = useState('');
  const inputId = useId();

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = question.trim();
    if (trimmed) onAsk(trimmed);
  };

  return (
    <form className="ask-form" onSubmit={handleSubmit}>
      <label htmlFor={inputId}>Your question</label>
      <input
        id={inputId}
        name="question"
        required
        maxLength={API.maxUserInputChars}
        value={question}
        onChange={(event) => {
          setQuestion(event.target.value);
        }}
      />
      <button type="submit" disabled={busy} aria-busy={busy}>
        Ask
      </button>
    </form>
  );
}
