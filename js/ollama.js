/**
 * Small client for the Ollama HTTP API (https://github.com/ollama/ollama/blob/main/docs/api.md).
 */

/**
 * Incremental parser for newline-delimited JSON. Network chunks can split a
 * line anywhere, so incomplete trailing data is buffered until the next push.
 */
export function createNdjsonParser() {
  let buffer = "";
  return {
    push(chunk) {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      return lines.filter((l) => l.trim()).map((l) => JSON.parse(l));
    },
    flush() {
      const rest = buffer.trim();
      buffer = "";
      return rest ? [JSON.parse(rest)] : [];
    },
  };
}

export class OllamaError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "OllamaError";
    this.status = status;
  }
}

export class OllamaClient {
  constructor(baseUrl = "http://127.0.0.1:11434", fetchImpl = globalThis.fetch.bind(globalThis)) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetch = fetchImpl;
  }

  async #request(path, init) {
    let response;
    try {
      response = await this.fetch(`${this.baseUrl}${path}`, init);
    } catch (err) {
      if (err.name === "AbortError") throw err;
      throw new OllamaError(
        `Cannot reach Ollama at ${this.baseUrl}. Is it running, and does OLLAMA_ORIGINS allow this page?`);
    }
    if (!response.ok) {
      let detail = "";
      try { detail = (await response.json()).error ?? ""; } catch { /* body is not JSON */ }
      throw new OllamaError(detail || `HTTP ${response.status}`, response.status);
    }
    return response;
  }

  /** @returns {Promise<string[]>} installed model names, sorted */
  async listModels() {
    const res = await this.#request("/api/tags");
    const data = await res.json();
    return (data.models ?? []).map((m) => m.name).sort();
  }

  /**
   * Stream a chat completion.
   * @param {object} opts
   * @param {string} opts.model
   * @param {{role: string, content: string}[]} opts.messages
   * @param {object} [opts.options] model options such as temperature
   * @param {AbortSignal} [opts.signal]
   * @param {(token: string) => void} [opts.onToken]
   * @returns {Promise<{content: string, stats: object | null}>}
   */
  async chat({ model, messages, options = {}, signal, onToken = () => {} }) {
    const res = await this.#request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, options, stream: true }),
      signal,
    });

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const parser = createNdjsonParser();
    let content = "";
    let stats = null;

    const handle = (event) => {
      if (event.error) throw new OllamaError(event.error);
      const token = event.message?.content ?? "";
      if (token) {
        content += token;
        onToken(token);
      }
      if (event.done) stats = event;
    };

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      parser.push(decoder.decode(value, { stream: true })).forEach(handle);
    }
    parser.flush().forEach(handle);
    return { content, stats };
  }
}

/** Tokens per second from a final Ollama stats object, or null. */
export function tokensPerSecond(stats) {
  if (!stats?.eval_count || !stats?.eval_duration) return null;
  return stats.eval_count / (stats.eval_duration / 1e9);
}
