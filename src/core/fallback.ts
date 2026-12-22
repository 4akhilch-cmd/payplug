/**
 * @module core/fallback
 * Deterministic logic. Rules decide here; Gemini only explains. Replace with
 * the real rules for each hackathon and keep it 100% unit-tested.
 */

/** Deterministic answer used when Gemini is unavailable or returns bad output. */
export function fallbackAnswer(question: string): string {
  const words = question.trim().split(/\s+/).filter(Boolean).length;
  return `AI is offline right now. Your question has ${String(words)} word${words === 1 ? '' : 's'}; please try again shortly.`;
}
