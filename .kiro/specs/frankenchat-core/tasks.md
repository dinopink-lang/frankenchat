# FrankenChat Core — Tasks

- [x] 1. Scaffold the project
  - [x] Create `index.html` (header, model picker, chat log, composer, toast region)
  - [x] Create `styles.css` (dark Halloween theme, mobile-first, 640px breakpoint)
  - [x] Create `app.js` (send flow, safe rendering, history, toast)
- [x] 2. Build the chat proxy
  - [x] Implement `functions/api/chat.js` (`onRequest`, `handleChat`, `PROVIDERS`)
  - [x] Validate request body and cap history (12 messages, 4000 chars each)
- [x] 3. Verify rendering safety
  - [x] Confirm no `innerHTML` is used with model output (DOM nodes only)
  - [x] Confirm code blocks / bold / inline code render from text nodes
- [x] 4. Syntax + smoke checks (local, 2026-11-28)
  - [x] `node --check app.js` and `node --check functions/api/chat.js`
  - [x] Serve the static files locally and confirm the page loads
- [ ] 5. Deploy to Cloudflare Pages (tomorrow, needs account + secrets)
  - [ ] `wrangler pages deploy .` with the 6 API keys as Pages secrets
  - [ ] Open the public URL and send one real chat end-to-end
  - [ ] Confirm the provider badge + latency show under the reply
- [ ] 6. Record the demo video (< 3 min, public YouTube) and submit Devpost
