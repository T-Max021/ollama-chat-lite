/**
 * Minimal, safe Markdown renderer for chat output.
 *
 * All input is HTML-escaped before any formatting is applied, so model output
 * can never inject markup or scripts. Supported syntax: fenced code blocks,
 * inline code, headings, bold, italic, links (http/https only), unordered and
 * ordered lists, blockquotes and paragraphs.
 */

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

function renderInline(text) {
  // `text` is already escaped. Protect inline code first so its contents are not formatted.
  const codes = [];
  let out = text.replace(/`([^`\n]+)`/g, (_, code) => {
    codes.push(code);
    return `\u0000${codes.length - 1}\u0000`;
  });

  out = out
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, "$1<em>$2</em>")
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[Number(i)]}</code>`);
}

function renderBlocks(text) {
  const lines = text.split("\n");
  const html = [];
  let paragraph = [];
  let list = null; // { tag: "ul" | "ol", items: [] }

  const flushParagraph = () => {
    if (paragraph.length) {
      html.push(`<p>${renderInline(paragraph.join("<br>"))}</p>`);
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      const items = list.items.map((item) => `<li>${renderInline(item)}</li>`).join("");
      html.push(`<${list.tag}>${items}</${list.tag}>`);
      list = null;
    }
  };

  for (const line of lines) {
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const quote = line.match(/^&gt;\s?(.*)$/);

    if (heading) {
      flushParagraph(); flushList();
      const level = heading[1].length;
      html.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
    } else if (bullet || numbered) {
      flushParagraph();
      const tag = bullet ? "ul" : "ol";
      if (list && list.tag !== tag) flushList();
      if (!list) list = { tag, items: [] };
      list.items.push((bullet || numbered)[1]);
    } else if (quote) {
      flushParagraph(); flushList();
      html.push(`<blockquote>${renderInline(quote[1])}</blockquote>`);
    } else if (line.trim() === "") {
      flushParagraph(); flushList();
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();
  return html.join("");
}

/**
 * Render Markdown to an HTML string. Unterminated code fences (common while a
 * response is still streaming) are rendered as an open code block.
 */
export function renderMarkdown(source) {
  const escaped = escapeHtml(source.replace(/\r\n?/g, "\n"));
  const parts = escaped.split(/^```/m);
  let html = "";
  parts.forEach((part, index) => {
    if (index % 2 === 0) {
      html += renderBlocks(part);
      return;
    }
    const newline = part.indexOf("\n");
    const lang = newline === -1 ? "" : part.slice(0, newline).trim();
    const code = newline === -1 ? "" : part.slice(newline + 1).replace(/\n$/, "");
    const langAttr = /^[\w+-]+$/.test(lang) ? ` data-lang="${lang}"` : "";
    html += `<pre${langAttr}><code>${code}</code></pre>`;
  });
  return html;
}
