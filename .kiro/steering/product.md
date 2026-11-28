# FrankenChat — Product Steering

## What this is
FrankenChat is a Kiroween 2026 (Frankenstein category) entry: one chat page
stitched together from **six free AI providers**. The user asks once; the app
answers with the first provider that is awake. If that provider fails, times
out, or is out of credits, the next brain takes over automatically and the
user is told with a toast — no retry button, no setup, no sign-up, no cost.

## Who it is for
- Anyone who wants to chat with AI without paying, signing up, or pasting
  an API key anywhere.
- Kiroween judges, who open a public URL and immediately see it work.

## Core promises
1. **It just works.** Open the URL, type, get an answer. No accounts, no keys.
2. **It survives failure.** One dead provider must never mean a dead app.
   The fallback chain is the product, not an afterthought.
3. **It is honest.** Every answer is labelled with the brain that wrote it,
   plus how long it took. Fallbacks are announced, never hidden.
4. **It is safe.** API keys live only as Cloudflare secrets, server-side.
   Model output is untrusted text and is rendered without `innerHTML`.

## Non-goals (do not build these)
- User accounts, login, or server-side history storage.
- Paid models, or any feature that costs the user money.
- A second product (image generation, voice, etc.). One chat, done well.
- Storing chat history anywhere except the user's own browser (localStorage).

## Tone and theme
Halloween / Frankenstein, but polished: dark background, monster green,
pumpkin orange, ghost purple. Playful copy ("It's alive!", "brains"), never
gory, never scary. Interface language is English so judges can use it.
