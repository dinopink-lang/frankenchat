# Room Mode — Requirements

## Introduction
Room mode ("AI Room") is a second mode of FrankenChat. Instead
of one assistant answering one user, several AI participants (Gemini,
Groq, Cohere) and the user share one room and exchange opinions on a
topic. Each AI answers in turn, seeing the full conversation so far,
so replies connect to what the previous speaker said. The user can
jump in at any time or address one AI directly with an @-mention.
Mistral is NOT a room participant: its free credit is exhausted
(HTTP 402).

## Requirements

### Room
- WHEN the visitor opens the room, THE SYSTEM SHALL show the discussion
  topic as a headline, the participants (Ca + AI A Gemini, AI B Groq,
  AI C Cohere), and the turns so far.
- WHEN the visitor types a topic and starts the room, THE SYSTEM SHALL
  use that topic as the discussion headline.
- WHEN the visitor sends a message before any topic is set, THE SYSTEM
  SHALL use that first message as the topic.
- WHEN the visitor unchecks a participant, THE SYSTEM SHALL exclude
  that AI from the next round; WHEN only one AI is left checked, THE
  SYSTEM SHALL NOT allow unchecking it.
- WHEN the visitor sets the rounds (1–3), THE SYSTEM SHALL run that
  many turns per participant on the next send.

### Turns
- WHEN the visitor sends a message, THE SYSTEM SHALL POST the topic,
  the selected participants, the rounds, and the room history to
  `/api/room`, and THEN append each returned AI turn to the room.
- THE SYSTEM SHALL run the turns in order Gemini (A) → Groq (B) →
  Cohere (C), one turn per participant per round.
- WHEN a participant's provider fails or times out, THE SYSTEM SHALL
  replace it for that slot with the first unused substitute brain
  from the Chat chain (Cloudflare, then OpenRouter, then Nemotron),
  keeping the slot's letter and showing the substitute's real name,
  and THEN tell the visitor which AI was skipped and who answered
  in its place. Only when every substitute also fails SHALL the
  system skip that turn and continue with the next participant.
- WHEN every participant AND every substitute fails, THE SYSTEM SHALL
  show a friendly message and keep the room history intact.
- WHEN the visitor starts a message with @Gemini, @Groq, or @Cohere
  (or @A, @B, @C), THE SYSTEM SHALL ask only that AI to answer once,
  and SHALL NOT substitute a different brain for it.

### History
- WHEN the visitor reloads the page, THE SYSTEM SHALL restore the room
  topic, the selected participants, the rounds, and the room history
  from localStorage.
- WHEN the visitor clicks "Clear room", THE SYSTEM SHALL delete
  the stored room history and topic and show an empty room.
- THE SYSTEM SHALL NOT send room history to any server other than the
  `/api/room` proxy that answers the current round.

### Rendering safety
- THE SYSTEM SHALL render AI turns without `innerHTML` and without
  executing any HTML, script, or event handler contained in the output.
- THE SYSTEM SHALL support the same minimal safe markdown subset as
  chat: `**bold**`, `` `inline code` ``, and ` ```code blocks``` `.

### Design (F-Gelap: simple, elegant, dark)
- THE SYSTEM SHALL use the near-black background (#0c0e09), text
  (#eef4e4), muted text (#a9b39a), and one green accent (#7ee787);
  orange (#ff8c42) only for the user.
- THE SYSTEM SHALL show the topic as a serif headline (Georgia).
- THE SYSTEM SHALL show turns WITHOUT bubble boxes: a name in small
  caps with letter spacing, then the text, separated by thin hairline
  dividers (#232b1c).
- THE SYSTEM SHALL show participants as small initial avatars in
  circles (Ca, A, B, C).
- THE SYSTEM SHALL show the room input as a single thin line with a
  "Send →" text button.

### Accessibility and layout
- WHEN the page is viewed on a phone (360px wide), THE SYSTEM SHALL
  show the full room without horizontal scrolling.
- THE SYSTEM SHALL label every form control, announce errors and
  skipped turns via live regions, and provide a visible focus
  indicator.
- WHEN the user prefers reduced motion, THE SYSTEM SHALL disable entry
  animations.
