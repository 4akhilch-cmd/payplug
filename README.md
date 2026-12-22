# PayPlug

Pay for the outcome, not the button press

**Live demo:** LIVE_URL
**Demo video:** VIDEO_URL

![Screenshot](docs/screenshot.png)

## The problem

(One paragraph, in the organiser's words.)

## What it does

-
-

## How it works

- **Rules decide, AI explains.** All numbers and decisions come from tested rules in `src/core/`; Gemini only words the explanation, with a deterministic fallback if it is unavailable.
- **Stack:** TypeScript, Vite, Vercel serverless functions, Google Gemini (`@google/genai`), zod.

## Judging criteria → evidence

| Criterion     | Where to see it                                                                      |
| ------------- | ------------------------------------------------------------------------------------ |
| Code quality  | Strict TypeScript, ESLint strict-type-checked, JSDoc, 40-line function cap           |
| Security      | [SECURITY.md](SECURITY.md): CSP, rate limits, zod validation, prompt-injection guard |
| Testing       | `npm run check`: unit tests with ≥ 95% coverage, Playwright e2e, CI on every push    |
| Accessibility | axe-core WCAG 2.2 AA checks in `tests/e2e`, 360 px mobile layout                     |

## Run locally

```bash
npm install
cp .env.example .env.local   # add a free key from https://aistudio.google.com/apikey
npm run dev
```

Run all checks with `npm run check`.
