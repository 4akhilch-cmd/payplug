/**
 * @module lib/similarity
 * Pure vector maths for embedding comparisons.
 */

/** Computes cosine similarity in [-1, 1] between two numeric embedding vectors. */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return Math.min(1, Math.max(-1, dot / denom));
}

/** Maps cosine similarity from [-1, 1] into [0, 1] for rule+embedding blending. */
export function normaliseCosine(similarity: number): number {
  return Math.min(1, Math.max(0, (similarity + 1) / 2));
}
