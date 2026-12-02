# Fallback Chain — Tasks

- [x] 1. Implement the chain in `functions/api/chat.js`
  - [x] `PROVIDERS` table (id, label, model, env key, caller)
  - [x] Per-provider callers with each provider's request/response format
  - [x] `handleChat()` — preferred-first ordering, 25s timeout, attempt log
  - [x] `fallbackUsed` flag + `latencyMs` + `attempts` in every response
- [x] 2. Live provider smoke tests (2026-11-28, one short call each)
  - [x] Gemini `gemini-3-flash-preview` — OK ("Empat.")
  - [x] Cohere `command-a-03-2025` — OK ("Empat.")
  - [x] Groq `openai/gpt-oss-20b` — OK ("4")
  - [x] Mistral `ministral-8b-latest` — FAILED, HTTP 402 (free credits exhausted)
  - [x] Cloudflare `@cf/meta/llama-4-scout-17b-16e-instruct` — OK ("Empat.")
  - [x] OpenRouter `liquid/lfm-3-1.7b:free` — OK ("Empat")
- [x] 3. Mock-fetch tests of `handleChat()` (Node, no keys)
  - [x] First provider fails (503) → second answers, `fallbackUsed: true`
  - [x] All providers fail → throws 502 with attempt list
  - [x] Missing API key → provider skipped, no network call
- [ ] 4. Live end-to-end test on the deployed URL (tomorrow)
  - [x] Send one chat with Auto and confirm a real provider answers
        (2026-12-02 re-test: Gemini/Cohere/Groq answer; see design.md)
  - [ ] Temporarily break the first provider (bad key in a preview env) and
        confirm the toast + fallback badge appear
  - [x] Decide on Mistral: DECIDED 2026-12-02 — dropped from the chain,
        replaced by Nemotron 3.5 Lightning (free via OpenRouter, same key
        as the LFM entry). Still needs its Pages secret set (see design.md).
