# FrankenChat — Tech Steering

## Stack
- **Frontend:** static HTML + CSS + vanilla JavaScript. No framework, no
  build step, no npm dependencies. One page (`index.html`, `styles.css`,
  `app.js`). This keeps the deploy trivial and the page fast.
- **Backend:** one Cloudflare Pages Function (`functions/api/chat.js`).
  It is the ONLY place that touches provider APIs and API keys.
- **Hosting:** Cloudflare Pages (free tier, no card). Static files +
  Pages Functions. Deploy with Wrangler.

## Provider chain (in fallback order)
1. Gemini — `gemini-3-flash-preview` (key `GEMINI_API_KEY`)
2. Cohere — `command-a-03-2025` (key `COHERE_API_KEY`)
3. Groq — `openai/gpt-oss-20b` (key `GROQ_API_KEY`)
4. Cloudflare Workers AI — `@cf/meta/llama-4-scout-17b-16e-instruct`
   (key `CLOUDFLARE_API_KEY`, account `CLOUDFLARE_ACCOUNT_ID`)
5. OpenRouter — `liquid/lfm-3-1.7b:free` (key `OPENROUTER_API_KEY`)
6. Nemotron — `nvidia/nemotron-3.5-lightning:free` (key `OPENROUTER_API_KEY`,
   shared with OpenRouter — same key, same 50 req/day pool)

Mistral was removed 2026-12-02 (free credit exhausted, HTTP 402; a new
account needs a paid subscription). Nemotron replaced it as the 6th brain.

## Provider quirks (verified 2026-11-28, do not "fix" by guessing)
- **Gemini** thinks before answering: `maxOutputTokens` must be >= 512,
  otherwise the reply comes back empty. Roles are `user`/`model`, and the
  system prompt goes in `systemInstruction`.
- **Cohere** uses its own `/v2/chat` format (not OpenAI-compatible).
  `command-r` is retired (404) — never use it.
- **Groq** (`gpt-oss-20b`), **OpenRouter** (`liquid/lfm-3-1.7b:free`), and
  **Nemotron** (`nvidia/nemotron-3.5-lightning:free`) are reasoning models:
  give Groq a generous `max_completion_tokens` and do NOT set `max_tokens`
  at all for OpenRouter, or the reply vanishes into reasoning tokens.
- **OpenRouter** free models are limited to 50 requests/day (shared by
  the LFM and Nemotron entries); that is why they are last in the chain.
- **Cloudflare Workers AI** free plan: 10,000 Neurons/day.

## Rules
- **NEVER put an API key in the repo, in code, in a test, or in a log.**
  Keys are Cloudflare Pages secrets only (`wrangler pages secret put`).
  The account ID is an identifier, not a secret, and may live in config.
- **NEVER render model output with `innerHTML`.** Build DOM nodes from
  text nodes only (`app.js` `renderReply` / `renderInline`).
- One provider failure must never fail the request: catch, record the
  attempt, try the next brain. Per-provider timeout: 25s.
- Keep prompts small: send at most the last 12 messages, each capped at
  4000 characters.
- Follow Modern Web Guidance for the UI: dark-mode tokens, responsive
  layout, accessible labels and error announcements, IME-safe Enter to
  send, sanitized untrusted HTML.
