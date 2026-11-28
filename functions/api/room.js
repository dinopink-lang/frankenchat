/**
 * FrankenChat — Cloudflare Pages Function: POST /api/room
 *
 * The "Ruang Obrolan AI" (AI discussion room). Several AI participants
 * and the human user share one room and exchange opinions on a topic.
 * Each participant answers in turn, seeing the FULL conversation so
 * far — so replies connect to what the previous speaker said.
 *
 * Room participants (fixed order A → B → C). Mistral is deliberately
 * NOT a participant: its free credit is exhausted (HTTP 402).
 * Keys live only as Cloudflare Pages secrets (env), never in logs.
 *
 * Request:  { topic, participants?, rounds?, history?, only? }
 *   - topic: string, the discussion topic (required)
 *   - participants: ["gemini", "groq", "cohere"] (default: all three;
 *     unknown/dead ids are dropped)
 *   - rounds: 1..3, default 1 — one turn per participant per round
 *   - history: [{ role: "user"|"ai", name, text }] — the room so far
 *   - only: a participant id — when set, only that AI answers once
 *     (the @-mention case)
 *
 * Response: { topic, participants, rounds, turns, skipped, latencyMs }
 *   - turns: [{ participant, provider, label, letter, text, latencyMs }]
 *   - skipped: [{ participant, error }] — a failed brain is skipped,
 *     the room goes on without it (fallback spirit, not fatal)
 * HTTP 502 only when every participant failed and no turn was produced.
 */

import { PROVIDERS, callProvider } from "./chat.js";

/** Room participants in speaking order. Mistral excluded (credit dead). */
export const ROOM_PARTICIPANTS = [
  { id: "gemini", letter: "A", label: "Gemini", envKey: "GEMINI_API_KEY" },
  { id: "groq", letter: "B", label: "Groq", envKey: "GROQ_API_KEY" },
  { id: "cohere", letter: "C", label: "Cohere", envKey: "COHERE_API_KEY" },
];

const MAX_HISTORY_TURNS = 30;
const MAX_ROUNDS = 3;

function roomSystemPrompt(participant, topic) {
  return (
    `You are ${participant.label} (AI ${participant.letter}) taking part in a friendly group ` +
    `discussion with other AI assistants and a human user. ` +
    `The discussion topic is: "${topic}". ` +
    `Read the whole conversation before answering. Respond directly to what the last speaker said, ` +
    `add your own view, and keep it short (2-4 sentences). ` +
    `Never pretend to be another participant or the user.`
  );
}

/** Clean the room history: plain {role, name, text} turns, newest last. */
function cleanHistory(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t) => t && typeof t.text === "string" && t.text.trim() !== "")
    .filter((t) => t.role === "user" || t.role === "ai")
    .map((t) => ({
      role: t.role,
      name: typeof t.name === "string" && t.name.trim() !== "" ? t.name.slice(0, 40) : t.role === "user" ? "Ca" : "AI",
      text: t.text.slice(0, 4000),
    }))
    .slice(-MAX_HISTORY_TURNS);
}

/**
 * Turn the speaker-attributed transcript into provider messages.
 * A turn spoken by the current participant is "assistant"; every other
 * turn (other AIs + the user) is "user", so the model always knows who
 * said what and answers as itself.
 */
function buildMessages(topic, transcript, selfId) {
  const lines = transcript.map((t) => {
    return {
      role: t.role === "ai" && t.participant === selfId ? "assistant" : "user",
      content: `${t.name}: ${t.text}`,
    };
  });
  return [
    { role: "user", content: `Discussion topic: "${topic}"\n\nJoin the discussion below. Answer as yourself.` },
    ...lines,
  ];
}

export async function handleRoom({ topic, participants, rounds, history, only }, env, fetchImpl) {
  const cleanTopic = typeof topic === "string" ? topic.trim().slice(0, 1000) : "";
  if (cleanTopic === "") {
    const err = new Error("No topic provided");
    err.status = 400;
    throw err;
  }

  // Resolve the speaking order: fixed A → B → C, unknown/dead ids dropped.
  let speaking = ROOM_PARTICIPANTS.filter(
    (p) => !participants || participants.includes(p.id)
  );
  if (speaking.length === 0) speaking = [...ROOM_PARTICIPANTS];
  if (only) {
    const single = speaking.find((p) => p.id === only);
    if (!single) {
      const err = new Error(`Unknown or unselected participant: ${only}`);
      err.status = 400;
      throw err;
    }
    speaking = [single];
  }

  const cleanRounds = only ? 1 : Math.min(Math.max(parseInt(rounds, 10) || 1, 1), MAX_ROUNDS);
  const transcript = cleanHistory(history).map((t) => ({
    ...t,
    participant: t.role === "ai" ? t.participant || null : null,
  }));

  const started = Date.now();
  const turns = [];
  const skipped = [];

  for (let round = 0; round < cleanRounds; round++) {
    for (const participant of speaking) {
      if (!env[participant.envKey]) {
        skipped.push({ participant: participant.id, error: "missing API key" });
        continue;
      }
      const turnStarted = Date.now();
      try {
        const messages = buildMessages(cleanTopic, transcript, participant.id);
        const text = await callProvider(
          participant.id,
          messages,
          env,
          fetchImpl,
          roomSystemPrompt(participant, cleanTopic)
        );
        const turn = {
          participant: participant.id,
          provider: participant.id,
          label: participant.label,
          letter: participant.letter,
          text: text.trim(),
          latencyMs: Date.now() - turnStarted,
        };
        turns.push(turn);
        transcript.push({
          role: "ai",
          name: participant.label,
          participant: participant.id,
          text: turn.text,
        });
      } catch (err) {
        // One brain fainting must not kill the room: skip and continue.
        skipped.push({
          participant: participant.id,
          error: String(err.message || err).slice(0, 200),
        });
      }
    }
  }

  if (turns.length === 0) {
    const err = new Error(
      "All room participants failed: " +
        skipped.map((s) => `${s.participant} (${s.error})`).join("; ")
    );
    err.status = 502;
    err.skipped = skipped;
    throw err;
  }

  return {
    topic: cleanTopic,
    participants: speaking.map((p) => p.id),
    rounds: cleanRounds,
    turns,
    skipped,
    latencyMs: Date.now() - started,
  };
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
    const result = await handleRoom(
      {
        topic: body.topic,
        participants: body.participants,
        rounds: body.rounds,
        history: body.history,
        only: body.only || null,
      },
      env,
      fetch
    );
    return Response.json(result, {
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  } catch (err) {
    return Response.json(
      { error: err.message, skipped: err.skipped || [] },
      { status: err.status || 500 }
    );
  }
}

// Re-exported so tests can assert the chain table stays in sync.
export { PROVIDERS };
