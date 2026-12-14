# ollama-chat-lite

![tests](https://github.com/T-Max021/ollama-chat-lite/actions/workflows/ci.yml/badge.svg)
![license](https://img.shields.io/badge/license-MIT-green)
![dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)

A lightweight, private chat interface for local [Ollama](https://ollama.com) models.
Plain HTML, CSS and JavaScript modules: no framework, no build step, no backend, no tracking.

## Features

- Streaming responses with live Markdown rendering and copy buttons on code blocks
- Model picker populated from your Ollama installation
- Conversation history stored in the browser (localStorage), titled automatically from the first message
- Stop generation at any point
- System prompt and temperature settings
- Export a conversation as Markdown
- Tokens-per-second readout after each answer
- Light and dark theme following the operating system
- Safe rendering: all model output is HTML-escaped before formatting; only `http(s)` links are allowed

## Quick start

1. Install Ollama and pull a model:
   ```bash
   ollama pull llama3.2
   ```
2. Serve this folder with any static file server, for example:
   ```bash
   git clone https://github.com/T-Max021/ollama-chat-lite
   cd ollama-chat-lite
   python -m http.server 8090
   ```
3. Open http://localhost:8090.

Ollama accepts requests from `localhost` origins by default, so no configuration is needed when the page is served locally.

### Using the hosted version or another origin

The page is also published with GitHub Pages at https://t-max021.github.io/ollama-chat-lite/.
Requests still go only from your browser to your own Ollama server, but Ollama must be told to accept that origin:

```bash
# macOS / Linux
OLLAMA_ORIGINS="https://t-max021.github.io" ollama serve
```
```powershell
# Windows: set it once, then restart Ollama
setx OLLAMA_ORIGINS "https://t-max021.github.io"
```

A remote Ollama server can be configured under **Settings > Ollama server URL**.

## Project structure

```text
index.html          Markup
css/style.css       Styles (light/dark)
js/app.js           UI wiring and state
js/ollama.js        Ollama API client and streaming NDJSON parser
js/markdown.js      Minimal, escaping Markdown renderer
js/store.js         localStorage persistence for chats and settings
tests/cases.js      Test cases shared by both runners
tests/run.test.js   Node runner (used in CI)
tests/index.html    Browser runner
```

## Tests

```bash
npm test             # Node 20+, uses the built-in test runner, no install needed
```
Or open `tests/index.html` through a local server to run the same cases in a browser.

## Privacy

There is no analytics and no external request of any kind. Conversations never leave the browser except as requests to the Ollama server you configure.

## License

MIT
