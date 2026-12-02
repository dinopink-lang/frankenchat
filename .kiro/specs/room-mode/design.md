# Room Mode — Design

## Overview
A second mode of the same single-page app. The chat mode is unchanged;
room mode adds a second view (F-Gelap design) plus one Pages Function
(`/api/room`) that runs sequential turns across the free providers.
Each participant speaks for itself — there is no fallback chain here:
a failing brain is skipped, not replaced. All provider credentials
live server-side as Cloudflare secrets; the browser never sees a key.

> UPDATE 2026-12-02 (room went fully silent on 2 Dec 23:25 WITA when
> Gemini hit HTTP 429 and all three participants failed together):
> a failing participant is now REPLACED for its slot by the first
> unused substitute brain from the Chat chain (Cloudflare → OpenRouter
> → Nemotron). The room still has exactly 3 speakers per round; the
> turn carries the substitute's real id/label, keeps the slot's
> letter (A/B/C), and a substitute speaks at most once per round.
> Substitution is per-round, so a recovered participant is tried
> first again next round. The @-mention (`only`) case is NOT
> substituted — the visitor asked for one specific AI. HTTP 502 only
> when every participant AND every substitute failed.

## Components

### Frontend (`index.html`, `styles.css`, `app.js`)
- **Mode toggle:** two buttons in the header ("Chat" / "AI Room"). Switching hides one view and shows the other; the last
  used mode persists in localStorage (`frankenchat-mode-v1`). In room
  mode the chat-only controls (model picker, Clear chat) are hidden.
- **Room view:** eyebrow line, topic headline (serif), tagline,
  participant row (Ca + three checkbox labels with initial avatars),
  topic input + "Start room" button, turns log (`role="log"`),
  status line (`role="status"`), room composer (single-line input +
  "Send →" text button), rounds selector (1–3×), "Clear room"
  button, hint about @-mentions.
- **Theme (F-Gelap):** near-black `#0c0e09`, text `#eef4e4`, muted
  `#a9b39a`, one green accent `#7ee787`, user orange `#ff8c42`.
  No bubble boxes: turns are a small-caps name + text, split by
  `#232b1c` hairlines. Topic headline in Georgia serif. Participant
  avatars: 42px circles with a 1.5px accent border.
- **State:** `roomTopic`, `roomHistory` (user/ai turns with name,
  text, participant id), selected participants, rounds. History
  persists under `frankenchat-room-v1` (max 60 turns); topic under
  `frankenchat-room-topic-v1`; participants under
  `frankenchat-room-participants-v1`; rounds under
  `frankenchat-room-rounds-v1`.
- **Sending:** `POST /api/room` with `{topic, participants, rounds,
  history, only}`. `only` is set when the message starts with
  @Gemini/@Groq/@Cohere (or @A/@B/@C); the mention is stripped from
  the stored text. On success each returned turn is appended with a
  latency note; skipped participants are announced in the status line
  and a toast. On total failure a friendly turn is appended and the
  history is kept.
- **Rendering:** AI turns reuse `renderReply()` (text nodes only, safe
  markdown subset). No `innerHTML` is used anywhere with untrusted
  content.

### Backend (`functions/api/room.js`)
- `onRequest(context)`: validates method (POST) and JSON body, calls
  `handleRoom()`, returns `{topic, participants, rounds, turns,
  skipped, latencyMs}` or `{error, skipped}` with an HTTP status.
- `handleRoom({topic, participants, rounds, history, only}, env,
  fetchImpl)`: validates the topic (400 when empty), resolves the
  speaking order from `ROOM_PARTICIPANTS` (fixed A → B → C, unknown
  ids dropped, empty selection falls back to all three), forces one
  round when `only` is set, cleans history (last 30 turns, max 4000
  chars each), then runs rounds × participants sequentially.
- `buildMessages(topic, transcript, selfId)`: the topic as the opening
  user message, then the transcript as speaker-attributed turns
  ("Gemini: …", "Ca: …"). A turn spoken by the current participant
  is role `assistant`; every other turn is role `user`.
- `roomSystemPrompt(participant, topic)`: tells the model it is
  `{label} (AI {letter})` in a group discussion on the topic, to
  answer the last speaker directly, keep it to 2–4 sentences, and
  never pretend to be another participant.
- Provider calls reuse `callProvider()` from `functions/api/chat.js`
  (the shared `PROVIDERS` table + per-provider callers, with an
  optional system-prompt override). `chat.js` was extended with that
  override and the export; its default behaviour is unchanged.
- A failed turn (HTTP error, timeout, empty reply, missing key) is
  replaced for its slot by the first unused substitute brain
  (Cloudflare → OpenRouter → Nemotron); only when every substitute
  also fails is the slot recorded in `skipped` and the loop
  continues. HTTP 502 only when zero turns were produced.

## Data flow
```
browser ──POST /api/room {topic, participants, rounds, history, only}──▶ Pages Function
   ▲                                                                     │ turns in order
   │ {turns, skipped, latencyMs}                                        ▼
   └────────────── appends turns ◀──── Gemini(A) → Groq(B) → Cohere(C)
                                       (× rounds; failures skipped)
```

## Error handling
- One participant failing is substituted for its slot (Cloudflare →
  OpenRouter → Nemotron, each at most once per round) and recorded in
  `skipped` with `substitutedBy`; the frontend announces it.
- All participants AND all substitutes failing returns HTTP 502 with
  the skipped list; the frontend shows a friendly message and keeps
  the room intact.

## Testing
- `node --check` on `app.js`, `functions/api/chat.js`,
  `functions/api/room.js` (syntax).
- Node harness with a mock `fetch` (`tests/test-room.mjs`): turn
  order A→B→C; history visible to later providers; a failed provider
  is substituted (slot letter kept, substitute's real label shown);
  all three primaries failing still produces three turns from the
  substitutes; a substitute speaks at most once per round; @-mention
  is never substituted; a recovered participant is retried first
  next round; Mistral is never called even if requested; rounds=2
  produces six turns in order; all-failure (primaries + substitutes)
  returns 502.
- Live check after deploy: open the public URL, start a room, send
  one message, confirm three turns appear in order.
