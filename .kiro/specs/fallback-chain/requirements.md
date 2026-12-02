# Fallback Chain — Requirements

## Introduction
The fallback chain is the core of FrankenChat: six free AI providers are
tried in a fixed order until one answers. A single provider outage, rate
limit, empty reply, or exhausted free credit must never break the chat.

## Requirements

### Chain order
- THE SYSTEM SHALL try providers in this order: Gemini, Cohere, Groq,
  Cloudflare Workers AI, OpenRouter, Nemotron.
- WHEN the visitor picks a specific brain, THE SYSTEM SHALL try that
  provider first and then continue with the remaining providers in the
  same relative order.

### Failure handling
- WHEN a provider returns a non-2xx status (including 402 payment
  required, 429 rate limited, 503 overloaded), THE SYSTEM SHALL record
  the failure and try the next provider.
- WHEN a provider does not answer within 25 seconds, THE SYSTEM SHALL
  abort that attempt and try the next provider.
- WHEN a provider returns an empty reply, THE SYSTEM SHALL treat it as a
  failure and try the next provider.
- WHEN a provider's API key is missing from the environment, THE SYSTEM
  SHALL skip that provider without attempting a network call.
- WHEN every provider has failed, THE SYSTEM SHALL respond with HTTP 502
  and the list of attempts (provider id + error, no secrets).

### Reporting
- WHEN a provider other than the first tried one answers, THE SYSTEM
  SHALL set `fallbackUsed: true` in the response.
- THE SYSTEM SHALL always include `provider`, `providerLabel`,
  `latencyMs`, and the `attempts` list in a successful response.
- THE SYSTEM SHALL never include an API key, or any part of one, in a
  response, an error message, or a log.

### Provider quirks
- WHEN calling Gemini, THE SYSTEM SHALL set `maxOutputTokens` to at
  least 512, because smaller values return empty replies.
- WHEN calling OpenRouter free models, THE SYSTEM SHALL NOT set
  `max_tokens`, because a small cap makes the reply disappear into
  reasoning tokens.
- WHEN calling Groq, THE SYSTEM SHALL allow a generous completion budget
  (`max_completion_tokens` 2048), because the model reasons first.
