// FrankenChat fallback-chain tests — mock fetch, no keys, no network.
// Run: node tests/test-chat.mjs
import { handleChat, PROVIDERS } from "../functions/api/chat.js";

const ALL_KEYS = {
  GEMINI_API_KEY: "k-gemini",
  COHERE_API_KEY: "k-cohere",
  GROQ_API_KEY: "k-groq",
  CLOUDFLARE_API_KEY: "k-cf",
  CLOUDFLARE_ACCOUNT_ID: "acc123",
  OPENROUTER_API_KEY: "k-or",
};

function mockRes(status, json) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(json),
  };
}

function replyFor(url) {
  if (url.includes("generativelanguage")) return { candidates: [{ content: { parts: [{ text: "from gemini" }] } }] };
  if (url.includes("api.cohere.com")) return { message: { content: [{ type: "text", text: "from cohere" }] } };
  if (url.includes("api.groq.com")) return { choices: [{ message: { content: "from groq" } }] };
  if (url.includes("api.cloudflare.com")) return { result: { response: "from cloudflare" } };
  if (url.includes("openrouter.ai")) return { choices: [{ message: { content: "from openrouter" } }] };
  throw new Error("unexpected url " + url);
}

function makeFetch(failures = {}, emptyFor = []) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const host = Object.keys(failures).find((h) => url.includes(h));
    if (host) return mockRes(failures[host], { error: { message: "simulated failure" } });
    if (emptyFor.some((h) => url.includes(h))) return mockRes(200, replyFor(url) && emptyReply(url));
    return mockRes(200, replyFor(url));
  };
  fn.calls = calls;
  return fn;
}

function emptyReply(url) {
  if (url.includes("generativelanguage")) return { candidates: [{ content: { parts: [{ text: "   " }] } }] };
  if (url.includes("api.cohere.com")) return { message: { content: [{ type: "text", text: "" }] } };
  return { choices: [{ message: { content: "" } }] };
}

const msgs = [{ role: "user", content: "hello" }];
let pass = 0;
let fail = 0;
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
}

// A: Gemini 503 -> Cohere answers, fallbackUsed true
{
  const f = makeFetch({ generativelanguage: 503 });
  const r = await handleChat({ messages: msgs, preferred: null }, ALL_KEYS, f);
  check("A fallback gemini->cohere", r.provider === "cohere" && r.reply === "from cohere" && r.fallbackUsed === true, JSON.stringify(r));
  check("A attempts recorded", r.attempts.length === 1 && r.attempts[0].provider === "gemini");
}

// B: all providers fail -> 502
{
  const f = makeFetch({ generativelanguage: 503, "api.cohere.com": 429, "api.groq.com": 500, "api.cloudflare.com": 500, "openrouter.ai": 429 });
  try {
    await handleChat({ messages: msgs, preferred: null }, ALL_KEYS, f);
    check("B all-fail throws 502", false, "no throw");
  } catch (e) {
    check("B all-fail throws 502", e.status === 502 && e.attempts.length === 6, `status=${e.status} attempts=${e.attempts?.length}`);
  }
}

// C: missing keys -> skipped without network call
{
  const env = { COHERE_API_KEY: "k-cohere" };
  const f = makeFetch();
  const r = await handleChat({ messages: msgs, preferred: null }, env, f);
  check("C missing keys skipped", r.provider === "cohere" && f.calls.length === 1 && f.calls[0].includes("api.cohere.com"), `calls=${f.calls.length}`);
}

// D: preferred provider works -> no fallback
{
  const f = makeFetch();
  const r = await handleChat({ messages: msgs, preferred: "groq" }, ALL_KEYS, f);
  check("D preferred groq first", r.provider === "groq" && r.fallbackUsed === false && f.calls.length === 1, JSON.stringify(r.provider));
}

// E: empty reply treated as failure -> next answers
{
  const f = makeFetch({}, ["generativelanguage"]);
  const r = await handleChat({ messages: msgs, preferred: null }, ALL_KEYS, f);
  check("E empty reply falls through", r.provider === "cohere" && r.fallbackUsed === true, JSON.stringify(r));
}

// F: empty messages -> 400
{
  const f = makeFetch();
  try {
    await handleChat({ messages: [], preferred: null }, ALL_KEYS, f);
    check("F empty messages 400", false, "no throw");
  } catch (e) {
    check("F empty messages 400", e.status === 400);
  }
}

// H: picked brain has no key -> next brain answers, fallbackUsed true
{
  const env = { GEMINI_API_KEY: "k-gemini" };
  const f = makeFetch();
  const r = await handleChat({ messages: msgs, preferred: "nemotron" }, env, f);
  check("H picked brain missing key falls back", r.provider === "gemini" && r.fallbackUsed === true && r.attempts[0].provider === "nemotron", JSON.stringify(r));
}

// G: provider table sanity — 6 providers, chain order as designed
check("G six providers in order",
  PROVIDERS.map((p) => p.id).join(",") === "gemini,cohere,groq,cloudflare,openrouter,nemotron",
  PROVIDERS.map((p) => p.id).join(","));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
