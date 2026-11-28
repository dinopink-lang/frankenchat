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
      showToast(`First brain fainted — ${data.providerLabel || data.provider} took over. No action needed.`);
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
