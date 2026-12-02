/**
 * FrankenChat — Cloudflare Pages Function: POST /api/chat
 *
 * One endpoint, six free AI providers, one fallback chain.
 * The browser NEVER sees an API key: keys live only as Cloudflare
 * Pages secrets (env) and are used server-side here.
 *
 * Fallback order (fastest/most reliable first, scarcest last):
 *   Gemini -> Cohere -> Groq -> Cloudflare Workers AI -> OpenRouter -> Nemotron
 *   (Mistral removed 2026-12-02: free credit exhausted, HTTP 402;
 *    new Mistral account needs a paid subscription, HTTP 402.
 *    Nemotron added 2026-12-02 as the 6th brain, free via OpenRouter,
 *    shares the OPENROUTER_API_KEY with the LFM entry.)
 *
 * Response: { reply, provider, providerLabel, fallbackUsed, latencyMs, attempts }
 *   - reply: assistant text
 *   - provider: id of the provider that answered
 *   - fallbackUsed: true when the first tried provider failed
 *   - latencyMs: total server-side time
 *   - attempts: per-provider outcome list (for the UI badge + debugging)
 */

const SYSTEM_PROMPT =
  "You are FrankenChat, a friendly monster stitched together from many free AI brains. " +
  "Answer helpfully and concisely. If you do not know something, say so.";

const PROVIDER_TIMEOUT_MS = 25000;

/** Keep only the last N messages so prompts stay small and fast. */
const MAX_HISTORY_MESSAGES = 12;

function toOpenAICompatible(messages, systemPrompt = SYSTEM_PROMPT) {
  return [{ role: "system", content: systemPrompt }, ...messages];
}

/** Strip anything that is not a plain {role, content} chat turn. */
function cleanMessages(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m) => m && typeof m.content === "string" && m.content.trim() !== "")
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }))
    .slice(-MAX_HISTORY_MESSAGES);
}

async function callJson(url, options, fetchImpl, timeoutMs = PROVIDER_TIMEOUT_MS) {
  const res = await fetchImpl(url, {
    ...options,
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "manual",
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Non-JSON body: keep the raw text for the error message.
  }
  if (!res.ok) {
    const detail =
      (data && (data.error?.message || data.error?.code || data.message)) ||
      text.slice(0, 200) ||
      `HTTP ${res.status}`;
    const err = new Error(`HTTP ${res.status}: ${detail}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function requireReply(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error("Empty reply from provider");
  }
  return value.trim();
}

/* ------------------------------------------------------------------ */
/* Provider callers — each takes (messages, env, fetchImpl) and       */
/* returns the assistant reply text, or throws on any failure.        */
/* ------------------------------------------------------------------ */

async function callGemini(messages, env, fetchImpl, systemPrompt = SYSTEM_PROMPT) {
  // Gemini 3 thinks before answering: maxOutputTokens must be >= 512,
  // otherwise the thinking budget eats the whole reply and it comes back empty.
  const contents = messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));
  const data = await callJson(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { maxOutputTokens: 1024, temperature: 0.7 },
      }),
    },
    fetchImpl
  );
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return requireReply(parts.map((p) => p.text || "").join(""));
}

async function callCohere(messages, env, fetchImpl, systemPrompt = SYSTEM_PROMPT) {
  const data = await callJson(
    "https://api.cohere.com/v2/chat",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.COHERE_API_KEY}`,
      },
      body: JSON.stringify({
        model: "command-a-03-2025",
        messages: toOpenAICompatible(messages, systemPrompt),
        max_tokens: 1024,
        temperature: 0.7,
      }),
    },
    fetchImpl
  );
  const content = data?.message?.content || [];
  return requireReply(
    content.map((c) => (c.type === "text" ? c.text : "")).join("")
  );
}

async function callGroq(messages, env, fetchImpl, systemPrompt = SYSTEM_PROMPT) {
  // gpt-oss is a reasoning model: give it a generous completion budget.
  const data = await callJson(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: "openai/gpt-oss-20b",
        messages: toOpenAICompatible(messages, systemPrompt),
        max_completion_tokens: 2048,
        temperature: 0.7,
      }),
    },
    fetchImpl
  );
  return requireReply(data?.choices?.[0]?.message?.content);
}

async function callCloudflare(messages, env, fetchImpl, systemPrompt = SYSTEM_PROMPT) {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  const data = await callJson(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/meta/llama-4-scout-17b-16e-instruct`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.CLOUDFLARE_API_KEY}`,
      },
      body: JSON.stringify({ messages: toOpenAICompatible(messages, systemPrompt) }),
    },
    fetchImpl
  );
  return requireReply(data?.result?.response);
}

async function callOpenRouter(messages, env, fetchImpl, systemPrompt = SYSTEM_PROMPT) {
  // Free :free models are reasoning models: do NOT set max_tokens,
  // a small cap makes the whole reply disappear into reasoning.
  const data = await callJson(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
        "HTTP-Referer": "https://frankenchat.pages.dev",
        "X-Title": "FrankenChat",
      },
      body: JSON.stringify({
        model: "liquid/lfm-3-1.7b:free",
        messages: toOpenAICompatible(messages, systemPrompt),
      }),
    },
    fetchImpl
  );
  return requireReply(data?.choices?.[0]?.message?.content);
}

async function callNemotron(messages, env, fetchImpl, systemPrompt = SYSTEM_PROMPT) {
  // NVIDIA Nemotron 3.5 Lightning, free via OpenRouter. Same key as the
  // LFM entry (OPENROUTER_API_KEY); the :free models share one daily
  // quota, so this brain sits last in the chain. Also a reasoning model:
  // do NOT set max_tokens.
  const data = await callJson(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
        "HTTP-Referer": "https://frankenchat.pages.dev",
        "X-Title": "FrankenChat",
      },
      body: JSON.stringify({
        model: "nvidia/nemotron-3.5-lightning:free",
        messages: toOpenAICompatible(messages, systemPrompt),
      }),
    },
    fetchImpl
  );
  return requireReply(data?.choices?.[0]?.message?.content);
}

/**
 * Call ONE provider directly (no fallback). Used by the room endpoint,
 * where each participant speaks for itself and a failure means "skip
 * this turn", not "try another brain". `systemPrompt` overrides the
 * default FrankenChat persona for that call.
 */
export async function callProvider(providerId, messages, env, fetchImpl, systemPrompt) {
  const provider = PROVIDERS.find((p) => p.id === providerId);
  if (!provider) throw new Error(`Unknown provider: ${providerId}`);
  if (!env[provider.envKey]) throw new Error(`Missing API key for ${providerId}`);
  return provider.call(messages, env, fetchImpl, systemPrompt);
}

export const PROVIDERS = [
  { id: "gemini", label: "Gemini 3 Flash", model: "gemini-3-flash-preview", envKey: "GEMINI_API_KEY", call: callGemini },
  { id: "cohere", label: "Cohere Command A", model: "command-a-03-2025", envKey: "COHERE_API_KEY", call: callCohere },
  { id: "groq", label: "Groq GPT-OSS 20B", model: "openai/gpt-oss-20b", envKey: "GROQ_API_KEY", call: callGroq },
  { id: "cloudflare", label: "Cloudflare Llama 4 Scout 17B", model: "@cf/meta/llama-4-scout-17b-16e-instruct", envKey: "CLOUDFLARE_API_KEY", call: callCloudflare },
  { id: "openrouter", label: "OpenRouter LFM 3 1.7B", model: "liquid/lfm-3-1.7b:free", envKey: "OPENROUTER_API_KEY", call: callOpenRouter },
  { id: "nemotron", label: "Nemotron 3.5 Lightning", model: "nvidia/nemotron-3.5-lightning:free", envKey: "OPENROUTER_API_KEY", call: callNemotron },
];

/**
 * Try the providers in chain order (preferred first when given).
 * Any failure — HTTP error, timeout, empty reply, missing key — means
 * "try the next brain". Only throws when every provider failed.
 */
export async function handleChat({ messages, preferred }, env, fetchImpl) {
  const clean = cleanMessages(messages);
  if (clean.length === 0) {
    const err = new Error("No messages provided");
    err.status = 400;
    throw err;
  }
  const started = Date.now();
  const order = [...PROVIDERS];
  if (preferred) {
    const idx = order.findIndex((p) => p.id === preferred);
    if (idx > 0) {
      const [first] = order.splice(idx, 1);
      order.unshift(first);
    }
  }
  const attempts = [];
  for (const provider of order) {
    if (!env[provider.envKey]) {
      attempts.push({ provider: provider.id, ok: false, error: "missing API key" });
      continue;
    }
    try {
      const reply = await provider.call(clean, env, fetchImpl);
      return {
        reply,
        provider: provider.id,
        providerLabel: provider.label,
        // Any earlier failure (HTTP error, empty reply, or a missing key
        // for the visitor's picked brain) means a fallback happened —
        // even when the winner is the first provider that *has* a key.
        fallbackUsed: attempts.length > 0,
        latencyMs: Date.now() - started,
        attempts,
      };
    } catch (err) {
      attempts.push({
        provider: provider.id,
        ok: false,
        error: String(err.message || err).slice(0, 200),
      });
      console.error("FrankenChat provider failed:", provider.id, err.message);
    }
  }
  const err = new Error(
    "All providers failed: " +
      attempts.map((a) => `${a.provider} (${a.error})`).join("; ")
  );
  err.status = 502;
  err.attempts = attempts;
  throw err;
}

/* Cloudflare Pages Function entry point. */
export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    });
  }
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  try {
    const result = await handleChat(
      { messages: body.messages, preferred: body.model || null },
      env,
      fetch
    );
    return Response.json(result, {
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  } catch (err) {
    return Response.json(
      { error: err.message, attempts: err.attempts || [] },
      { status: err.status || 500 }
    );
  }
}
