/**
 * Test cases shared by the Node runner (tests/run.test.js, used in CI) and the
 * browser runner (tests/index.html). Each case throws on failure.
 */
import { escapeHtml, renderMarkdown } from "../js/markdown.js";
import { createNdjsonParser, OllamaClient, OllamaError, tokensPerSecond } from "../js/ollama.js";
import { Store, titleFrom, DEFAULT_SETTINGS } from "../js/store.js";

function assertEqual(actual, expected, message = "") {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${message}\n  expected: ${e}\n  actual:   ${a}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function assertRejects(promise, ErrorType, message) {
  try {
    await promise;
  } catch (err) {
    assert(err instanceof ErrorType, `${message}: wrong error type ${err?.name}`);
    return err;
  }
  throw new Error(`${message}: expected a rejection`);
}

class MemoryStorage {
  constructor() { this.data = new Map(); }
  getItem(k) { return this.data.has(k) ? this.data.get(k) : null; }
  setItem(k, v) { this.data.set(k, String(v)); }
}

function streamResponse(chunks, { ok = true, status = 200 } = {}) {
  const encoder = new TextEncoder();
  let i = 0;
  return {
    ok,
    status,
    body: {
      getReader: () => ({
        read: async () => (i < chunks.length
          ? { value: encoder.encode(chunks[i++]), done: false }
          : { value: undefined, done: true }),
      }),
    },
    json: async () => JSON.parse(chunks.join("")),
  };
}

export const cases = [
  ["escapeHtml escapes all special characters", () => {
    assertEqual(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  }],

  ["markdown never emits raw HTML from input", () => {
    const html = renderMarkdown('<img src=x onerror="alert(1)"> **bold**');
    assert(!html.includes("<img"), "raw <img> tag leaked");
    assert(html.includes("<strong>bold</strong>"), "bold not rendered");
  }],

  ["markdown renders fenced code with language, unformatted", () => {
    assertEqual(renderMarkdown("```js\nconst a = **1**;\n```"),
      '<pre data-lang="js"><code>const a = **1**;</code></pre>');
  }],

  ["markdown keeps an unterminated fence open while streaming", () => {
    assert(renderMarkdown("Text\n```py\nprint(1)").endsWith("<pre data-lang=\"py\"><code>print(1)</code></pre>"),
      "open fence not rendered as code");
  }],

  ["markdown inline formatting", () => {
    assertEqual(renderMarkdown("a `x*y*z` *i* **b**"),
      "<p>a <code>x*y*z</code> <em>i</em> <strong>b</strong></p>");
  }],

  ["markdown allows only http(s) links", () => {
    assert(renderMarkdown("[ok](https://example.com)").includes('href="https://example.com"'), "https link missing");
    assert(!renderMarkdown("[bad](javascript:alert(1))").includes("href"), "javascript: link rendered");
  }],

  ["markdown lists, headings, quotes", () => {
    assertEqual(renderMarkdown("# Title\n- a\n- b\n\n1. one\n> note"),
      "<h1>Title</h1><ul><li>a</li><li>b</li></ul><ol><li>one</li></ol><blockquote>note</blockquote>");
  }],

  ["ndjson parser handles lines split across chunks", () => {
    const p = createNdjsonParser();
    assertEqual(p.push('{"a":1}\n{"b"'), [{ a: 1 }]);
    assertEqual(p.push(':2}\n\n{"c":3}'), [{ b: 2 }]);
    assertEqual(p.flush(), [{ c: 3 }]);
    assertEqual(p.flush(), []);
  }],

  ["client streams tokens and returns final stats", async () => {
    const fake = async () => streamResponse([
      '{"message":{"content":"Hel"},"done":false}\n{"message":{"con',
      'tent":"lo"},"done":false}\n',
      '{"message":{"content":""},"done":true,"eval_count":10,"eval_duration":2000000000}',
    ]);
    const tokens = [];
    const client = new OllamaClient("http://x/", fake);
    const { content, stats } = await client.chat({ model: "m", messages: [], onToken: (t) => tokens.push(t) });
    assertEqual(tokens, ["Hel", "lo"]);
    assertEqual(content, "Hello");
    assertEqual(tokensPerSecond(stats), 5);
  }],

  ["client reports server errors with the API message", async () => {
    const fake = async () => streamResponse(['{"error":"model not found"}'], { ok: false, status: 404 });
    const err = await assertRejects(new OllamaClient("http://x", fake).listModels(), OllamaError, "404");
    assertEqual(err.message, "model not found");
    assertEqual(err.status, 404);
  }],

  ["client turns network failures into a helpful error", async () => {
    const fake = async () => { throw new TypeError("Failed to fetch"); };
    const err = await assertRejects(new OllamaClient("http://x", fake).listModels(), OllamaError, "network");
    assert(err.message.includes("Cannot reach Ollama"), err.message);
  }],

  ["client lists models sorted", async () => {
    const fake = async () => streamResponse(['{"models":[{"name":"b"},{"name":"a"}]}']);
    assertEqual(await new OllamaClient("http://x", fake).listModels(), ["a", "b"]);
  }],

  ["titleFrom shortens and normalises whitespace", () => {
    assertEqual(titleFrom("  hello\n  world "), "hello world");
    assertEqual(titleFrom(""), "New chat");
    assertEqual(titleFrom("x".repeat(60), 10), "xxxxxxxxx…");
  }],

  ["store saves, titles, orders and removes conversations", () => {
    const store = new Store(new MemoryStorage());
    const a = store.create("m");
    a.messages.push({ role: "user", content: "First question" });
    store.save(a);
    const b = store.save({ ...store.create("m"), updatedAt: 0 });
    assertEqual(store.list()[0].id, b.id, "most recent first");
    assertEqual(store.get(a.id).title, "First question");
    store.remove(a.id);
    assertEqual(store.list().length, 1);
  }],

  ["store survives corrupted data and merges settings defaults", () => {
    const storage = new MemoryStorage();
    storage.setItem("ocl.conversations", "{not json");
    storage.setItem("ocl.settings", '{"model":"llama3"}');
    const store = new Store(storage);
    assertEqual(store.list(), []);
    assertEqual(store.loadSettings(), { ...DEFAULT_SETTINGS, model: "llama3" });
  }],

  ["markdown export", () => {
    const md = Store.toMarkdown({ title: "T", model: "m", messages: [
      { role: "user", content: "q" }, { role: "assistant", content: "a" }] });
    assertEqual(md, "# T\n\nModel: m\n\n## You\n\nq\n\n## Assistant\n\na\n");
  }],
];
