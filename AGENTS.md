# AGENTS.md — FrankenChat (Kiroween 2026)

## What this is
Single-page chat app + one Cloudflare Pages Function proxying six free
AI providers with automatic fallback. See `.kiro/steering/` for product,
tech, and structure notes; `.kiro/specs/` for requirements/design/tasks.

## Commands
```bash
node --check app.js                    # syntax check frontend
node --check functions/api/chat.js     # syntax check proxy
python3 -m http.server 8080            # serve static frontend locally
node tests/test-chat.mjs                # fallback-chain mock tests
wrangler pages deploy .                # deploy (needs Cloudflare login)
```

## Hard rules
- NEVER write an API key into any file, env var, or log. Keys are
  Cloudflare Pages secrets only.
- NEVER render model output with `innerHTML`. DOM nodes + textContent only.
- NEVER add `.kiro/` to `.gitignore`. Judges check for it.
- Keep the app dependency-free (vanilla JS, no build step).
