# Fallback Chain — Design

## Overview
`handleChat()` in `functions/api/chat.js` owns the chain. It is a plain
async function over an injectable `fetch` implementation, so the whole
chain can be tested in Node with a mock fetch — no Cloudflare account
and no real keys needed for tests.

## Chain
| # | Provider | Model | Env key | Notes |
|---|----------|-------|---------|-------|
| 1 | Gemini | `gemini-3-flash-preview` | `GEMINI_API_KEY` | maxOutputTokens ≥ 512; roles user/model; systemInstruction |
| 2 | Cohere | `command-a-03-2025` | `COHERE_API_KEY` | Own `/v2/chat` format; 1000 calls/month trial |
| 3 | Groq | `openai/gpt-oss-20b` | `GROQ_API_KEY` | OpenAI-compatible; reasoning model, generous budget |
| 4 | Cloudflare | `@cf/meta/llama-4-scout-17b-16e-instruct` | `CLOUDFLARE_API_KEY` + `CLOUDFLARE_ACCOUNT_ID` | Workers AI, 10k Neurons/day |
| 5 | OpenRouter | `liquid/lfm-3-1.7b:free` | `OPENROUTER_API_KEY` | No max_tokens; 50 req/day shared with #6 |
| 6 | Nemotron | `nvidia/nemotron-3.5-lightning:free` | `OPENROUTER_API_KEY` | No max_tokens; 50 req/day shared with #5 — last resort |

Mistral was removed 2026-12-02 (free credit exhausted, HTTP 402; a new
account needs a paid subscription). Nemotron replaced it as the 6th brain.

Order rationale: fastest/most generous free tiers first; the scarcest
(OpenRouter, 50/day) last so everyday traffic rarely touches it.

## Attempt algorithm
```
order = preferred ? [preferred, ...rest] : CHAIN
for provider in order:
    if env key missing: record {ok:false, error:"missing API key"}; continue
    try reply = await provider.call(messages, env, fetch)  // 25s timeout
        return {reply, provider, fallbackUsed: attempts.length > 0,
                latencyMs, attempts}
    catch e: record {provider, ok:false, error: message}
throw 502 "All providers failed: ..." with attempts
```

`callJson()` wraps fetch: `AbortSignal.timeout(25_000)`, `redirect:
"manual"`, parses JSON, and turns any non-2xx into an Error carrying
the provider's message (truncated to 200 chars, never a key).
`requireReply()` rejects empty/whitespace-only replies.

## Message normalisation
- Incoming messages are cleaned: only `user`/`assistant` roles, non-empty
  strings, max 4000 chars each, last 12 kept.
- OpenAI-compatible providers get a leading `{role:"system"}` message.
- Gemini gets `systemInstruction` instead and `user`/`model` roles.
- Cohere receives the same OpenAI-style array (its `/v2/chat` accepts
  system/user/assistant roles).

## Testing
- Mock-fetch harness (`tests/test-chat.mjs`, no keys): Gemini 503 → Cohere 200
  must return Cohere's reply with `fallbackUsed: true`; all six failing
  must throw 502; a missing key must be skipped without a network call.
- Live smoke tests (2026-11-28): Gemini ✅, Cohere ✅, Groq ✅,
  Cloudflare ✅, OpenRouter ✅, Mistral ❌ HTTP 402 (free credits
  exhausted — removed from the chain 2026-12-02, replaced by Nemotron).
- Live re-test (2026-12-02, one short call per brain): Gemini ✅, Cohere ✅,
  Groq ✅, Cloudflare ❌ missing API key (secret not set in Pages),
  OpenRouter ❌ missing API key, Nemotron ❌ missing API key (shares the
  OpenRouter key). AI Room: Gemini + Groq + Cohere all answered ✅.
  The chain still answers via fallback, but only 3 of 6 brains are live
  until the Cloudflare + OpenRouter secrets are set in Pages.
