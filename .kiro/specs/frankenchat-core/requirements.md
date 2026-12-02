# FrankenChat Core — Requirements

## Introduction
FrankenChat is a single-page chat app. A visitor opens the public URL,
types a message, and gets an answer from one of six free AI providers.
No sign-up, no API key from the user, no cost.

## Requirements

### Chat
- WHEN a visitor types a message and sends it, THE SYSTEM SHALL POST it to
  `/api/chat` and display the assistant reply in the chat log.
- WHEN the visitor presses Enter, THE SYSTEM SHALL send the message; WHEN
  the visitor presses Shift+Enter, THE SYSTEM SHALL insert a new line
  instead. WHILE an IME composition is in progress, THE SYSTEM SHALL NOT
  send on Enter.
- WHEN a reply is being fetched, THE SYSTEM SHALL disable the send button
  and show a typing indicator.
- WHEN the reply arrives, THE SYSTEM SHALL show which provider answered
  and how long it took, under the message.

### Model picker
- WHEN the visitor picks a brain from the model selector, THE SYSTEM SHALL
  try that provider first and fall back through the chain on failure.
- WHEN "Auto" is selected, THE SYSTEM SHALL try providers in chain order
  (Gemini, Cohere, Groq, Cloudflare, OpenRouter, Nemotron).
- WHEN the visitor changes the model, THE SYSTEM SHALL remember the choice
  in localStorage for the next visit.

### History
- WHEN the visitor reloads the page, THE SYSTEM SHALL restore the previous
  chat from localStorage (last 30 messages).
- WHEN the visitor clicks "Clear chat", THE SYSTEM SHALL delete the stored
  history and show a fresh greeting.
- THE SYSTEM SHALL NOT send chat history to any server other than the
  `/api/chat` proxy that answers the current message.

### Rendering safety
- THE SYSTEM SHALL render model output without `innerHTML` and without
  executing any HTML, script, or event handler contained in the output.
- THE SYSTEM SHALL support a minimal safe subset of markdown in replies:
  `**bold**`, `` `inline code` ``, and ` ```code blocks``` `.

### Accessibility and layout
- WHEN the page is viewed on a phone (360px wide), THE SYSTEM SHALL show
  the full chat without horizontal scrolling.
- THE SYSTEM SHALL label every form control, announce errors and fallback
  notices via live regions, and provide a visible focus indicator.
- WHEN the user prefers reduced motion, THE SYSTEM SHALL disable entry
  animations and the typing-dot animation.
