import { renderMarkdown } from "./markdown.js";
import { OllamaClient, OllamaError, tokensPerSecond } from "./ollama.js";
import { Store } from "./store.js";

const $ = (id) => document.getElementById(id);
const el = {
  list: $("conversation-list"),
  newChat: $("new-chat"),
  connection: $("connection"),
  model: $("model-select"),
  messages: $("messages"),
  empty: $("empty-state"),
  composer: $("composer"),
  prompt: $("prompt"),
  send: $("send"),
  stop: $("stop"),
  stats: $("stats"),
  exportChat: $("export-chat"),
  openSettings: $("open-settings"),
  dialog: $("settings-dialog"),
  url: $("setting-url"),
  system: $("setting-system"),
  temperature: $("setting-temperature"),
  temperatureValue: $("temperature-value"),
};

const store = new Store(window.localStorage);
let settings = store.loadSettings();
let client = new OllamaClient(settings.baseUrl);
let current = null;      // active conversation
let controller = null;   // AbortController of the running request

/* ---------- rendering ---------- */

function messageNode(role, content) {
  const wrapper = document.createElement("article");
  wrapper.className = `message ${role}`;
  const label = document.createElement("div");
  label.className = "role";
  label.textContent = role === "user" ? "You" : role === "error" ? "Error" : "Assistant";
  const body = document.createElement("div");
  body.className = "content";
  wrapper.append(label, body);
  setContent(body, role, content);
  return wrapper;
}

function setContent(body, role, content) {
  if (role === "assistant") {
    body.innerHTML = renderMarkdown(content); // renderMarkdown escapes all input
    addCopyButtons(body);
  } else {
    body.textContent = content;
  }
}

function addCopyButtons(container) {
  for (const pre of container.querySelectorAll("pre")) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy-code";
    button.textContent = "Copy";
    button.addEventListener("click", async () => {
      await navigator.clipboard.writeText(pre.querySelector("code").textContent);
      button.textContent = "Copied";
      setTimeout(() => { button.textContent = "Copy"; }, 1500);
    });
    pre.append(button);
  }
}

function renderMessages() {
  el.messages.replaceChildren();
  if (!current || current.messages.length === 0) {
    el.messages.append(el.empty);
    return;
  }
  for (const m of current.messages) el.messages.append(messageNode(m.role, m.content));
  scrollToBottom();
}

function renderConversationList() {
  el.list.replaceChildren();
  for (const convo of store.list()) {
    const item = document.createElement("li");
    item.classList.toggle("active", convo.id === current?.id);

    const open = document.createElement("button");
    open.type = "button";
    open.className = "open";
    open.textContent = convo.title;
    open.title = convo.title;
    open.addEventListener("click", () => openConversation(convo.id));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete";
    remove.textContent = "Delete";
    remove.setAttribute("aria-label", `Delete ${convo.title}`);
    remove.addEventListener("click", () => deleteConversation(convo.id));

    item.append(open, remove);
    el.list.append(item);
  }
}

function scrollToBottom() {
  el.messages.scrollTop = el.messages.scrollHeight;
}

function setBusy(busy) {
  el.send.hidden = busy;
  el.stop.hidden = !busy;
  el.prompt.disabled = busy;
  el.model.disabled = busy;
}

function setConnection(state, text) {
  el.connection.dataset.state = state;
  el.connection.textContent = text;
}

/* ---------- actions ---------- */

async function loadModels() {
  try {
    const models = await client.listModels();
    el.model.replaceChildren(...models.map((name) => new Option(name, name)));
    if (models.length === 0) {
      setConnection("error", "Connected, but no models installed");
      return;
    }
    const preferred = models.includes(settings.model) ? settings.model : models[0];
    el.model.value = preferred;
    settings.model = preferred;
    setConnection("ok", `Connected (${models.length} models)`);
  } catch (err) {
    el.model.replaceChildren();
    setConnection("error", "Ollama not reachable");
    console.error(err);
  }
}

function newConversation() {
  current = store.create(el.model.value);
  el.stats.textContent = "";
  renderMessages();
  renderConversationList();
  el.prompt.focus();
}

function openConversation(id) {
  if (controller) return;
  current = store.get(id);
  if (current?.model && [...el.model.options].some((o) => o.value === current.model)) {
    el.model.value = current.model;
  }
  el.stats.textContent = "";
  renderMessages();
  renderConversationList();
}

function deleteConversation(id) {
  if (controller) return;
  store.remove(id);
  if (current?.id === id) newConversation();
  else renderConversationList();
}

async function send(text) {
  if (!el.model.value) {
    showError("No model selected. Start Ollama and install a model, e.g. `ollama pull llama3.2`.");
    return;
  }
  if (!current) current = store.create(el.model.value);
  current.model = el.model.value;
  current.messages.push({ role: "user", content: text });
  current = store.save(current);
  renderMessages();
  renderConversationList();

  const history = current.messages.map(({ role, content }) => ({ role, content }));
  if (settings.systemPrompt.trim()) history.unshift({ role: "system", content: settings.systemPrompt });

  const node = messageNode("assistant", "");
  el.messages.append(node);
  const body = node.querySelector(".content");
  let answer = "";
  let frame = 0;

  controller = new AbortController();
  setBusy(true);
  el.stats.textContent = "Generating...";

  try {
    const { content, stats } = await client.chat({
      model: current.model,
      messages: history,
      options: { temperature: Number(settings.temperature) },
      signal: controller.signal,
      onToken(token) {
        answer += token;
        // Re-render at most once per animation frame to keep long answers smooth.
        if (!frame) {
          frame = requestAnimationFrame(() => {
            frame = 0;
            setContent(body, "assistant", answer);
            scrollToBottom();
          });
        }
      },
    });
    answer = content;
    const tps = tokensPerSecond(stats);
    el.stats.textContent = tps ? `${stats.eval_count} tokens, ${tps.toFixed(1)} tokens/s` : "";
  } catch (err) {
    if (err.name === "AbortError") {
      el.stats.textContent = "Stopped.";
    } else {
      node.remove();
      showError(err instanceof OllamaError ? err.message : String(err));
      el.stats.textContent = "";
    }
  } finally {
    cancelAnimationFrame(frame);
    if (answer) {
      setContent(body, "assistant", answer);
      current.messages.push({ role: "assistant", content: answer });
      current = store.save(current);
    }
    controller = null;
    setBusy(false);
    renderConversationList();
    el.prompt.focus();
  }
}

function showError(message) {
  el.empty.remove();
  el.messages.append(messageNode("error", message));
  scrollToBottom();
}

function exportConversation() {
  if (!current || current.messages.length === 0) return;
  const blob = new Blob([Store.toMarkdown(current)], { type: "text/markdown" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${current.title.replace(/[^\w-]+/g, "_").slice(0, 40) || "chat"}.md`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function openSettings() {
  el.url.value = settings.baseUrl;
  el.system.value = settings.systemPrompt;
  el.temperature.value = settings.temperature;
  el.temperatureValue.textContent = settings.temperature;
  el.dialog.showModal();
}

/* ---------- events ---------- */

el.composer.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = el.prompt.value.trim();
  if (!text || controller) return;
  el.prompt.value = "";
  el.prompt.style.height = "auto";
  send(text);
});

el.prompt.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    el.composer.requestSubmit();
  }
});

el.prompt.addEventListener("input", () => {
  el.prompt.style.height = "auto";
  el.prompt.style.height = `${el.prompt.scrollHeight}px`;
});

el.stop.addEventListener("click", () => controller?.abort());
el.newChat.addEventListener("click", () => { if (!controller) newConversation(); });
el.exportChat.addEventListener("click", exportConversation);
el.openSettings.addEventListener("click", openSettings);
el.temperature.addEventListener("input", () => { el.temperatureValue.textContent = el.temperature.value; });

el.model.addEventListener("change", () => {
  settings.model = el.model.value;
  store.saveSettings(settings);
});

el.dialog.addEventListener("close", async () => {
  if (el.dialog.returnValue !== "save") return;
  settings = {
    ...settings,
    baseUrl: el.url.value.trim(),
    systemPrompt: el.system.value,
    temperature: Number(el.temperature.value),
  };
  store.saveSettings(settings);
  client = new OllamaClient(settings.baseUrl);
  await loadModels();
});

/* ---------- start ---------- */

await loadModels();
const [latest] = store.list();
if (latest) openConversation(latest.id);
else newConversation();
renderConversationList();
