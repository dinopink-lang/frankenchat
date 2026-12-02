# FrankenChat Core — Design

## Overview
A static single-page app (no framework, no build step) served by
Cloudflare Pages, plus one Pages Function that proxies chat requests to
free AI providers. All provider credentials live server-side as
Cloudflare secrets; the browser never sees a key.

## Components

### Frontend (`index.html`, `styles.css`, `app.js`)
- **Layout:** header (brand + model picker + Clear button), chat log
  (`role="log"`, `aria-live="polite"`), status line (`role="status"`),
  composer form (textarea + Send), toast region (`aria-live="assertive"`).
- **Theme:** dark Halloween — near-black background, monster green
  (`#7ee787`), pumpkin orange (`#ff8c42`), ghost purple (`#a78bfa`).
  Mobile-first; single breakpoint at 640px.
- **State:** `history` array (user/assistant turns), `busy` flag, selected
  model. History persists in localStorage under `frankenchat-history-v1`
  (max 30 messages); model choice under `frankenchat-model-v1`.
- **Sending:** `POST /api/chat` with `{messages, model}` (model `null`
  for Auto). On success the assistant message is appended with a meta
  line ("Answered by X in Ys"); on fallback a toast announces it.
- **Rendering:** `renderReply()` splits on ``` code fences into
  `<pre><code>` (textContent only) and paragraphs; `renderInline()`
  handles `**bold**` and `` `code` `` by building text nodes and elements.
  No `innerHTML` is used anywhere with untrusted content.

### Backend (`functions/api/chat.js`)
- `onRequest(context)`: validates method (POST) and JSON body, calls
  `handleChat()`, returns `{reply, provider, providerLabel, fallbackUsed,
  latencyMs, attempts}` or `{error, attempts}` with an HTTP status.
- `handleChat({messages, preferred}, env, fetchImpl)`: cleans messages
  (last 12, max 4000 chars each), orders providers (preferred first),
  tries each with a 25s timeout, returns on first success, throws 502
  only when all six fail.
- `PROVIDERS`: table of id, label, model, env key, and caller. Each
  caller normalises its provider's request/response format to plain text.

## Data flow
```
browser ──POST /api/chat {messages, model}──▶ Pages Function
   ▲                                              │ tries in order
   │ {reply, provider, fallbackUsed, latency}     ▼
   └────────────── renders reply ◀──── Gemini → Cohere → Groq →
                                        Cloudflare → OpenRouter → Nemotron
```

## Error handling
- One provider failing (HTTP error, timeout, empty reply, missing key)
  is recorded in `attempts` and the chain continues.
- All providers failing returns HTTP 502 with the attempt list; the
  frontend shows a friendly message and keeps the conversation intact.

## Testing
- `node --check` on `app.js` and `functions/api/chat.js` (syntax).
- Node harness with a mock `fetch` (see `AGENTS.md`): forced provider
  failure must trigger fallback; all-failure must return 502.
- Live provider smoke tests via the existing connector helpers
  (one short call per provider; see steering/tech.md for quirks).
