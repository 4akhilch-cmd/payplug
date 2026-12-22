/**
 * @module lib/schemas
 * Shared response types and zod schemas for the API.
 */
import { Type, type Schema } from '@google/genai';
import { z } from 'zod';
import { API } from '../config';

/** Whether a response came from Gemini or the deterministic fallback. */
export type ResponseSource = 'ai' | 'fallback';

/** Request body for `/api/ask`. Unknown fields are rejected. */
export const AskRequestSchema = z.strictObject({
  question: z.string().trim().min(1).max(API.maxUserInputChars),
});

/** Parsed `/api/ask` request. */
export type AskRequest = z.infer<typeof AskRequestSchema>;

/** Schema the model's JSON answer must match. */
export const AskModelOutputSchema = z.strictObject({
  answer: z.string().min(1),
});

/** `/api/ask` response. */
export interface AskResponse {
  readonly source: ResponseSource;
  readonly answer: string;
}

/** Gemini response schema matching {@link AskModelOutputSchema}. */
export const ASK_GEMINI_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ['answer'],
  properties: { answer: { type: Type.STRING } },
};
