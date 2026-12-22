# PayPlug — Spec

## 1. Problem statement
(Paste the organiser's exact problem statement here.)

## 2. Judging criteria → where we prove each
| Criterion | Weight | Evidence in this repo |
|---|---|---|
| | | |

## 3. Users and the one main journey
Who uses it, and the 3–6 steps of the demo journey.

## 4. Features (in scope)
- 

## 5. Out of scope
- 

## 6. Rules decide, AI explains
Which numbers/decisions come from `src/core/` rules, and what Gemini only words.

## 7. API endpoints
| Route | Input | Output | Fallback |
|---|---|---|---|
| `POST /api/ask` | `{question}` | `{source, answer}` | `core/fallback.ts` |

## 8. Quality bars
Coverage ≥ 95% on `src/core` and `src/lib`; zero serious axe violations; CSP with no inline code.
