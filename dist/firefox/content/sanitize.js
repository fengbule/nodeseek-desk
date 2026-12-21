/* Strict allowlist HTML sanitizer + safe helpers + lightweight Markdown preview */
(() => {
  const ns = (globalThis.NSCodex = globalThis.NSCodex || {});

  const ALLOWED_TAGS = new Set([
    "P", "BR", "HR", "DIV", "SPAN", "BLOCKQUOTE",
    "H1", "H2", "H3", "H4", "H5", "H6",
    "STRONG", "B", "EM", "I", "U", "S", "DEL", "MARK", "SUB", "SUP",
    "CODE", "PRE", "KBD",
    "UL", "OL", "LI",
    "TABLE", "THEAD", "TBODY", "TR", "TH", "TD",
    "A", "IMG", "DETAILS", "SUMMARY"
  ]);

  const DROP_TAGS = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SVG", "MATH"]);

  function escapeHTML(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const NO_REFERRER_IMAGE_HOSTS = [
    "sinaimg.cn",
    "hdslb.com",
    "bilibili.com",
    "biliimg.com",
    "imgur.com",
    "qpic.cn",
    "gtimg.cn",
    "pximg.net",
    "xhscdn.com",
    "doubanio.com",
    "tieba.baidu.com",
    "byteimg.com",
    "alicdn.com"
  ];

  // Use no-referrer only for CDNs that block NodeSeek Referer; default personal & anti-hotlink hosts to "origin"
  function resolveImageReferrerPolicy(rawSrc) {
    const val = String(rawSrc || "").trim();
    if (!val || val.startsWith("data:") || val.startsWith("blob:")) return "no-referrer";
    try {
      const host = new URL(val, ns.BASE_URL).hostname.toLowerCase();
      if (NO_REFERRER_IMAGE_HOSTS.some((d) => host === d || host.endsWith("." + d))) {
        return "no-referrer";
      }
      return "origin";
    } catch (_) {
      return "origin";
    }
  }
  ns.resolveImageReferrerPolicy = resolveImageReferrerPolicy;

  function safeURL(raw, allowRelative = true) {
    const val = String(raw || "").trim();
    if (!val) return "";
    if (allowRelative && val.startsWith("#")) return val;
    if (!allowRelative && val.startsWith("/") && !val.startsWith("//")) return "";
    const candidate = val.startsWith("//") ? "https:" + val : val;
    try {
      const parsed = new URL(candidate, ns.BASE_URL);
      if (parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:") {
        // Unwrap NodeSeek external jump links (both full URLs and relative /jump?to=...)
        if (parsed.hostname.endsWith("nodeseek.com") && parsed.pathname === "/jump") {
          const to = parsed.searchParams.get("to");
          if (to) {
            try {
              const inner = new URL(to);
              if (inner.protocol === "http:" || inner.protocol === "https:") return inner.href;
              return "";
            } catch (_) {
              return "";
            }
          }
        }
        return parsed.href;
      }
    } catch (_) {
      return "";
    }
    return "";
  }

  function sanitizeNode(node, outDoc) {
    if (node.nodeType === Node.TEXT_NODE) {
      return outDoc.createTextNode(node.nodeValue || "");
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return null;
    }
    const tag = node.tagName.toUpperCase();
    if (DROP_TAGS.has(tag)) {
      return null;
    }
    if (!ALLOWED_TAGS.has(tag)) {
      const frag = outDoc.createDocumentFragment();
      for (const child of node.childNodes) {
        const clean = sanitizeNode(child, outDoc);
        if (clean) frag.appendChild(clean);
      }
      return frag;
    }

    const el = outDoc.createElement(tag.toLowerCase());

    if (tag === "A") {
      const rawHref = (node.getAttribute("href") || "").trim();
      const rawText = (node.textContent || "").trim();
      const voteMatch =
        rawHref.match(/^nsapp:\/\/vote\?id=(\d+)/i) ||
        (!rawHref && rawText.match(/^nsapp:\/\/vote\?id=(\d+)$/i));
      if (voteMatch) {
        el.setAttribute("data-nsapp-vote", voteMatch[1]);
        el.setAttribute("class", "nsc-vote-ref");
      } else {
        const href = safeURL(rawHref, true);
        if (href) {
          el.setAttribute("href", href);
          if (/^https?:\/\//i.test(href) && !href.startsWith(ns.BASE_URL)) {
            el.setAttribute("target", "_blank");
            el.setAttribute("rel", "noopener noreferrer nofollow");
          }
        }
      }
    } else if (tag === "IMG") {
      const srcRaw = node.getAttribute("data-src") || node.getAttribute("src") || "";
      const src = safeURL(srcRaw, true);
      if (!src) return null;
      el.setAttribute("src", src);
      el.setAttribute("loading", "lazy");
      el.setAttribute("referrerpolicy", resolveImageReferrerPolicy(src));
      const alt = node.getAttribute("alt");
      if (alt) el.setAttribute("alt", alt.slice(0, 120));
      const rawCls = (node.getAttribute("class") || "").toLowerCase();
      const isSticker =
        /\b(sticker|emoji|smilie|emotion)\b/.test(rawCls) ||
        /\/static\/image\/sticker\/|\/sticker\/|\/smilies?\//i.test(src);
      const isBadge =
        /shields\.io|badgen\.net|badge|nodequality.*badge|hitcounter/i.test(src) ||
        /\bbadge\b/.test(rawCls);
      if (isSticker) {
        el.setAttribute("class", "sticker");
      } else if (isBadge) {
        el.setAttribute("class", "nq-badge");
      }
      const w = node.getAttribute("width");
      const h = node.getAttribute("height");
      if (w && /^\d+$/.test(w) && Number(w) <= 1200) el.setAttribute("width", w);
      if (h && /^\d+$/.test(h) && Number(h) <= 1200) el.setAttribute("height", h);
    } else if (tag === "CODE") {
      const cls = node.getAttribute("class") || "";
      const langMatch = cls.match(/language-([a-zA-Z0-9_+-]+)/);
      if (langMatch) el.setAttribute("class", `language-${langMatch[1]}`);
    } else if (tag === "TH" || tag === "TD") {
      const colspan = node.getAttribute("colspan");
      const rowspan = node.getAttribute("rowspan");
      if (colspan && /^\d+$/.test(colspan)) el.setAttribute("colspan", colspan);
      if (rowspan && /^\d+$/.test(rowspan)) el.setAttribute("rowspan", rowspan);
    } else if (tag === "DIV" || tag === "P" || tag === "SPAN") {
      const rawCls = (node.getAttribute("class") || "").toLowerCase();
      if (/\b(signature|post-signature|member-signature|nsc-signature)\b/.test(rawCls)) {
        el.setAttribute("class", "nsc-signature");
      }
    }

    for (const child of node.childNodes) {
      const clean = sanitizeNode(child, outDoc);
      if (clean) el.appendChild(clean);
    }
    return el;
  }

  function sanitizeHTMLToFragment(rawHTML) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${String(rawHTML || "")}</div>`, "text/html");
    const wrapper = doc.body.firstChild;
    const frag = document.createDocumentFragment();
    if (!wrapper) return frag;
    for (const child of wrapper.childNodes) {
      const clean = sanitizeNode(child, document);
      if (clean) frag.appendChild(clean);
    }
    return frag;
  }

  function sanitizeElementToHTML(el) {
    if (!el) return "";
    const temp = document.createElement("div");
    temp.appendChild(sanitizeHTMLToFragment(el.innerHTML));
    return temp.innerHTML;
  }

  function renderSimpleMarkdown(md) {
    let text = String(md || "");
    const codeBlocks = [];
    text = text.replace(/```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      const cls = lang ? ` class="language-${escapeHTML(lang)}"` : "";
      codeBlocks.push(`<pre><code${cls}>${escapeHTML(code.replace(/\n$/, ""))}</code></pre>`);
      return `\u0000CODE${idx}\u0000`;
    });

    text = escapeHTML(text);
    text = text.replace(/^-{3,}[ \t]*$/gm, "<hr>");
    text = text.replace(/^### (.+)$/gm, "<h3>$1</h3>");
    text = text.replace(/^## (.+)$/gm, "<h2>$1</h2>");
    text = text.replace(/^# (.+)$/gm, "<h1>$1</h1>");
    text = text.replace(/^&gt; ?(.+)$/gm, "<blockquote>$1</blockquote>");
    text = text.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (_, alt, url) => {
      const isSticker = /\/static\/image\/sticker\/|\/sticker\//i.test(url) || /^sticker/i.test(alt);
      const refPol = resolveImageReferrerPolicy(url);
      return `<img src="${url}" alt="${alt}"${isSticker ? ' class="sticker"' : ""} loading="lazy" referrerpolicy="${refPol}">`;
    });
    // Render native NodeSeek sticker shortcodes (:ac01:, :xhj001:, :yct001:) inline in previews
    text = text.replace(/:((?:ac|xhj|yct)\d{2,3}):/gi, (_, code) => {
      const lower = code.toLowerCase();
      let url = "";
      if (Array.isArray(ns.OFFICIAL_STICKER_GROUPS)) {
        for (const g of ns.OFFICIAL_STICKER_GROUPS) {
          const hit = (g.items || []).find((it) => String(it.name || "").toLowerCase() === lower);
          if (hit && hit.url) {
            url = hit.url;
            break;
          }
        }
      }
      if (!url) {
        const m = lower.match(/^(ac|xhj|yct)(\d{2,3})$/);
        if (m) {
          const prefix = m[1];
          const num = m[2];
          const ext = prefix === "yct" ? "gif" : "png";
          url = `${ns.BASE_URL || "https://www.nodeseek.com"}/static/image/sticker/${prefix}/${num}.${ext}`;
        }
      }
      return url
        ? `<img src="${escapeHTML(url)}" alt=":${escapeHTML(lower)}:" class="sticker" loading="lazy" referrerpolicy="no-referrer">`
        : `:${escapeHTML(lower)}:`;
    });
    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    text = text.replace(/nsapp:\/\/vote\?id=(\d+)/gi, '<span class="nsc-poll-preview-pill" data-nsapp-vote-preview="$1">投票 #$1 · 发布后自动渲染</span>');
    text = text.replace(/`([^`\n]+)`/g, "<code>$1</code>");
    text = text.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
    text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    text = text.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
    // Unordered & ordered lists (consecutive lines)
    text = text.replace(/(^|\n)((?:[-*] [^\n]+(?:\n|$))+)/g, (_, lead, block) => {
      const items = block
        .trim()
        .split(/\n/)
        .map((l) => `<li>${l.replace(/^[-*] /, "")}</li>`)
        .join("");
      const idx = codeBlocks.length;
      codeBlocks.push(`<ul>${items}</ul>`);
      return `${lead}\u0000LIST${idx}\u0000\n`;
    });
    text = text.replace(/(^|\n)((?:\d+\. [^\n]+(?:\n|$))+)/g, (_, lead, block) => {
      const items = block
        .trim()
        .split(/\n/)
        .map((l) => `<li>${l.replace(/^\d+\. /, "")}</li>`)
        .join("");
      const idx = codeBlocks.length;
      codeBlocks.push(`<ol>${items}</ol>`);
      return `${lead}\u0000LIST${idx}\u0000\n`;
    });
    // Parse GFM tables after inline formatting so images/links/bold inside cells work
    text = text.replace(/(^|\n)(\|[^\n]*\|[ \t]*\n\|[-: \t|]+\|[ \t]*(?:\n\|[^\n]*\|[ \t]*)*)/g, (_, lead, tbl) => {
      const lines = tbl.trim().split(/\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) return `${lead}${tbl}`;
      const splitRow = (row) => row.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      const head = splitRow(lines[0]);
      const bodyRows = lines.slice(2).map(splitRow);
      const thead = `<thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead>`;
      const tbody = bodyRows.length
        ? `<tbody>${bodyRows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody>`
        : "";
      const idx = codeBlocks.length;
      codeBlocks.push(`<table>${thead}${tbody}</table>`);
      return `${lead}\u0000TABLE${idx}\u0000`;
    });
    text = text.replace(/\n{2,}/g, "</p><p>");
    text = text.replace(/\n/g, "<br>");
    text = `<p>${text}</p>`.replace(/<p>\s*<\/p>/g, "");
    text = text.replace(/<p>(\s*(?:<h[1-3]>[\s\S]*?<\/h[1-3]>|<hr>|<blockquote>[\s\S]*?<\/blockquote>|\u0000(?:CODE|TABLE|LIST)\d+\u0000)\s*)<\/p>/g, "$1");
    text = text.replace(/\u0000(?:CODE|TABLE|LIST)(\d+)\u0000/g, (_, i) => codeBlocks[Number(i)] || "");
    return text;
  }

  const ANSI_FG = {
    30: "#1e293b", 31: "#f87171", 32: "#4ade80", 33: "#facc15",
    34: "#60a5fa", 35: "#c084fc", 36: "#22d3ee", 37: "#e5e7eb",
    90: "#6b7280", 91: "#fca5a5", 92: "#86efac", 93: "#fde047",
    94: "#93c5fd", 95: "#d8b4fe", 96: "#67e8f9", 97: "#ffffff"
  };
  const ANSI_BG = {
    40: "#0f172a", 41: "#7f1d1d", 42: "#14532d", 43: "#713f12",
    44: "#1e3a8a", 45: "#581c87", 46: "#164e63", 47: "#e5e7eb",
    100: "#374151", 101: "#991b1b", 102: "#166534", 103: "#854d0e",
    104: "#1d4ed8", 105: "#6b21a8", 106: "#155e75", 107: "#f8fafc"
  };

  function xterm256ToHex(n) {
    const idx = Math.max(0, Math.min(255, Number(n) | 0));
    const base16 = [
      "#0f172a", "#dc2626", "#16a34a", "#ca8a04", "#2563eb", "#9333ea", "#0891b2", "#cbd5e1",
      "#475569", "#f87171", "#4ade80", "#facc15", "#60a5fa", "#c084fc", "#22d3ee", "#f8fafc"
    ];
    if (idx < 16) return base16[idx];
    if (idx >= 232) {
      const v = 8 + (idx - 232) * 10;
      const h = v.toString(16).padStart(2, "0");
      return `#${h}${h}${h}`;
    }
    const c = idx - 16;
    const levels = [0, 95, 135, 175, 215, 255];
    const r = levels[Math.floor(c / 36)];
    const g = levels[Math.floor((c % 36) / 6)];
    const b = levels[c % 6];
    return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
  }

  function hasANSICodes(text) {
    return /\x1b\[[0-9;]*m|\\x1b\[[0-9;]*m|\\u001b\[[0-9;]*m|\[(?:0|1|2|3|4|7|9|22|23|24|27|29|3[0-9]|4[0-9]|9[0-7]|10[0-7])(?:;[0-9]{1,3})*m/.test(
      String(text || "")
    );
  }

  function stripANSICodes(rawText) {
    return String(rawText || "").replace(
      /(?:\x1b|\\x1b|\\u001b)?\[[0-9;]*m/g,
      (full) => {
        if (full.startsWith("\x1b") || full.startsWith("\\")) return "";
        const inner = full.slice(1, -1);
        if (inner === "" || /^(?:0|1|2|3|4|7|9|22|23|24|27|29|3[0-9]|4[0-9]|9[0-7]|10[0-7])(?:;[0-9]{1,3})*$/.test(inner)) {
          return "";
        }
        return full;
      }
    );
  }

  function renderANSI(rawText) {
    const escaped = escapeHTML(rawText);
    const re = /(?:\x1b|\\x1b|\\u001b)?\[([0-9;]*)m/g;
    let out = "";
    let lastIndex = 0;
    let activeKey = "";
    let open = false;
    const state = { fg: "", bg: "", bold: false, dim: false, italic: false, underline: false, strike: false, reverse: false };

    function isValidSGR(codeStr) {
      if (codeStr === "") return true;
      const parts = codeStr.split(";").map(Number);
      for (let i = 0; i < parts.length; i++) {
        const n = parts[i];
        if (!Number.isInteger(n) || n < 0 || n > 255) return false;
        if (n === 38 || n === 48) {
          if (parts[i + 1] === 5 && i + 2 < parts.length) { i += 2; continue; }
          if (parts[i + 1] === 2 && i + 4 < parts.length) { i += 4; continue; }
          return false;
        }
        const ok =
          n === 0 || n === 1 || n === 2 || n === 3 || n === 4 || n === 7 || n === 9 ||
          n === 22 || n === 23 || n === 24 || n === 27 || n === 29 ||
          n === 39 || n === 49 ||
          (n >= 30 && n <= 37) || (n >= 40 && n <= 47) ||
          (n >= 90 && n <= 97) || (n >= 100 && n <= 107);
        if (!ok) return false;
      }
      return true;
    }

    function applyStateCodes(codeStr) {
      const codes = codeStr === "" ? [0] : codeStr.split(";").map(Number);
      for (let i = 0; i < codes.length; i++) {
        const c = codes[i];
        if (c === 0) {
          state.fg = ""; state.bg = ""; state.bold = false; state.dim = false;
          state.italic = false; state.underline = false; state.strike = false; state.reverse = false;
        } else if (c === 1) state.bold = true;
        else if (c === 2) state.dim = true;
        else if (c === 3) state.italic = true;
        else if (c === 4) state.underline = true;
        else if (c === 7) state.reverse = true;
        else if (c === 9) state.strike = true;
        else if (c === 22) { state.bold = false; state.dim = false; }
        else if (c === 23) state.italic = false;
        else if (c === 24) state.underline = false;
        else if (c === 27) state.reverse = false;
        else if (c === 29) state.strike = false;
        else if (c === 39) state.fg = "";
        else if (c === 49) state.bg = "";
        else if (c === 38 && codes[i + 1] === 5 && i + 2 < codes.length) {
          state.fg = xterm256ToHex(codes[i + 2]);
          i += 2;
        } else if (c === 48 && codes[i + 1] === 5 && i + 2 < codes.length) {
          state.bg = xterm256ToHex(codes[i + 2]);
          i += 2;
        } else if (c === 38 && codes[i + 1] === 2 && i + 4 < codes.length) {
          state.fg = `rgb(${codes[i + 2]},${codes[i + 3]},${codes[i + 4]})`;
          i += 4;
        } else if (c === 48 && codes[i + 1] === 2 && i + 4 < codes.length) {
          state.bg = `rgb(${codes[i + 2]},${codes[i + 3]},${codes[i + 4]})`;
          i += 4;
        } else if (ANSI_FG[c]) state.fg = ANSI_FG[c];
        else if (ANSI_BG[c]) state.bg = ANSI_BG[c];
      }
    }

    function buildSpanAttrs() {
      let fg = state.fg;
      let bg = state.bg;
      if (state.reverse) {
        const tmp = fg || "#e5e7eb";
        fg = bg || "#0d1117";
        bg = tmp;
      }
      const cls = [];
      const css = [];
      if (fg) css.push(`color:${fg}`);
      if (bg) css.push(`background:${bg}`);
      if (state.bold) cls.push("a-b");
      if (state.dim) cls.push("a-d");
      if (state.italic) cls.push("a-i");
      if (state.underline) cls.push("a-u");
      if (state.strike) cls.push("a-s");
      const key = `${cls.join(" ")}|${css.join(";")}`;
      if (key === "|") return { key: "", openTag: "" };
      const cAttr = cls.length ? ` class="${cls.join(" ")}"` : "";
      const sAttr = css.length ? ` style="${css.join(";")}"` : "";
      return { key, openTag: `<span${cAttr}${sAttr}>` };
    }

    // Flush visible text with lazy span opening/closing (avoids empty or duplicate spans)
    function emitChunk(chunk) {
      if (!chunk) return;
      const { key, openTag } = buildSpanAttrs();
      if (key !== activeKey) {
        if (open) { out += "</span>"; open = false; }
        if (openTag) { out += openTag; open = true; }
        activeKey = key;
      }
      out += chunk;
    }

    let m;
    while ((m = re.exec(escaped)) !== null) {
      if (!m[0].startsWith("\x1b") && !m[0].startsWith("\\") && !isValidSGR(m[1])) continue;
      const chunk = escaped.slice(lastIndex, m.index);
      lastIndex = re.lastIndex;
      if (chunk) emitChunk(chunk);
      applyStateCodes(m[1]);
    }
    const tail = escaped.slice(lastIndex);
    if (tail) emitChunk(tail);
    if (open) out += "</span>";
    return out;
  }

  // Lightweight zero-dep syntax highlighter (XSS-safe: escapes HTML first, single-pass regex)
  const CODE_KEYWORDS = new Set([
    "const", "let", "var", "function", "return", "if", "else", "for", "while", "switch", "case",
    "break", "continue", "import", "export", "from", "default", "class", "new", "try", "catch",
    "finally", "throw", "async", "await", "true", "false", "null", "undefined", "def", "elif",
    "lambda", "with", "as", "pass", "yield", "func", "package", "struct", "type", "defer", "go",
    "chan", "select", "range", "map", "SELECT", "FROM", "WHERE", "INSERT", "UPDATE", "DELETE",
    "JOIN", "ON", "CREATE", "TABLE", "AND", "OR", "NOT", "sudo", "echo", "curl", "wget", "apt",
    "systemctl", "docker", "podman", "git", "node", "npm", "cd", "ls", "grep", "cat", "chmod"
  ]);

  function highlightCode(rawText) {
    const src = String(rawText || "");
    if (!src || src.length > 24000) return escapeHTML(src);
    const re = /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
    let out = "";
    let last = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      out += escapeHTML(src.slice(last, m.index));
      const tok = m[0];
      last = re.lastIndex;
      const escTok = escapeHTML(tok);
      if (tok.startsWith("//") || tok.startsWith("#") || tok.startsWith("/*")) {
        out += `<span class="hc">${escTok}</span>`;
      } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith("`")) {
        out += `<span class="hs">${escTok}</span>`;
      } else if (/^\d/.test(tok)) {
        out += `<span class="hn">${escTok}</span>`;
      } else if (CODE_KEYWORDS.has(tok)) {
        out += `<span class="hk">${escTok}</span>`;
      } else {
        out += escTok;
      }
    }
    out += escapeHTML(src.slice(last));
    return out;
  }

  ns.escapeHTML = escapeHTML;
  ns.safeURL = safeURL;
  ns.sanitizeHTMLToFragment = sanitizeHTMLToFragment;
  ns.sanitizeElementToHTML = sanitizeElementToHTML;
  ns.renderSimpleMarkdown = renderSimpleMarkdown;
  ns.hasANSICodes = hasANSICodes;
  ns.stripANSICodes = stripANSICodes;
  ns.renderANSI = renderANSI;
  ns.highlightCode = highlightCode;
})();
