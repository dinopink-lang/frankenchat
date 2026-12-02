// FrankenChat room-mode tests — mock fetch, no keys, no network.
// Run: node tests/test-room.mjs
import { handleRoom, ROOM_PARTICIPANTS } from "../functions/api/room.js";

const ALL_KEYS = {
  GEMINI_API_KEY: "k-gemini",
  COHERE_API_KEY: "k-cohere",
  GROQ_API_KEY: "k-groq",
  MISTRAL_API_KEY: "k-mistral",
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
  if (url.includes("api.mistral.ai")) return { choices: [{ message: { content: "from mistral" } }] };
  if (url.includes("api.cloudflare.com")) return { result: { response: "from cloudflare" } };
  if (url.includes("openrouter.ai")) return { choices: [{ message: { content: "from openrouter" } }] };
  throw new Error("unexpected url " + url);
}

function makeFetch(failures = {}) {
  const calls = [];
  const fn = async (url, options) => {
    let body = "";
    try { body = options?.body || ""; } catch { /* ignore */ }
    calls.push({ url, body });
    const host = Object.keys(failures).find((h) => url.includes(h));
    if (host) return mockRes(failures[host], { error: { message: "simulated failure" } });
    return mockRes(200, replyFor(url));
  };
  fn.calls = calls;
  return fn;
}

const base = {
  topic: "Apakah AI akan menggantikan manusia?",
  participants: ["gemini", "groq", "cohere"],
  rounds: 1,
  history: [{ role: "user", name: "Ca", text: "Menurut kalian?" }],
};

let pass = 0;
let fail = 0;
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
}

// A: turn order A -> B -> C, one turn each
{
  const f = makeFetch();
  const r = await handleRoom(base, ALL_KEYS, f);
  check("A turn order A-B-C",
    r.turns.map((t) => t.participant).join(",") === "gemini,groq,cohere",
    JSON.stringify(r.turns.map((t) => t.participant)));
  check("A replies in order",
    r.turns.map((t) => t.text).join("|") === "from gemini|from groq|from cohere");
  check("A no skipped", r.skipped.length === 0);
  check("A three provider calls", f.calls.length === 3, `calls=${f.calls.length}`);
}

// B: history is visible to later providers (Groq's call carries Gemini's reply)
{
  const f = makeFetch();
  await handleRoom(base, ALL_KEYS, f);
  const groqCall = f.calls.find((c) => c.url.includes("api.groq.com"));
  check("B groq sees gemini turn",
    groqCall && groqCall.body.includes("from gemini") && groqCall.body.includes("Gemini:"),
    groqCall ? groqCall.body.slice(0, 200) : "no groq call");
  const cohereCall = f.calls.find((c) => c.url.includes("api.cohere.com"));
  check("B cohere sees gemini+groq turns",
    cohereCall && cohereCall.body.includes("from gemini") && cohereCall.body.includes("from groq"),
    cohereCall ? cohereCall.body.slice(0, 200) : "no cohere call");
}

// C: a failed provider is SUBSTITUTED, not skipped silently — the
// first unused substitute (Cloudflare) fills its slot, keeping the
// slot's letter, and the turn carries the substitute's real label.
{
  const f = makeFetch({ "api.groq.com": 500 });
  const r = await handleRoom(base, ALL_KEYS, f);
  check("C groq substituted by cloudflare",
    r.turns.map((t) => t.participant).join(",") === "gemini,cloudflare,cohere",
    JSON.stringify(r.turns.map((t) => t.participant)));
  check("C substitute keeps slot letter, real label",
    r.turns[1].letter === "B" && r.turns[1].label === "Cloudflare Llama 4 Scout 17B",
    JSON.stringify(r.turns[1]));
  check("C skipped lists groq + substitutedBy",
    r.skipped.length === 1 && r.skipped[0].participant === "groq" && r.skipped[0].substitutedBy === "cloudflare",
    JSON.stringify(r.skipped));
}

// D: only (the @-mention case) routes to one AI
{
  const f = makeFetch();
  const r = await handleRoom({ ...base, only: "groq" }, ALL_KEYS, f);
  check("D only groq answers once",
    r.turns.length === 1 && r.turns[0].participant === "groq" && f.calls.length === 1,
    `turns=${r.turns.length} calls=${f.calls.length}`);
}

// E: empty topic -> 400
{
  const f = makeFetch();
  try {
    await handleRoom({ ...base, topic: "   " }, ALL_KEYS, f);
    check("E empty topic 400", false, "no throw");
  } catch (e) {
    check("E empty topic 400", e.status === 400);
  }
}

// F: Mistral is never called, even when requested
{
  const f = makeFetch();
  const r = await handleRoom(
    { ...base, participants: ["gemini", "mistral", "groq", "cohere"] },
    ALL_KEYS, f
  );
  check("F mistral excluded from room",
    !f.calls.some((c) => c.url.includes("api.mistral.ai")) &&
    r.participants.join(",") === "gemini,groq,cohere",
    `participants=${r.participants.join(",")} calls=${f.calls.length}`);
}

// G: rounds=2 -> six turns, A B C A B C, round 2 sees round 1
{
  const f = makeFetch();
  const r = await handleRoom({ ...base, rounds: 2 }, ALL_KEYS, f);
  check("G rounds=2 six turns in order",
    r.turns.map((t) => t.participant).join(",") === "gemini,groq,cohere,gemini,groq,cohere",
    JSON.stringify(r.turns.map((t) => t.participant)));
  const lastGemini = [...f.calls].reverse().find((c) => c.url.includes("generativelanguage"));
  check("G round 2 sees round 1 turns",
    lastGemini && lastGemini.body.includes("from cohere"),
    lastGemini ? lastGemini.body.slice(0, 200) : "no gemini call");
}

// H: all participants AND all substitutes fail -> 502
{
  const f = makeFetch({ generativelanguage: 503, "api.cohere.com": 429, "api.groq.com": 500, "api.cloudflare.com": 500, "openrouter.ai": 429 });
  try {
    await handleRoom(base, ALL_KEYS, f);
    check("H all-fail throws 502", false, "no throw");
  } catch (e) {
    check("H all-fail throws 502", e.status === 502 && e.skipped.length === 3, `status=${e.status} skipped=${e.skipped?.length}`);
  }
}

// I: participant table sanity — exactly A/B/C, no Mistral
check("I three room participants, no mistral",
  ROOM_PARTICIPANTS.map((p) => p.id).join(",") === "gemini,groq,cohere",
  ROOM_PARTICIPANTS.map((p) => p.id).join(","));

// J: rounds clamp — rounds=9 behaves as 3
{
  const f = makeFetch();
  const r = await handleRoom({ ...base, rounds: 9 }, ALL_KEYS, f);
  check("J rounds clamped to 3", r.rounds === 3 && r.turns.length === 9, `rounds=${r.rounds} turns=${r.turns.length}`);
}

// K: all three primaries fail (the 23:25 WITA incident) — substitutes
// fill every slot, the room never goes silent
{
  const f = makeFetch({ generativelanguage: 429, "api.groq.com": 500, "api.cohere.com": 429 });
  const r = await handleRoom(base, ALL_KEYS, f);
  check("K all primaries fail, substitutes speak",
    r.turns.map((t) => t.participant).join(",") === "cloudflare,openrouter,nemotron",
    JSON.stringify(r.turns.map((t) => t.participant)));
  check("K three turns, all substituted",
    r.turns.length === 3 && r.skipped.length === 3 && r.skipped.every((s) => s.substitutedBy),
    `turns=${r.turns.length} skipped=${JSON.stringify(r.skipped)}`);
  check("K substitute labels are real provider labels",
    r.turns.map((t) => t.label).join("|") === "Cloudflare Llama 4 Scout 17B|OpenRouter LFM 3 1.7B|Nemotron 3.5 Lightning",
    JSON.stringify(r.turns.map((t) => t.label)));
  check("K slot letters kept A-B-C",
    r.turns.map((t) => t.letter).join(",") === "A,B,C",
    JSON.stringify(r.turns.map((t) => t.letter)));
}

// L: a substitute speaks at most once per round — two primaries fail,
// the second slot gets the NEXT substitute, not the same one twice
{
  const f = makeFetch({ generativelanguage: 429, "api.groq.com": 500 });
  const r = await handleRoom(base, ALL_KEYS, f);
  check("L substitutes used once each per round",
    r.turns.map((t) => t.participant).join(",") === "cloudflare,openrouter,cohere",
    JSON.stringify(r.turns.map((t) => t.participant)));
}

// M: @-mention (only) is NOT substituted — the visitor asked for one
// specific AI, so a different brain must not answer in its name
{
  const f = makeFetch({ "api.groq.com": 500 });
  try {
    await handleRoom({ ...base, only: "groq" }, ALL_KEYS, f);
    check("M only groq failing throws, no substitute", false, "no throw");
  } catch (e) {
    check("M only groq failing throws, no substitute",
      e.status === 502 && f.calls.length === 1 && !f.calls.some((c) => c.url.includes("cloudflare") || c.url.includes("openrouter")),
      `status=${e.status} calls=${f.calls.length}`);
  }
}

// N: a primary recovers in the next round — substitution is per-round,
// so round 2 tries the original participant first again
{
  let groqCalls = 0;
  const f = makeFetch();
  const origFn = f;
  const countingFetch = async (url, options) => {
    if (url.includes("api.groq.com")) {
      groqCalls++;
      if (groqCalls === 1) return mockRes(500, { error: { message: "simulated failure" } });
    }
    return origFn(url, options);
  };
  countingFetch.calls = f.calls;
  const r = await handleRoom({ ...base, rounds: 2 }, ALL_KEYS, countingFetch);
  check("N round 2 retries the original first",
    r.turns.map((t) => t.participant).join(",") === "gemini,cloudflare,cohere,gemini,groq,cohere",
    JSON.stringify(r.turns.map((t) => t.participant)));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
