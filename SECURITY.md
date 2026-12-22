# Security

## Secrets

- `GEMINI_API_KEY` is read only by the serverless functions in `api/` (`process.env`). It is never sent to the browser, logged or returned. `GET /api/health` reports only whether a key is set.
- `.env*` files are git-ignored; `.env.example` holds empty placeholders.

## Defences

- **Content Security Policy** (`vercel.json`): `default-src 'self'`, no inline scripts or styles, `frame-ancestors 'none'`, `object-src 'none'`.
- **Headers:** HSTS, `nosniff`, `X-Frame-Options: DENY`, strict `Referrer-Policy`, locked-down `Permissions-Policy`, COOP/CORP same-origin, `Cache-Control: no-store` on the API.
- **Input:** every API body is size-capped (413) and validated with strict zod schemas (400). Unknown fields are rejected.
- **Abuse:** per-IP sliding-window rate limit (429) on every AI endpoint.
- **Prompt injection:** user text is sanitised and wrapped in `<user_input>` tags; the system instruction treats it as data.
- **Output:** model output is schema-validated, stripped of HTML and length-capped, with a deterministic fallback.
- **DOM:** the UI is React; untrusted text is rendered as JSX children (escaped). `dangerouslySetInnerHTML` and `innerHTML` are banned by ESLint.

## Reporting

Please open a GitHub issue marked **security** (no exploit details).
