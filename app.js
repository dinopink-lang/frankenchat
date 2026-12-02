/* FrankenChat frontend — vanilla JS, no framework, no build step.
 *
 * Safety rule (Modern Web Guidance: sanitize-untrusted-html):
 * model output is UNTRUSTED. We never use innerHTML with it. Replies are
 * rendered as DOM nodes built from text nodes only, with a tiny safe
 * subset of markdown (**bold**, `code`, ```blocks```) applied structurally.
 */

"use strict";

const API_URL = "/api/chat";
const HISTORY_KEY = "frankenchat-history-v1";
const MODEL_KEY = "frankenchat-model-v1";
const MAX_STORED_MESSAGES = 30;

const chatLog = document.getElementById("chat-log");
const statusLine = document.getElementById("status-line");
const composer = document.getElementById("composer");
const input = document.getElementById("composer-input");
const sendBtn = document.getElementById("send-btn");
const modelSelect = document.getElementById("model-select");
const clearBtn = document.getElementById("clear-btn");
const toastRegion = document.getElementById("toast-region");

let history = loadHistory(); // [{role, content}] — user + assistant turns only
let busy = false;

/* ---------------- safe rendering ---------------- */

// Render inline markdown (**bold**, `code`) into `parent` using text nodes only.
function renderInline(text, parent) {
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) parent.appendChild(document.createTextNode(text.slice(last, match.index)));
    const token = match[0];
    if (token.startsWith("**")) {
      const strong = document.createElement("strong");
      strong.textContent = token.slice(2, -2);
      parent.appendChild(strong);
    } else {
      const code = document.createElement("code");
      code.textContent = token.slice(1, -1);
      parent.appendChild(code);
    }
    last = match.index + token.length;
  }
  if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
}

// Render a reply: ```code blocks``` become <pre><code>, other lines become <p>.
function renderReply(text, container) {
  const parts = text.split(/```/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = part.replace(/^\w+\n/, ""); // drop optional language tag
      pre.appendChild(code);
      container.appendChild(pre);
      return;
    }
    part.split(/\n{2,}/).forEach((chunk) => {
      const trimmed = chunk.trim();
      if (!trimmed) return;
      const p = document.createElement("p");
      trimmed.split("\n").forEach((line, j) => {
        if (j > 0) p.appendChild(document.createElement("br"));
        renderInline(line, p);
      });
      container.appendChild(p);
    });
  });
}

function addMessage(role, text, meta) {
  const article = document.createElement("article");
  article.className = `msg ${role}`;
  const roleEl = document.createElement("p");
  roleEl.className = "msg-role";
  roleEl.textContent = role === "user" ? "You" : "FrankenChat";
  const body = document.createElement("div");
  body.className = "msg-body";
  if (role === "assistant") renderReply(text, body);
  else {
    const p = document.createElement("p");
    p.textContent = text;
    body.appendChild(p);
  }
  article.append(roleEl, body);
  if (meta) {
    const metaEl = document.createElement("p");
    metaEl.className = "msg-meta";
    metaEl.textContent = meta;
    article.appendChild(metaEl);
  }
  chatLog.appendChild(article);
  article.scrollIntoView({ behavior: "smooth", block: "end" });
  return article;
}

function showToast(message) {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  toastRegion.appendChild(toast);
  window.setTimeout(() => toast.remove(), 6000);
}

function setBusy(value) {
  busy = value;
  sendBtn.disabled = value;
  input.disabled = value;
  if (!value) input.focus();
}

/* ---------------- history ---------------- */

function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((m) => m && (m.role === "user" || m.role === "assistant")) : [];
  } catch {
    return [];
  }
}

function saveHistory() {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-MAX_STORED_MESSAGES)));
  } catch {
    // Storage full or blocked: chat still works, it just won't persist.
  }
}

function restoreHistory() {
  // Drop the built-in greeting bubble once real history exists.
  if (history.length > 0) chatLog.replaceChildren();
  history.forEach((m) => addMessage(m.role, m.content));
}

/* ---------------- chat flow ---------------- */

async function sendMessage(event) {
  event.preventDefault();
  if (busy) return;
  const text = input.value.trim();
  if (!text) return;

  const model = modelSelect.value === "auto" ? null : modelSelect.value;
  const messages = [...history, { role: "user", content: text }];

  addMessage("user", text);
  history.push({ role: "user", content: text });
  saveHistory();
  input.value = "";
  setBusy(true);
  statusLine.textContent = "The monster is thinking…";

  // Typing indicator.
  const typing = document.createElement("article");
  typing.className = "msg assistant";
  const dots = document.createElement("span");
  dots.className = "typing";
  dots.setAttribute("aria-label", "FrankenChat is typing");
  dots.append(document.createElement("i"), document.createElement("i"), document.createElement("i"));
  typing.appendChild(dots);
  chatLog.appendChild(typing);
  typing.scrollIntoView({ behavior: "smooth", block: "end" });

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages, model }),
    });
    const data = await res.json();
    typing.remove();
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);

    const latency = data.latencyMs != null ? `${(data.latencyMs / 1000).toFixed(1)}s` : "";
    const meta = `Answered by ${data.providerLabel || data.provider}${latency ? ` · ${latency}` : ""}`;
    addMessage("assistant", data.reply, meta);
    history.push({ role: "assistant", content: data.reply });
    saveHistory();

    if (data.fallbackUsed) {
      showToast(`First brain fainted — ${data.providerLabel || data.provider} took over. Debug: ${(data.attempts || []).map((a) => a.provider + ": " + a.error).join(" | ")}`);
      statusLine.textContent = `Fallback used: answered by ${data.providerLabel || data.provider}.`;
    } else {
      statusLine.textContent = `Answered by ${data.providerLabel || data.provider}${latency ? ` in ${latency}` : ""}.`;
    }
  } catch (err) {
    typing.remove();
    addMessage("assistant", "All six brains fainted at once. Please wait a moment and try again — the monster usually wakes up fast.");
    statusLine.textContent = `Error: ${err.message}`;
  } finally {
    setBusy(false);
  }
}

/* Enter sends; Shift+Enter makes a new line. IME-safe: while composing
   (e.isComposing or keyCode 229) Enter must NOT send. */
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    composer.requestSubmit();
  }
});

composer.addEventListener("submit", sendMessage);

clearBtn.addEventListener("click", () => {
  history = [];
  saveHistory();
  chatLog.replaceChildren();
  addMessage("assistant", "Fresh brain, fresh start. Ask me anything.");
  statusLine.textContent = "Chat cleared. Ready.";
});

modelSelect.addEventListener("change", () => {
  try {
    localStorage.setItem(MODEL_KEY, modelSelect.value);
  } catch { /* ignore */ }
});

// Restore saved model choice + history.
try {
  const savedModel = localStorage.getItem(MODEL_KEY);
  if (savedModel && [...modelSelect.options].some((o) => o.value === savedModel)) {
    modelSelect.value = savedModel;
  }
} catch { /* ignore */ }
restoreHistory();

/* ---------------- room mode (AI Room) ---------------- */
/* Same safe-rendering rule as chat: model output is rendered with
   renderReply() (DOM nodes + textContent only), never innerHTML. */

const ROOM_API_URL = "/api/room";
const ROOM_HISTORY_KEY = "frankenchat-room-v1";
const ROOM_TOPIC_KEY = "frankenchat-room-topic-v1";
const ROOM_PARTICIPANTS_KEY = "frankenchat-room-participants-v1";
const ROOM_ROUNDS_KEY = "frankenchat-room-rounds-v1";
const ROOM_MODE_KEY = "frankenchat-mode-v1";
const MAX_ROOM_TURNS = 60;

const ROOM_AIS = [
  { id: "gemini", letter: "A", label: "Gemini" },
  { id: "groq", letter: "B", label: "Groq" },
  { id: "cohere", letter: "C", label: "Cohere" },
];

/* Per-participant name-box colors, user-customizable (preset swatches only).
   Defaults: Ca orange, Gemini green, Groq purple, Cohere sky. The choice is
   saved in localStorage so the room keeps the user's palette. */
const ROOM_COLOR_PRESETS = ["#7ee787", "#a78bfa", "#7dd3fc", "#ff8c42", "#f778ba", "#e3b341"];
const ROOM_COLOR_DEFAULTS = { user: "#ff8c42", gemini: "#7ee787", groq: "#a78bfa", cohere: "#7dd3fc" };
const ROOM_COLORS_KEY = "frankenchat-room-colors-v1";

function loadRoomColors() {
  const colors = { ...ROOM_COLOR_DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(ROOM_COLORS_KEY) || "null");
    if (saved && typeof saved === "object") {
      for (const id of Object.keys(colors)) {
        if (typeof saved[id] === "string" && ROOM_COLOR_PRESETS.includes(saved[id])) colors[id] = saved[id];
      }
    }
  } catch { /* ignore */ }
  return colors;
}

let roomColors = loadRoomColors();
let colorPickerPerson = "user"; // the person the shared picker currently colors

function saveRoomColors() {
  try { localStorage.setItem(ROOM_COLORS_KEY, JSON.stringify(roomColors)); } catch { /* ignore */ }
}

function roomColorFor(id) {
  return roomColors[id] || ROOM_COLOR_DEFAULTS[id] || ROOM_COLOR_DEFAULTS.gemini;
}

function applyRoomColors() {
  // Avatars in the participant row.
  document.querySelectorAll(".room-person").forEach((person) => {
    const box = person.querySelector("input.room-participant");
    const id = box ? box.value : "user";
    const avatar = person.querySelector(".room-avatar");
    if (avatar) {
      const color = roomColorFor(id);
      avatar.style.borderColor = color;
      avatar.style.color = color;
    }
  });
  // Name boxes of turns already on screen.
  roomLog.querySelectorAll(".room-who").forEach((who) => {
    const id = who.classList.contains("you") ? "user"
      : who.classList.contains("gemini") ? "gemini"
      : who.classList.contains("groq") ? "groq"
      : who.classList.contains("cohere") ? "cohere" : null;
    if (!id) return;
    const color = roomColorFor(id);
    who.style.borderColor = color;
    const em = who.querySelector("em");
    if (em) em.style.color = color;
  });
  // Mark the selected dot in the shared picker.
  document.querySelectorAll(".room-color-dot").forEach((dot) => {
    dot.setAttribute("aria-pressed", String(roomColors[colorPickerPerson] === dot.dataset.color));
  });
}

function buildRoomColorPickers() {
  const wrap = document.getElementById("room-colors");
  if (!wrap) return;
  wrap.replaceChildren();
  // One shared picker: pick the person first, then the color.
  const people = [{ id: "user", label: "Ca" }, ...ROOM_AIS.map((a) => ({ id: a.id, label: a.label }))];
  const personRow = document.createElement("div");
  personRow.className = "room-color-people";
  for (const person of people) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "room-color-person";
    btn.dataset.person = person.id;
    btn.textContent = person.label;
    btn.setAttribute("aria-pressed", String(colorPickerPerson === person.id));
    btn.addEventListener("click", () => {
      colorPickerPerson = person.id;
      wrap.querySelectorAll(".room-color-person").forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.person === colorPickerPerson)));
      applyRoomColors();
    });
    personRow.appendChild(btn);
  }
  wrap.appendChild(personRow);
  const dots = document.createElement("div");
  dots.className = "room-color-dots";
  for (const color of ROOM_COLOR_PRESETS) {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = "room-color-dot";
    dot.dataset.color = color;
    dot.style.backgroundColor = color;
    dot.setAttribute("aria-label", `Color: ${color}`);
    dot.setAttribute("aria-pressed", String(roomColors[colorPickerPerson] === color));
    dot.addEventListener("click", () => {
      roomColors[colorPickerPerson] = color;
      saveRoomColors();
      applyRoomColors();
    });
    dots.appendChild(dot);
  }
  wrap.appendChild(dots);
}

const chatMain = document.querySelector("main.chat-wrap");
const roomWrap = document.getElementById("room-wrap");
const modeChatBtn = document.getElementById("mode-chat-btn");
const modeRoomBtn = document.getElementById("mode-room-btn");
const roomLog = document.getElementById("room-log");
const roomStatus = document.getElementById("room-status");
const roomTopicHeadline = document.getElementById("room-topic-headline");
const roomTopicInput = document.getElementById("room-topic-input");
const roomStartBtn = document.getElementById("room-start-btn");
const roomComposer = document.getElementById("room-composer");
const roomInput = document.getElementById("room-input");
const roomSendBtn = document.getElementById("room-send-btn");
const roomRounds = document.getElementById("room-rounds");
const roomClearBtn = document.getElementById("room-clear-btn");
const roomCheckboxes = [...document.querySelectorAll(".room-participant")];

let roomTopic = "";
let roomHistory = []; // [{role: "user"|"ai", name, text, participant?}]
let roomBusy = false;

function roomLabel(id) {
  const ai = ROOM_AIS.find((a) => a.id === id);
  return ai ? ai.label : id;
}

/* Parse a leading @-mention: "@Gemini ..." / "@B ..." → only that AI answers.
   Returns { only: participantId|null, text } with the mention stripped. */
function parseMention(raw) {
  const match = raw.match(/^@([A-Za-z]+)\s+([\s\S]*)$/);
  if (!match) return { only: null, text: raw };
  const word = match[1].toLowerCase();
  const ai = ROOM_AIS.find(
    (a) => a.label.toLowerCase() === word || a.letter.toLowerCase() === word
  );
  if (!ai || match[2].trim() === "") return { only: null, text: raw };
  return { only: ai.id, text: match[2].trim() };
}

function selectedParticipants() {
  return roomCheckboxes.filter((c) => c.checked).map((c) => c.value);
}

function saveRoomState() {
  try {
    localStorage.setItem(ROOM_HISTORY_KEY, JSON.stringify(roomHistory.slice(-MAX_ROOM_TURNS)));
    localStorage.setItem(ROOM_TOPIC_KEY, roomTopic);
    localStorage.setItem(ROOM_PARTICIPANTS_KEY, JSON.stringify(selectedParticipants()));
    localStorage.setItem(ROOM_ROUNDS_KEY, roomRounds.value);
  } catch { /* storage full/blocked: room still works, it just won't persist */ }
}

function loadRoomState() {
  try {
    const raw = JSON.parse(localStorage.getItem(ROOM_HISTORY_KEY) || "[]");
    roomHistory = Array.isArray(raw)
      ? raw.filter((t) => t && typeof t.text === "string" && (t.role === "user" || t.role === "ai"))
      : [];
  } catch { roomHistory = []; }
  try {
    roomTopic = localStorage.getItem(ROOM_TOPIC_KEY) || "";
    const saved = JSON.parse(localStorage.getItem(ROOM_PARTICIPANTS_KEY) || "null");
    if (Array.isArray(saved) && saved.length > 0) {
      roomCheckboxes.forEach((c) => { c.checked = saved.includes(c.value); });
    }
    const rounds = localStorage.getItem(ROOM_ROUNDS_KEY);
    if (rounds && [...roomRounds.options].some((o) => o.value === rounds)) roomRounds.value = rounds;
  } catch { /* ignore */ }
}

function setRoomTopic(topic) {
  roomTopic = topic.trim().slice(0, 200);
  roomTopicHeadline.textContent = roomTopic || "No topic yet";
  roomTopicInput.value = roomTopic;
  saveRoomState();
}

function addRoomTurn(turn) {
  const isUser = turn.role === "user";
  const div = document.createElement("div");
  div.className = `room-turn${isUser ? " you" : ""}`;
  const who = document.createElement("p");
  who.className = `room-who${isUser ? " you" : turn.participant ? ` ${turn.participant}` : ""}`;
  const em = document.createElement("em");
  em.textContent = isUser ? "Ca" : turn.name;
  who.appendChild(em);
  const suffix = isUser ? " · you" : turn.letter ? ` · AI ${turn.letter}` : "";
  if (suffix) who.appendChild(document.createTextNode(suffix));
  const colorId = isUser ? "user" : turn.participant;
  if (colorId && roomColors[colorId]) {
    who.style.borderColor = roomColors[colorId];
    em.style.color = roomColors[colorId];
  }
  const body = document.createElement("div");
  body.className = "room-body";
  if (isUser) {
    const p = document.createElement("p");
    p.textContent = turn.text;
    body.appendChild(p);
  } else {
    renderReply(turn.text, body);
  }
  div.append(who, body);
  if (turn.latencyMs != null) {
    const meta = document.createElement("p");
    meta.className = "room-turn-meta";
    meta.textContent = `${(turn.latencyMs / 1000).toFixed(1)}s`;
    div.appendChild(meta);
  }
  roomLog.appendChild(div);
  div.scrollIntoView({ behavior: "smooth", block: "end" });
  return div;
}

function restoreRoom() {
  roomLog.replaceChildren();
  roomTopicHeadline.textContent = roomTopic || "No topic yet";
  roomTopicInput.value = roomTopic;
  roomHistory.forEach((t) => addRoomTurn(t));
  if (roomHistory.length === 0) {
    roomStatus.textContent = roomTopic
      ? "Room ready. Send your first opinion."
      : "Type a topic, then send your opinion.";
  } else {
    roomStatus.textContent = `Room: ${roomHistory.length} turns so far.`;
  }
}

function setRoomBusy(value) {
  roomBusy = value;
  roomSendBtn.disabled = value;
  roomInput.disabled = value;
  roomStartBtn.disabled = value;
  if (!value) roomInput.focus();
}

async function sendRoomMessage(event) {
  event.preventDefault();
  if (roomBusy) return;
  const raw = roomInput.value.trim();
  if (!raw) return;
  const { only, text } = parseMention(raw);

  // First message without a topic becomes the topic (and the opener).
  if (!roomTopic) setRoomTopic(text);

  const participants = only ? [only] : selectedParticipants();
  const rounds = only ? 1 : parseInt(roomRounds.value, 10) || 1;
  const historyForApi = roomHistory.map((t) => ({
    role: t.role,
    name: t.name,
    text: t.text,
    ...(t.participant ? { participant: t.participant } : {}),
  }));

  const userTurn = { role: "user", name: "Ca", text };
  addRoomTurn(userTurn);
  roomHistory.push(userTurn);
  saveRoomState();
  roomInput.value = "";
  setRoomBusy(true);
  roomStatus.textContent = only
    ? `${roomLabel(only)} is answering…`
    : "The AIs are discussing…";

  try {
    const res = await fetch(ROOM_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic: roomTopic,
        participants,
        rounds,
        history: historyForApi,
        only,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);

    data.turns.forEach((turn) => {
      const roomTurn = {
        role: "ai",
        name: turn.label,
        letter: turn.letter,
        participant: turn.participant,
        text: turn.text,
        latencyMs: turn.latencyMs,
      };
      addRoomTurn(roomTurn);
      roomHistory.push({ role: "ai", name: turn.label, participant: turn.participant, text: turn.text });
    });
    saveRoomState();

    const names = data.turns.map((t) => t.label).join(", ");
    if (data.skipped && data.skipped.length > 0) {
      const skippedNames = data.skipped.map((s) => roomLabel(s.participant)).join(", ");
      showToast(`${skippedNames} didn't answer this time — the room keeps going.`);
      roomStatus.textContent = `Answered by ${names}. ${skippedNames} skipped.`;
    } else {
      roomStatus.textContent = `Answered by ${names}. Your turn.`;
    }
  } catch (err) {
    addRoomTurn({
      role: "ai",
      name: "Room",
      letter: "",
      text: "All AIs in the room went silent at once. Wait a moment, then try sending again.",
    });
    roomStatus.textContent = `Error: ${err.message}`;
  } finally {
    setRoomBusy(false);
  }
}

roomComposer.addEventListener("submit", sendRoomMessage);

/* Enter sends; Shift+Enter makes a new line. IME-safe. */
roomInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    roomComposer.requestSubmit();
  }
});

roomStartBtn.addEventListener("click", () => {
  const topic = roomTopicInput.value.trim();
  if (!topic) {
    roomStatus.textContent = "Type a topic first before starting.";
    roomTopicInput.focus();
    return;
  }
  setRoomTopic(topic);
  roomStatus.textContent = "Room opened. Send your first opinion.";
  roomInput.focus();
});

roomCheckboxes.forEach((box) => {
  box.addEventListener("change", () => {
    // At least one AI must stay in the room.
    if (selectedParticipants().length === 0) {
      box.checked = true;
      showToast("At least one AI must be in the room.");
      return;
    }
    saveRoomState();
  });
});

roomRounds.addEventListener("change", saveRoomState);

roomClearBtn.addEventListener("click", () => {
  roomHistory = [];
  setRoomTopic("");
  roomLog.replaceChildren();
  saveRoomState();
  roomStatus.textContent = "Room cleared. Type a new topic to start again.";
});

/* ---------------- mode toggle ---------------- */

function setMode(mode) {
  const isRoom = mode === "room";
  chatMain.hidden = isRoom;
  roomWrap.hidden = !isRoom;
  document.body.classList.toggle("room-mode", isRoom);
  modeChatBtn.classList.toggle("active", !isRoom);
  modeRoomBtn.classList.toggle("active", isRoom);
  modeChatBtn.setAttribute("aria-pressed", String(!isRoom));
  modeRoomBtn.setAttribute("aria-pressed", String(isRoom));
  try { localStorage.setItem(ROOM_MODE_KEY, mode); } catch { /* ignore */ }
  if (isRoom) restoreRoom();
}

modeChatBtn.addEventListener("click", () => setMode("chat"));
modeRoomBtn.addEventListener("click", () => setMode("room"));

// Restore room state + last used mode.
loadRoomState();
buildRoomColorPickers();
applyRoomColors();

// The color picker row stays hidden until the user opens it.
const roomColorsToggle = document.getElementById("room-colors-toggle");
const roomColorsWrap = document.getElementById("room-colors");
if (roomColorsToggle && roomColorsWrap) {
  roomColorsToggle.addEventListener("click", () => {
    const open = roomColorsWrap.hidden;
    roomColorsWrap.hidden = !open;
    roomColorsToggle.setAttribute("aria-expanded", String(open));
  });
}
try {
  if (localStorage.getItem(ROOM_MODE_KEY) === "room") setMode("room");
} catch { /* ignore */ }
