/**
 * Conversation and settings persistence. Everything stays in the browser's
 * localStorage; nothing is sent anywhere except to the configured Ollama server.
 */

const KEY_CONVERSATIONS = "ocl.conversations";
const KEY_SETTINGS = "ocl.settings";

export const DEFAULT_SETTINGS = Object.freeze({
  baseUrl: "http://127.0.0.1:11434",
  model: "",
  systemPrompt: "",
  temperature: 0.7,
});

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Derive a short title from the first user message. */
export function titleFrom(text, max = 48) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "New chat";
  return clean.length <= max ? clean : clean.slice(0, max - 1).trimEnd() + "…";
}

export class Store {
  /** @param {Storage} storage any object with getItem/setItem (localStorage in the app) */
  constructor(storage) {
    this.storage = storage;
  }

  #read(key, fallback) {
    try {
      const raw = this.storage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback; // corrupted entry: start clean rather than crash
    }
  }

  #write(key, value) {
    this.storage.setItem(key, JSON.stringify(value));
  }

  loadSettings() {
    return { ...DEFAULT_SETTINGS, ...this.#read(KEY_SETTINGS, {}) };
  }

  saveSettings(settings) {
    this.#write(KEY_SETTINGS, { ...DEFAULT_SETTINGS, ...settings });
  }

  /** @returns {object[]} conversations, most recently updated first */
  list() {
    return this.#read(KEY_CONVERSATIONS, []).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id) {
    return this.list().find((c) => c.id === id) ?? null;
  }

  create(model) {
    const now = Date.now();
    return { id: newId(), title: "New chat", model, messages: [], createdAt: now, updatedAt: now };
  }

  save(conversation) {
    const all = this.list().filter((c) => c.id !== conversation.id);
    const firstUser = conversation.messages.find((m) => m.role === "user");
    const saved = {
      ...conversation,
      title: firstUser ? titleFrom(firstUser.content) : conversation.title,
      updatedAt: Date.now(),
    };
    this.#write(KEY_CONVERSATIONS, [saved, ...all]);
    return saved;
  }

  remove(id) {
    this.#write(KEY_CONVERSATIONS, this.list().filter((c) => c.id !== id));
  }

  /** Export a conversation as Markdown text. */
  static toMarkdown(conversation) {
    const lines = [`# ${conversation.title}`, "", `Model: ${conversation.model}`, ""];
    for (const m of conversation.messages) {
      lines.push(`## ${m.role === "user" ? "You" : "Assistant"}`, "", m.content, "");
    }
    return lines.join("\n");
  }
}
