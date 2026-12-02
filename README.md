# FrankenChat 🧟

**One chat stitched together from six free AI brains.**

Ask once — FrankenChat answers with the first provider that is awake.
If that brain faints (outage, rate limit, empty reply, no credits), the
next one takes over automatically and tells you. No sign-up, no API key,
no cost.

Built with [Kiro](https://kiro.dev) for **Kiroween 2026** (Frankenstein
category).

## The six brains (fallback order)

| # | Provider | Model | Free limit |
|---|----------|-------|------------|
| 1 | Gemini | `gemini-3-flash-preview` | ~20 req/day |
| 2 | Cohere | `command-a-03-2025` | 1,000 calls/month |
| 3 | Groq | `openai/gpt-oss-20b` | free tier |
| 4 | Cloudflare Workers AI | `@cf/meta/llama-4-scout-17b-16e-instruct` | 10,000 Neurons/day |
| 5 | OpenRouter | `liquid/lfm-3-1.7b:free` | 50 req/day (shared with #6) |
| 6 | Nemotron (via OpenRouter) | `nvidia/nemotron-3.5-lightning:free` | 50 req/day (shared with #5) |

(Mistral was removed 2026-12-02: old account rate-limited, HTTP 429;
new account needs a paid subscription, HTTP 402. Nemotron replaced it
as the 6th brain — free via OpenRouter, same key as the LFM entry.)

## Run locally

```bash
# Static frontend only (the /api/chat proxy needs the secrets below):
python3 -m http.server 8080
# open http://localhost:8080
```

To test the proxy locally, run the mock-fetch harness (no keys, no
network): `node tests/test-chat.mjs` — see `AGENTS.md`.

## Deploy (Cloudflare Pages, free, no card)

```bash
# 1. Set the five provider keys as encrypted secrets (never commit them).
#    Six brains, five keys: Nemotron shares the OpenRouter key.
wrangler pages secret put GEMINI_API_KEY
wrangler pages secret put COHERE_API_KEY
wrangler pages secret put GROQ_API_KEY
wrangler pages secret put CLOUDFLARE_API_KEY
wrangler pages secret put OPENROUTER_API_KEY

# 2. Deploy:
wrangler pages deploy .
```

The account ID is a public identifier and lives in `wrangler.toml`
under `[vars]`; only the keys are secrets.

## How it works

- `index.html` + `styles.css` + `app.js` — one chat page, vanilla JS.
  Model output is rendered with DOM nodes only, never `innerHTML`
  (the output of an AI model is untrusted HTML).
- `functions/api/chat.js` — the `/api/chat` proxy. Tries providers in
  chain order with a 25s timeout each, returns
  `{reply, provider, providerLabel, fallbackUsed, latencyMs, attempts}`.
- `.kiro/` — Kiro steering, specs, hooks, and MCP settings used to build
  this project (spec-driven development, not vibe coding). It must stay
  in the repo: Kiroween judges check for it.

## License

MIT — see `LICENSE`.
