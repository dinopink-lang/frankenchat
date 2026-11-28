# FrankenChat — Structure Steering

## Repository layout
```
frankenchat/
├── index.html                  # Single chat page (semantic HTML, a11y labels)
├── styles.css                  # Dark Halloween theme, mobile-first
├── app.js                      # Chat logic: send, render, history, toast
├── functions/
│   └── api/
│       └── chat.js             # Pages Function: /api/chat proxy + fallback chain
├── .kiro/
│   ├── steering/               # product.md, tech.md, structure.md (this file)
│   ├── specs/
│   │   ├── frankenchat-core/   # requirements.md, design.md, tasks.md
│   │   └── fallback-chain/     # requirements.md, design.md, tasks.md
│   ├── hooks/                  # lint-on-save.json, test-on-save.json
│   └── settings/mcp.json       # MCP servers for Kiro
├── wrangler.toml               # Cloudflare Pages project config
├── README.md                   # Run + deploy instructions
├── LICENSE                     # MIT
├── AGENTS.md                   # Agent notes (build/test commands)
└── .gitignore                  # node_modules, .wrangler, .dev.vars — NEVER .kiro/
```

## Conventions
- Vanilla JS everywhere; no dependencies in the shipped app.
- `functions/api/chat.js` exports `handleChat` and `PROVIDERS` so the
  fallback logic can be unit-tested in plain Node without Cloudflare.
- Frontend strings are English (judges). Comments explain *why*, not *what*.
- CSS uses custom properties for the theme; one breakpoint at 640px.
- `localStorage` keys are namespaced `frankenchat-*`.
- Every user-visible error must also be announced via `role="status"` /
  `aria-live` regions, not only by colour.
