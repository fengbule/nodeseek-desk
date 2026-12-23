/* =====================================================================
   NodeSeek Desk — Minimal Three-Column Visual System
   Warm charcoal / obsidian / warm paper / cool mist palettes,
   frameless conversation stream, compact pill composer.
   ===================================================================== */
(() => {
  const ns = (globalThis.NSCodex = globalThis.NSCodex || {});

  ns.styles = `
:host {
  all: initial;
  /* Warm Codex Dark (default — true Codex Desktop tone) */
  --bg-canvas: #181818;
  --bg-sidebar: #111111;
  --bg-list: #151515;
  --bg-surface: #202020;
  --bg-elevated: #242424;
  --bg-prompt: #212121;
  --bg-hover: rgba(255, 255, 255, 0.048);
  --bg-active: rgba(255, 255, 255, 0.085);
  --bg-input: #232323;
  --fade-bottom: linear-gradient(180deg, rgba(24, 24, 24, 0) 0%, rgba(24, 24, 24, 0.88) 42%, #181818 100%);
  --border: rgba(255, 255, 255, 0.062);
  --border-strong: rgba(255, 255, 255, 0.125);
  --fg: #ececea;
  --fg-secondary: #a2a29c;
  --fg-muted: #6f6f6a;
  --visited-fg: #666661;
  --primary-bg: #ececea;
  --primary-fg: #141414;
  --primary-hover: #ffffff;
  --accent: #10a37f;
  --accent-soft: rgba(16, 163, 127, 0.13);
  --blue: #7ab3ff;
  --blue-soft: rgba(122, 179, 255, 0.12);
  --danger: #f87171;
  --danger-soft: rgba(248, 113, 113, 0.13);
  --amber: #f5b942;
  --amber-soft: rgba(245, 185, 66, 0.13);
  --code-bg: #121212;
  --shadow-lg: 0 24px 64px rgba(0, 0, 0, 0.6);
  --shadow-popover: 0 14px 38px rgba(0, 0, 0, 0.52);
  --shadow-composer: 0 10px 36px rgba(0, 0, 0, 0.42);
  --mono: "Sarasa Mono SC", "Cascadia Mono", "JetBrains Mono", "Noto Sans Mono CJK SC", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;

  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 14px;
  line-height: 1.5;
  color: var(--fg);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

:host([data-theme="light"]),
.nsc-theme-light {
  /* Warm Codex Light (soft editorial stone & paper, never harsh #fff) */
  --bg-canvas: #fcfcfb;
  --bg-sidebar: #f3f3f1;
  --bg-list: #f8f8f6;
  --bg-surface: #f2f2ef;
  --bg-elevated: #ffffff;
  --bg-prompt: #f3f3f0;
  --bg-hover: rgba(0, 0, 0, 0.038);
  --bg-active: rgba(0, 0, 0, 0.068);
  --bg-input: #ffffff;
  --fade-bottom: linear-gradient(180deg, rgba(252, 252, 251, 0) 0%, rgba(252, 252, 251, 0.88) 42%, #fcfcfb 100%);
  --border: rgba(0, 0, 0, 0.058);
  --border-strong: rgba(0, 0, 0, 0.12);
  --fg: #1b1b18;
  --fg-secondary: #5c5c56;
  --fg-muted: #8a8a83;
  --visited-fg: #9a9a92;
  --primary-bg: #1b1b18;
  --primary-fg: #fcfcfb;
  --primary-hover: #2d2d29;
  --accent: #0f8a6b;
  --accent-soft: rgba(15, 138, 107, 0.1);
  --blue: #2563eb;
  --blue-soft: rgba(37, 99, 235, 0.08);
  --danger: #dc2626;
  --danger-soft: rgba(220, 38, 38, 0.09);
  --amber: #c27803;
  --amber-soft: rgba(194, 120, 3, 0.11);
  --code-bg: #f1f1ee;
  --shadow-lg: 0 24px 64px rgba(0, 0, 0, 0.14);
  --shadow-popover: 0 12px 34px rgba(0, 0, 0, 0.11);
  --shadow-composer: 0 8px 30px rgba(0, 0, 0, 0.075);
}

*, *::before, *::after { box-sizing: border-box; }
button, input, textarea, select { font: inherit; color: inherit; }
a { color: inherit; text-decoration: none; }

.nsc-app {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  display: grid;
  grid-template-columns: 230px var(--list-w, 320px) minmax(0, 1fr);
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background: var(--bg-canvas);
  color: var(--fg);
  transition: grid-template-columns 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}
.nsc-app.sidebar-collapsed { grid-template-columns: 0px var(--list-w, 320px) minmax(0, 1fr); }
.nsc-app.list-collapsed { grid-template-columns: 230px 0px minmax(0, 1fr); }
.nsc-app.sidebar-collapsed.list-collapsed { grid-template-columns: 0px 0px minmax(0, 1fr); }
.nsc-app.sidebar-collapsed .nsc-sidebar,
.nsc-app.list-collapsed .nsc-list-col { border-right-width: 0; overflow: hidden; padding: 0; visibility: hidden; }
.nsc-app.is-resizing { transition: none; user-select: none; cursor: col-resize; }
@media (max-width: 1120px) {
  .nsc-app { grid-template-columns: 204px min(var(--list-w, 280px), 290px) minmax(0, 1fr); }
  .nsc-app.sidebar-collapsed { grid-template-columns: 0px min(var(--list-w, 280px), 290px) minmax(0, 1fr); }
  .nsc-app.list-collapsed { grid-template-columns: 204px 0px minmax(0, 1fr); }
  .nsc-app.sidebar-collapsed.list-collapsed { grid-template-columns: 0px 0px minmax(0, 1fr); }
  .nsc-brand-badge { display: none; }
}

/* Minimal scrollbar */
.nsc-scroll {
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: thin;
  scrollbar-color: rgba(140, 140, 134, 0.22) transparent;
}
.nsc-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
.nsc-scroll::-webkit-scrollbar-track { background: transparent; }
.nsc-scroll::-webkit-scrollbar-thumb { background: rgba(140, 140, 134, 0.22); border-radius: 999px; }
.nsc-scroll::-webkit-scrollbar-thumb:hover { background: rgba(140, 140, 134, 0.38); }

.nsc-icon { display: inline-block; flex-shrink: 0; vertical-align: middle; }
.nsc-mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }

/* Quiet Codex Buttons */
.nsc-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--fg-secondary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}
.nsc-btn:hover { background: var(--bg-hover); color: var(--fg); border-color: var(--border-strong); }
.nsc-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.nsc-btn.primary { background: var(--primary-bg); color: var(--primary-fg); border-color: transparent; }
.nsc-btn.primary:hover { background: var(--primary-hover); }
.nsc-btn.ghost { border-color: transparent; color: var(--fg-muted); }
.nsc-btn.ghost:hover { background: var(--bg-hover); color: var(--fg); border-color: transparent; }
.nsc-btn.active { background: var(--bg-active); border-color: transparent; color: var(--fg); }
.nsc-btn.danger { color: var(--danger); border-color: rgba(248, 113, 113, 0.32); }
.nsc-btn.danger:hover { background: var(--danger-soft); }
.nsc-btn.sm { height: 26px; padding: 0 8px; font-size: 12px; border-radius: 7px; }
.nsc-btn.icon-only { width: 28px; height: 28px; padding: 0; border-radius: 7px; }

/* =========================
   1. LEFT RAIL (Quiet Codex)
   ========================= */
.nsc-sidebar {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border);
  padding: 12px 10px 10px;
  user-select: none;
  min-width: 0;
  contain: layout style;
}
.nsc-brand-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 2px 4px 10px;
}
.nsc-brand-row > button { flex-shrink: 0; }
.nsc-brand {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-weight: 600;
  font-size: 13px;
  letter-spacing: -0.02em;
  color: var(--fg);
}
.nsc-brand-name {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.nsc-brand-badge {
  flex-shrink: 0;
  font-family: var(--mono);
  font-size: 9.5px;
  font-weight: 500;
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--bg-active);
  color: var(--fg-muted);
}

/* Signature Codex quiet ghost "+ New Thread" trigger (no clunky black brick!) */
.nsc-sidebar-actions { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; }
.nsc-new-btn {
  width: 100%;
  height: 32px;
  padding: 0 9px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: var(--bg-surface);
  color: var(--fg);
  font-size: 12.5px;
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.nsc-new-btn:hover { background: var(--bg-active); border-color: var(--border-strong); }
.nsc-search-trigger {
  width: 100%;
  height: 30px;
  padding: 0 9px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: var(--fg-muted);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12.5px;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.nsc-search-trigger:hover { background: var(--bg-hover); color: var(--fg-secondary); }
.nsc-search-trigger .left { display: flex; align-items: center; gap: 8px; }
.nsc-kbd {
  font-family: var(--mono);
  font-size: 9.5px;
  padding: 1px 5px;
  border-radius: 4px;
  color: var(--fg-muted);
  background: var(--bg-hover);
}

.nsc-nav-scroll { flex: 1; min-height: 0; }
.nsc-nav-section-label {
  font-size: 10.5px;
  font-weight: 500;
  letter-spacing: 0.03em;
  color: var(--fg-muted);
  padding: 12px 9px 4px;
}
.nsc-nav-item {
  width: 100%;
  height: 29px;
  padding: 0 9px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: var(--fg-secondary);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
  cursor: pointer;
  text-align: left;
  transition: background 0.1s ease, color 0.1s ease;
}
.nsc-nav-item:hover { background: var(--bg-hover); color: var(--fg); }
.nsc-nav-item.active { background: var(--bg-active); color: var(--fg); font-weight: 500; }
.nsc-nav-item .nav-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* Muted monochrome dot — only gently reveals category hue on active/hover */
.nsc-cat-dot {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  flex-shrink: 0;
  opacity: 0.45;
  transition: opacity 0.12s ease;
}
.nsc-nav-item:hover .nsc-cat-dot,
.nsc-nav-item.active .nsc-cat-dot { opacity: 1; }

.nsc-badge-count {
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 600;
  min-width: 16px;
  height: 16px;
  padding: 0 5px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--danger);
  color: #fff;
}

.nsc-sidebar-footer {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.nsc-footer-tools { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; }
.nsc-tool-btn {
  height: 26px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--fg-muted);
  font-size: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
}
.nsc-tool-btn:hover { background: var(--bg-hover); color: var(--fg); }

.nsc-user-card {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 8px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.12s ease;
}
.nsc-user-card:hover { background: var(--bg-hover); }
.nsc-avatar {
  width: 26px;
  height: 26px;
  border-radius: 999px;
  object-fit: cover;
  background: var(--bg-surface);
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
  color: var(--fg-secondary);
}
.nsc-avatar.sm { width: 21px; height: 21px; font-size: 10px; }
.nsc-user-meta { min-width: 0; flex: 1; }
.nsc-user-name { font-size: 12.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nsc-user-sub { font-family: var(--mono); font-size: 10.5px; color: var(--fg-muted); }

/* =========================
   2. CENTER THREAD STREAM
   (Frameless Codex list)
   ========================= */
.nsc-list-col {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: var(--bg-list);
  border-right: 1px solid var(--border);
  min-width: 0;
  contain: layout style;
}
.nsc-list-header {
  height: 48px;
  flex-shrink: 0;
  padding: 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.nsc-list-title-wrap { display: flex; align-items: center; gap: 7px; min-width: 0; }
.nsc-list-title {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.nsc-source-pill {
  flex-shrink: 0;
  font-family: var(--mono);
  font-size: 9.5px;
  font-weight: 500;
  padding: 1px 5px;
  border-radius: 4px;
  color: var(--fg-muted);
  background: var(--bg-hover);
  text-transform: uppercase;
}
.nsc-source-pill.rss { color: var(--amber); background: var(--amber-soft); }
.nsc-list-actions { display: flex; align-items: center; gap: 2px; flex-shrink: 0; }

.nsc-tabs {
  display: flex;
  gap: 2px;
  padding: 0 10px 8px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}
.nsc-tab {
  flex: 1;
  height: 26px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--fg-muted);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}
.nsc-tab:hover { background: var(--bg-hover); color: var(--fg); }
.nsc-tab.active { background: var(--bg-active); color: var(--fg); }
.nsc-tab-badge {
  font-family: var(--mono);
  font-size: 9.5px;
  font-weight: 700;
  min-width: 15px;
  height: 15px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--danger);
  color: #fff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.nsc-notice-bar {
  padding: 7px 14px;
  font-size: 11.5px;
  color: var(--amber);
  background: var(--amber-soft);
  border-bottom: 1px solid var(--border);
}

.nsc-thread-list {
  flex: 1;
  min-height: 0;
  padding: 4px 8px;
  contain: strict;
  will-change: scroll-position;
}
/* Frameless task-stream row — NO hard rectangle border */
.nsc-thread-item {
  width: 100%;
  display: block;
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 9px;
  padding: 10px 11px;
  margin-bottom: 2px;
  cursor: pointer;
  transition: background 0.1s ease;
  content-visibility: auto;
  contain-intrinsic-size: 0 64px;
}
.nsc-thread-item:hover { background: var(--bg-hover); }
.nsc-thread-item.active { background: var(--bg-active); }
.nsc-thread-item.unread {
  border-left: 2px solid var(--blue);
  background: var(--blue-soft);
  padding-left: 9px;
}
.nsc-thread-item.unread .nsc-thread-title { font-weight: 600; color: var(--fg); }
.nsc-thread-item.is-visited .nsc-thread-title { color: var(--visited-fg); }
.nsc-thread-item.is-visited.active .nsc-thread-title { color: var(--fg); }
.nsc-thread-item.is-locked { opacity: 0.55; }
.nsc-thread-item.is-highlighted {
  border-left: 2px solid var(--amber);
  background: var(--amber-soft);
  padding-left: 9px;
}
.nsc-thread-title {
  font-size: 13px;
  font-weight: 450;
  line-height: 1.44;
  color: var(--fg);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}
.nsc-thread-excerpt {
  font-size: 12px;
  color: var(--fg-muted);
  margin-top: 3px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.nsc-thread-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 5px;
  font-size: 11px;
  color: var(--fg-muted);
}
.nsc-meta-left { display: flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; white-space: nowrap; }
.nsc-meta-right { display: flex; align-items: center; gap: 7px; font-family: var(--mono); font-size: 10.5px; flex-shrink: 0; }
.nsc-cat-tag {
  font-size: 10px;
  color: var(--fg-muted);
  background: var(--bg-hover);
  padding: 0 5px;
  border-radius: 4px;
  flex-shrink: 0;
}
.nsc-pin-tag {
  font-family: var(--mono);
  font-size: 9.5px;
  padding: 0 4px;
  border-radius: 4px;
  color: var(--fg-secondary);
  background: var(--bg-active);
  margin-right: 5px;
}
.nsc-unread-pill {
  font-family: var(--mono);
  font-size: 9.5px;
  font-weight: 600;
  padding: 0 4px;
  border-radius: 4px;
  background: var(--blue);
  color: #fff;
  margin-right: 5px;
}
.nsc-stat { display: inline-flex; align-items: center; gap: 3px; }
.nsc-load-more { padding: 10px 8px 14px; display: flex; align-items: center; justify-content: center; font-family: var(--mono); font-size: 11px; color: var(--fg-muted); }

.nsc-pager {
  height: 40px;
  flex-shrink: 0;
  padding: 0 12px;
  border-top: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--fg-muted);
}

/* =========================
   3. RIGHT CODEX STAGE
   (Frameless conversation stream!)
   ========================= */
.nsc-detail-col {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: var(--bg-canvas);
  min-width: 0;
  position: relative;
  overflow: hidden;
  container-type: inline-size;
  container-name: detail;
}
.nsc-detail-header {
  min-height: 48px;
  height: 48px;
  flex-shrink: 0;
  padding: 0 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  background: var(--bg-canvas);
  overflow: hidden;
}
.nsc-crumb {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--fg-muted);
}
.nsc-crumb > span,
.nsc-crumb > strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.nsc-crumb > button { flex-shrink: 0; }
.nsc-crumb strong { color: var(--fg-secondary); font-weight: 500; }
.nsc-detail-toolbar {
  display: flex;
  align-items: center;
  gap: 3px;
  flex: 0 1 auto;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  white-space: nowrap;
}
.nsc-detail-toolbar::-webkit-scrollbar { display: none; }
.nsc-detail-toolbar > * { flex-shrink: 0; }
@container detail (max-width: 600px) {
  .nsc-detail-header { padding: 0 10px; gap: 6px; }
  .nsc-crumb > span,
  .nsc-crumb > strong { display: none; }
  .nsc-detail-toolbar .nsc-btn.sm { padding: 0 6px; font-size: 11.5px; }
}

.nsc-detail-scroll {
  flex: 1;
  min-height: 0;
  padding: 12px 28px 140px; /* space under floating composer gradient */
  contain: strict;
  will-change: scroll-position;
}
.nsc-thread-container { max-width: 780px; margin: 0 auto; }
.nsc-thread-container.is-wide { max-width: 1020px; }

.nsc-post-head { padding: 4px 0 18px; }
.nsc-post-h1 {
  margin: 0 0 10px;
  font-size: 21px;
  font-weight: 600;
  line-height: 1.38;
  letter-spacing: -0.025em;
  color: var(--fg);
  word-break: break-word;
}
.nsc-post-byline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: var(--fg-muted);
}

/* OP sits as a soft borderless Codex prompt brief */
.nsc-msg {
  padding: 20px 2px;
  border-bottom: 1px solid var(--border);
  background: transparent;
  content-visibility: auto;
  contain-intrinsic-size: 0 110px;
}
.nsc-msg.op {
  padding: 18px 20px;
  margin-bottom: 12px;
  border-radius: 16px;
  border: none;
  background: var(--bg-prompt);
  content-visibility: visible;
}
.nsc-msg.is-mentioning-me {
  padding: 16px 18px;
  margin: 6px -10px;
  border-radius: 12px;
  border: none;
  border-left: 2px solid var(--amber);
  background: var(--amber-soft);
}
.nsc-msg.floor-pulse { animation: nsc-floor-pulse 2.2s ease; }
@keyframes nsc-floor-pulse {
  0% { box-shadow: 0 0 0 2px var(--amber), 0 0 24px rgba(245, 185, 66, 0.25); }
  100% { box-shadow: 0 0 0 0 transparent; }
}

.nsc-msg-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  margin-bottom: 8px;
}
.nsc-msg-author { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 7px; font-size: 12.5px; font-weight: 500; flex: 1 1 auto; min-width: 0; }
.nsc-author-trigger {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 2px 6px 2px 2px;
  margin-left: -2px;
  border-radius: 999px;
  border: none;
  background: transparent;
  color: var(--fg);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}
.nsc-author-trigger:hover { background: var(--bg-hover); }
.nsc-op-badge {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--accent-soft);
  color: var(--accent);
  border: 1px solid rgba(16, 163, 127, 0.34);
  letter-spacing: 0.02em;
  flex-shrink: 0;
}
.nsc-msg.is-op-reply {
  padding-left: 12px;
  margin-left: -12px;
  border-left: 2.5px solid var(--accent);
  border-radius: 4px;
}
.nsc-mention-me-badge {
  font-family: var(--mono);
  font-size: 9.5px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--amber-soft);
  color: var(--amber);
}
.nsc-floor-badge { font-family: var(--mono); font-size: 11px; color: var(--fg-muted); }
button.nsc-floor-badge { border: none; background: transparent; padding: 0 2px; border-radius: 4px; cursor: pointer; }
button.nsc-floor-badge:hover { color: var(--fg); background: var(--bg-hover); }
/* Actions stay clearly visible and brighten on hover */
.nsc-msg-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 3px; flex-shrink: 0; margin-left: auto; opacity: 0.72; transition: opacity 0.14s ease; }
.nsc-msg:hover .nsc-msg-actions { opacity: 1; }
.nsc-post-filter-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  margin-bottom: 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
}
.nsc-post-filter-bar .nsc-input { height: 26px; padding: 0 8px; font-size: 12px; border-color: transparent; background: transparent; }
.nsc-post-filter-bar .nsc-input:focus { border-color: transparent; }

.nsc-comments-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 18px 2px 6px;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--fg-muted);
}

/* Prose */
.nsc-prose { font-size: 14.5px; line-height: 1.72; color: var(--fg); word-break: break-word; overflow-wrap: anywhere; }
.nsc-prose > :first-child { margin-top: 0; }
.nsc-prose > :last-child { margin-bottom: 0; }
.nsc-prose p { margin: 0.6em 0; }
.nsc-prose h1, .nsc-prose h2, .nsc-prose h3, .nsc-prose h4 { margin: 1.1em 0 0.45em; font-weight: 600; letter-spacing: -0.02em; }
.nsc-prose a { color: var(--blue); text-decoration: underline; text-decoration-color: rgba(122, 179, 255, 0.35); text-underline-offset: 2px; }
.nsc-prose a:hover { text-decoration-color: currentColor; }
.nsc-prose a.nsc-mention-me,
.nsc-prose .nsc-mention-me {
  display: inline-block;
  padding: 0 5px;
  border-radius: 5px;
  background: var(--amber-soft);
  color: var(--amber);
  font-weight: 600;
  text-decoration: none;
}
.nsc-prose blockquote {
  margin: 0.7em 0;
  padding: 8px 14px;
  border-left: 2px solid var(--border-strong);
  color: var(--fg-secondary);
}
.nsc-prose code {
  font-family: var(--mono);
  font-size: 0.87em;
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--bg-hover);
}
.nsc-code-wrap {
  position: relative;
  margin: 0.85em 0;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--code-bg);
  overflow: hidden;
}
.nsc-code-wrap.is-ansi { background: #0d1117; border-color: rgba(255, 255, 255, 0.09); contain: layout style paint; }
.nsc-code-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border);
  font-family: var(--mono);
  font-size: 11px;
  color: var(--fg-muted);
}
.nsc-code-wrap.is-ansi .nsc-code-bar { color: #8b949e; border-bottom-color: rgba(255, 255, 255, 0.07); }
.nsc-code-actions { display: inline-flex; align-items: center; gap: 6px; }
.nsc-code-copy {
  display: inline-flex; align-items: center; gap: 4px;
  border: none; background: transparent; color: var(--fg-secondary);
  font-family: var(--mono); font-size: 11px; cursor: pointer;
  padding: 2px 6px; border-radius: 5px;
}
.nsc-code-copy:hover { background: var(--bg-hover); color: var(--fg); }
.nsc-code-wrap.is-ansi .nsc-code-copy { color: #a1a1aa; }
.nsc-code-wrap.is-ansi .nsc-code-copy:hover { background: rgba(255,255,255,0.08); color: #fff; }
.nsc-prose pre { margin: 0; padding: 12px 14px; overflow-x: auto; font-family: var(--mono); font-size: 12px; line-height: 1.48; }
.nsc-prose pre code { padding: 0; border: none; background: transparent; }
.nsc-code-wrap.is-ansi pre { color: #e5e7eb; line-height: 1.4; letter-spacing: 0; font-variant-ligatures: none; tab-size: 4; white-space: pre; }
.nsc-code-wrap.is-ansi.is-collapsed pre { max-height: 360px; overflow-y: hidden; -webkit-mask-image: linear-gradient(180deg, #000 72%, transparent); mask-image: linear-gradient(180deg, #000 72%, transparent); }
.nsc-code-wrap.is-ansi .a-b { font-weight: 700; }
.nsc-code-wrap.is-ansi .a-d { opacity: 0.65; }
.nsc-code-wrap.is-ansi .a-i { font-style: italic; }
.nsc-code-wrap.is-ansi .a-u { text-decoration: underline; }
.nsc-code-wrap.is-ansi .a-s { text-decoration: line-through; }
.nsc-code-wrap.is-ansi .a-u.a-s { text-decoration: underline line-through; }

.nsc-prose img { max-width: 100%; height: auto; border-radius: 10px; margin: 8px 0; cursor: zoom-in; display: block; }
.nsc-prose img.sticker { display: inline-block; width: auto; height: auto; max-height: 50px; min-height: 22px; margin: 0 2px; border: none; border-radius: 4px; vertical-align: middle; cursor: default; }
.nsc-prose img.sticker[src*="yct"], .nsc-prose img.sticker[src*="ac"] { max-height: 44px; }
.nsc-prose img.nq-badge { display: inline-block; height: auto; max-height: 26px; margin: 2px 3px 2px 0; border: none; border-radius: 4px; vertical-align: middle; cursor: default; }

.nsc-prose details { margin: 0.7em 0; border-radius: 10px; border: 1px solid var(--border); background: var(--bg-surface); overflow: hidden; }
.nsc-prose summary { padding: 8px 14px; font-size: 13px; font-weight: 500; cursor: pointer; user-select: none; color: var(--fg); }
.nsc-prose details[open] > summary { border-bottom: 1px solid var(--border); }
.nsc-prose details > :not(summary) { margin-left: 12px; margin-right: 12px; }
.nsc-prose table { width: 100%; border-collapse: collapse; margin: 0.8em 0; font-size: 13px; }
.nsc-prose th, .nsc-prose td { border-bottom: 1px solid var(--border); padding: 7px 10px; text-align: left; }
.nsc-prose th { font-weight: 600; color: var(--fg-secondary); }

.nsc-floor-pager { display: flex; align-items: center; justify-content: center; gap: 10px; margin: 18px 0 8px; font-family: var(--mono); font-size: 11.5px; color: var(--fg-muted); }

/* =========================
   SIGNATURE CODEX FLOATING COMPOSER
   (Gradient fade — NO hard top line!)
   ========================= */
.nsc-composer-dock {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 28px 28px 18px;
  background: var(--fade-bottom);
  pointer-events: none;
}
.nsc-composer {
  pointer-events: auto;
  max-width: 780px;
  margin: 0 auto;
  border-radius: 22px;
  border: 1px solid var(--border-strong);
  background: var(--bg-input);
  box-shadow: var(--shadow-composer);
  padding: 11px 14px 9px;
}
.nsc-composer:focus-within { border-color: var(--fg-muted); }
.nsc-quote-chip {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 2px 8px; margin-bottom: 6px; border-radius: 6px;
  background: var(--bg-active); color: var(--fg-secondary);
  font-family: var(--mono); font-size: 11px;
}
.nsc-quote-chip button { border: none; background: transparent; color: var(--fg-muted); cursor: pointer; padding: 0; display: inline-flex; }
.nsc-composer textarea {
  width: 100%; min-height: 40px; max-height: 170px; resize: none;
  border: none; outline: none; background: transparent; color: var(--fg);
  font-size: 14px; line-height: 1.5; padding: 2px 2px 6px;
}
.nsc-composer textarea::placeholder { color: var(--fg-muted); }
.nsc-composer-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 2px; }
.nsc-composer-tools { display: flex; align-items: center; gap: 1px; flex-wrap: wrap; }
.nsc-composer-hint { font-family: var(--mono); font-size: 10.5px; color: var(--fg-muted); margin-right: 6px; }
.nsc-send-btn {
  width: 30px; height: 30px; border-radius: 999px; border: none;
  background: var(--primary-bg); color: var(--primary-fg);
  display: inline-flex; align-items: center; justify-content: center;
  cursor: pointer; transition: opacity 0.14s ease, transform 0.1s ease;
}
.nsc-send-btn:hover:not(:disabled) { opacity: 0.9; transform: translateY(-1px); }
.nsc-send-btn:disabled { opacity: 0.3; cursor: not-allowed; }
.nsc-preview-box { min-height: 48px; max-height: 180px; overflow-y: auto; padding: 8px 10px; margin-bottom: 4px; border-radius: 10px; background: var(--bg-surface); font-size: 13.5px; }

/* Empty & Skeleton */
.nsc-empty { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 32px; color: var(--fg-muted); }
.nsc-empty-icon { width: 44px; height: 44px; border-radius: 12px; background: var(--bg-surface); display: flex; align-items: center; justify-content: center; margin-bottom: 14px; color: var(--fg); }
.nsc-empty h2 { margin: 0 0 6px; font-size: 16px; font-weight: 600; color: var(--fg); letter-spacing: -0.02em; }
.nsc-empty p { margin: 0 0 18px; font-size: 13px; max-width: 360px; color: var(--fg-secondary); }
.nsc-shortcut-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; font-size: 11.5px; }
.nsc-shortcut-pill { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 8px; background: var(--bg-surface); color: var(--fg-secondary); }
.nsc-skeleton { height: 56px; border-radius: 9px; margin-bottom: 5px; background: var(--bg-hover); opacity: 0.7; }

/* Badges */
.nsc-lv-badge { font-family: var(--mono); font-size: 9.5px; font-weight: 600; padding: 1px 5px; border-radius: 4px; background: var(--bg-hover); color: var(--fg-muted); line-height: 1.3; flex-shrink: 0; }
.nsc-lv-badge.lv-high { color: var(--amber); background: var(--amber-soft); }
.nsc-lv-badge.lv-max { color: var(--accent); background: var(--accent-soft); }
.nsc-lock-badge { display: inline-flex; align-items: center; gap: 2px; font-family: var(--mono); font-size: 9.5px; font-weight: 600; padding: 0 4px; border-radius: 4px; color: var(--amber); background: var(--amber-soft); margin-right: 5px; }
.nsc-friend-badge { display: inline-flex; align-items: center; gap: 3px; font-size: 9.5px; font-weight: 600; padding: 0 5px; border-radius: 4px; color: var(--accent); background: var(--accent-soft); flex-shrink: 0; }
.nsc-folded-row, .nsc-blocked-comment { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; margin-bottom: 4px; border-radius: 8px; background: var(--bg-hover); color: var(--fg-muted); font-size: 12px; }

/* Vote pills */
.nsc-vote-btn { display: inline-flex; align-items: center; gap: 3px; height: 24px; padding: 0 6px; border-radius: 6px; border: none; background: transparent; color: var(--fg-muted); font-size: 11.5px; cursor: pointer; }
.nsc-vote-btn:hover { background: var(--bg-hover); color: var(--fg); }
.nsc-vote-btn.voted { color: var(--accent); background: var(--accent-soft); }

/* Density scales */
.nsc-app[data-density="compact"] .nsc-prose { font-size: 13.5px; line-height: 1.62; }
.nsc-app[data-density="compact"] .nsc-thread-item { padding: 7px 10px; }
.nsc-app[data-density="relaxed"] .nsc-prose { font-size: 15.5px; line-height: 1.82; }
.nsc-app[data-density="relaxed"] .nsc-thread-item { padding: 13px 12px; }

/* Popovers & Modals */
.nsc-popover-host { position: fixed; inset: 0; z-index: 2147483080; pointer-events: none; }
.nsc-popover { position: fixed; width: 276px; border-radius: 14px; border: 1px solid var(--border-strong); background: var(--bg-elevated); color: var(--fg); box-shadow: var(--shadow-popover); padding: 12px; pointer-events: auto; animation: nsc-pop-in 0.14s cubic-bezier(0.22, 1, 0.36, 1); }
.nsc-popover.wide { width: 320px; }
.nsc-popover.picker { width: 356px; max-width: calc(100vw - 24px); padding: 10px; }
@keyframes nsc-pop-in { from { opacity: 0; transform: translateY(5px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
.nsc-pop-head { display: flex; align-items: center; gap: 10px; padding-bottom: 10px; border-bottom: 1px solid var(--border); }
.nsc-pop-head.is-clickable { width: 100%; border-left: none; border-right: none; border-top: none; background: transparent; color: inherit; text-align: left; cursor: pointer; border-radius: 8px 8px 0 0; padding: 4px 4px 10px; transition: background 0.12s ease; }
.nsc-pop-head.is-clickable:hover { background: var(--bg-hover); }
.nsc-pop-avatar { width: 40px; height: 40px; border-radius: 999px; object-fit: cover; background: var(--bg-surface); display: flex; align-items: center; justify-content: center; font-weight: 600; font-size: 15px; flex-shrink: 0; }
.nsc-pop-name-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.nsc-pop-name { font-weight: 600; font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nsc-pop-uid { font-family: var(--mono); font-size: 11px; color: var(--fg-muted); margin-top: 2px; }
.nsc-pop-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin: 10px 0; }
.nsc-pop-stat { padding: 8px 6px; border-radius: 9px; background: var(--bg-surface); text-align: center; border: 1px solid transparent; transition: background 0.12s ease, border-color 0.12s ease; }
button.nsc-pop-stat { width: 100%; cursor: pointer; font-family: inherit; color: inherit; }
button.nsc-pop-stat:hover { background: var(--bg-hover); border-color: var(--border-strong); }
.nsc-pop-stat .val { font-family: var(--mono); font-variant-numeric: tabular-nums; font-weight: 600; font-size: 13px; color: var(--fg); }
.nsc-pop-stat .lbl { font-size: 10.5px; color: var(--fg-muted); margin-top: 1px; }
.nsc-pop-checkin-box {
  padding: 8px;
  border-radius: 10px;
  background: var(--bg-surface);
  margin: 0 0 6px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.nsc-pop-checkin-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  color: var(--fg-muted);
  padding: 0 2px;
}
.nsc-seg {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px;
  padding: 3px;
  border-radius: 8px;
  background: var(--bg-hover);
}
.nsc-seg-btn {
  height: 27px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--fg-muted);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
}
.nsc-seg-btn:hover { color: var(--fg); }
.nsc-seg-btn.active {
  background: var(--bg-elevated);
  color: var(--fg);
  border-color: var(--border-strong);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
}
.nsc-seg-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--fg-muted);
  opacity: 0.35;
  flex-shrink: 0;
  transition: background 0.14s ease, opacity 0.14s ease, box-shadow 0.14s ease;
}
.nsc-seg-btn.active .nsc-seg-dot {
  background: var(--accent);
  opacity: 1;
  box-shadow: 0 0 0 2px var(--accent-soft);
}
.nsc-pop-checkin-action {
  width: 100%;
  height: 30px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  color: var(--fg);
  font-size: 12px;
  font-weight: 500;
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.nsc-pop-checkin-action:hover { border-color: var(--border-strong); background: var(--bg-hover); }
.nsc-pop-checkin-action.is-done { color: var(--accent); border-color: var(--accent-soft); }
.nsc-pop-checkin-action .left { display: inline-flex; align-items: center; gap: 6px; }
.nsc-pop-checkin-action .hint { font-family: var(--mono); font-size: 10.5px; color: var(--fg-muted); }
.nsc-pop-menu { display: flex; flex-direction: column; gap: 2px; }
.nsc-pop-item { width: 100%; height: 32px; padding: 0 9px; border-radius: 8px; border: none; background: transparent; color: var(--fg); font-size: 12.5px; display: flex; align-items: center; justify-content: space-between; gap: 8px; cursor: pointer; text-align: left; transition: background 0.12s ease, color 0.12s ease; }
.nsc-pop-item:hover { background: var(--bg-hover); }
.nsc-pop-item .left { display: flex; align-items: center; gap: 8px; }
.nsc-pop-badge {
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 600;
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--danger);
  color: #fff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.nsc-pop-sep { height: 1px; background: var(--border); margin: 4px 0; }
.nsc-pop-qr-list { max-height: 220px; overflow-y: auto; display: flex; flex-direction: column; gap: 3px; margin: 8px 0; }
.nsc-pop-qr-row { display: flex; align-items: center; gap: 6px; }
.nsc-pop-qr-row .nsc-pop-item { flex: 1; min-width: 0; }
.nsc-pop-qr-row .text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.nsc-picker-tabs { display: flex; gap: 4px; padding-bottom: 8px; margin-bottom: 8px; border-bottom: 1px solid var(--border); overflow-x: auto; }
.nsc-picker-tab { padding: 4px 9px; border-radius: 7px; border: none; background: transparent; color: var(--fg-secondary); font-size: 12px; cursor: pointer; white-space: nowrap; }
.nsc-picker-tab.active { background: var(--bg-active); color: var(--fg); font-weight: 500; }
.nsc-picker-scroll { max-height: 224px; overflow-y: auto; }
.nsc-picker-group-title { font-size: 10.5px; font-weight: 600; color: var(--fg-muted); margin: 4px 2px 6px; }
.nsc-emoji-grid { display: grid; grid-template-columns: repeat(8, 1fr); gap: 3px; margin-bottom: 8px; }
.nsc-emoji-btn { height: 34px; border-radius: 7px; border: none; background: transparent; font-size: 19px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.nsc-emoji-btn:hover { background: var(--bg-hover); }
.nsc-sticker-grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 5px; }
.nsc-sticker-btn { height: 48px; border-radius: 8px; border: none; background: transparent; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 4px; }
.nsc-sticker-btn:hover { background: var(--bg-hover); }
.nsc-sticker-btn img { max-width: 38px; max-height: 38px; object-fit: contain; }
.nsc-kaomoji-grid { display: flex; flex-wrap: wrap; gap: 5px; }
.nsc-kaomoji-btn { padding: 5px 9px; border-radius: 7px; border: 1px solid var(--border); background: var(--bg-surface); color: var(--fg); font-size: 12px; cursor: pointer; }

.nsc-backdrop { position: fixed; inset: 0; z-index: 2147483100; background: rgba(0, 0, 0, 0.5); backdrop-filter: blur(5px); display: flex; align-items: center; justify-content: center; padding: 20px; }
.nsc-modal { width: 100%; max-width: 560px; max-height: 88vh; display: flex; flex-direction: column; border-radius: 16px; border: 1px solid var(--border-strong); background: var(--bg-elevated); box-shadow: var(--shadow-lg); overflow: hidden; color: var(--fg); animation: nsc-pop-in 0.14s ease; }
.nsc-modal.wide { max-width: 680px; }
.nsc-modal.split { max-width: 1040px; width: min(1040px, 95vw); }
.nsc-modal.fullscreen { max-width: calc(100vw - 28px); width: calc(100vw - 28px); height: calc(100vh - 28px); max-height: calc(100vh - 28px); }
.nsc-modal.fullscreen .nsc-modal-body { flex: 1; display: flex; flex-direction: column; }
.nsc-modal.fullscreen .nsc-editor-field { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.nsc-modal.fullscreen .nsc-editor-split { flex: 1; min-height: 0; }
.nsc-modal.fullscreen .nsc-textarea,
.nsc-modal.fullscreen .nsc-modal-preview { flex: 1; max-height: none; min-height: 240px; height: 100%; }
.nsc-md-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px;
  padding: 4px 6px;
  border: 1px solid var(--border-strong);
  border-bottom: none;
  border-radius: 9px 9px 0 0;
  background: var(--bg-surface);
}
.nsc-md-toolbar + .nsc-textarea,
.nsc-md-toolbar + .nsc-editor-split .nsc-textarea {
  border-top-left-radius: 0;
  border-top-right-radius: 0;
}
.nsc-md-toolbar + .nsc-editor-split .nsc-modal-preview {
  border-top-left-radius: 0;
  border-top-right-radius: 0;
}
.nsc-md-btn {
  width: 26px;
  height: 26px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--fg-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 0.1s ease, color 0.1s ease;
}
.nsc-md-btn:hover { background: var(--bg-hover); color: var(--fg); }
.nsc-md-btn:active { background: var(--bg-active); }
.nsc-md-btn:disabled { opacity: 0.35; cursor: not-allowed; }
.nsc-md-sep {
  width: 1px;
  height: 14px;
  background: var(--border-strong);
  margin: 0 3px;
  flex-shrink: 0;
}
.nsc-word-count {
  margin-left: auto;
  padding: 0 4px;
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--fg-muted);
  white-space: nowrap;
}
.nsc-prose del { text-decoration: line-through; opacity: 0.78; }
.nsc-prose ul, .nsc-prose ol { margin: 6px 0; padding-left: 22px; }
.nsc-prose li { margin: 2px 0; }
.nsc-editor-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 12px;
  align-items: stretch;
}
@media (max-width: 780px) {
  .nsc-editor-split { grid-template-columns: 1fr; }
}
.nsc-editor-split .nsc-textarea,
.nsc-editor-split .nsc-modal-preview {
  min-height: 280px;
  max-height: 440px;
}
.nsc-modal-preview {
  min-height: 170px;
  max-height: 420px;
  overflow-y: auto;
  border-radius: 9px;
  border: 1px solid var(--border-strong);
  background: var(--bg-canvas);
  padding: 12px 14px;
  font-size: 13.5px;
  line-height: 1.65;
}
.nsc-modal-preview img { max-width: 100%; height: auto; border-radius: 8px; }
.nsc-editor-mode-bar {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: var(--bg-hover);
}
.nsc-editor-mode-btn {
  height: 22px;
  padding: 0 8px;
  border-radius: 5px;
  border: none;
  background: transparent;
  color: var(--fg-muted);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.nsc-editor-mode-btn:hover { color: var(--fg); }
.nsc-editor-mode-btn.active {
  background: var(--bg-elevated);
  color: var(--fg);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
}
.nsc-modal-head { display: flex; align-items: center; justify-content: space-between; padding: 13px 16px; border-bottom: 1px solid var(--border); font-weight: 600; font-size: 13.5px; }
.nsc-modal-body { padding: 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
.nsc-modal-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--border); }
.nsc-field label { display: block; font-size: 12px; font-weight: 500; color: var(--fg-secondary); margin-bottom: 5px; }
.nsc-input, .nsc-select, .nsc-textarea { width: 100%; border-radius: 9px; border: 1px solid var(--border-strong); background: var(--bg-input); color: var(--fg); padding: 8px 10px; font-size: 13px; outline: none; }
.nsc-input:focus, .nsc-select:focus, .nsc-textarea:focus { border-color: var(--fg-muted); }
.nsc-textarea { min-height: 170px; resize: vertical; line-height: 1.55; }
.nsc-field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.nsc-field-hint { font-size: 11.5px; color: var(--fg-muted); margin-top: 4px; }
.nsc-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border-radius: 10px; background: var(--bg-surface); }

.nsc-center-tabs { display: flex; gap: 4px; padding: 10px 16px 0; border-bottom: 1px solid var(--border); }
.nsc-center-tab { padding: 7px 12px; border: none; border-bottom: 2px solid transparent; background: transparent; color: var(--fg-secondary); font-size: 12.5px; cursor: pointer; }
.nsc-center-tab.active { color: var(--fg); border-bottom-color: var(--primary-bg); font-weight: 500; }
.nsc-entity-list { display: flex; flex-direction: column; gap: 6px; max-height: 280px; overflow-y: auto; }
.nsc-entity-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: 9px; background: var(--bg-surface); font-size: 12.5px; }
.nsc-entity-row .meta { font-family: var(--mono); font-size: 11px; color: var(--fg-muted); }
.nsc-cmd-list { display: flex; flex-direction: column; gap: 2px; margin-top: 6px; }
.nsc-cmd-item { width: 100%; padding: 8px 10px; border-radius: 8px; border: none; background: transparent; color: var(--fg); font-size: 13px; display: flex; align-items: center; justify-content: space-between; cursor: pointer; text-align: left; }
.nsc-cmd-item:hover { background: var(--bg-hover); }
.nsc-cmd-item .left { display: flex; align-items: center; gap: 8px; }
.nsc-cmd-item .hint { font-family: var(--mono); font-size: 11px; color: var(--fg-muted); }

/* Collection search bar */
.nsc-col-search-bar { padding: 8px 10px; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 6px; flex-shrink: 0; }
.nsc-col-search-row { display: flex; gap: 5px; align-items: center; }
.nsc-col-search-row .nsc-input { height: 29px; padding: 0 9px; font-size: 12px; }
.nsc-col-search-meta { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11px; color: var(--fg-muted); }
.nsc-col-search-meta .modes { display: inline-flex; gap: 4px; }
.nsc-match-mark { background: var(--amber-soft); color: var(--amber); border-radius: 3px; padding: 0 2px; font-weight: 600; }

/* Profile & DM Views */
.nsc-profile-wrap, .nsc-dm-wrap { max-width: 780px; margin: 0 auto; }
.nsc-profile-banner, .nsc-dm-card { border-radius: 16px; background: var(--bg-prompt); padding: 20px 22px; margin-bottom: 16px; }
.nsc-profile-top { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.nsc-profile-avatar { width: 58px; height: 58px; border-radius: 999px; object-fit: cover; background: var(--bg-surface); flex-shrink: 0; }
.nsc-profile-info { flex: 1; min-width: 180px; }
.nsc-profile-name-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.nsc-profile-name { font-size: 19px; font-weight: 600; letter-spacing: -0.02em; }
.nsc-profile-sub { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-top: 4px; font-family: var(--mono); font-size: 11.5px; color: var(--fg-muted); }
.nsc-profile-sub span { display: inline-flex; align-items: center; gap: 4px; }
.nsc-profile-actions { display: flex; align-items: center; gap: 6px; }
.nsc-profile-stats-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-top: 16px; }
@media (max-width: 680px) { .nsc-profile-stats-grid { grid-template-columns: repeat(3, 1fr); } }
.nsc-profile-stat { padding: 10px 8px; border-radius: 10px; background: var(--bg-canvas); text-align: center; border: 1px solid transparent; transition: background 0.12s ease, border-color 0.12s ease; }
button.nsc-profile-stat { width: 100%; cursor: pointer; font-family: inherit; }
button.nsc-profile-stat:hover { background: var(--bg-hover); border-color: var(--border-strong); }
button.nsc-profile-stat.active { border-color: var(--accent); background: var(--accent-soft); }
.nsc-profile-stat .val { font-family: var(--mono); font-variant-numeric: tabular-nums; font-size: 15px; font-weight: 600; color: var(--fg); }
.nsc-profile-stat .lbl { font-size: 10.5px; color: var(--fg-muted); margin-top: 2px; }
.nsc-profile-bio { margin-top: 12px; font-size: 13px; color: var(--fg-secondary); }
.nsc-profile-readme { margin-top: 8px; padding: 14px 16px; border-radius: 12px; background: var(--bg-prompt); font-size: 13.5px; overflow-x: auto; }
.nsc-profile-readme img { max-width: 100%; height: auto; border-radius: 8px; }
.nsc-profile-tabs { display: flex; align-items: center; gap: 4px; padding-bottom: 10px; margin-bottom: 10px; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
.nsc-list-author-btn {
  border: none;
  background: transparent;
  padding: 0 2px;
  border-radius: 4px;
  color: var(--fg-secondary);
  font: inherit;
  cursor: pointer;
  transition: color 0.12s ease, background 0.12s ease;
}
.nsc-list-author-btn:hover { color: var(--accent); background: var(--bg-hover); text-decoration: underline; }
.nsc-prose table { width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 12.5px; }
.nsc-prose th, .nsc-prose td { border: 1px solid var(--border-strong); padding: 6px 8px; text-align: left; vertical-align: top; }
.nsc-prose th { background: var(--bg-surface); font-weight: 600; }
.nsc-prose hr { border: none; border-top: 1px solid var(--border); margin: 12px 0; }
.nsc-profile-item { width: 100%; display: block; text-align: left; padding: 12px 10px; border: none; border-bottom: 1px solid var(--border); background: transparent; cursor: pointer; }
.nsc-profile-item:hover { background: var(--bg-hover); border-radius: 8px; }
.nsc-profile-item-title { font-size: 13.5px; font-weight: 500; color: var(--fg); }
.nsc-profile-item-excerpt { font-size: 12px; color: var(--fg-secondary); margin-top: 4px; }
.nsc-profile-item-meta { display: flex; align-items: center; gap: 8px; margin-top: 6px; font-family: var(--mono); font-size: 11px; color: var(--fg-muted); }
.nsc-dm-bubble { margin-top: 14px; padding: 14px 16px; border-radius: 12px; background: var(--bg-canvas); }

/* Callout */
.nsc-callout { --co: 122, 179, 255; margin: 0.8em 0; padding: 10px 14px; border-radius: 10px; border-left: 2px solid rgb(var(--co)); background: rgba(var(--co), 0.08); }
.nsc-callout[data-callout="tip"], .nsc-callout[data-callout="success"], .nsc-callout[data-callout="done"] { --co: 16, 163, 127; }
.nsc-callout[data-callout="warning"], .nsc-callout[data-callout="question"] { --co: 245, 185, 66; }
.nsc-callout[data-callout="danger"], .nsc-callout[data-callout="error"], .nsc-callout[data-callout="bug"] { --co: 248, 113, 113; }
.nsc-callout-title { font-size: 12px; font-weight: 600; color: rgb(var(--co)); margin-bottom: 3px; }
.nsc-callout-body { font-size: 13.5px; color: var(--fg); }

/* Jump bar & Toasts & Lightbox & Restore pill */
.nsc-jump-bar { position: absolute; right: 20px; bottom: 132px; z-index: 20; display: flex; flex-direction: column; gap: 2px; padding: 3px; border-radius: 10px; border: 1px solid var(--border-strong); background: var(--bg-elevated); box-shadow: var(--shadow-popover); }
.nsc-jump-bar button { width: 28px; height: 28px; border-radius: 7px; border: none; background: transparent; color: var(--fg-muted); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
.nsc-jump-bar button:hover { background: var(--bg-hover); color: var(--fg); }
.nsc-lightbox img { max-width: 92vw; max-height: 90vh; border-radius: 10px; box-shadow: var(--shadow-lg); }
.nsc-toast-host { position: fixed; top: 56px; right: 20px; z-index: 2147483200; display: flex; flex-direction: column; gap: 6px; pointer-events: none; max-width: min(360px, calc(100vw - 32px)); }
.nsc-toast { padding: 8px 13px; border-radius: 9px; border: 1px solid var(--border-strong); background: var(--bg-elevated); color: var(--fg); font-size: 12.5px; box-shadow: var(--shadow-popover); }
.nsc-toast.success { border-color: var(--accent); }
.nsc-toast.error { border-color: var(--danger); color: var(--danger); }
.nsc-restore-pill { position: fixed; right: 18px; bottom: 18px; z-index: 2147483000; height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.16); background: #181818; color: #ececea; font-size: 12px; display: inline-flex; align-items: center; gap: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.45); cursor: pointer; }

/* Responsive */
.nsc-mobile-back { display: none; }
@media (max-width: 820px) {
  .nsc-app,
  .nsc-app.sidebar-collapsed,
  .nsc-app.list-collapsed,
  .nsc-app.sidebar-collapsed.list-collapsed { grid-template-columns: 1fr; }
  .nsc-sidebar { display: none; }
  .nsc-app.mobile-detail .nsc-list-col { display: none; }
  .nsc-app:not(.mobile-detail) .nsc-detail-col { display: none; }
  .nsc-mobile-back { display: inline-flex; }
  .nsc-detail-scroll { padding: 14px 14px 140px; }
  .nsc-composer-dock { padding: 20px 12px 12px; }
}

/* =========================
   v2.1 PALETTES, RESIZE, COMPACT COMPOSER & SYNTAX
   ========================= */
:host([data-palette="obsidian"]),
.nsc-palette-obsidian {
  --bg-canvas: #0c0c0c;
  --bg-sidebar: #050505;
  --bg-list: #090909;
  --bg-surface: #141414;
  --bg-elevated: #181818;
  --bg-prompt: #151515;
  --bg-input: #171717;
  --fade-bottom: linear-gradient(180deg, rgba(12, 12, 12, 0) 0%, rgba(12, 12, 12, 0.9) 44%, #0c0c0c 100%);
  --code-bg: #070707;
}
:host([data-palette="mist"]),
.nsc-palette-mist {
  --bg-canvas: #f8fafc;
  --bg-sidebar: #eef2f6;
  --bg-list: #f1f5f9;
  --bg-surface: #e8eef5;
  --bg-elevated: #ffffff;
  --bg-prompt: #eef2f7;
  --bg-input: #ffffff;
  --fade-bottom: linear-gradient(180deg, rgba(248, 250, 252, 0) 0%, rgba(248, 250, 252, 0.9) 44%, #f8fafc 100%);
  --border: rgba(15, 23, 42, 0.07);
  --border-strong: rgba(15, 23, 42, 0.13);
  --fg: #0f172a;
  --fg-secondary: #475569;
  --fg-muted: #64748b;
  --code-bg: #edf2f7;
}

/* Drag resize handle on right edge of middle column */
.nsc-list-col { position: relative; }
.nsc-resize-handle {
  position: absolute;
  top: 0;
  right: -3px;
  width: 6px;
  height: 100%;
  cursor: col-resize;
  z-index: 15;
  background: transparent;
  transition: background 0.14s ease;
}
.nsc-resize-handle:hover,
.nsc-app.is-resizing .nsc-resize-handle {
  background: var(--accent-soft);
}
.nsc-app.list-collapsed .nsc-resize-handle { display: none; }

/* Ultra-thin reading progress bar */
.nsc-read-progress {
  position: absolute;
  top: 48px;
  left: 0;
  right: 0;
  height: 2px;
  background: transparent;
  z-index: 18;
  pointer-events: none;
}
.nsc-read-progress > div {
  height: 100%;
  width: 0%;
  background: var(--accent);
  opacity: 0.72;
  transition: width 0.08s linear;
}

/* Compact-idle, expand-on-focus Codex Composer */
.nsc-composer {
  transition: padding 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease;
}
.nsc-composer.is-compact {
  padding: 7px 10px 7px 14px;
  border-radius: 999px;
}
.nsc-composer.is-compact .nsc-composer-compact-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.nsc-composer.is-compact textarea {
  min-height: 28px;
  height: 28px;
  line-height: 28px;
  padding: 0 2px;
  overflow: hidden;
  white-space: nowrap;
  flex: 1;
}
.nsc-composer.is-compact .nsc-composer-bar {
  display: none;
}
.nsc-composer.is-dragover {
  border-color: var(--accent) !important;
  box-shadow: 0 0 0 2px var(--accent-soft), var(--shadow-lg) !important;
}

/* Quiet monochrome category linear icons */
.nsc-nav-item .nav-cat-ico {
  color: var(--fg-muted);
  display: inline-flex;
  align-items: center;
  transition: color 0.12s ease;
}
.nsc-nav-item:hover .nav-cat-ico,
.nsc-nav-item.active .nav-cat-ico { color: var(--fg); }

.nsc-nav-group-btn {
  width: 100%;
  border: none;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10.5px;
  font-weight: 500;
  letter-spacing: 0.03em;
  color: var(--fg-muted);
  padding: 12px 9px 4px;
  cursor: pointer;
}
.nsc-nav-group-btn:hover { color: var(--fg-secondary); }
.nsc-nav-group-btn svg { transition: transform 0.14s ease; }
.nsc-nav-group-btn.collapsed svg { transform: rotate(-90deg); }

/* Lightweight syntax highlight tokens (dark & light tuned) */
.nsc-code-wrap .hk { color: #c084fc; font-weight: 500; }
.nsc-code-wrap .hs { color: #4ade80; }
.nsc-code-wrap .hc { color: #6e7681; font-style: italic; }
.nsc-code-wrap .hn { color: #f5b942; }
:host([data-theme="light"]) .nsc-code-wrap:not(.is-ansi) .hk,
.nsc-theme-light .nsc-code-wrap:not(.is-ansi) .hk { color: #7c3aed; }
:host([data-theme="light"]) .nsc-code-wrap:not(.is-ansi) .hs,
.nsc-theme-light .nsc-code-wrap:not(.is-ansi) .hs { color: #15803d; }
:host([data-theme="light"]) .nsc-code-wrap:not(.is-ansi) .hc,
.nsc-theme-light .nsc-code-wrap:not(.is-ansi) .hc { color: #94a3b8; }
:host([data-theme="light"]) .nsc-code-wrap:not(.is-ansi) .hn,
.nsc-theme-light .nsc-code-wrap:not(.is-ansi) .hn { color: #b45309; }

/* =========================
   v2.4.2 Inline nsapp://vote Poll Card
   ========================= */
.nsc-poll-card {
  margin: 12px 0;
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid var(--border-strong);
  background: var(--bg-surface);
  color: var(--fg);
  font-size: 13px;
  line-height: 1.45;
  max-width: 620px;
}
.nsc-poll-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px 10px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.nsc-poll-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--fg);
  flex: 1 1 200px;
  min-width: 0;
  word-break: break-word;
}
.nsc-poll-tags {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  flex-shrink: 0;
}
.nsc-poll-tag {
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 500;
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--bg-active);
  color: var(--fg-secondary);
}
.nsc-poll-tag.is-voted { background: var(--accent-soft); color: var(--accent); }
.nsc-poll-tag.is-locked { color: var(--fg-muted); }
.nsc-poll-options {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.nsc-poll-opt {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  padding: 8px 11px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg-canvas);
  color: var(--fg);
  text-align: left;
  overflow: hidden;
  transition: border-color 0.14s ease, background 0.14s ease;
}
button.nsc-poll-opt.is-selectable { cursor: pointer; }
button.nsc-poll-opt.is-selectable:hover { border-color: var(--border-strong); background: var(--bg-hover); }
button.nsc-poll-opt.is-selected { border-color: var(--accent); background: var(--accent-soft); }
.nsc-poll-opt.is-voted { border-color: var(--accent); }
.nsc-poll-bar {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--bg-active);
  pointer-events: none;
  transition: width 0.25s cubic-bezier(0.22, 1, 0.36, 1);
}
.nsc-poll-opt.is-voted .nsc-poll-bar { background: var(--accent-soft); }
.nsc-poll-opt-left {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 auto;
}
.nsc-poll-opt-text {
  word-break: break-word;
  overflow-wrap: anywhere;
}
.nsc-poll-check {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  border-radius: 50%;
  border: 1.5px solid var(--fg-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  line-height: 1;
  color: #fff;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.nsc-poll-check.is-multi { border-radius: 4px; }
.nsc-poll-opt.is-selected .nsc-poll-check,
.nsc-poll-opt.is-voted .nsc-poll-check {
  border-color: var(--accent);
  background: var(--accent);
}
.nsc-poll-stat {
  position: relative;
  z-index: 1;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--fg-secondary);
  white-space: nowrap;
  flex-shrink: 0;
}
.nsc-poll-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
  font-size: 11.5px;
  color: var(--fg-muted);
}
.nsc-poll-foot-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}
.nsc-poll-loading,
.nsc-poll-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--fg-secondary);
}
.nsc-poll-preview-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: var(--bg-surface);
  color: var(--fg-secondary);
  font-family: var(--mono);
  font-size: 11.5px;
}
.nsc-vote-ref {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--fg-secondary);
}
.nsc-poll-inline-err {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 8px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid rgba(248, 113, 113, 0.32);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 11.5px;
}
.nsc-dm-bubble.nsc-prose a {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 2px;
  font-weight: 500;
}
.nsc-dm-bubble.nsc-prose a:hover { opacity: 0.85; }
.nsc-dm-quick-jump {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: var(--bg-canvas);
  color: var(--accent);
  font-size: 10.5px;
  font-weight: 500;
  cursor: pointer;
  flex-shrink: 0;
}
.nsc-dm-quick-jump:hover { background: var(--accent-soft); border-color: var(--accent); }

/* =========================
   v2.5.0 Trade Templates, Calc, Lucky Draw, Status & Replied
   (Inspired by github.com/ruoqianfengshao/nodeseek-issue-template)
   ========================= */
.nsc-tpl-bar {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.nsc-tpl-tabs {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  margin-bottom: 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}
.nsc-tpl-tab {
  height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--bg-canvas);
  color: var(--fg-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.nsc-tpl-tab:hover { background: var(--bg-hover); color: var(--fg); }
.nsc-tpl-tab.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }
.nsc-tpl-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 8px;
  margin-bottom: 10px;
}
.nsc-tpl-grid.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.nsc-tag-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.nsc-tag-chip {
  height: 26px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: var(--bg-canvas);
  color: var(--fg-secondary);
  font-size: 11.5px;
  cursor: pointer;
}
.nsc-tag-chip:hover { background: var(--bg-hover); color: var(--fg); }
.nsc-tag-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); font-weight: 500; }
.nsc-rv-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  background: var(--bg-surface);
  margin: 8px 0 12px;
}
.nsc-rv-val {
  font-family: var(--mono);
  font-size: 17px;
  font-weight: 700;
  color: var(--accent);
}
.nsc-trade-status-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 6px;
}
.nsc-replied-pill {
  font-family: var(--mono);
  font-size: 9.5px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--accent-soft);
  color: var(--accent);
  flex-shrink: 0;
}
.nsc-my-replies-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 7px 11px;
  margin: 12px 0 4px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  font-size: 12px;
  color: var(--fg-secondary);
}
.nsc-lucky-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  margin-bottom: 8px;
}
.nsc-lucky-card.is-due { border-color: var(--accent); }
.nsc-credit-box {
  padding: 10px 12px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--fg-muted);
}
.nsc-credit-box a { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
.nsc-title-field-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.nsc-title-field-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 24px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background: var(--bg-canvas);
  color: var(--fg-secondary);
  font-size: 11px;
  cursor: pointer;
}
.nsc-title-field-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }
.nsc-card-preview-img { width: 100%; border-radius: 10px; border: 1px solid var(--border); margin-top: 8px; }
.nsc-calc-rate-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 6px;
  margin-top: 8px;
}
.nsc-calc-rate-card {
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg-canvas);
  font-family: var(--mono);
  font-size: 12px;
}
.nsc-calc-rate-card small { display: block; color: var(--fg-muted); font-size: 10px; margin-bottom: 2px; }
@media (max-width: 640px) {
  .nsc-tpl-grid.cols-2 { grid-template-columns: 1fr; }
}

/* =========================
   v2.5.1 Floating Draggable Calculator Window
   ========================= */
.nsc-float-calc-host {
  position: fixed;
  inset: 0;
  z-index: 2147483150;
  pointer-events: none;
}
.nsc-float-calc {
  position: fixed;
  width: min(364px, calc(100vw - 20px));
  max-height: calc(100vh - 24px);
  display: flex;
  flex-direction: column;
  border-radius: 13px;
  border: 1px solid var(--border-strong);
  background: var(--bg-elevated);
  color: var(--fg);
  box-shadow: var(--shadow-lg), 0 0 0 1px rgba(0, 0, 0, 0.04);
  pointer-events: auto;
  overflow: hidden;
  animation: nsc-pop-in 0.14s cubic-bezier(0.22, 1, 0.36, 1);
}
.nsc-float-calc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 10px 9px 13px;
  background: var(--bg-surface);
  border-bottom: 1px solid var(--border);
  cursor: grab;
  user-select: none;
  touch-action: none;
  flex-shrink: 0;
}
.nsc-float-calc-head:active { cursor: grabbing; }
.nsc-float-calc-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
  min-width: 0;
}
.nsc-float-calc-badge {
  font-family: var(--mono);
  font-size: 9.5px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  white-space: nowrap;
}
.nsc-float-calc-body {
  padding: 11px 12px 12px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.nsc-float-calc-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}
.nsc-float-calc-grid .nsc-field { margin: 0; }
.nsc-float-calc-grid .nsc-field label { font-size: 11px; margin-bottom: 3px; color: var(--fg-muted); display: block; }
.nsc-float-calc-grid .nsc-input,
.nsc-float-calc-grid .nsc-select { height: 30px; padding: 0 8px; font-size: 12px; }
.nsc-float-calc-res {
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--border-strong);
  background: var(--bg-surface);
}
.nsc-float-calc-val {
  font-family: var(--mono);
  font-size: 19px;
  font-weight: 700;
  color: var(--accent);
  line-height: 1.25;
}
.nsc-float-calc-sub {
  font-size: 11px;
  color: var(--fg-muted);
  margin-top: 2px;
}
.nsc-float-calc-diff {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 5px;
  padding: 2px 7px;
  border-radius: 6px;
  font-family: var(--mono);
  font-size: 11px;
  background: var(--bg-active);
  color: var(--fg-secondary);
}
.nsc-float-calc-diff.is-prem { background: var(--amber-soft); color: var(--amber); }
.nsc-float-calc-diff.is-disc { background: var(--accent-soft); color: var(--accent); }
.nsc-float-calc-fx {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}
.nsc-float-calc-fx .nsc-calc-rate-card { padding: 5px 7px; font-size: 11px; }
.nsc-float-calc-fx .nsc-calc-rate-card small { font-size: 9.5px; }
.nsc-float-calc-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-top: 2px;
}
.nsc-lucky-help {
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--fg-secondary);
  margin-bottom: 10px;
}
.nsc-lucky-import-row {
  display: flex;
  gap: 6px;
  align-items: center;
  margin-bottom: 10px;
}
.nsc-lucky-import-row .nsc-input { height: 30px; font-size: 12px; flex: 1; min-width: 0; }

/* =========================
   v2.6.0 Signatures, Feed Filter, Inline Preview, Multi-Image Lightbox,
   DM Chat Thread, Discover Hub, Trust Score & Category Manager
   ========================= */
.nsc-app[data-hide-sig="1"] .nsc-signature { display: none !important; }
.nsc-signature {
  margin-top: 12px;
  padding-top: 8px;
  border-top: 1px dashed var(--border);
  font-size: 12px;
  color: var(--fg-muted);
  opacity: 0.86;
}

/* Middle list filter & multi-page toolbar */
.nsc-feed-filter-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 7px 12px 8px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-list);
  font-size: 11.5px;
}
.nsc-ff-row {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.nsc-ff-chip {
  height: 22px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background: var(--bg-canvas);
  color: var(--fg-secondary);
  font-size: 11px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  white-space: nowrap;
}
.nsc-ff-chip:hover { background: var(--bg-hover); color: var(--fg); }
.nsc-ff-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); font-weight: 500; }
.nsc-ff-select {
  height: 22px;
  padding: 0 6px;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background: var(--bg-canvas);
  color: var(--fg-secondary);
  font-size: 11px;
  cursor: pointer;
}

/* Lucky tracker stats & filters */
.nsc-lucky-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 7px;
  margin-bottom: 10px;
}
.nsc-lucky-stat {
  padding: 8px 9px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  text-align: center;
}
.nsc-lucky-stat .val {
  font-family: var(--mono);
  font-size: 16px;
  font-weight: 700;
  color: var(--fg);
  line-height: 1.25;
}
.nsc-lucky-stat .val.accent { color: var(--accent); }
.nsc-lucky-stat .val.amber { color: var(--amber); }
.nsc-lucky-stat .lbl { font-size: 10.5px; color: var(--fg-muted); margin-top: 2px; }
.nsc-lucky-filters {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  margin-bottom: 9px;
}
.nsc-lucky-card.is-won { border-color: var(--accent); background: var(--accent-soft); }
.nsc-lucky-card.is-lost { opacity: 0.72; }
.nsc-lucky-note {
  font-size: 11px;
  color: var(--fg-secondary);
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--bg-active);
  display: inline-block;
}
.nsc-lucky-note-edit {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed var(--border);
}
.nsc-lucky-note-edit .nsc-input { height: 26px; font-size: 11.5px; flex: 1; min-width: 0; }
.nsc-btn.is-won {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}
.nsc-btn.is-lost {
  background: var(--bg-active);
  border-color: var(--border-strong);
  color: var(--fg);
  font-weight: 600;
}
.nsc-pop-dm-row {
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
}
.nsc-pop-dm-btn {
  flex: 1;
  height: 32px;
  border-radius: 8px;
  border: 1px solid rgba(16, 163, 127, 0.35);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
}
.nsc-pop-dm-btn:hover { background: var(--accent); color: #fff; border-color: var(--accent); }
.nsc-user-result-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 10px;
  max-height: 280px;
  overflow-y: auto;
}
.nsc-user-result-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
}
.nsc-user-result-left {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  flex: 1;
}
.nsc-user-result-meta {
  min-width: 0;
  flex: 1;
}
.nsc-user-result-name {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  font-weight: 600;
  color: var(--fg);
}
.nsc-user-result-sub {
  font-size: 11px;
  color: var(--fg-muted);
  margin-top: 1px;
}
.nsc-user-result-btns {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}
.nsc-dm-inline-err {
  margin-top: 6px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(245, 185, 66, 0.35);
  background: var(--amber-soft);
  color: var(--fg);
  font-size: 12px;
  line-height: 1.5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
/* Anti-AFF subtle pill (v2.8.0) */
.nsc-aff-pill {
  display: inline-flex;
  align-items: center;
  height: 16px;
  padding: 0 5px;
  margin-left: 4px;
  border-radius: 4px;
  border: 1px solid rgba(16, 163, 127, 0.28);
  background: var(--accent-soft);
  color: var(--accent);
  font-family: var(--mono);
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1;
  vertical-align: middle;
  cursor: help;
  user-select: none;
}
.nsc-aff-summary-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  border: 1px solid rgba(16, 163, 127, 0.26);
  background: var(--accent-soft);
  color: var(--accent);
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 500;
  cursor: pointer;
}
.nsc-aff-summary-pill:hover { border-color: var(--accent); }
.nsc-aff-quick-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  margin-top: 10px;
}
/* Temporary timed keyword mute (v2.9.0) */
.nsc-temp-mute-box {
  margin-top: 10px;
  padding: 10px 11px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
}
.nsc-temp-mute-add {
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
  margin-top: 7px;
}
.nsc-temp-mute-add .nsc-input { height: 30px; font-size: 12px; }
.nsc-temp-mute-add .nsc-select { height: 30px; font-size: 12px; }
.nsc-temp-mute-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 8px;
}
.nsc-temp-mute-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--bg-canvas);
  font-size: 12px;
}
.nsc-temp-mute-left {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex-wrap: wrap;
}
.nsc-temp-mute-rem {
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--amber);
  background: var(--amber-soft);
  padding: 1px 6px;
  border-radius: 999px;
  white-space: nowrap;
}
/* v2.10.0 New-post vs New-reply quick toggle & account settings grid */
.nsc-time-sort-seg {
  display: inline-flex;
  align-items: center;
  padding: 1px;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background: var(--bg-canvas);
  flex-shrink: 0;
}
.nsc-time-sort-btn {
  height: 20px;
  padding: 0 6px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--fg-muted);
  font-size: 10.5px;
  font-weight: 500;
  cursor: pointer;
  line-height: 1;
  white-space: nowrap;
}
.nsc-time-sort-btn:hover { color: var(--fg); }
.nsc-time-sort-btn.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.nsc-acct-link-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.nsc-acct-link-card {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 11px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--fg);
  text-decoration: none;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.nsc-acct-link-card:hover { border-color: var(--accent); background: var(--bg-hover); }
.nsc-acct-link-card strong { font-size: 13px; }
.nsc-acct-link-card span { font-size: 11.5px; color: var(--fg-muted); }
@media (max-width: 520px) {
  .nsc-acct-link-grid { grid-template-columns: 1fr; }
}
@media (max-width: 520px) {
  .nsc-lucky-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

/* Upgraded multi-image lightbox */
.nsc-lightbox {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 0;
  overflow: hidden;
  user-select: none;
}
.nsc-lightbox-stage {
  position: relative;
  flex: 1;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  cursor: zoom-in;
}
.nsc-lightbox-stage.is-zoomed { cursor: grab; }
.nsc-lightbox-stage.is-dragging { cursor: grabbing; }
.nsc-lightbox-stage img {
  max-width: 90vw;
  max-height: 82vh;
  border-radius: 8px;
  box-shadow: var(--shadow-lg);
  transform-origin: center center;
  transition: transform 0.12s ease-out;
  will-change: transform;
  pointer-events: auto;
  -webkit-user-drag: none;
}
.nsc-lightbox-stage.is-dragging img { transition: none; }
.nsc-lightbox-nav {
  position: fixed;
  top: 50%;
  transform: translateY(-50%);
  width: 40px;
  height: 40px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(18, 18, 20, 0.72);
  color: #f4f4f5;
  font-size: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  z-index: 2;
}
.nsc-lightbox-nav:hover { background: rgba(16, 163, 127, 0.85); border-color: transparent; }
.nsc-lightbox-nav.prev { left: 18px; }
.nsc-lightbox-nav.next { right: 18px; }
.nsc-lightbox-bar {
  position: fixed;
  bottom: 18px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(18, 18, 20, 0.82);
  color: #f4f4f5;
  font-size: 12px;
  z-index: 2;
  white-space: nowrap;
}
.nsc-lb-btn {
  height: 26px;
  padding: 0 9px;
  border-radius: 999px;
  border: 0;
  background: rgba(255, 255, 255, 0.1);
  color: #f4f4f5;
  font-size: 11.5px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  text-decoration: none;
}
.nsc-lb-btn:hover { background: rgba(255, 255, 255, 0.22); }
.nsc-lb-sep { width: 1px; height: 14px; background: rgba(255, 255, 255, 0.2); margin: 0 2px; }

/* In-app DM full conversation bubbles & composer */
.nsc-dm-thread {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
}
.nsc-dm-msg-row {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
}
.nsc-dm-msg-row.is-me { align-items: flex-end; }
.nsc-dm-msg-bubble {
  max-width: 84%;
  padding: 10px 14px;
  border-radius: 13px;
  border: 1px solid var(--border);
  background: var(--bg-canvas);
  color: var(--fg);
  font-size: 13.5px;
  line-height: 1.55;
  word-break: break-word;
}
.nsc-dm-msg-row.is-me .nsc-dm-msg-bubble {
  background: var(--accent-soft);
  border-color: rgba(16, 163, 127, 0.35);
}
.nsc-dm-msg-time {
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--fg-muted);
  padding: 0 4px;
}
.nsc-dm-composer {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.nsc-dm-composer-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

/* Trust score pill */
.nsc-trust-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 600;
  border: 1px solid transparent;
  cursor: help;
}
.nsc-trust-pill.high { background: var(--accent-soft); color: var(--accent); border-color: rgba(16, 163, 127, 0.3); }
.nsc-trust-pill.good { background: var(--blue-soft); color: var(--blue); border-color: rgba(122, 179, 255, 0.3); }
.nsc-trust-pill.mid { background: var(--bg-active); color: var(--fg-secondary); }
.nsc-trust-pill.warn { background: var(--amber-soft); color: var(--amber); border-color: rgba(245, 185, 66, 0.3); }
.nsc-trust-pill.low { background: var(--danger-soft); color: var(--danger); border-color: rgba(248, 113, 113, 0.3); }

/* Discover / Hot Hub */
.nsc-hub-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  text-align: left;
  padding: 9px 10px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg-canvas);
  cursor: pointer;
  margin-bottom: 6px;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.nsc-hub-item:hover { background: var(--bg-hover); border-color: var(--border-strong); }
.nsc-hub-rank {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: var(--bg-surface);
  color: var(--fg-muted);
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  margin-top: 1px;
}
.nsc-hub-rank.top { background: var(--amber-soft); color: var(--amber); }
.nsc-hub-body { min-width: 0; flex: 1; }
.nsc-hub-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--fg);
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.nsc-hub-meta {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  margin-top: 4px;
  font-size: 11px;
  color: var(--fg-muted);
}
.nsc-trade-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 4px;
  margin-right: 4px;
  flex-shrink: 0;
}
.nsc-trade-pill.sell { background: var(--amber-soft); color: var(--amber); }
.nsc-trade-pill.buy { background: var(--blue-soft); color: var(--blue); }
.nsc-trade-pill.done { background: var(--bg-active); color: var(--fg-muted); }

/* Sidebar category manager inside Settings */
.nsc-cat-mgr-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 220px;
  overflow-y: auto;
  padding: 6px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
}
.nsc-cat-mgr-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 7px;
  border-radius: 6px;
  background: var(--bg-canvas);
  font-size: 12.5px;
}
.nsc-cat-mgr-left { display: flex; align-items: center; gap: 7px; min-width: 0; }
.nsc-cat-mgr-btns { display: flex; align-items: center; gap: 3px; }
`;
})();
