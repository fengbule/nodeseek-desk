// ==UserScript==
// @name         NodeSeek Desk
// @namespace    https://github.com/fengbule/nodeseek-desk
// @version      2.4.5
// @description  NodeSeek Desk — 极简三栏工作台：全板块（含内版/推广/生活）、无缝加载、发帖编辑预览与 Markdown 工具栏、NodeImage 自动粘贴传图、原生表情短代码、主楼/楼层加鸡腿、自动签到、过滤拉黑、个人主页与收藏正文搜索，支持一键切回原站。
// @author       fengbule
// @license      MIT
// @homepageURL  https://github.com/fengbule/nodeseek-desk
// @supportURL   https://github.com/fengbule/nodeseek-desk/issues
// @match        https://www.nodeseek.com/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_notification
// @connect      rss.nodeseek.com
// @connect      api.nodeimage.com
// @connect      www.nodeimage.com
// ==/UserScript==

(() => {
  "use strict";
  let __nsc_scope = {};

/* --- userscript/compat-gm.js --- */
/* Tampermonkey / Violentmonkey compatibility shim implementing NSCodex API */
(() => {
  const ns = (__nsc_scope = __nsc_scope || {});
  const listeners = [];
  let watchTimer = null;

  ns.ext = {
    runtime: {
      onMessage: {
        addListener(fn) {
          if (typeof fn === "function") listeners.push(fn);
        }
      }
    }
  };

  function emitAction(type, extra = {}) {
    for (const fn of listeners) {
      try {
        fn(Object.assign({ type }, extra));
      } catch (_) {}
    }
  }

  function emitPrefs(prefs) {
    emitAction("NSC_PREFS_UPDATED", { prefs });
  }

  function rawGet(key) {
    if (typeof GM_getValue === "function") {
      return GM_getValue(key, undefined);
    }
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : undefined;
    } catch (_) {
      return undefined;
    }
  }

  function rawSet(key, val) {
    if (typeof GM_setValue === "function") {
      GM_setValue(key, val);
      return;
    }
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  ns.storageGet = async (keys) => {
    const out = {};
    if (Array.isArray(keys)) {
      for (const k of keys) out[k] = rawGet(k);
    } else if (typeof keys === "string") {
      out[keys] = rawGet(keys);
    }
    return out;
  };

  ns.storageSet = async (obj) => {
    if (!obj || typeof obj !== "object") return;
    for (const [k, v] of Object.entries(obj)) {
      rawSet(k, v);
    }
  };

  ns.tabsCreate = async ({ url }) => {
    if (url) window.open(url, "_blank", "noopener");
  };

  function gmRequest(opts) {
    return new Promise((resolve, reject) => {
      if (typeof GM_xmlhttpRequest !== "function") {
        fetch(opts.url, {
          method: opts.method || "GET",
          headers: opts.headers,
          body: opts.data,
          credentials: opts.anonymous ? "omit" : "include"
        })
          .then(async (r) => resolve({ status: r.status, responseText: await r.text() }))
          .catch(reject);
        return;
      }
      try {
        GM_xmlhttpRequest({
          method: opts.method || "GET",
          url: opts.url,
          headers: opts.headers || {},
          data: opts.data,
          anonymous: Boolean(opts.anonymous),
          withCredentials: !opts.anonymous,
          timeout: opts.timeout || 15000,
          onload: (res) => resolve({ status: res.status, responseText: res.responseText || "" }),
          onerror: () => reject(new Error("跨域请求失败（请检查脚本管理器是否允许访问 api.nodeimage.com）")),
          ontimeout: () => reject(new Error("请求超时（请检查网络或确认已登录 nodeimage.com）"))
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  async function fetchRSSRaw() {
    const res = await gmRequest({ method: "GET", url: ns.RSS_URL, anonymous: true });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`RSS 请求失败 (HTTP ${res.status})`);
    }
    return res.responseText;
  }

  function extractNodeImageKey(json) {
    if (!json || typeof json !== "object") return "";
    return String(
      json.api_key ||
        json.apiKey ||
        json.key ||
        (json.data && (json.data.api_key || json.data.apiKey || json.data.key)) ||
        ""
    ).trim();
  }

  async function fetchNodeImageKey() {
    const url = ns.NODEIMAGE_APIKEY_URL || "https://api.nodeimage.com/api/user/api-key";
    const res = await gmRequest({
      method: "GET",
      url,
      headers: { Accept: "application/json, text/plain, */*" },
      anonymous: false,
      timeout: 8000
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error("未检测到 NodeImage 登录态，请先登录 nodeimage.com");
    }
    let json = null;
    try {
      json = JSON.parse(res.responseText);
    } catch (_) {
      throw new Error(`获取 NodeImage API Key 失败 (HTTP ${res.status})`);
    }
    if (res.status < 200 || res.status >= 300 || (json && json.success === false)) {
      throw new Error((json && (json.message || json.error)) || `获取 NodeImage API Key 失败 (HTTP ${res.status})`);
    }
    const apiKey = extractNodeImageKey(json);
    if (!apiKey) throw new Error("未从 NodeImage 返回中获取到 API Key，请确认已登录 nodeimage.com");
    return apiKey;
  }

  function parseNodeImageUploadResult(json, status, filename) {
    if (status < 200 || status >= 300 || (json && json.success === false)) {
      throw new Error((json && (json.message || json.error)) || `上传失败 (HTTP ${status})`);
    }
    const url =
      (json && json.links && (json.links.direct || json.links.url)) ||
      (json && json.data && json.data.links && (json.data.links.direct || json.data.links.url)) ||
      (json && json.url) ||
      (json && json.data && json.data.url) ||
      "";
    const markdown =
      (json && json.links && json.links.markdown) ||
      (json && json.data && json.data.links && json.data.links.markdown) ||
      (url ? `![${filename}](${url})` : "");
    if (!url && !markdown) throw new Error("未从 NodeImage 响应中解析到图片直链");
    return { url, markdown };
  }

  async function uploadToNodeImage(payload) {
    let apiKey = String(payload.apiKey || "").trim();
    const base64 = String(payload.base64 || "");
    const mime = String(payload.mime || "image/png");
    const filename = String(payload.filename || "image.png");
    const binStr = atob(base64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    const blob = new Blob([bytes], { type: mime });
    const buildForm = () => {
      const f = new FormData();
      f.append("image", blob, filename);
      return f;
    };

    const attempt = async (key, useCookies) => {
      const headers = key ? { "X-API-Key": key } : {};
      const res = await gmRequest({
        method: "POST",
        url: ns.NODEIMAGE_UPLOAD_URL,
        headers,
        data: buildForm(),
        anonymous: !useCookies
      });
      let json = null;
      try {
        json = JSON.parse(res.responseText);
      } catch (_) {
        throw new Error(`NodeImage 返回异常 (HTTP ${res.status})`);
      }
      return { res, json };
    };

    let autoFetchedKey = "";
    if (!apiKey) {
      try {
        apiKey = await fetchNodeImageKey();
        autoFetchedKey = apiKey;
      } catch (_) {
        // Fall through to cookie-based direct upload attempt
      }
    }

    let out;
    if (apiKey) {
      out = await attempt(apiKey, false);
      // If a stale API key was saved and rejected, try auto-refreshing once from login cookies
      if ((out.res.status === 401 || out.res.status === 403) && !autoFetchedKey) {
        try {
          const freshKey = await fetchNodeImageKey();
          if (freshKey && freshKey !== apiKey) {
            autoFetchedKey = freshKey;
            out = await attempt(freshKey, false);
          }
        } catch (_) {}
      }
    } else {
      out = await attempt("", true);
    }

    const parsed = parseNodeImageUploadResult(out.json, out.res.status, filename);
    if (autoFetchedKey) parsed.apiKey = autoFetchedKey;
    return parsed;
  }

  function parseRSSItemsSimple(xml) {
    const items = [];
    const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
    for (const block of blocks) {
      const readTag = (tag) => {
        const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
        if (!m) return "";
        return m[1]
          .replace(/^<!\[CDATA\[/, "")
          .replace(/\]\]>$/, "")
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&quot;/g, '"')
          .trim();
      };
      const link = readTag("link");
      const idMatch = link.match(/\/post-(\d+)/);
      const id = idMatch ? Number(idMatch[1]) : 0;
      const title = readTag("title");
      if (!id || !title) continue;
      items.push({ id, title, link });
    }
    return items;
  }

  function matchesWatchRules(title, rawRules) {
    const rules = String(rawRules || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!rules.length) return null;
    const lower = title.toLowerCase();
    for (const rule of rules) {
      const terms = rule.split("+").map((t) => t.trim().toLowerCase()).filter(Boolean);
      if (terms.length && terms.every((t) => lower.includes(t))) return rule;
    }
    return null;
  }

  async function runWatchTick() {
    try {
      const prefs = await ns.getPrefs();
      if (!prefs.watchEnabled || !String(prefs.watchKeywords || "").trim()) return;
      const xml = await fetchRSSRaw();
      const items = parseRSSItemsSimple(xml);
      const seen = await ns.getSeenWatchIds();
      const seenSet = new Set(seen);

      if (seen.length === 0) {
        await ns.saveSeenWatchIds(items.map((it) => it.id));
        return;
      }

      let changed = false;
      for (const it of items) {
        if (seenSet.has(it.id)) continue;
        seenSet.add(it.id);
        changed = true;
        const matched = matchesWatchRules(it.title, prefs.watchKeywords);
        if (matched && typeof GM_notification === "function") {
          GM_notification({
            title: `NodeSeek 命中关键词：${matched}`,
            text: it.title,
            timeout: 8000,
            onclick: () => window.open(`${ns.BASE_URL}/post-${it.id}-1`, "_blank", "noopener")
          });
        }
      }
      if (changed) {
        await ns.saveSeenWatchIds(Array.from(seenSet));
      }
    } catch (_) {}
  }

  async function syncWatcher() {
    if (watchTimer) {
      clearInterval(watchTimer);
      watchTimer = null;
    }
    if (/^\/(signin|register|forgot|verify|2fa|captcha)/i.test(location.pathname)) return;
    if (!ns.getPrefs) return;
    const prefs = await ns.getPrefs();
    if (prefs.watchEnabled && String(prefs.watchKeywords || "").trim()) {
      watchTimer = setInterval(runWatchTick, 120000);
    }
  }

  ns.sendMessage = async (msg) => {
    if (!msg || typeof msg !== "object") return { ok: false, error: "Invalid message" };
    try {
      if (msg.type === "NSC_FETCH_RSS") {
        const xml = await fetchRSSRaw();
        return { ok: true, xml };
      }
      if (msg.type === "NSC_UPLOAD_IMAGE") {
        const data = await uploadToNodeImage(msg.payload || {});
        return { ok: true, data };
      }
      if (msg.type === "NSC_FETCH_NODEIMAGE_KEY") {
        const apiKey = await fetchNodeImageKey();
        return { ok: true, apiKey };
      }
      if (msg.type === "NSC_SYNC_ALARM") {
        await syncWatcher();
        return { ok: true };
      }
      if (msg.type === "NSC_BROADCAST_PREFS") {
        if (msg.prefs) emitPrefs(msg.prefs);
        await syncWatcher();
        return { ok: true };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  };

  // Register dynamic Nodeseek Pro-style Tampermonkey menu commands
  let menuIds = [];
  async function registerMenus() {
    if (typeof GM_registerMenuCommand !== "function") return;
    if (typeof GM_unregisterMenuCommand === "function") {
      for (const id of menuIds) {
        try { GM_unregisterMenuCommand(id); } catch (_) {}
      }
    }
    menuIds = [];

    const reg = (label, fn) => {
      try {
        const id = GM_registerMenuCommand(label, fn);
        menuIds.push(id !== undefined ? id : label);
      } catch (_) {}
    };

    const p = await ns.getPrefs();
    const checkinLabel = !p.autoCheckin
      ? "自动签到: ❌ 关闭"
      : p.autoCheckinMode === "random"
      ? "自动签到: 🎲 随机🍗"
      : "自动签到: 📌 5个🍗";

    reg(checkinLabel, async () => {
      const cur = await ns.getPrefs();
      let patch;
      if (!cur.autoCheckin) patch = { autoCheckin: true, autoCheckinMode: "random" };
      else if (cur.autoCheckinMode === "random") patch = { autoCheckin: true, autoCheckinMode: "fixed" };
      else patch = { autoCheckin: false };
      const next = await ns.savePrefs(patch);
      emitPrefs(next);
      registerMenus();
    });

    reg("🔂 重试签到", async () => {
      const next = await ns.savePrefs({ lastCheckinDate: "" });
      emitPrefs(next);
      emitAction("NSC_RETRY_CHECKIN");
    });

    reg(`新标签页打开帖子: ${p.openInNewTab ? "✅ 开启" : "❌ 关闭"}`, async () => {
      const cur = await ns.getPrefs();
      const next = await ns.savePrefs({ openInNewTab: !cur.openInNewTab });
      emitPrefs(next);
      registerMenus();
    });

    reg("📦 导出配置", () => emitAction("NSC_EXPORT_CONFIG"));
    reg("♻️ 还原配置", () => emitAction("NSC_IMPORT_CONFIG"));
    reg("⚙️ 高级设置", () => emitAction("NSC_OPEN_SETTINGS"));
    reg("🛡️ 过滤与拉黑管理", () => emitAction("NSC_OPEN_FILTER_CENTER"));

    const themeText = p.theme === "system" ? "跟随系统" : p.theme === "light" ? "浅色" : "深色";
    reg(`主题: ${themeText} (点击切换)`, async () => {
      const cur = await ns.getPrefs();
      const order = ["dark", "light", "system"];
      const nextTheme = order[(order.indexOf(cur.theme) + 1) % order.length];
      const next = await ns.savePrefs({ theme: nextTheme });
      emitPrefs(next);
      registerMenus();
    });

    reg(`视图: ${p.enabled ? "NodeSeek Desk" : "原站"} (点击切换)`, async () => {
      const cur = await ns.getPrefs();
      const next = await ns.savePrefs({ enabled: !cur.enabled });
      emitPrefs(next);
      registerMenus();
    });
  }

  setTimeout(() => {
    registerMenus();
    syncWatcher();
  }, 0);
})();


/* --- shared/constants.js --- */
/* Shared constants & helpers for NodeSeek Desk */
(() => {
  const ns = (__nsc_scope = __nsc_scope || {});

  ns.BASE_URL = "https://www.nodeseek.com";
  ns.APP_VERSION = "2.4.5";
  ns.RSS_URL = "https://rss.nodeseek.com/";
  ns.NODEIMAGE_UPLOAD_URL = "https://api.nodeimage.com/api/upload";
  ns.NODEIMAGE_APIKEY_URL = "https://api.nodeimage.com/api/user/api-key";

  ns.CATEGORIES = [
    { slug: "all", name: "广场", dot: "#10a37f" },
    { slug: "daily", name: "日常", dot: "#3b82f6" },
    { slug: "tech", name: "技术", dot: "#6366f1" },
    { slug: "info", name: "情报", dot: "#06b6d4" },
    { slug: "review", name: "测评", dot: "#22c55e" },
    { slug: "trade", name: "交易", dot: "#f59e0b" },
    { slug: "carpool", name: "拼车", dot: "#a855f7" },
    { slug: "promotion", name: "推广", dot: "#f97316" },
    { slug: "life", name: "生活", dot: "#fb7185" },
    { slug: "dev", name: "Dev", dot: "#94a3b8" },
    { slug: "photo", name: "贴图", dot: "#ec4899" },
    { slug: "expose", name: "曝光", dot: "#ef4444" },
    { slug: "inside", name: "内版", dot: "#71717a" },
    { slug: "sandbox", name: "沙盒", dot: "#14b8a6" }
  ];

  ns.CATEGORY_MAP = Object.fromEntries(ns.CATEGORIES.map((c) => [c.slug, c]));

  ns.normalizeCategory = function (raw) {
    const v = String(raw || "").trim().toLowerCase();
    if (!v || v === "index" || v === "home" || v === "square" || v === "广场") return "all";
    if (v === "站务") return "inside";
    if (v === "promo") return "promotion";
    for (const c of ns.CATEGORIES) {
      if (v === c.slug.toLowerCase() || v === c.name.toLowerCase()) return c.slug;
    }
    return "all";
  };

  ns.categoryName = function (slug) {
    const norm = ns.normalizeCategory(slug);
    return (ns.CATEGORY_MAP[norm] && ns.CATEGORY_MAP[norm].name) || slug || "广场";
  };

  ns.categoryDot = function (slug) {
    const norm = ns.normalizeCategory(slug);
    return (ns.CATEGORY_MAP[norm] && ns.CATEGORY_MAP[norm].dot) || "#71717a";
  };

  ns.beijingToday = function () {
    const d = new Date(Date.now() + (new Date().getTimezoneOffset() + 480) * 60000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  ns.beijingNowText = function () {
    const d = new Date(Date.now() + (new Date().getTimezoneOffset() + 480) * 60000);
    return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };

  ns.calcRegDays = function (isoStr) {
    if (!isoStr) return 0;
    const t = Date.parse(String(isoStr));
    if (isNaN(t)) return 0;
    const days = Math.floor((Date.now() - t) / 86400000);
    return days >= 0 ? days : 0;
  };

  ns.resolveTheme = function (prefTheme) {
    if (prefTheme === "light") return "light";
    if (prefTheme === "dark") return "dark";
    try {
      return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    } catch (_) {
      return "dark";
    }
  };

  ns.DEFAULT_PREFS = {
    enabled: true,
    theme: "dark", // "dark" | "light" | "system"
    palette: "charcoal", // "charcoal" | "obsidian" | "paper" | "mist"
    fontSize: "normal", // "compact" | "normal" | "relaxed"
    sourceMode: "auto", // "auto" | "web" | "rss"
    sidebarCollapsed: false,
    listCollapsed: false,
    listWidth: 320,
    openInNewTab: false,
    onlyOP: false,
    autoLoad: true,
    commentOrder: "asc", // "asc" | "desc"
    autoCheckin: true,
    autoCheckinMode: "fixed", // "fixed" (5🍗) | "random"
    lastCheckinDate: "",
    checkinLogs: [],
    nodeImageKey: "",
    muteKeywords: "",
    muteMode: "fold", // "fold" | "hide"
    highlightKeywords: "",
    blacklist: [], // [{ uid, name, time }]
    friends: [], // [{ uid, name, note, time }]
    watchKeywords: "",
    watchEnabled: false
  };
})();


/* --- shared/storage.js --- */
/* Local storage helpers */
(() => {
  const ns = (__nsc_scope = __nsc_scope || {});
  const PREFS_KEY = "nsc_prefs_v1";
  const DRAFTS_KEY = "nsc_drafts_v1";
  const SEEN_WATCH_KEY = "nsc_watch_seen_v1";
  const BOOT_HINT_KEY = "nsc_boot_hint_v1";

  function writeBootHint(prefs) {
    try {
      if (!prefs || typeof localStorage === "undefined") return;
      localStorage.setItem(
        BOOT_HINT_KEY,
        JSON.stringify({
          enabled: prefs.enabled !== false,
          theme: prefs.theme || "dark",
          palette: prefs.palette || "charcoal"
        })
      );
    } catch (_) {}
  }

  ns.readBootHint = function () {
    try {
      if (typeof localStorage === "undefined") return null;
      const raw = localStorage.getItem(BOOT_HINT_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  };

  ns.getPrefs = async function () {
    const data = await ns.storageGet(PREFS_KEY);
    const prefs = Object.assign({}, ns.DEFAULT_PREFS, (data && data[PREFS_KEY]) || {});
    writeBootHint(prefs);
    return prefs;
  };

  ns.savePrefs = async function (patch) {
    const current = await ns.getPrefs();
    const next = Object.assign({}, current, patch);
    await ns.storageSet({ [PREFS_KEY]: next });
    writeBootHint(next);
    return next;
  };

  ns.getDraft = async function (key) {
    const data = await ns.storageGet(DRAFTS_KEY);
    const map = (data && data[DRAFTS_KEY]) || {};
    return map[key] || "";
  };

  ns.saveDraft = async function (key, value) {
    const data = await ns.storageGet(DRAFTS_KEY);
    const map = Object.assign({}, (data && data[DRAFTS_KEY]) || {});
    if (value) {
      map[key] = value;
    } else {
      delete map[key];
    }
    const keys = Object.keys(map);
    if (keys.length > 40) {
      for (const oldKey of keys.slice(0, keys.length - 40)) delete map[oldKey];
    }
    await ns.storageSet({ [DRAFTS_KEY]: map });
  };

  ns.getSeenWatchIds = async function () {
    const data = await ns.storageGet(SEEN_WATCH_KEY);
    const arr = (data && data[SEEN_WATCH_KEY]) || [];
    return Array.isArray(arr) ? arr : [];
  };

  ns.saveSeenWatchIds = async function (ids) {
    const trimmed = Array.from(new Set(ids)).slice(-300);
    await ns.storageSet({ [SEEN_WATCH_KEY]: trimmed });
  };
})();


/* --- content/icons.js --- */
/* Minimal crisp SVG icons matching Codex / Lucide aesthetic */
(() => {
  const ns = (__nsc_scope = __nsc_scope || {});

  function svg(inner, size = 15, cls = "") {
    return `<svg class="nsc-icon ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  }

  ns.icons = {
    brand: (s = 18) =>
      `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="5.5" stroke="currentColor" stroke-width="1.8"/><path d="M8.5 9.5L11.5 12L8.5 14.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 14.5H16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    plus: (s = 15) => svg('<path d="M12 5v14"/><path d="M5 12h14"/>', s),
    search: (s = 14) => svg('<circle cx="11" cy="11" r="7.5"/><path d="m20 20-3.5-3.5"/>', s),
    bell: (s = 15) => svg('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>', s),
    bookmark: (s = 15) => svg('<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>', s),
    bookmarkFill: (s = 15) =>
      `<svg class="nsc-icon" width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>`,
    checkCircle: (s = 15) => svg('<circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/>', s),
    sun: (s = 15) => svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>', s),
    moon: (s = 15) => svg('<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>', s),
    settings: (s = 15) => svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>', s),
    external: (s = 14) => svg('<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>', s),
    refresh: (s = 14) => svg('<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>', s),
    sidebar: (s = 15) => svg('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>', s),
    arrowUp: (s = 15) => svg('<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>', s),
    arrowLeft: (s = 14) => svg('<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>', s),
    reply: (s = 14) => svg('<polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>', s),
    copy: (s = 13) => svg('<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>', s),
    check: (s = 13) => svg('<path d="M20 6 9 17l-5-5"/>', s),
    close: (s = 15) => svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', s),
    message: (s = 13) => svg('<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>', s),
    eye: (s = 13) => svg('<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>', s),
    user: (s = 14) => svg('<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>', s),
    pin: (s = 12) => svg('<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>', s),
    code: (s = 14) => svg('<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>', s),
    image: (s = 14) => svg('<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>', s),
    edit: (s = 14) => svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>', s),
    swap: (s = 14) => svg('<path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/>', s),
    rss: (s = 13) => svg('<path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1"/>', s),
    history: (s = 14) => svg('<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>', s),
    lock: (s = 10) => svg('<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>', s),
    zap: (s = 13) => svg('<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>', s),
    ban: (s = 13) => svg('<circle cx="12" cy="12" r="9"/><path d="m4.9 4.9 14.2 14.2"/>', s),
    shield: (s = 14) => svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>', s),
    star: (s = 13) => svg('<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>', s),
    arrowDown: (s = 14) => svg('<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>', s),
    link: (s = 13) => svg('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>', s),
    calendar: (s = 13) => svg('<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>', s),
    sort: (s = 13) => svg('<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="m21 8-4-4-4 4"/><path d="M17 4v16"/>', s),
    trash: (s = 13) => svg('<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>', s),
    smile: (s = 14) => svg('<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>', s),
    thumbsUp: (s = 13) => svg('<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>', s),
    thumbsDown: (s = 13) => svg('<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>', s),
    panelList: (s = 14) => svg('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M8 3v18"/><path d="M14 3v18"/>', s),
    hash: (s = 13) => svg('<line x1="4" x2="20" y1="9" y2="9"/><line x1="4" x2="20" y1="15" y2="15"/><line x1="10" x2="8" y1="3" y2="21"/><line x1="16" x2="14" y1="3" y2="21"/>', s),
    chevronDown: (s = 12) => svg('<path d="m6 9 6 6 6-6"/>', s),
    bold: (s = 14) => svg('<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>', s),
    italic: (s = 14) => svg('<line x1="19" x2="10" y1="4" y2="4"/><line x1="14" x2="5" y1="20" y2="20"/><line x1="15" x2="9" y1="4" y2="20"/>', s),
    strike: (s = 14) => svg('<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" x2="20" y1="12" y2="12"/>', s),
    heading: (s = 14) => svg('<path d="M6 12h12"/><path d="M6 20V4"/><path d="M18 20V4"/>', s),
    listUl: (s = 14) => svg('<line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/>', s),
    listOl: (s = 14) => svg('<line x1="10" x2="21" y1="6" y2="6"/><line x1="10" x2="21" y1="12" y2="12"/><line x1="10" x2="21" y1="18" y2="18"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>', s),
    quote: (s = 14) => svg('<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/>', s),
    table: (s = 14) => svg('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M12 3v18"/>', s),
    hr: (s = 14) => svg('<line x1="5" x2="19" y1="12" y2="12"/>', s),
    undo: (s = 14) => svg('<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>', s),
    redo: (s = 14) => svg('<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/>', s),
    eraser: (s = 14) => svg('<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>', s),
    maximize: (s = 13) => svg('<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>', s),
    minimize: (s = 13) => svg('<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>', s),
    catIcon: (slug, s = 14) => {
      const m = {
        all: '<rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/>',
        daily: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
        tech: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
        info: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="2.5"/>',
        review: '<path d="M3 3v18h18"/><path d="m7 14 4-4 4 4 5-6"/>',
        trade: '<path d="m7 16 4 4 4-4"/><path d="M11 20V4"/><path d="m17 8-4-4-4 4"/>',
        carpool: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
        promotion: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
        life: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
        dev: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
        photo: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
        expose: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
        sandbox: '<path d="M10 2v7.31"/><path d="M14 9.3V1.99"/><path d="M8.5 2h7"/><path d="M14 9.3a6.5 6.5 0 1 1-4 0"/>',
        inside: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>'
      };
      return svg(m[slug] || m.all, s);
    }
  };
})();


/* --- content/stickers.js --- */
/* Universal Emoji, Official NodeSeek Stickers, Kaomoji & Custom Sticker Packs */
(() => {
  const ns = (__nsc_scope = __nsc_scope || {});
  const CUSTOM_KEY = "nsc_custom_stickers_v1";

  ns.EMOJI_GROUPS = [
    {
      name: "常用",
      items: [
        "🍗", "👍", "👎", "😂", "🤣", "😊", "😍", "🥳", "😎", "🤔",
        "😭", "😱", "🤯", "🙏", "🤝", "👏", "❤️", "🔥", "💯", "🎉",
        "✨", "⚡", "🚀", "💎", "🍉", "☕", "🍺", "👀", "💀", "🫡",
        "🤡", "🫠", "🥹", "😮‍💨", "😇", "🤨", "🙄", "😒", "😤", "😡"
      ]
    },
    {
      name: "搞机/VPS",
      items: [
        "🖥️", "💻", "⌨️", "🖱️", "🌐", "📡", "🔌", "🔋", "🛠️", "⚙️",
        "🔧", "🔒", "🔓", "🛡️", "📦", "📁", "📊", "📈", "📉", "🧪",
        "🐛", "🧠", "🤖", "⏱️", "📶", "🌍", "🇺🇸", "🇯🇵", "🇭🇰", "🇸🇬",
        "🇩🇪", "🇬🇧", "🇳🇱", "🇨🇳", "💰", "💸", "💳", "🧾", "⚠️", "✅"
      ]
    }
  ];

  ns.KAOMOJI = [
    "(￣▽￣)/", "ヽ(°▽°)ノ", "(*^▽^*)", "(๑•̀ㅂ•́)و✧", "orz", "OTZ",
    "(╯°□°)╯︵ ┻━┻", "┬─┬ ノ( ゜-゜ノ)", "(つд⊂)", "(；´д｀)", "(・_・;)",
    "(=・ω・=)", "(｡･ω･｡)", "(≧▽≦)", "(¬_¬)", "(°Д°)", "(⊙_⊙)?",
    "(*¯︶¯*)", "qwq", "QAQ", "TAT", "( ´ ▽ ` )ﾉ", "( •̀ ω •́ )y",
    "┗( T﹏T )┛", "ヽ(`Д´)ﾉ", "╮(￣▽￣)╭", "(´･ω･`)", "m(_ _)m"
  ];

  function pad3(n) {
    return String(n).padStart(3, "0");
  }
  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  // Official NodeSeek hosted stickers — natively visible to ALL users on the forum!
  ns.OFFICIAL_STICKER_GROUPS = [
    {
      id: "xhj",
      name: "小黄鸡",
      items: Array.from({ length: 30 }, (_, i) => ({
        name: `xhj${pad3(i + 1)}`,
        url: `${ns.BASE_URL}/static/image/sticker/xhj/${pad3(i + 1)}.png`,
        fallbackUrl: `${ns.BASE_URL}/static/image/sticker/xhj/${pad3(i + 1)}.gif`
      }))
    },
    {
      id: "yct",
      name: "洋葱头",
      items: Array.from({ length: 30 }, (_, i) => ({
        name: `yct${pad3(i + 1)}`,
        url: `${ns.BASE_URL}/static/image/sticker/yct/${pad3(i + 1)}.gif`,
        fallbackUrl: `${ns.BASE_URL}/static/image/sticker/yct/${pad3(i + 1)}.png`
      }))
    },
    {
      id: "ac",
      name: "AC娘",
      items: Array.from({ length: 30 }, (_, i) => ({
        name: `ac${pad2(i + 1)}`,
        url: `${ns.BASE_URL}/static/image/sticker/ac/${pad2(i + 1)}.png`,
        fallbackUrl: `${ns.BASE_URL}/static/image/sticker/ac/ac${pad2(i + 1)}.png`
      }))
    }
  ];

  ns.getCustomStickers = function () {
    try {
      const arr = JSON.parse(localStorage.getItem(CUSTOM_KEY) || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  };

  ns.addCustomSticker = function (url, name = "sticker") {
    const clean = String(url || "").trim();
    if (!/^https?:\/\//i.test(clean)) return false;
    const list = ns.getCustomStickers().filter((s) => s.url !== clean);
    list.unshift({ url: clean, name: String(name || "sticker").trim().slice(0, 24) });
    try {
      localStorage.setItem(CUSTOM_KEY, JSON.stringify(list.slice(0, 60)));
    } catch (_) {}
    return true;
  };

  ns.removeCustomSticker = function (url) {
    const list = ns.getCustomStickers().filter((s) => s.url !== url);
    try {
      localStorage.setItem(CUSTOM_KEY, JSON.stringify(list));
    } catch (_) {}
  };
})();


/* --- content/sanitize.js --- */
/* Strict allowlist HTML sanitizer + safe helpers + lightweight Markdown preview */
(() => {
  const ns = (__nsc_scope = __nsc_scope || {});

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

  function safeURL(raw, allowRelative = true) {
    const val = String(raw || "").trim();
    if (!val) return "";
    if (val.startsWith("//")) return "https:" + val;
    if (allowRelative && (val.startsWith("/") || val.startsWith("#"))) {
      return val.startsWith("/") ? ns.BASE_URL + val : val;
    }
    try {
      const parsed = new URL(val, ns.BASE_URL);
      if (parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:") {
        // Unwrap NodeSeek external jump links when possible
        if (parsed.hostname.endsWith("nodeseek.com") && parsed.pathname === "/jump") {
          const to = parsed.searchParams.get("to");
          if (to) {
            const inner = new URL(to);
            if (inner.protocol === "http:" || inner.protocol === "https:") return inner.href;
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
      el.setAttribute("referrerpolicy", "no-referrer");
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
      return `<img src="${url}" alt="${alt}"${isSticker ? ' class="sticker"' : ""} loading="lazy" referrerpolicy="no-referrer">`;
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


/* --- content/api.js --- */
/* Same-origin NodeSeek API client + SSR HTML / RSS / temp-script parsers */
(() => {
  const ns = (__nsc_scope = __nsc_scope || {});

  const CSRF_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

  function generateCSRFToken(len = 16) {
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    let out = "";
    for (let i = 0; i < len; i++) {
      out += CSRF_CHARS[arr[i] % CSRF_CHARS.length];
    }
    return out;
  }

  function decodeBase64UTF8(b64) {
    try {
      const clean = String(b64 || "").trim();
      if (!clean) return null;
      const bin = atob(clean);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder("utf-8").decode(bytes);
    } catch (_) {
      return null;
    }
  }

  function parseTempScript(doc) {
    const el = doc.querySelector("script#temp-script");
    if (!el || !el.textContent) return null;
    const raw = decodeBase64UTF8(el.textContent);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function formatTimeCN(raw) {
    if (!raw) return "";
    let res = String(raw).trim();
    const lower = res.toLowerCase();
    if (lower.includes("just now")) return "刚刚";
    let prefix = "";
    if (lower.startsWith("edited")) {
      prefix = "编辑于 ";
      res = res.substring(6).trim();
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(res)) return prefix + res.slice(0, 16).replace("T", " ");
    const out = res
      .replace(/(\d+)\s*y(ears?)?/gi, "$1年")
      .replace(/(\d+)\s*mo(nths?)?/gi, "$1月")
      .replace(/(\d+)\s*d(ays?)?/gi, "$1天")
      .replace(/(\d+)\s*h(ours?)?/gi, "$1小时")
      .replace(/(\d+)\s*min(utes?)?/gi, "$1分钟")
      .replace(/(\d+)\s*m(?!o)/gi, "$1分钟")
      .replace(/(\d+)\s*s(econds?)?(?!\w)/gi, "$1秒")
      .replace(/ago/gi, "前")
      .replace(/\s+/g, "");
    return prefix + out;
  }
  ns.formatTimeCN = formatTimeCN;

  function extractUserFromDoc(doc) {
    const data = parseTempScript(doc);
    if (data && data.user) {
      const u = data.user;
      const uid = Number(u.member_id || u.uid || u.id || 0);
      const name = String(u.member_name || u.username || u.name || "").trim();
      const uv = u.unViewedCount || null;
      if (uid || name) {
        return {
          signedIn: true,
          uid,
          username: name || `UID ${uid}`,
          avatar: uid ? `${ns.BASE_URL}/avatar/${uid}.png` : "",
          rank: Number(u.rank || 0),
          coin: Number(u.coin || 0),
          unViewedCount: uv
        };
      }
    }
    // Fallback check from header DOM (strictly ignoring .nsk-new-member-board)
    const links = doc.querySelectorAll('.user-head a[href*="/space/"], #nsk-right-panel-container .user-card a[href*="/space/"], header a[href*="/space/"]');
    for (const spaceLink of links) {
      if (spaceLink.closest(".nsk-new-member-board")) continue;
      const m = (spaceLink.getAttribute("href") || "").match(/\/space\/(\d+)/);
      const uid = m ? Number(m[1]) : 0;
      const name = (spaceLink.textContent || "").trim();
      if (uid) {
        return {
          signedIn: true,
          uid,
          username: name || `UID ${uid}`,
          avatar: `${ns.BASE_URL}/avatar/${uid}.png`,
          rank: null,
          coin: 0
        };
      }
    }
    return { signedIn: false, uid: 0, username: "", avatar: "", rank: null, coin: 0 };
  }

  function resolveURL(raw) {
    const v = String(raw || "").trim();
    if (!v) return "";
    if (v.startsWith("http://") || v.startsWith("https://")) return v;
    if (v.startsWith("//")) return "https:" + v;
    if (v.startsWith("/")) return ns.BASE_URL + v;
    return `${ns.BASE_URL}/${v}`;
  }

  function extractInt(text) {
    const m = String(text || "").replace(/,/g, "").match(/\d+/);
    return m ? Number(m[0]) : 0;
  }

  function extractPostID(href) {
    const m = String(href || "").match(/\/post-(\d+)/);
    return m ? Number(m[1]) : 0;
  }

  function extractAuthor(container) {
    let uid = 0;
    let name = "";
    const selectors = [".info-author a", ".author-name", 'a[href*="/space/"]'];
    for (const sel of selectors) {
      const links = container.querySelectorAll(sel);
      for (const link of links) {
        const href = link.getAttribute("href") || "";
        const m = href.match(/\/space\/(\d+)/);
        if (m && !uid) uid = Number(m[1]);
        const t = (link.textContent || "").trim();
        if (t) {
          name = t;
          if (m) uid = Number(m[1]);
          break;
        }
      }
      if (name) break;
    }
    return { name: name || "坛友", uid };
  }

  function parseFeedDocument(doc, defaultCat = "all") {
    const items = [];
    const seen = new Set();
    doc.querySelectorAll("ul.post-list:not(.topic-carousel-panel) > li, .post-list-item").forEach((el) => {
      if (el.closest(".topic-carousel-panel")) return;
      const titleLink = el.querySelector('.post-title a, a[href*="/post-"]');
      if (!titleLink) return;
      const href = titleLink.getAttribute("href") || "";
      const id = extractPostID(href);
      if (!id || seen.has(id)) return;
      const title = (titleLink.textContent || "").trim();
      if (!title) return;
      seen.add(id);

      const author = extractAuthor(el);
      const avatarEl = el.querySelector("img.avatar-normal, .avatar img, img");
      const avatar = resolveURL((avatarEl && avatarEl.getAttribute("src")) || "");

      let cat = defaultCat;
      const catEl = el.querySelector('.post-category, a[href*="/categories/"]');
      if (catEl) {
        const catHref = catEl.getAttribute("href") || "";
        const cm = catHref.match(/\/categories\/([a-zA-Z0-9_-]+)/);
        if (cm) cat = ns.normalizeCategory(cm[1]);
        else if ((catEl.textContent || "").trim()) cat = ns.normalizeCategory(catEl.textContent);
      }

      const readMetric = (selectors, iconSel, titleSel) => {
        const direct = el.querySelector(selectors);
        if (direct) {
          const n = extractInt(direct.textContent);
          if (n > 0 || /^\s*0\s*$/.test(direct.textContent || "")) return n;
        }
        const useEl = el.querySelector(iconSel);
        if (useEl) {
          const wrap = useEl.closest(".info-item, span, a");
          if (wrap) return extractInt(wrap.textContent);
        }
        const tEl = el.querySelector(titleSel);
        if (tEl) return extractInt(tEl.textContent);
        return 0;
      };
      const viewsCount = readMetric(
        ".info-views-count, .info-views, .views-count, .post-views",
        'use[href="#preview-open"], use[href="#eyes"], use[href="#eye"], use[xlink\\:href="#preview-open"], use[xlink\\:href="#eyes"]',
        '[title*="浏览"], [title*="view" i]'
      );
      const repliesCount = readMetric(
        ".info-comments-count, .info-comments, .comments-count, .post-comments",
        'use[href="#comments"], use[href="#comment"], use[xlink\\:href="#comments"], use[xlink\\:href="#comment"]',
        '[title*="评论"], [title*="回复"], [title*="comment" i]'
      );
      const timeEl = el.querySelector("time");
      const timeRaw = timeEl
        ? (timeEl.textContent || timeEl.getAttribute("title") || timeEl.getAttribute("datetime") || "").trim()
        : "";
      const timeText = formatTimeCN(timeRaw);
      const timeTitle = timeEl
        ? (timeEl.getAttribute("title") || timeEl.getAttribute("datetime") || timeRaw).trim()
        : "";

      // Detect required reading level via #lock icon (from Nodeseek Pro)
      let reqRank = 0;
      const lockUse = el.querySelector('use[href="#lock"], use[xlink\\:href="#lock"]');
      if (lockUse) {
        const span = lockUse.closest("span");
        const m = span && (span.textContent || "").match(/\d+/);
        reqRank = m ? Number(m[0]) : 1;
      }

      const isPinned = Boolean(el.querySelector('.sticky, .pinned, [title*="置顶"]'));
      const isFeatured = Boolean(el.querySelector('.featured, .digest, [title*="加精"]'));

      items.push({
        id,
        title,
        category: cat,
        categoryName: ns.categoryName(cat),
        author: author.name,
        authorUID: author.uid,
        avatar,
        views: viewsCount,
        replies: repliesCount,
        timeText,
        timeTitle,
        reqRank,
        isPinned,
        isFeatured,
        url: resolveURL(href),
        source: "web"
      });
    });

    const hasMore = Boolean(doc.querySelector('.nsk-pager a.pager-next:not(.disabled), a.pager-next:not(.disabled), a[rel="next"]'));
    const user = extractUserFromDoc(doc);
    return { items, hasMore, user, source: "web" };
  }

  function findOPContainer(doc, page) {
    for (const sel of [".content-item.op", ".nsk-post > .content-item", ".post-main"]) {
      const el = doc.querySelector(sel);
      if (el && !el.closest(".comments, ul.comments")) return el;
    }
    if (page > 1) return null;
    const all = doc.querySelectorAll(".nsk-post-wrapper .content-item, .content-item");
    for (const el of all) {
      if (!el.closest(".comments, ul.comments") && !el.classList.contains("comment-item")) {
        return el;
      }
    }
    return null;
  }

  function parsePostDocument(doc, postID, page = 1) {
    const scriptData = parseTempScript(doc);
    const postData = (scriptData && scriptData.postData) || null;

    let title = "";
    const h1 = doc.querySelector("h1.post-title, .nsk-post h1, article h1");
    if (h1) title = (h1.textContent || "").trim();
    if (!title && postData && postData.title) title = String(postData.title).trim();
    if (!title) title = (doc.title || "").replace(/\s*-\s*NodeSeek\s*$/i, "").trim();

    let category = "all";
    const catEl = doc.querySelector('.post-category, a[href*="/categories/"]');
    if (catEl) {
      const cm = (catEl.getAttribute("href") || "").match(/\/categories\/([a-zA-Z0-9_-]+)/);
      if (cm) category = ns.normalizeCategory(cm[1]);
    }

    const opEl = findOPContainer(doc, page);
    let opAuthor = "";
    let opUID = 0;
    let opAvatar = "";
    let opTime = "";
    let contentHTML = "";
    if (opEl) {
      const a = extractAuthor(opEl);
      opAuthor = a.name;
      opUID = a.uid;
      const av = opEl.querySelector("img.avatar-normal, img");
      opAvatar = resolveURL((av && av.getAttribute("src")) || "");
      const tm = opEl.querySelector("time");
      opTime = tm ? (tm.getAttribute("title") || tm.textContent || "").trim() : "";
      const body = opEl.querySelector("article.post-content, .post-content");
      contentHTML = ns.sanitizeElementToHTML(body);
    }

    let opMarkdown = "";
    const commentIdByFloor = new Map();
    const commentMetaByFloor = new Map();
    let opCommentId = Number(
      (postData && (
        postData.opCommentId ||
        postData.comment_id ||
        postData.commentId ||
        (postData.op && (postData.op.comment_id || postData.op.commentId))
      )) || 0
    );
    let opVotes = { likes: 0, upvotes: 0, dislikes: 0 };

    if (postData && Array.isArray(postData.comments)) {
      for (const pc of postData.comments) {
        const cid = Number(pc.comment_id || pc.commentId || pc.id || 0);
        const rawFloor =
          pc.floorIndex !== undefined
            ? pc.floorIndex
            : pc.floor_id !== undefined
            ? pc.floor_id
            : pc.floor;
        const fidx = rawFloor !== undefined && rawFloor !== null && rawFloor !== "" ? Number(rawFloor) : NaN;
        const votes = {
          likes: Number(pc.like || pc.likes || pc.likeCount || pc.chicken || 0),
          upvotes: Number(pc.upvote || pc.upvotes || pc.upvoteCount || 0),
          dislikes: Number(pc.dislike || pc.dislikes || pc.dislikeCount || 0)
        };
        if (fidx === 0) {
          if (cid > 0 && !opCommentId) opCommentId = cid;
          if (!opMarkdown && pc.markdown) opMarkdown = pc.markdown;
          opVotes = votes;
        } else if (!Number.isNaN(fidx) && fidx > 0) {
          if (cid > 0) commentIdByFloor.set(fidx, cid);
          commentMetaByFloor.set(fidx, votes);
        }
      }
      if (!opMarkdown && postData.comments[0] && postData.comments[0].markdown && !commentIdByFloor.has(0)) {
        const firstF = postData.comments[0].floorIndex;
        if (firstF === undefined || Number(firstF) === 0) opMarkdown = postData.comments[0].markdown;
      }
    }

    // Fallback: extract OP (#0) comment ID directly from DOM attributes
    if (!opCommentId && opEl) {
      const attrId = Number(opEl.getAttribute("data-comment-id") || 0);
      const idNum = (opEl.id || "").match(/(\d+)/);
      const innerCidEl = opEl.querySelector("[data-comment-id]");
      const innerCid = innerCidEl ? Number(innerCidEl.getAttribute("data-comment-id") || 0) : 0;
      opCommentId = attrId || innerCid || (idNum ? Number(idNum[1]) : 0);
    }
    if (!opCommentId && page === 1) {
      const domCidEl = doc.querySelector(".nsk-post .content-item[data-comment-id], .nsk-post [data-comment-id]");
      if (domCidEl && !domCidEl.closest(".comments, ul.comments")) {
        opCommentId = Number(domCidEl.getAttribute("data-comment-id") || 0);
      }
    }
    if (!opCommentId && postData && Array.isArray(postData.comments) && postData.comments.length > 0 && page === 1) {
      const c0 = postData.comments[0];
      const f0 = c0.floorIndex !== undefined ? Number(c0.floorIndex) : 0;
      if (f0 === 0) opCommentId = Number(c0.comment_id || c0.commentId || c0.id || 0);
    }

    const comments = [];
    const seed = (page - 1) * 10;
    const commentEls = doc.querySelectorAll(".comments .content-item, ul.comments > li, .comment-item");
    commentEls.forEach((el, idx) => {
      const body = el.querySelector("article.post-content, .post-content, .comment-content");
      const html = ns.sanitizeElementToHTML(body);
      if (!html) return;
      const a = extractAuthor(el);
      const av = el.querySelector("img.avatar-normal, img");
      const avatar = resolveURL((av && av.getAttribute("src")) || "");
      const tm = el.querySelector("time");
      const createdAt = tm ? (tm.getAttribute("title") || tm.textContent || "").trim() : "";
      const timeShort = tm ? formatTimeCN(tm.textContent || createdAt) : "";

      let floor = seed + idx + 1;
      const flEl = el.querySelector(".floor-link, .floor");
      if (flEl) {
        const fm = (flEl.textContent || "").match(/(\d+)/);
        if (fm) floor = Number(fm[1]) || floor;
      }

      const idAttr = (el.id || "").match(/(\d+)/);
      const commentId =
        Number(el.getAttribute("data-comment-id") || 0) ||
        commentIdByFloor.get(floor) ||
        (idAttr ? Number(idAttr[1]) : 0);

      const isOP =
        Boolean(el.querySelector('.op-badge, .is-op, [title*="楼主"]')) ||
        (opUID > 0 && a.uid === opUID) ||
        (opAuthor && opAuthor !== "坛友" && a.name === opAuthor);

      const meta = commentMetaByFloor.get(floor) || { likes: 0, upvotes: 0, dislikes: 0 };
      comments.push({
        id: el.id || `floor-${floor}`,
        commentId,
        floor,
        author: a.name,
        authorUID: a.uid,
        avatar,
        isOP,
        likes: meta.likes,
        upvotes: meta.upvotes,
        dislikes: meta.dislikes,
        contentHTML: html,
        createdAt,
        timeShort
      });
    });

    let totalPages = page;
    doc.querySelectorAll(".nsk-pager a, .pager-pos, .pagination a").forEach((el) => {
      const n = extractInt(el.textContent);
      if (n > totalPages && n < 5000) totalPages = n;
    });

    const collected = Boolean(
      (postData && postData.collected) ||
        doc.querySelector(".collection-btn.collected, .collected")
    );

    const user = extractUserFromDoc(doc);
    return {
      id: Number(postID),
      opCommentId,
      opVotes,
      title,
      category,
      categoryName: ns.categoryName(category),
      author: opAuthor,
      authorUID: opUID,
      avatar: opAvatar,
      publishedAt: formatTimeCN(opTime),
      contentHTML,
      opMarkdown,
      rank: Number((postData && postData.rank) || 0),
      collected,
      collectionCount: Number((postData && postData.collectionCount) || 0),
      views: Math.max(
        extractInt((doc.querySelector(".info-views-count, .info-views, .views-count, .post-views") || {}).textContent),
        Number((postData && (postData.views || postData.viewCount)) || 0)
      ),
      replies: Math.max(
        extractInt((doc.querySelector(".info-comments-count, .info-comments, .comments-count, .post-comments") || {}).textContent),
        Number((postData && (postData.commentsCount || postData.replyCount)) || 0),
        comments.length
      ),
      page,
      totalPages,
      comments,
      source: "web",
      url: `${ns.BASE_URL}/post-${postID}-${page}`,
      user
    };
  }

  function parseRSSXML(xml) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, "text/xml");
    const items = [];
    const contents = {};
    doc.querySelectorAll("item").forEach((el) => {
      const title = (el.querySelector("title") && el.querySelector("title").textContent || "").trim();
      const link = (el.querySelector("link") && el.querySelector("link").textContent || "").trim();
      const id = extractPostID(link);
      if (!id || !title) return;
      const catRaw = (el.querySelector("category") && el.querySelector("category").textContent || "").trim();
      const cat = ns.normalizeCategory(catRaw);
      const author =
        (el.getElementsByTagName("dc:creator")[0] && el.getElementsByTagName("dc:creator")[0].textContent) ||
        (el.querySelector("author") && el.querySelector("author").textContent) ||
        "坛友";
      const pubDate = (el.querySelector("pubDate") && el.querySelector("pubDate").textContent || "").trim();
      const desc = (el.querySelector("description") && el.querySelector("description").textContent || "").trim();
      let shortTime = pubDate;
      try {
        if (pubDate) {
          const d = new Date(pubDate);
          if (!isNaN(d.getTime())) {
            shortTime = `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
          }
        }
      } catch (_) {}
      items.push({
        id,
        title,
        category: cat,
        categoryName: ns.categoryName(cat),
        author: author.trim(),
        authorUID: 0,
        avatar: "",
        views: 0,
        replies: 0,
        timeText: shortTime,
        timeTitle: pubDate,
        isPinned: false,
        isFeatured: false,
        url: link || `${ns.BASE_URL}/post-${id}-1`,
        source: "rss"
      });
      if (desc) contents[id] = desc;
    });
    return { items, contents };
  }

  function isChallengeHTML(status, html) {
    if (status !== 403 && status !== 503) return false;
    const s = String(html || "").slice(0, 2048).toLowerCase();
    return s.includes("just a moment") || s.includes("cf-browser-verification") || s.includes("challenges.cloudflare.com");
  }

  async function fetchHTML(path) {
    const resp = await fetch(`${ns.BASE_URL}${path}`, {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "text/html,application/xhtml+xml" }
    });
    const text = await resp.text();
    if (isChallengeHTML(resp.status, text)) {
      const err = new Error("触发 Cloudflare 验证，已自动切换/降级");
      err.code = "CHALLENGE";
      throw err;
    }
    if (!resp.ok) {
      throw new Error(`请求失败 (HTTP ${resp.status})`);
    }
    return new DOMParser().parseFromString(text, "text/html");
  }

  async function postJSON(path, body, withCSRF = false) {
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/plain, */*",
      "X-Requested-With": "XMLHttpRequest"
    };
    if (withCSRF) headers["csrf-token"] = generateCSRFToken(16);
    const resp = await fetch(`${ns.BASE_URL}${path}`, {
      method: "POST",
      credentials: "same-origin",
      headers,
      body: JSON.stringify(body || {})
    });
    const text = await resp.text();
    let json = {};
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error(`上游返回非 JSON 响应 (HTTP ${resp.status})`);
    }
    if (!resp.ok) {
      throw new Error(json.message || `请求失败 (HTTP ${resp.status})`);
    }
    return json;
  }

  async function getJSON(path) {
    const resp = await fetch(`${ns.BASE_URL}${path}`, {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json, text/plain, */*" }
    });
    const text = await resp.text();
    let json = {};
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error(`上游返回非 JSON 响应 (HTTP ${resp.status})`);
    }
    if (!resp.ok) {
      throw new Error(json.message || `请求失败 (HTTP ${resp.status})`);
    }
    return json;
  }

  const rssCache = { at: 0, data: null };
  const voteCache = new Map();
  const voteInflight = new Map();
  const optimisticVotes = new Map();
  let preferredVoteMode = "";

  async function computeDynamicSign(method, urlStr, bodyStr = "") {
    try {
      if (!globalThis.crypto || !crypto.subtle || typeof TextEncoder === "undefined") return "";
      const payload = `${String(method || "GET").toUpperCase()}\n\n${urlStr}\n\n${(globalThis.navigator && navigator.userAgent) || ""}\n\n${bodyStr || ""}`;
      const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(payload));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch (_) {
      return "";
    }
  }

  function extractVotedIdSet(src, top) {
    const set = new Set();
    const candidates = [
      src.votedItemIds, src.voted_item_ids, src.votedIds, src.voted_ids,
      src.myVote, src.my_vote, src.myVotes, src.my_votes,
      src.userVote, src.user_vote, src.userVotes, src.user_votes,
      src.selected, src.selectedIds, src.selected_ids,
      src.myChoice, src.my_choice, src.userChoices, src.user_choices,
      src.voted,
      top && top.votedItemIds, top && top.voted_item_ids, top && top.votedIds, top && top.voted_ids,
      top && top.myVote, top && top.my_vote, top && top.myVotes, top && top.my_votes,
      top && top.userVote, top && top.user_vote, top && top.selected, top && top.selectedIds
    ];
    for (const c of candidates) {
      if (c === null || c === undefined || typeof c === "boolean") continue;
      if (typeof c === "number" && c > 0) set.add(c);
      else if (typeof c === "string" && /^\d+$/.test(c.trim())) set.add(Number(c.trim()));
      else if (Array.isArray(c)) {
        for (const v of c) {
          if (typeof v === "number" && v > 0) set.add(v);
          else if (typeof v === "string" && /^\d+$/.test(v.trim())) set.add(Number(v.trim()));
          else if (v && typeof v === "object") {
            const vid = Number(v.id ?? v.item_id ?? v.itemId ?? v.option_id ?? v.optionId ?? 0);
            if (vid > 0) set.add(vid);
          }
        }
      }
    }
    return set;
  }

  function extractCountsMap(src, top) {
    const map = new Map();
    const sources = [
      src.counts, src.result, src.results, src.stats, src.stat, src.voteCounts, src.vote_counts,
      top && top.counts, top && top.result, top && top.results, top && top.stats
    ];
    for (const s of sources) {
      if (!s) continue;
      if (Array.isArray(s)) {
        for (const entry of s) {
          if (entry && typeof entry === "object") {
            const id = Number(entry.id ?? entry.item_id ?? entry.itemId ?? entry.option_id ?? entry.optionId ?? 0);
            const cnt = entry.count ?? entry.votes ?? entry.vote_count ?? entry.voteCount ?? entry.num ?? entry.total;
            if (id > 0 && cnt !== null && cnt !== undefined && cnt !== "" && Number.isFinite(Number(cnt))) {
              map.set(id, Number(cnt));
            }
          }
        }
      } else if (typeof s === "object") {
        for (const [k, v] of Object.entries(s)) {
          if (/^\d+$/.test(k) && v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v))) {
            map.set(Number(k), Number(v));
          }
        }
      }
    }
    return map;
  }

  function normalizeVoteInfo(voteId, raw) {
    const top = raw && typeof raw === "object" ? raw : {};
    const src = (top.data && typeof top.data === "object" ? top.data : null) ||
      (top.vote && typeof top.vote === "object" ? top.vote : null) ||
      (top.info && typeof top.info === "object" ? top.info : null) ||
      top;
    const rawItems = Array.isArray(src.items)
      ? src.items
      : Array.isArray(src.options)
      ? src.options
      : Array.isArray(src.choices)
      ? src.choices
      : [];
    const votedIdSet = extractVotedIdSet(src, top);
    const countsMap = extractCountsMap(src, top);
    const items = rawItems.map((it, idx) => {
      const id = Number(
        it.id ?? it.item_id ?? it.itemId ?? it.vote_item_id ?? it.voteItemId ??
        it.option_id ?? it.optionId ?? it.value ?? it.index ?? idx + 1
      );
      const rawCount =
        it.count ?? it.votes ?? it.vote_count ?? it.voteCount ?? it.num ?? it.vote_num ?? it.voteNum ?? it.total ?? it.c;
      const mapCount = countsMap.has(id) ? countsMap.get(id) : undefined;
      const countVal = rawCount !== null && rawCount !== undefined && rawCount !== "" ? Number(rawCount) : mapCount;
      const count = countVal === undefined || !Number.isFinite(Number(countVal)) ? -1 : Number(countVal);
      const itemVoted = Boolean(
        it.voted || it.isVoted || it.is_voted || it.selected || it.my_vote || it.myVote || votedIdSet.has(id)
      );
      return {
        id: Number.isFinite(id) ? id : idx + 1,
        text: String(it.text ?? it.title ?? it.content ?? it.label ?? it.name ?? `选项 ${idx + 1}`).trim(),
        count,
        voted: itemVoted
      };
    });
    const maxChoicesRaw = Number(src.max_choices ?? src.maxChoices ?? top.max_choices ?? top.maxChoices ?? 0);
    const multiple = Boolean(
      src.multiple || src.isMultiple || src.is_multiple || src.multi ||
      top.multiple || top.isMultiple || maxChoicesRaw > 1
    );
    const locked = Boolean(
      src.locked || src.isLocked || src.is_locked || src.closed || src.ended ||
      src.status === "locked" || src.status === "closed" ||
      top.locked || top.closed
    );
    const boolFlag = (v) => v === true || v === 1 || v === "1" || v === "true";
    let hasVoted = Boolean(
      boolFlag(src.hasVoted) || boolFlag(src.has_voted) ||
      boolFlag(src.userVoted) || boolFlag(src.user_voted) ||
      boolFlag(src.isVoted) || boolFlag(src.is_voted) ||
      src.voted === true || src.voted === 1 ||
      boolFlag(top.hasVoted) || boolFlag(top.has_voted) ||
      boolFlag(top.userVoted) || boolFlag(top.user_voted) ||
      top.voted === true || top.voted === 1 ||
      votedIdSet.size > 0 ||
      items.some((it) => it.voted)
    );
    const opt = optimisticVotes.get(Number(voteId));
    let pendingSync = false;
    if (hasVoted) {
      if (opt && Date.now() - opt.at < 300000) optimisticVotes.delete(Number(voteId));
    } else if (opt && Date.now() - opt.at < 120000) {
      hasVoted = true;
      pendingSync = true;
      const optSet = new Set(opt.ids);
      items.forEach((it) => {
        if (optSet.has(it.id)) it.voted = true;
      });
    }
    const hasCounts = items.some((it) => it.count >= 0);
    const totalFromItems = hasCounts ? items.reduce((s, it) => s + Math.max(0, it.count), 0) : -1;
    const rawTotal = src.totalVotes ?? src.total_votes ?? src.total ?? top.totalVotes ?? top.total;
    const totalVotes =
      rawTotal !== null && rawTotal !== undefined && rawTotal !== "" && Number.isFinite(Number(rawTotal))
        ? Number(rawTotal)
        : totalFromItems;
    const voterCount = Number(src.voterCount ?? src.voter_count ?? src.voters_count ?? src.participants ?? 0) || 0;
    const rawPublic = src.isPublic ?? src.is_public ?? src.public;
    return {
      id: Number(src.id ?? src.voteId ?? src.vote_id ?? voteId),
      title: String(src.title ?? src.topic ?? src.question ?? src.name ?? `投票 #${voteId}`).trim(),
      items,
      multiple,
      maxChoices: maxChoicesRaw > 0 ? maxChoicesRaw : multiple ? items.length || 1 : 1,
      isPublic: rawPublic === undefined ? null : Boolean(rawPublic),
      locked,
      hasVoted,
      pendingSync: Boolean(pendingSync && !hasCounts),
      showResults: Boolean(hasCounts || locked),
      totalVotes,
      voterCount,
      deadline: String(src.expired_at || src.expiredAt || src.end_time || src.endTime || src.deadline || "").trim(),
      _rawKeys: Object.keys(src).slice(0, 14).join(","),
      _itemKeys: rawItems[0] && typeof rawItems[0] === "object" ? Object.keys(rawItems[0]).slice(0, 10).join(",") : ""
    };
  }

  async function signedVoteFetch(method, path, bodyObj = null, bustCache = false, opts = {}) {
    const reqPath = bustCache ? `${path}${path.includes("?") ? "&" : "?"}_=${Date.now()}` : path;
    const bodyStr = bodyObj !== null ? JSON.stringify(bodyObj) : "";
    const runOnce = async (targetPath, signWithFullUrl, withCSRF) => {
      const fullUrl = `${ns.BASE_URL}${targetPath}`;
      const headers = {
        Accept: "application/json, text/plain, */*",
        "X-Requested-With": "XMLHttpRequest"
      };
      if (bodyObj !== null) headers["Content-Type"] = "application/json";
      if (withCSRF) headers["csrf-token"] = generateCSRFToken(16);
      const sign = await computeDynamicSign(method, signWithFullUrl ? fullUrl : targetPath, bodyStr);
      if (sign) headers["x-dynamic-sign"] = sign;
      const resp = await fetch(fullUrl, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        headers,
        body: bodyObj !== null ? bodyStr : undefined
      });
      const text = await resp.text();
      let json = {};
      try {
        json = JSON.parse(text);
      } catch (_) {
        const err = new Error(isChallengeHTML(resp.status, text) ? "触发 Cloudflare 验证，请在原站完成投票" : `投票接口返回非 JSON (HTTP ${resp.status})`);
        err.status = resp.status;
        err.isChallenge = isChallengeHTML(resp.status, text);
        throw err;
      }
      return { resp, json };
    };

    const signFull = opts.signRelative ? false : true;
    const withCSRF = Boolean(opts.withCSRF);
    let { resp, json } = await runOnce(reqPath, signFull, withCSRF);
    if (!resp.ok && bustCache && (resp.status === 400 || resp.status === 404)) {
      ({ resp, json } = await runOnce(path, signFull, withCSRF));
    }
    const errMsg = String((json && (json.message || json.msg || json.error)) || "");
    if (!resp.ok && (resp.status === 400 || resp.status === 403) && /sign/i.test(errMsg)) {
      ({ resp, json } = await runOnce(reqPath, !signFull, withCSRF));
    }
    if (!resp.ok) {
      const err = new Error(errMsg || `投票请求失败 (HTTP ${resp.status})`);
      err.status = resp.status;
      throw err;
    }
    if (json && (json.success === false || json.ok === false)) {
      const err = new Error(errMsg || "投票操作失败");
      err.status = resp.status;
      err.isAppFail = true;
      throw err;
    }
    return json;
  }

  function warmPollsFromPost(post) {
    if (!post) return;
    const found = new Set();
    const scan = (str) => {
      if (!str || found.size >= 5) return;
      const re = /nsapp:\/\/vote\?id=(\d+)/gi;
      let m;
      while ((m = re.exec(str)) !== null) {
        found.add(Number(m[1]));
        if (found.size >= 5) return;
      }
    };
    scan(post.contentHTML || "");
    if (Array.isArray(post.comments)) {
      for (const c of post.comments) {
        scan(c.contentHTML || "");
        if (found.size >= 5) break;
      }
    }
    for (const vid of found) {
      ns.api.fetchVoteInfo(vid, false).catch(() => {});
    }
  }

  function formatDMContent(rawContent) {
    const raw = String(rawContent || "");
    // Extract primary post/floor target and linked user from raw Markdown or HTML
    const pm = raw.match(/(?:https?:\/\/www\.nodeseek\.com)?\/post-(\d+)(?:-(\d+))?(?:#(\d+))?/i);
    const postId = pm ? Number(pm[1]) : 0;
    const floor = pm && pm[3] ? Number(pm[3]) : 0;
    const page = pm && pm[2] ? Number(pm[2]) : floor > 0 ? Math.floor((floor - 1) / 10) + 1 : 1;

    const smMd = raw.match(/\[([^\]]+)\]\((?:https?:\/\/www\.nodeseek\.com)?\/space\/(\d+)\)/i);
    const smRaw = raw.match(/(?:https?:\/\/www\.nodeseek\.com)?\/space\/(\d+)/i);
    const linkedUserUID = smMd ? Number(smMd[2]) : smRaw ? Number(smRaw[1]) : 0;
    const linkedUserName = smMd ? smMd[1].trim() : linkedUserUID ? `UID ${linkedUserUID}` : "";

    // Convert Markdown links [label](url) safely into <a> tags before sanitizing
    const isSafeHref = (u) => /^(https?:\/\/|\/)/i.test(String(u || "").trim());
    let prepared = raw.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (full, label, url) => {
      const u = String(url || "").trim();
      if (!isSafeHref(u)) return label;
      const escLabel = ns.escapeHTML ? ns.escapeHTML(label) : label;
      const escUrl = ns.escapeHTML ? ns.escapeHTML(u) : u;
      return `<a href="${escUrl}">${escLabel}</a>`;
    });
    // Auto-link bare internal NodeSeek URLs not already inside an href attribute or tag
    prepared = prepared.replace(
      /(^|[\s(>])(https?:\/\/www\.nodeseek\.com\/(?:post-\d+(?:-\d+)?(?:#\d+)?|space\/\d+))/gi,
      (_, lead, url) => {
        const escUrl = ns.escapeHTML ? ns.escapeHTML(url) : url;
        return `${lead}<a href="${escUrl}">${escUrl}</a>`;
      }
    );

    const frag = ns.sanitizeHTMLToFragment(prepared);
    const box = document.createElement("div");
    box.appendChild(frag);
    const excerpt = (box.textContent || "").replace(/\s+/g, " ").trim().slice(0, 140);
    return {
      contentHTML: box.innerHTML,
      excerpt,
      postId,
      floor,
      page,
      linkedUserUID,
      linkedUserName
    };
  }
  ns.formatDMContent = formatDMContent;

  ns.api = {
    extractUserFromDoc,
    parseFeedDocument,
    parsePostDocument,
    normalizeVoteInfo,
    formatDMContent,

    getCachedVote(voteId) {
      const cached = voteCache.get(Number(voteId || 0));
      if (cached && Date.now() - cached.at < 60000) return cached.data;
      return null;
    },

    invalidateVote(voteId) {
      if (voteId === undefined || voteId === null) voteCache.clear();
      else voteCache.delete(Number(voteId));
    },

    async fetchVoteInfo(voteId, force = false) {
      const id = Number(voteId || 0);
      if (!id) throw new Error("无效的投票 ID");
      if (!force) {
        const cached = this.getCachedVote(id);
        if (cached) return cached;
        if (voteInflight.has(id)) return await voteInflight.get(id);
      }
      const task = (async () => {
        const raw = await signedVoteFetch("GET", `/api/vote/info/${id}`, null, force);
        const data = normalizeVoteInfo(id, raw);
        if (voteCache.size > 60) {
          const firstKey = voteCache.keys().next().value;
          voteCache.delete(firstKey);
        }
        voteCache.set(id, { at: Date.now(), data });
        return data;
      })();
      if (!force) {
        voteInflight.set(id, task);
        task.finally(() => voteInflight.delete(id));
      }
      return await task;
    },

    async submitVote(voteId, itemIds) {
      const id = Number(voteId || 0);
      const ids = (Array.isArray(itemIds) ? itemIds : [itemIds])
        .map(Number)
        .filter((n) => Number.isFinite(n) && n >= 0);
      if (!id || !ids.length) throw new Error("请先选择投票选项");

      const candidates = [
        { key: "voteId+ids", body: { voteId: id, ids }, withCSRF: true },
        ...(ids.length === 1 ? [{ key: "voteId+itemId", body: { voteId: id, itemId: ids[0] }, withCSRF: true }] : []),
        { key: "vote_id+item_ids", body: { vote_id: id, item_ids: ids }, withCSRF: true }
      ];
      if (preferredVoteMode) {
        candidates.sort((a, b) => (a.key === preferredVoteMode ? -1 : b.key === preferredVoteMode ? 1 : 0));
      }

      const isTerminalVoteErr = (err) => {
        if (!err) return false;
        if (err.isChallenge || err.status === 401 || err.status === 429) return true;
        const m = String(err.message || "");
        return /已经?投|投过|重复|登录|未登|锁定|结束|过期|截止|频繁|稍后|权限|等级|最多|超出|上限|不存在|禁止|forbidden|unauthorized|too many/i.test(m);
      };

      let raw = null;
      let lastErr = null;
      for (const c of candidates) {
        try {
          raw = await signedVoteFetch("POST", "/api/vote/voteforitem", c.body, false, {
            withCSRF: c.withCSRF,
            signRelative: false
          });
          preferredVoteMode = c.key;
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (isTerminalVoteErr(err)) break;
        }
      }
      if (lastErr) {
        const msg = lastErr.message || "投票失败";
        const suffix = lastErr.status && lastErr.status !== 200 ? ` (HTTP ${lastErr.status})` : "";
        const err = new Error(`${msg}${suffix}`);
        err.status = lastErr.status;
        throw err;
      }

      optimisticVotes.set(id, { ids, at: Date.now() });
      voteCache.delete(id);

      // Fast path: if POST already returned updated items with counts, render immediately (1 RTT)
      const direct = normalizeVoteInfo(id, raw);
      if (direct.items.length && direct.showResults) {
        voteCache.set(id, { at: Date.now(), data: direct });
        return direct;
      }

      // Otherwise re-fetch with cache-busting so we immediately get fresh counts
      try {
        return await this.fetchVoteInfo(id, true);
      } catch (_) {
        return direct.items.length ? direct : null;
      }
    },

    async fetchRSS() {
      if (rssCache.data && Date.now() - rssCache.at < 20000) return rssCache.data;
      const res = await ns.sendMessage({ type: "NSC_FETCH_RSS" });
      if (!res || !res.ok) throw new Error((res && res.error) || "RSS 拉取失败");
      const parsed = parseRSSXML(res.xml);
      rssCache.at = Date.now();
      rssCache.data = parsed;
      return parsed;
    },

    async fetchFeed(category = "all", page = 1, sourceMode = "auto") {
      const cat = ns.normalizeCategory(category);
      if (sourceMode === "rss") {
        const rss = await this.fetchRSS();
        const items = cat === "all" ? rss.items : rss.items.filter((i) => i.category === cat);
        return { items, hasMore: false, source: "rss", user: null };
      }
      const path =
        cat === "all"
          ? page <= 1
            ? "/"
            : `/page-${page}`
          : page <= 1
          ? `/categories/${cat}`
          : `/categories/${cat}/page-${page}`;
      try {
        const doc = await fetchHTML(path);
        return parseFeedDocument(doc, cat);
      } catch (err) {
        if (sourceMode === "auto") {
          const rss = await this.fetchRSS();
          const items = cat === "all" ? rss.items : rss.items.filter((i) => i.category === cat);
          return {
            items,
            hasMore: false,
            source: "rss",
            fallbackNotice: err.message || "网页端暂不可达，已切换至官方 RSS",
            user: null
          };
        }
        throw err;
      }
    },

    async search(query, page = 1) {
      const q = String(query || "").trim();
      if (!q) return { items: [], hasMore: false, source: "web" };
      try {
        const doc = await fetchHTML(`/search?q=${encodeURIComponent(q)}&page=${page}`);
        const res = parseFeedDocument(doc, "all");
        if (res.items.length > 0) return res;
      } catch (_) {}
      const rss = await this.fetchRSS();
      const lq = q.toLowerCase();
      return {
        items: rss.items.filter(
          (i) => i.title.toLowerCase().includes(lq) || i.author.toLowerCase().includes(lq)
        ),
        hasMore: false,
        source: "rss",
        fallbackNotice: "当前展示来自官方 RSS 的关键词匹配结果"
      };
    },

    _postCache: new Map(),
    _postInflight: new Map(),

    prefetchPost(postID, page = 1) {
      const key = `${Number(postID)}:${Number(page) || 1}`;
      const hit = this._postCache.get(key);
      if (hit && Date.now() - hit.at < 30000) return;
      if (this._postInflight.has(key)) return;
      this.fetchPost(postID, page, false).catch(() => {});
    },

    invalidatePost(postID) {
      const prefix = `${Number(postID)}:`;
      for (const k of this._postCache.keys()) {
        if (k.startsWith(prefix)) this._postCache.delete(k);
      }
    },

    async fetchPost(postID, page = 1, bypassCache = false) {
      const key = `${Number(postID)}:${Number(page) || 1}`;
      if (!bypassCache) {
        const hit = this._postCache.get(key);
        if (hit && Date.now() - hit.at < 30000) return hit.data;
        if (this._postInflight.has(key)) return await this._postInflight.get(key);
      }

      const task = (async () => {
        try {
          const doc = await fetchHTML(`/post-${postID}-${page}`);
          const parsed = parsePostDocument(doc, postID, page);
          if (this._postCache.size > 25) {
            const first = this._postCache.keys().next().value;
            this._postCache.delete(first);
          }
          this._postCache.set(key, { at: Date.now(), data: parsed });
          warmPollsFromPost(parsed);
          return parsed;
        } catch (err) {
          const rss = await this.fetchRSS();
          const found = rss.items.find((i) => i.id === Number(postID));
          if (found) {
            return {
              id: found.id,
              title: found.title,
              category: found.category,
              categoryName: found.categoryName,
              author: found.author,
              authorUID: 0,
              avatar: "",
              publishedAt: found.timeTitle || found.timeText,
              contentHTML: (() => {
                const frag = ns.sanitizeHTMLToFragment(rss.contents[found.id] || "");
                const box = document.createElement("div");
                box.appendChild(frag);
                return box.innerHTML;
              })(),
              opMarkdown: "",
              rank: 0,
              collected: false,
              views: 0,
              replies: 0,
              page: 1,
              totalPages: 1,
              comments: [],
              source: "rss",
              fallbackNotice: "当前正文来自官方 RSS，楼层暂不可用",
              url: found.url
            };
          }
          throw err;
        } finally {
          this._postInflight.delete(key);
        }
      })();
      this._postInflight.set(key, task);
      return await task;
    },

    async createComment(postID, content) {
      const res = await postJSON(
        "/api/content/new-comment",
        { postId: Number(postID), content: String(content || "").trim(), mode: "new-comment" },
        true
      );
      if (res.success === false) throw new Error(res.message || "回复发送失败");
      this.invalidatePost(postID);
      return res;
    },

    async createDiscussion({ title, content, category, rank = 0 }) {
      const cat = ns.normalizeCategory(category);
      const res = await postJSON(
        "/api/content/new-discussion",
        {
          title: String(title || "").trim(),
          content: String(content || "").trim(),
          category: cat === "all" ? "daily" : cat,
          rank: Number(rank) || 0,
          mode: "new-discussion"
        },
        true
      );
      if (res.success === false) throw new Error(res.message || "发帖失败");
      return res;
    },

    async editDiscussion({ postId, title, content, rank = 0 }) {
      const res = await postJSON(
        "/api/content/edit-discussion",
        {
          postId: Number(postId),
          title: String(title || "").trim(),
          content: String(content || "").trim(),
          rank: Number(rank) || 0,
          mode: "edit-discussion"
        },
        true
      );
      if (res.success === false) throw new Error(res.message || "编辑失败");
      this.invalidatePost(postId);
      return res;
    },

    async checkIn(random = true) {
      return await postJSON(`/api/attendance?random=${random ? "true" : "false"}`, {}, false);
    },

    async voteComment(kind, commentId, add = true, postId = 0) {
      // kind: "like" (加鸡腿) | "upvote" (免费赞) | "dislike" (踩)
      const map = {
        like: "/api/statistics/like",
        upvote: "/api/statistics/upvote",
        dislike: "/api/statistics/dislike"
      };
      const path = map[kind];
      if (!path) throw new Error("未知投票类型");
      const cid = Number(commentId || 0);
      const pid = Number(postId || 0);
      if (!cid && !pid) throw new Error("缺少楼层或帖子 ID");
      const body = cid > 0
        ? { commentId: cid, action: add ? "add" : "remove" }
        : { postId: pid, action: add ? "add" : "remove" };
      const res = await postJSON(path, body, false);
      if (res && res.success === false) throw new Error(res.message || "操作失败");
      return res;
    },

    async toggleCollection(postID, add) {
      const res = await postJSON(
        "/api/statistics/collection",
        { postId: Number(postID), action: add ? "add" : "remove" },
        false
      );
      if (res.success === false) throw new Error(res.message || "收藏操作失败");
      return res;
    },

    async fetchCollections(page = 1) {
      const raw = await getJSON(`/api/statistics/list-collection?page=${page}`);
      if (raw.success === false) throw new Error(raw.message || "获取收藏失败（请先登录）");
      const list = raw.collections || raw.data || [];
      const items = list
        .map((m) => ({
          id: Number(m.post_id || m.postId || m.id || 0),
          title: String(m.title || `主题 #${m.post_id || m.postId || m.id}`).trim(),
          category: ns.normalizeCategory(m.category || "all"),
          categoryName: ns.categoryName(m.category || "all"),
          author: String(m.member_name || m.author || "坛友").trim(),
          authorUID: 0,
          avatar: "",
          views: 0,
          replies: 0,
          timeText: String(m.created_at || m.updated_at || "").slice(0, 10),
          timeTitle: String(m.created_at || ""),
          isPinned: false,
          isFeatured: false,
          url: `${ns.BASE_URL}/post-${m.post_id || m.postId || m.id}-1`,
          source: "web"
        }))
        .filter((i) => i.id > 0);
      const hasMore = raw.nPage ? page < Number(raw.nPage) : items.length >= 20;
      return { items, hasMore, source: "web" };
    },

    async fetchUnreadCount() {
      try {
        const raw = await getJSON("/api/notification/unread-count");
        const u = raw.unreadCount;
        if (u && typeof u === "object") {
          const reply = Number(u.reply || 0);
          const at = Number(u.atMe || u.at || 0);
          const message = Number(u.message || 0);
          const all = Number(u.all || 0);
          return { reply, at, message, total: Math.max(all, reply + at + message) };
        }
        return { reply: 0, at: 0, message: 0, total: Number(u || 0) };
      } catch (_) {
        return { reply: 0, at: 0, message: 0, total: 0 };
      }
    },

    async fetchNotifications(kind = "reply", meUID = 0) {
      const map = {
        reply: "/api/notification/reply-to-me/list",
        at: "/api/notification/at-me/list",
        message: "/api/notification/message/list"
      };
      const raw = await getJSON(map[kind] || map.reply);
      if (raw.success === false) throw new Error(raw.message || "获取通知失败（请先登录）");
      const list = kind === "message" ? raw.msgArray || raw.data || [] : raw.data || raw.list || [];

      if (kind === "message") {
        const seenPeer = new Set();
        const out = [];
        for (let idx = 0; idx < list.length; idx++) {
          const m = list[idx];
          const senderID = Number(m.sender_id || 0);
          const receiverID = Number(m.receiver_id || 0);
          const isFromMe = meUID > 0 && senderID === Number(meUID);
          const peerUID = isFromMe && receiverID > 0 ? receiverID : senderID;
          const peerName = isFromMe ? (m.receiver_name || m.sender_name || "私信会话") : (m.sender_name || m.receiver_name || "私信会话");
          if (peerUID > 0) {
            if (seenPeer.has(peerUID)) continue;
            seenPeer.add(peerUID);
          }
          const rawId = Number(m.max_id || m.id || 0);
          const dmInfo = formatDMContent(m.content || "");
          const isSystem = peerUID === 5230 || /系统通知/.test(peerName);
          out.push({
            id: rawId || idx + 1,
            rawId,
            kind: "message",
            actor: peerName,
            actorUID: peerUID,
            peerUID,
            isFromMe,
            isSystem,
            postId: dmInfo.postId,
            floor: dmInfo.floor,
            page: dmInfo.page,
            linkedUserUID: dmInfo.linkedUserUID,
            linkedUserName: dmInfo.linkedUserName,
            title: isSystem ? "系统通知" : "站内私信",
            excerpt: dmInfo.excerpt,
            contentHTML: dmInfo.contentHTML,
            read: isFromMe || Boolean(m.viewed || m.read),
            createdAt: String(m.created_at || "").slice(0, 16).replace("T", " ")
          });
        }
        return out;
      }

      return list.map((m, idx) => {
        const rawId = Number(m.id || 0);
        const postId = Number(m.post_id || 0);
        const floor = Number(m.floor_id || m.floor || 0);
        const page = floor > 0 ? Math.floor((floor - 1) / 10) + 1 : 1;
        const actorUID = Number(m.commenter_id || m.from_member_id || m.sender_id || 0);
        const parsedExcerpt = new DOMParser().parseFromString(
          `<div>${String(m.content || m.message || "")}</div>`,
          "text/html"
        );
        const excerpt = ((parsedExcerpt.body.firstChild && parsedExcerpt.body.firstChild.textContent) || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 140);
        return {
          id: rawId || idx + 1,
          rawId,
          kind,
          actor: m.commenter_name || m.from_member_name || m.sender_name || m.sender || "坛友",
          actorUID,
          peerUID: 0,
          postId,
          floor,
          page,
          title: m.title || m.post_title || `帖子 #${postId}`,
          excerpt,
          read: Boolean(m.viewed || m.read),
          createdAt: String(m.created_at || "").slice(0, 16).replace("T", " ")
        };
      });
    },

    async markNotificationsRead(kind = "reply", ids = [], all = false) {
      let path = "/api/notification/reply-to-me/markViewed";
      let bodyKey = "replys";
      if (kind === "at") {
        path = "/api/notification/at-me/markViewed";
        bodyKey = "atMe";
      } else if (kind === "message") {
        path = "/api/notification/message/markViewed";
        bodyKey = "";
      }
      const cleanIds = Array.isArray(ids) ? ids.map(Number).filter((n) => n > 0) : [];
      if (all || !cleanIds.length || !bodyKey) {
        return await postJSON(`${path}?all=true`, {}, false);
      }
      return await postJSON(path, { [bodyKey]: cleanIds }, false);
    },

    _userCache: new Map(),

    async fetchUserInfo(uid) {
      const id = Number(uid);
      if (!id) return null;
      const hit = this._userCache.get(id);
      if (hit && Date.now() - hit.at < 300000) return hit.data;
      try {
        const raw = await getJSON(`/api/account/getInfo/${id}?readme=1`);
        const d = (raw && (raw.detail || raw.data || raw.user || raw)) || {};
        const joinedAt = String(d.created_at || d.createdAt || "").trim();
        const info = {
          uid: Number(d.member_id || id),
          username: String(d.member_name || d.username || d.name || `UID ${id}`).trim(),
          avatar: `${ns.BASE_URL}/avatar/${Number(d.member_id || id)}.png`,
          rank: Number(d.rank || 0),
          coin: Number(d.coin || 0),
          nPost: Number(d.nPost || d.postCount || d.posts || 0),
          nComment: Number(d.nComment || d.commentCount || d.comments || 0),
          bio: String(d.bio || d.signature || "").trim(),
          readme: String(d.readme || "").trim(),
          joinedAt,
          joinedDate: joinedAt ? joinedAt.slice(0, 10) : "",
          regDays: ns.calcRegDays(joinedAt)
        };
        this._userCache.set(id, { at: Date.now(), data: info });
        return info;
      } catch (_) {
        return null;
      }
    },

    async fetchUserDiscussions(uid, page = 1) {
      const id = Number(uid);
      if (!id) return { items: [], hasMore: false, page: 1 };
      const resp = await fetch(`${ns.BASE_URL}/api/content/list-discussions?uid=${id}&page=${page}`, {
        method: "GET",
        credentials: "same-origin",
        headers: {
          Accept: "application/json, text/plain, */*",
          Referer: `${ns.BASE_URL}/space/${id}#discussions`
        }
      });
      const raw = await resp.json().catch(() => ({}));
      if (raw && raw.success === false) {
        throw new Error(raw.message || "获取用户主题失败");
      }
      const list = raw.discussions || raw.data || raw.list || [];
      const items = list
        .map((m) => {
          const postId = Number(m.post_id || m.postId || m.id || 0);
          if (!postId) return null;
          const cat = ns.normalizeCategory(m.category || "all");
          return {
            id: postId,
            title: String(m.title || `主题 #${postId}`).trim(),
            category: cat,
            categoryName: ns.categoryName(cat),
            rank: Number(m.rank || 0),
            createdAt: m.created_at ? String(m.created_at).slice(0, 16).replace("T", " ") : "",
            timeText: m.created_at ? String(m.created_at).slice(0, 10) : ""
          };
        })
        .filter(Boolean);
      const hasMore = raw.nPage ? page < Number(raw.nPage) : items.length >= 15;
      return { items, hasMore, page, totalPages: Number(raw.nPage || 0) };
    },

    async fetchUserComments(uid, page = 1) {
      const id = Number(uid);
      if (!id) return { items: [], hasMore: false, page: 1 };
      const resp = await fetch(`${ns.BASE_URL}/api/content/list-comments?uid=${id}&page=${page}`, {
        method: "GET",
        credentials: "same-origin",
        headers: {
          Accept: "application/json, text/plain, */*",
          Referer: `${ns.BASE_URL}/space/${id}#comments`
        }
      });
      const raw = await resp.json().catch(() => ({}));
      if (raw && raw.success === false) {
        throw new Error(raw.message || "获取用户评论失败");
      }
      const list = raw.comments || raw.data || raw.list || [];
      const items = list
        .map((m) => {
          const postId = Number(m.post_id || m.postId || 0);
          if (!postId) return null;
          const floor = Number(m.floor_id || m.floor || m.floorIndex || 0);
          const commentPage = floor > 10 ? Math.floor((floor - 1) / 10) + 1 : 1;
          const excerptRaw = String(m.text || m.content || m.markdown || "").replace(/\s+/g, " ").trim();
          return {
            postId,
            title: String(m.title || `主题 #${postId}`).trim(),
            rank: Number(m.rank || 0),
            floor,
            page: commentPage,
            excerpt: excerptRaw.slice(0, 160),
            createdAt: m.created_at ? String(m.created_at).slice(0, 16).replace("T", " ") : ""
          };
        })
        .filter(Boolean);
      const hasMore = raw.nPage ? page < Number(raw.nPage) : items.length >= 15;
      return { items, hasMore, page, totalPages: Number(raw.nPage || 0) };
    }
  };
})();


/* --- content/styles.js --- */
/* =====================================================================
   NodeSeek Desk — Minimal Three-Column Visual System
   Warm charcoal / obsidian / warm paper / cool mist palettes,
   frameless conversation stream, compact pill composer.
   ===================================================================== */
(() => {
  const ns = (__nsc_scope = __nsc_scope || {});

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
  font-family: var(--mono);
  font-size: 9.5px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--bg-active);
  color: var(--fg-secondary);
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
`;
})();


/* --- content/app.js --- */
/* NodeSeek Desk — Three-Column Interactive App Controller */
(() => {
  const ns = (__nsc_scope = __nsc_scope || {});
  const I = ns.icons;
  const esc = ns.escapeHTML;

  const VISITED_KEY = "nsx_visited_posts";
  const HISTORY_KEY = "nsx_browsing_history";
  const QUICK_REPLY_KEY = "nodeseek_quick_reply";

  function readJSONLocal(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJSONLocal(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  function getVisitedSet() {
    const arr = readJSONLocal(VISITED_KEY, []);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  }

  function markVisited(postId) {
    if (!postId) return;
    const key = `post:${postId}`;
    const arr = readJSONLocal(VISITED_KEY, []);
    const list = Array.isArray(arr) ? arr.filter((x) => x !== key && x !== String(postId)) : [];
    list.push(key);
    writeJSONLocal(VISITED_KEY, list.slice(-4000));
  }

  function addHistory(post) {
    if (!post || !post.id) return;
    const arr = readJSONLocal(HISTORY_KEY, []);
    const list = Array.isArray(arr) ? arr.filter((x) => Number(x.postId) !== Number(post.id)) : [];
    list.push({
      postId: post.id,
      title: post.title || `主题 #${post.id}`,
      time: new Date().toISOString(),
      uid: post.authorUID || 0,
      author: post.author || ""
    });
    writeJSONLocal(HISTORY_KEY, list.slice(-200));
  }

  function getHistoryList() {
    const arr = readJSONLocal(HISTORY_KEY, []);
    if (!Array.isArray(arr)) return [];
    return arr
      .slice()
      .sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0))
      .map((it) => ({
        id: Number(it.postId),
        title: String(it.title || `主题 #${it.postId}`),
        category: "all",
        categoryName: "历史",
        author: String(it.author || "坛友"),
        authorUID: Number(it.uid || 0),
        avatar: it.uid ? `${ns.BASE_URL}/avatar/${it.uid}.png` : "",
        views: 0,
        replies: 0,
        timeText: it.time ? String(it.time).slice(5, 16).replace("T", " ") : "",
        timeTitle: String(it.time || ""),
        reqRank: 0,
        isPinned: false,
        source: "local"
      }))
      .filter((i) => i.id > 0);
  }

  function getQuickReplies() {
    const obj = readJSONLocal(QUICK_REPLY_KEY, {});
    const out = [];
    if (obj && typeof obj === "object") {
      for (const [group, items] of Object.entries(obj)) {
        const arr = Array.isArray(items) ? items : [];
        arr.forEach((it, idx) => {
          const text = typeof it === "string" ? it : String((it && (it.content || it.text)) || "");
          const title = typeof it === "object" && it && it.title ? String(it.title) : text.slice(0, 24);
          if (text.trim()) out.push({ group, idx, title: title.trim(), text: text.trim() });
        });
      }
    }
    if (!out.length) {
      return [
        { group: "默认", idx: -1, title: "帮顶 / 好帖", text: "帮顶，感谢分享！", builtin: true },
        { group: "默认", idx: -2, title: "已阅 / 收藏", text: "收藏了，晚点细看。", builtin: true },
        { group: "默认", idx: -3, title: "BD / 祝早出", text: "BD，祝早出！", builtin: true }
      ];
    }
    return out;
  }

  function addQuickReply(text) {
    const val = String(text || "").trim();
    if (!val) return;
    const obj = readJSONLocal(QUICK_REPLY_KEY, {});
    const next = obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
    if (!Array.isArray(next["默认"])) next["默认"] = [];
    next["默认"].push({ title: val.replace(/\s+/g, " ").slice(0, 24), content: val });
    writeJSONLocal(QUICK_REPLY_KEY, next);
  }

  function removeQuickReply(group, idx) {
    const obj = readJSONLocal(QUICK_REPLY_KEY, {});
    if (!obj || !Array.isArray(obj[group])) return;
    obj[group].splice(Number(idx), 1);
    writeJSONLocal(QUICK_REPLY_KEY, obj);
  }

  function lvBadgeClass(rank) {
    if (rank >= 6) return "nsc-lv-badge lv-max";
    if (rank >= 4) return "nsc-lv-badge lv-high";
    return "nsc-lv-badge";
  }

  function renderLvBadge(rank, uid = 0) {
    const r = Number(rank);
    if (rank === null || rank === undefined || !Number.isFinite(r)) {
      return uid ? `<span class="nsc-lv-badge" data-uid-lv="${uid}" style="display:none"></span>` : "";
    }
    return `<span class="${lvBadgeClass(r)}" ${uid ? `data-uid-lv="${uid}"` : ""}>Lv${r}</span>`;
  }

  function initialLetter(name) {
    const s = String(name || "?").trim();
    return s ? s[0].toUpperCase() : "?";
  }

  function parseKeywords(raw) {
    return String(raw || "")
      .split(/[,，\n]/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }

  function parseRoute(pathname, search) {
    const path = pathname || "/";
    const params = new URLSearchParams(search || "");
    let m;
    if ((m = path.match(/^\/space\/(\d+)/))) {
      return { view: "feed", category: "all", page: 1, profileUid: Number(m[1]), postId: 0, postPage: 1 };
    }
    if ((m = path.match(/^\/post-(\d+)(?:-(\d+))?/))) {
      return { view: "feed", category: "all", page: 1, postId: Number(m[1]), postPage: Number(m[2] || 1) };
    }
    if ((m = path.match(/^\/categories\/([a-zA-Z0-9_-]+)(?:\/page-(\d+))?/))) {
      return { view: "feed", category: ns.normalizeCategory(m[1]), page: Number(m[2] || 1), postId: 0, postPage: 1 };
    }
    if ((m = path.match(/^\/page-(\d+)/))) {
      return { view: "feed", category: "all", page: Number(m[1]), postId: 0, postPage: 1 };
    }
    if (path.startsWith("/search")) {
      return { view: "search", category: "all", page: Number(params.get("page") || 1), query: params.get("q") || "", postId: 0, postPage: 1 };
    }
    if (path.startsWith("/notification")) {
      return { view: "notifications", notifTab: "reply", category: "all", page: 1, postId: 0, postPage: 1 };
    }
    return { view: "feed", category: "all", page: 1, postId: 0, postPage: 1 };
  }

  function fmtCount(n) {
    const v = Number(n || 0);
    if (v >= 10000) return `${(v / 10000).toFixed(1).replace(/\.0$/, "")}w`;
    if (v >= 1000) return `${(v / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    return String(v);
  }

  function buildFeedPath(category, page) {
    if (category === "all") return page <= 1 ? "/" : `/page-${page}`;
    return page <= 1 ? `/categories/${category}` : `/categories/${category}/page-${page}`;
  }

  class CodexApp {
    constructor(shadowRoot, prefs, onSwitchOriginal, hostEl) {
      this.shadow = shadowRoot;
      this.hostEl = hostEl;
      this.prefs = prefs;
      this.onSwitchOriginal = onSwitchOriginal;
      this._revealedIds = new Set();
      this._revealedFloors = new Set();

      this.state = {
        view: "feed", // "feed" | "search" | "collections" | "notifications" | "history"
        category: "all",
        page: 1,
        query: "",
        notifTab: "reply",
        items: [],
        hasMore: false,
        listLoading: false,
        listLoadingMore: false,
        listSource: "web",
        listNotice: "",

        rightMode: "empty", // "empty" | "post" | "profile"
        postId: 0,
        postPage: 1,
        postMaxLoadedPage: 1,
        post: null,
        postLoading: false,
        postLoadingMore: false,
        postError: "",

        profile: null, // { uid, username, info, tab: "discussions"|"comments"|"collections", page, items, hasMore, loading, error }
        mobileDetail: false,

        user: { signedIn: false, uid: 0, username: "", avatar: "", rank: null, coin: 0, nPost: 0, nComment: 0, regDays: 0, joinedDate: "" },
        unread: { reply: 0, at: 0, message: 0, total: 0 },

        replyText: "",
        replyPreview: false,
        replyQuote: null,
        replySending: false,
        composerExpanded: false,
        navCollapse: { workspace: false, personal: false },

        colQuery: "",
        colMode: "title", // "title" | "body"
        colSearching: false,
        colProgress: "",
        colAllLoaded: false,
        colSnippets: {},

        popover: null,
        modal: null // null | { type: "search" | "new" | "edit" | "settings" | "center" | "lightbox" | "note", ... }
      };

      this.rootEl = document.createElement("div");
      this.rootEl.className = "nsc-app";
      this.rootEl.dataset.density = prefs.fontSize || "normal";
      if (prefs.sidebarCollapsed) this.rootEl.classList.add("sidebar-collapsed");
      this.syncListLayout();

      this.popoverHost = document.createElement("div");
      this.popoverHost.className = "nsc-popover-host";

      this.modalHost = document.createElement("div");

      this.toastHost = document.createElement("div");
      this.toastHost.className = "nsc-toast-host";

      this.syncTheme(prefs.theme);

      this.shadow.appendChild(this.rootEl);
      this.shadow.appendChild(this.popoverHost);
      this.shadow.appendChild(this.modalHost);
      this.shadow.appendChild(this.toastHost);

      this._onKeyDown = this.handleKeyDown.bind(this);
      this._onPopState = this.handlePopState.bind(this);
      this._onRootClick = this.handleClick.bind(this);
      this._onRootInput = this.handleInput.bind(this);
      this._onRootPaste = this.handlePaste.bind(this);
      this._onRootPointerDown = this.handlePointerDown.bind(this);
      this._onRootDblClick = this.handleDblClick.bind(this);
      this._onRootPointerOver = this.handlePointerOver.bind(this);
      this._onRootPointerOut = this.handlePointerOut.bind(this);
      this._onRootFocusIn = this.handleFocusIn.bind(this);
      this._onRootFocusOut = this.handleFocusOut.bind(this);
      this._onRootDragOver = this.handleDragOver.bind(this);
      this._onRootDragLeave = this.handleDragLeave.bind(this);
      this._onRootDrop = this.handleDrop.bind(this);
      this._onModalClick = this.handleModalClick.bind(this);
      this._onModalInput = this.handleModalInput.bind(this);
      this._onModalPaste = this.handleModalPaste.bind(this);
      this._onModalDrop = this.handleModalDrop.bind(this);
      this._onModalDragOver = this.handleModalDragOver.bind(this);
      this._onPopoverClick = this.handlePopoverClick.bind(this);
      this._onDocClick = this.handleOutsideClick.bind(this);

      window.addEventListener("keydown", this._onKeyDown);
      window.addEventListener("popstate", this._onPopState);
      this.rootEl.addEventListener("click", this._onRootClick);
      this.rootEl.addEventListener("input", this._onRootInput);
      this.rootEl.addEventListener("paste", this._onRootPaste);
      this.rootEl.addEventListener("pointerdown", this._onRootPointerDown);
      this.rootEl.addEventListener("dblclick", this._onRootDblClick);
      this.rootEl.addEventListener("pointerover", this._onRootPointerOver);
      this.rootEl.addEventListener("pointerout", this._onRootPointerOut);
      this.rootEl.addEventListener("focusin", this._onRootFocusIn);
      this.rootEl.addEventListener("focusout", this._onRootFocusOut);
      this.rootEl.addEventListener("dragover", this._onRootDragOver);
      this.rootEl.addEventListener("dragleave", this._onRootDragLeave);
      this.rootEl.addEventListener("drop", this._onRootDrop);
      this.modalHost.addEventListener("click", this._onModalClick);
      this.modalHost.addEventListener("input", this._onModalInput);
      this.modalHost.addEventListener("paste", this._onModalPaste);
      this.modalHost.addEventListener("drop", this._onModalDrop);
      this.modalHost.addEventListener("dragover", this._onModalDragOver);
      this.popoverHost.addEventListener("click", this._onPopoverClick);
      this.shadow.addEventListener("click", this._onDocClick);

      this._mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
      this._onMqChange = () => {
        if (this.prefs.theme === "system") this.syncTheme("system");
      };
      if (this._mq && this._mq.addEventListener) this._mq.addEventListener("change", this._onMqChange);

      this.init();
    }

    syncTheme(themePref) {
      const resolved = ns.resolveTheme(themePref);
      if (this.hostEl) this.hostEl.dataset.theme = resolved;
      const isLight = resolved === "light";
      [this.rootEl, this.popoverHost, this.modalHost, this.toastHost].forEach((el) => {
        if (el) el.classList.toggle("nsc-theme-light", isLight);
      });
      this.syncPalette(this.prefs.palette, resolved);
    }

    syncPalette(palettePref, resolvedTheme) {
      const resolved = resolvedTheme || ns.resolveTheme(this.prefs.theme);
      const pal = palettePref || this.prefs.palette || "charcoal";
      if (this.hostEl) this.hostEl.dataset.palette = pal;
      const isObsidian = resolved === "dark" && pal === "obsidian";
      const isMist = resolved === "light" && pal === "mist";
      [this.rootEl, this.popoverHost, this.modalHost, this.toastHost].forEach((el) => {
        if (!el) return;
        el.classList.toggle("nsc-palette-obsidian", isObsidian);
        el.classList.toggle("nsc-palette-mist", isMist);
      });
    }

    syncListLayout() {
      const w = Math.max(240, Math.min(500, Number(this.prefs.listWidth) || 320));
      this.rootEl.style.setProperty("--list-w", `${w}px`);
      this.rootEl.classList.toggle("list-collapsed", Boolean(this.prefs.listCollapsed));
    }

    destroy() {
      window.removeEventListener("keydown", this._onKeyDown);
      window.removeEventListener("popstate", this._onPopState);
      this.shadow.removeEventListener("click", this._onDocClick);
      if (this._mq && this._mq.removeEventListener) this._mq.removeEventListener("change", this._onMqChange);
      if (this._prefetchTimer) clearTimeout(this._prefetchTimer);
      if (this._composerCollapseTimer) clearTimeout(this._composerCollapseTimer);
      this.rootEl.remove();
      this.popoverHost.remove();
      this.modalHost.remove();
      this.toastHost.remove();
      if (this._unreadTimer) clearInterval(this._unreadTimer);
    }

    applyPrefs(nextPrefs) {
      this.prefs = nextPrefs;
      this.syncTheme(nextPrefs.theme);
      this.rootEl.dataset.density = nextPrefs.fontSize || "normal";
      this.rootEl.classList.toggle("sidebar-collapsed", Boolean(nextPrefs.sidebarCollapsed));
      this.syncListLayout();
      this.render();
    }

    isBlacklisted(uid, name) {
      const list = Array.isArray(this.prefs.blacklist) ? this.prefs.blacklist : [];
      const u = Number(uid || 0);
      const n = String(name || "").trim().toLowerCase();
      return list.some((b) => (u > 0 && Number(b.uid) === u) || (n && String(b.name || "").trim().toLowerCase() === n));
    }

    getFriend(uid, name) {
      const list = Array.isArray(this.prefs.friends) ? this.prefs.friends : [];
      const u = Number(uid || 0);
      const n = String(name || "").trim().toLowerCase();
      return list.find((f) => (u > 0 && Number(f.uid) === u) || (n && String(f.name || "").trim().toLowerCase() === n)) || null;
    }

    matchMuteKeyword(item) {
      const mutes = parseKeywords(this.prefs.muteKeywords);
      if (!mutes.length) return "";
      const hay = `${item.title || ""} ${item.author || ""}`.toLowerCase();
      return mutes.find((kw) => hay.includes(kw)) || "";
    }

    isHighlighted(item) {
      const kws = parseKeywords(this.prefs.highlightKeywords);
      if (!kws.length) return false;
      const title = String(item.title || "").toLowerCase();
      return kws.some((kw) => title.includes(kw));
    }

    async init() {
      try {
        const u = ns.api.extractUserFromDoc(document);
        if (u && u.signedIn) {
          this.state.user = Object.assign({}, this.state.user, u);
          if (u.unViewedCount) {
            const c = u.unViewedCount;
            const r = Number(c.reply || 0), a = Number(c.atMe || 0), m = Number(c.message || 0);
            this.state.unread = { reply: r, at: a, message: m, total: Math.max(Number(c.all || 0), r + a + m) };
          }
        }
      } catch (_) {}

      const route = parseRoute(location.pathname, location.search);
      this.state.view = route.view;
      this.state.category = route.category;
      this.state.page = route.page;
      this.state.query = route.query || "";
      this.state.notifTab = route.notifTab || "reply";

      if (route.profileUid) {
        this.state.rightMode = "profile";
        this.state.mobileDetail = true;
      } else if (route.postId) {
        this.state.rightMode = "post";
        this.state.postId = route.postId;
        this.state.postPage = route.postPage || 1;
        this.state.mobileDetail = true;
      }

      this.render();

      const tasks = [this.loadList(false)];
      if (route.profileUid) tasks.push(this.openProfile(route.profileUid, `UID ${route.profileUid}`, "discussions", false));
      else if (route.postId) tasks.push(this.loadPost(route.postId, route.postPage || 1, false));
      tasks.push(this.refreshUnread());
      tasks.push(this.refreshSelfProfile());
      await Promise.allSettled(tasks);

      // Silent daily auto check-in (default fixed +5 🍗)
      this.maybeAutoCheckin();

      this._unreadTimer = setInterval(() => {
        this.refreshUnread();
        this.maybeAutoCheckin();
      }, 90000);
    }

    async refreshSelfProfile() {
      if (!this.state.user.signedIn || !this.state.user.uid) return;
      const info = await ns.api.fetchUserInfo(this.state.user.uid);
      if (info) {
        this.state.user = Object.assign({}, this.state.user, info, { signedIn: true });
        this.renderSidebar();
      }
    }

    async maybeAutoCheckin() {
      if (!this.state.user.signedIn || !this.prefs.autoCheckin) return;
      const today = ns.beijingToday();
      if (this.prefs.lastCheckinDate === today) return;
      const random = this.prefs.autoCheckinMode === "random";
      await this.handleCheckIn(random, false);
    }

    async setCheckinMode(mode) {
      const nextMode = mode === "random" ? "random" : "fixed";
      if ((this.prefs.autoCheckinMode || "fixed") === nextMode) return;
      this.prefs = await ns.savePrefs({ autoCheckinMode: nextMode });
      ns.sendMessage({ type: "NSC_SYNC_ALARM" }).catch(() => {});
      this.renderSidebar();
      if (this.state.popover && this.state.popover.type === "self") this.renderPopover();
      if (this.state.modal && this.state.modal.type === "center" && this.state.modal.tab === "checkin") this.renderModal();
      this.toast(`签到模式已设为：${nextMode === "random" ? "随机鸡腿" : "固定 +5 鸡腿"}`, "success");
    }

    async handleCheckIn(random = false, manual = true) {
      if (!this.state.user.signedIn) {
        if (manual) this.toast("请先切回原站登录 NodeSeek 账号", "error");
        return;
      }
      const today = ns.beijingToday();
      try {
        const res = await ns.api.checkIn(random);
        const msg = String(res.message || (res.success ? "签到成功" : "今日已完成签到"));
        const gain = Number(res.gain || 0);
        const current = Number(res.current || 0);
        const already = /已经|已签|repeat|already/i.test(msg);
        const logs = Array.isArray(this.prefs.checkinLogs) ? this.prefs.checkinLogs.slice() : [];
        logs.unshift({
          date: today,
          time: ns.beijingNowText(),
          gain,
          current,
          mode: random ? "random" : "fixed",
          ok: Boolean(res.success),
          msg
        });
        const patch = { checkinLogs: logs.slice(0, 15) };
        if (res.success || already) patch.lastCheckinDate = today;
        this.prefs = await ns.savePrefs(patch);

        if (res.success) {
          if (current) this.state.user.coin = current;
          else if (gain) this.state.user.coin = Number(this.state.user.coin || 0) + gain;
          this.toast(`${manual ? "签到成功" : "今日已自动签到"}${gain ? ` +${gain} 鸡腿` : ""}`, "success");
        } else if (manual) {
          this.toast(msg, "info");
        }
        if (res.success || already) {
          this.renderSidebar();
          if (this.state.popover && this.state.popover.type === "self") this.renderPopover();
          if (this.state.modal && this.state.modal.type === "center" && this.state.modal.tab === "checkin") this.renderModal();
        }
      } catch (err) {
        if (manual) this.toast(err.message || "签到失败", "error");
      }
    }

    handlePopState() {
      this.closePopover();
      const route = parseRoute(location.pathname, location.search);
      this.state.view = route.view;
      this.state.category = route.category;
      this.state.page = route.page;
      this.state.query = route.query || "";
      this.loadList(false);
      if (route.profileUid) {
        this.openProfile(route.profileUid, `UID ${route.profileUid}`, "discussions", false);
      } else if (route.postId) {
        this.state.rightMode = "post";
        this.loadPost(route.postId, route.postPage || 1, false);
      } else {
        this.state.rightMode = "empty";
        this.state.post = null;
        this.state.mobileDetail = false;
        this.render();
      }
    }

    pushURL(path) {
      try {
        if (location.pathname + location.search !== path) {
          history.pushState({ nsc: true }, "", path);
        }
      } catch (_) {}
    }

    toast(message, kind = "info", sticky = false) {
      const el = document.createElement("div");
      el.className = `nsc-toast ${kind}`;
      el.textContent = message;
      this.toastHost.appendChild(el);
      if (!sticky) {
        setTimeout(() => {
          el.style.opacity = "0";
          el.style.transition = "opacity 0.2s ease";
          setTimeout(() => el.remove(), 220);
        }, 2800);
      }
      return el;
    }

    async refreshUnread() {
      if (!this.state.user.signedIn) return;
      const counts = await ns.api.fetchUnreadCount();
      this.state.unread = counts;
      this.renderSidebar();
    }

    async loadList(append = false) {
      if (append) {
        if (this.state.listLoadingMore || !this.state.hasMore || this.state.listLoading) return;
        this.state.listLoadingMore = true;
        this.renderLoadMore();
      } else {
        this.state.listLoading = true;
        this.state.listNotice = "";
        this.renderList(false);
      }

      const targetPage = append ? this.state.page + 1 : this.state.page;
      let appendedItems = [];
      let appendFailed = false;

      try {
        let res;
        if (this.state.view === "history") {
          this.state.items = getHistoryList();
          this.state.hasMore = false;
          this.state.listSource = "local";
          this.state.listLoading = false;
          this.state.listLoadingMore = false;
          this.renderList(false);
          return;
        } else if (this.state.view === "search") {
          res = await ns.api.search(this.state.query, targetPage);
        } else if (this.state.view === "collections") {
          res = await ns.api.fetchCollections(targetPage);
        } else if (this.state.view === "notifications") {
          const notifItems = await ns.api.fetchNotifications(this.state.notifTab, this.state.user.uid);
          this.state.items = notifItems;
          this.state.hasMore = false;
          this.state.listSource = "web";
          this.state.listLoading = false;
          this.state.listLoadingMore = false;
          this.renderList(false);
          this.refreshUnread();
          return;
        } else {
          res = await ns.api.fetchFeed(this.state.category, targetPage, this.prefs.sourceMode);
        }

        if (res.user && res.user.signedIn && !this.state.user.signedIn) {
          this.state.user = Object.assign({}, this.state.user, res.user);
          this.renderSidebar();
          this.refreshSelfProfile();
          this.maybeAutoCheckin();
        }

        const fresh = res.items || [];
        if (append) {
          const exist = new Set(this.state.items.map((i) => i.id));
          const merged = fresh.filter((i) => !exist.has(i.id));
          appendedItems = merged;
          this.state.items = this.state.items.concat(merged);
          this.state.page = targetPage;
          this.state.hasMore = Boolean(res.hasMore && merged.length > 0);
        } else {
          this.state.items = fresh;
          this.state.hasMore = Boolean(res.hasMore);
        }
        this.state.listSource = res.source || "web";
        this.state.listNotice = res.fallbackNotice || "";
      } catch (err) {
        if (!append) {
          this.state.items = [];
          this.state.hasMore = false;
          this.state.listNotice = err.message || "加载失败";
        } else {
          appendFailed = true;
          this.toast(err.message || "加载下一页失败", "error");
        }
      } finally {
        this.state.listLoading = false;
        this.state.listLoadingMore = false;
        if (append && this.state.view !== "notifications" && this.state.view !== "history") {
          if (!appendFailed && appendedItems.length > 0) this.appendListItems(appendedItems);
          this.renderLoadMore();
          this.updateListPager();
        } else {
          this.renderList(append);
        }
      }
    }

    async openProfile(uid, username = "", tab = "discussions", pushHistory = true) {
      const id = Number(uid);
      if (!id) return;
      this.closePopover();
      this.state.rightMode = "profile";
      this.state.mobileDetail = true;
      this.state.profile = {
        uid: id,
        username: username || `UID ${id}`,
        info: null,
        tab,
        page: 1,
        items: [],
        hasMore: false,
        loading: true,
        error: ""
      };
      if (pushHistory) this.pushURL(`/space/${id}`);
      this.rootEl.classList.toggle("mobile-detail", this.state.mobileDetail);
      this.renderDetail(false);

      const [infoRes] = await Promise.allSettled([
        ns.api.fetchUserInfo(id),
        this.loadProfileTab(tab, 1)
      ]);
      if (infoRes.status === "fulfilled" && infoRes.value && this.state.profile && this.state.profile.uid === id) {
        this.state.profile.info = infoRes.value;
        this.state.profile.username = infoRes.value.username || this.state.profile.username;
        this.renderDetail(true);
      }
    }

    async loadProfileTab(tab = "discussions", page = 1) {
      if (!this.state.profile) return;
      const uid = this.state.profile.uid;
      this.state.profile.tab = tab;
      this.state.profile.page = page;
      this.state.profile.error = "";
      if (tab === "readme") {
        this.state.profile.loading = false;
        this.state.profile.hasMore = false;
        this.renderDetail(false);
        return;
      }
      this.state.profile.loading = true;
      this.renderDetail(false);
      try {
        let res;
        if (tab === "comments") {
          res = await ns.api.fetchUserComments(uid, page);
        } else if (tab === "collections") {
          res = await ns.api.fetchCollections(page);
        } else {
          res = await ns.api.fetchUserDiscussions(uid, page);
        }
        if (this.state.profile && this.state.profile.uid === uid && this.state.profile.tab === tab) {
          this.state.profile.items = res.items || [];
          this.state.profile.hasMore = Boolean(res.hasMore);
        }
      } catch (err) {
        if (this.state.profile && this.state.profile.uid === uid) {
          this.state.profile.items = [];
          this.state.profile.error = err.message || "加载失败";
        }
      } finally {
        if (this.state.profile && this.state.profile.uid === uid) {
          this.state.profile.loading = false;
          this.renderDetail(false);
        }
      }
    }

    async loadPost(postId, page = 1, appendComments = false) {
      this.state.rightMode = "post";
      if (appendComments) {
        if (!this.state.post || this.state.postLoadingMore || this.state.postMaxLoadedPage >= this.state.post.totalPages) return;
        this.state.postLoadingMore = true;
        this.renderPostLoadMore();
        const nextPage = this.state.postMaxLoadedPage + 1;
        try {
          const next = await ns.api.fetchPost(postId, nextPage);
          const existFloors = new Set(this.state.post.comments.map((c) => c.floor));
          const added = (next.comments || []).filter((c) => !existFloors.has(c.floor));
          this.state.post.comments = this.state.post.comments.concat(added);
          this.state.post.totalPages = Math.max(this.state.post.totalPages, next.totalPages || nextPage);
          this.state.postMaxLoadedPage = nextPage;
          this.state.postPage = nextPage;
          this.renderDetail(true);
        } catch (err) {
          this.toast(err.message || "加载更多评论失败", "error");
        } finally {
          this.state.postLoadingMore = false;
          this.renderPostLoadMore();
        }
        return;
      }

      if (Number(postId) !== Number(this.state.postId)) {
        this.state.postFilter = "";
        this.state.postFilterOpen = false;
      }
      this.state.postId = Number(postId);
      this.state.postPage = Number(page) || 1;
      this.state.postMaxLoadedPage = this.state.postPage;
      this.state.postLoading = true;
      this.state.postError = "";
      this.state.mobileDetail = true;
      markVisited(postId);
      this.renderList(true);
      this.renderDetail(false);

      try {
        const draft = await ns.getDraft(`reply:${postId}`);
        this.state.replyText = draft || "";
        const post = await ns.api.fetchPost(postId, page);
        if (post.user && post.user.signedIn && !this.state.user.signedIn) {
          this.state.user = Object.assign({}, this.state.user, post.user);
          this.renderSidebar();
          this.refreshSelfProfile();
        }
        this.state.post = post;
        this.state.postMaxLoadedPage = post.page || page;
        addHistory(post);
      } catch (err) {
        this.state.post = null;
        this.state.postError = err.message || "加载帖子失败";
      } finally {
        this.state.postLoading = false;
        this.renderDetail(false);
        this.hydrateLevelsForCurrentPost();
        if (this.state.targetFloor > 0) {
          const fl = this.state.targetFloor;
          this.state.targetFloor = 0;
          setTimeout(() => {
            const floorEl = this.rootEl.querySelector(`#nsc-floor-${fl}`);
            if (floorEl) {
              floorEl.scrollIntoView({ behavior: "smooth", block: "center" });
              floorEl.classList.remove("floor-pulse");
              void floorEl.offsetWidth;
              floorEl.classList.add("floor-pulse");
            }
          }, 80);
        }
      }
    }

    async markNotifRead(kind, rawId = 0, markAll = false) {
      let decremented = 0;
      if (this.state.view === "notifications" && this.state.notifTab === kind) {
        for (const it of this.state.items) {
          if (!it.read && (markAll || (rawId > 0 && Number(it.rawId) === Number(rawId)))) {
            it.read = true;
            decremented += 1;
          }
        }
      }
      if (markAll) {
        this.state.unread[kind] = 0;
      } else if (decremented > 0) {
        this.state.unread[kind] = Math.max(0, Number(this.state.unread[kind] || 0) - decremented);
      }
      this.state.unread.total =
        Number(this.state.unread.reply || 0) +
        Number(this.state.unread.at || 0) +
        Number(this.state.unread.message || 0);
      this.renderSidebar();
      if (this.state.view === "notifications") this.renderList(true);

      try {
        const res = await ns.api.markNotificationsRead(kind, rawId > 0 ? [rawId] : [], markAll || kind === "message");
        if (res && res.success === false) {
          await ns.api.markNotificationsRead(kind, [], true);
        }
      } catch (_) {
        try {
          await ns.api.markNotificationsRead(kind, [], true);
        } catch (__) {}
      }
      await this.refreshUnread();
    }

    async hydrateLevelsForCurrentPost() {
      if (!this.state.post) return;
      const uids = new Set();
      if (this.state.post.authorUID) uids.add(this.state.post.authorUID);
      for (const c of this.state.post.comments || []) {
        if (c.authorUID) uids.add(c.authorUID);
      }
      const list = Array.from(uids).slice(0, 14);
      await Promise.allSettled(
        list.map(async (uid) => {
          const info = await ns.api.fetchUserInfo(uid);
          if (!info) return;
          this.shadow.querySelectorAll(`[data-uid-lv="${uid}"]`).forEach((el) => {
            el.textContent = `Lv${info.rank}`;
            el.className = lvBadgeClass(info.rank);
            el.style.display = "inline-flex";
          });
        })
      );
    }

    async openPost(postId, page = 1, floor = 0) {
      this.closePopover();
      this.state.replyQuote = null;
      this.state.replyPreview = false;
      const fl = Number(floor) || 0;
      if (fl > 0) this.state.targetFloor = fl;
      this.pushURL(`/post-${postId}-${page}${fl > 0 ? `#${fl}` : ""}`);
      await this.loadPost(postId, page, false);
    }

    async switchCategory(slug) {
      this.closePopover();
      this.state.view = "feed";
      this.state.category = ns.normalizeCategory(slug);
      this.state.page = 1;
      this.state.mobileDetail = false;
      this.pushURL(buildFeedPath(this.state.category, 1));
      this.renderSidebar();
      await this.loadList(false);
    }

    async toggleBlacklist(uid, name) {
      const id = Number(uid || 0);
      const nm = String(name || "").trim();
      if (!id && !nm) return;
      const list = Array.isArray(this.prefs.blacklist) ? this.prefs.blacklist.slice() : [];
      const idx = list.findIndex((b) => (id > 0 && Number(b.uid) === id) || (nm && String(b.name || "").toLowerCase() === nm.toLowerCase()));
      if (idx >= 0) {
        list.splice(idx, 1);
        this.prefs = await ns.savePrefs({ blacklist: list });
        this.toast(`已取消拉黑：${nm || `UID ${id}`}`, "info");
      } else {
        list.unshift({ uid: id, name: nm || `UID ${id}`, time: ns.beijingNowText() });
        this.prefs = await ns.savePrefs({ blacklist: list });
        this.toast(`已拉黑用户：${nm || `UID ${id}`}`, "success");
      }
      this.renderList(true);
      if (this.state.rightMode === "post" || this.state.rightMode === "profile") this.renderDetail(true);
      if (this.state.popover) this.renderPopover();
      if (this.state.modal && this.state.modal.type === "center") this.renderModal();
    }

    async saveFriendNote(uid, name, note) {
      const id = Number(uid || 0);
      const nm = String(name || "").trim();
      const list = Array.isArray(this.prefs.friends) ? this.prefs.friends.slice() : [];
      const idx = list.findIndex((f) => (id > 0 && Number(f.uid) === id) || (nm && String(f.name || "").toLowerCase() === nm.toLowerCase()));
      const entry = { uid: id, name: nm || `UID ${id}`, note: String(note || "").trim() || "关注", time: ns.beijingNowText() };
      if (idx >= 0) list[idx] = entry;
      else list.unshift(entry);
      this.prefs = await ns.savePrefs({ friends: list });
      this.toast(`已标记关注：${entry.name}`, "success");
      this.renderList(true);
      if (this.state.rightMode !== "empty") this.renderDetail(true);
      if (this.state.popover) this.renderPopover();
      if (this.state.modal && this.state.modal.type === "center") this.renderModal();
    }

    async removeFriend(uid, name) {
      const id = Number(uid || 0);
      const nm = String(name || "").trim().toLowerCase();
      const list = (Array.isArray(this.prefs.friends) ? this.prefs.friends : []).filter(
        (f) => !((id > 0 && Number(f.uid) === id) || (nm && String(f.name || "").toLowerCase() === nm))
      );
      this.prefs = await ns.savePrefs({ friends: list });
      this.toast("已取消关注标记", "info");
      this.renderList(true);
      if (this.state.rightMode !== "empty") this.renderDetail(true);
      if (this.state.popover) this.renderPopover();
      if (this.state.modal && this.state.modal.type === "center") this.renderModal();
    }

    openFilterCenter(tab = "keywords") {
      this.closePopover();
      this.state.modal = { type: "center", tab };
      this.renderModal();
    }

    openSettingsModal() {
      this.closePopover();
      this.state.modal = { type: "settings" };
      this.renderModal();
    }

    exportBackup() {
      const payload = {
        format: "nodeseek-desk-backup",
        version: ns.APP_VERSION || "2.4.0",
        exportedAt: new Date().toISOString(),
        prefs: this.prefs,
        localStorage: {
          nsx_visited_posts: readJSONLocal(VISITED_KEY, []),
          nsx_browsing_history: readJSONLocal(HISTORY_KEY, []),
          nodeseek_quick_reply: readJSONLocal(QUICK_REPLY_KEY, {}),
          nsc_custom_stickers_v1: readJSONLocal("nsc_custom_stickers_v1", [])
        }
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `nodeseek-desk-backup-${ns.beijingToday()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.toast("配置已导出为 JSON 备份", "success");
    }

    importBackup() {
      const fi = document.createElement("input");
      fi.type = "file";
      fi.accept = "application/json,.json";
      fi.onchange = () => {
        const file = fi.files && fi.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const parsed = JSON.parse(String(reader.result || ""));
            if (!parsed || typeof parsed !== "object" || !parsed.prefs) {
              throw new Error("备份文件格式不正确");
            }
            const next = await ns.savePrefs(parsed.prefs);
            const ls = parsed.localStorage || {};
            if (ls.nsx_visited_posts) writeJSONLocal(VISITED_KEY, ls.nsx_visited_posts);
            if (ls.nsx_browsing_history) writeJSONLocal(HISTORY_KEY, ls.nsx_browsing_history);
            if (ls.nodeseek_quick_reply) writeJSONLocal(QUICK_REPLY_KEY, ls.nodeseek_quick_reply);
            if (ls.nsc_custom_stickers_v1) writeJSONLocal("nsc_custom_stickers_v1", ls.nsc_custom_stickers_v1);
            this.applyPrefs(next);
            this.toast("配置已成功还原", "success");
          } catch (err) {
            this.toast(err.message || "还原失败", "error");
          }
        };
        reader.readAsText(file, "utf-8");
      };
      fi.click();
    }

    async loadAllCollections() {
      if (this.state.colSearching) return;
      this.state.colSearching = true;
      this.state.colProgress = "正在拉取全部收藏页...";
      this.renderList(true);
      const all = [];
      const seen = new Set();
      let page = 1;
      try {
        while (page <= 30) {
          this.state.colProgress = `正在拉取收藏第 ${page} 页（已获 ${all.length} 条）...`;
          this.updateColProgressText();
          const res = await ns.api.fetchCollections(page);
          for (const it of res.items || []) {
            if (!seen.has(it.id)) {
              seen.add(it.id);
              all.push(it);
            }
          }
          if (!res.hasMore || !(res.items || []).length) break;
          page += 1;
        }
        this.state.items = all;
        this.state.hasMore = false;
        this.state.colAllLoaded = true;
        this.state.colProgress = `已拉取全部 ${all.length} 条收藏`;
        this.toast(`已拉取全部 ${all.length} 条收藏`, "success");
      } catch (err) {
        this.toast(err.message || "拉取全部收藏失败", "error");
      } finally {
        this.state.colSearching = false;
        this.renderList(false);
      }
    }

    updateColProgressText() {
      const el = this.rootEl.querySelector("#nsc-col-progress");
      if (el) el.textContent = this.state.colProgress || "";
    }

    async runCollectionBodySearch() {
      const q = String(this.state.colQuery || "").trim();
      if (!q) {
        this.state.colSnippets = {};
        this.renderList(false);
        return;
      }
      if (!this.state.colAllLoaded && this.state.hasMore) {
        await this.loadAllCollections();
      }
      const lq = q.toLowerCase();
      const cacheKey = "nsc_col_body_cache_v1";
      const cache = readJSONLocal(cacheKey, {}) || {};
      const items = this.state.items.slice();
      const snippets = {};
      this.state.colSearching = true;
      let done = 0;
      const total = items.length;
      const token = (this._colSearchToken = (this._colSearchToken || 0) + 1);

      const updateProgress = () => {
        this.state.colProgress = `正文检索 ${done} / ${total}...`;
        this.updateColProgressText();
      };
      updateProgress();

      const worker = async (queue) => {
        while (queue.length && this._colSearchToken === token) {
          const it = queue.shift();
          let bodyText = typeof cache[it.id] === "string" ? cache[it.id] : null;
          if (bodyText === null && !it.title.toLowerCase().includes(lq)) {
            try {
              const post = await ns.api.fetchPost(it.id, 1);
              const parsed = new DOMParser().parseFromString(`<div>${post.contentHTML || ""}</div>`, "text/html");
              const opText = ((parsed.body.firstChild && parsed.body.firstChild.textContent) || "").replace(/\s+/g, " ").trim();
              const commentText = (post.comments || [])
                .slice(0, 10)
                .map((c) => {
                  const cd = new DOMParser().parseFromString(`<div>${c.contentHTML || ""}</div>`, "text/html");
                  return ((cd.body.firstChild && cd.body.firstChild.textContent) || "").replace(/\s+/g, " ").trim();
                })
                .join(" ");
              bodyText = `${opText} ${commentText}`.slice(0, 6000);
              cache[it.id] = bodyText;
            } catch (_) {
              bodyText = "";
            }
          }
          if (bodyText) {
            const idx = bodyText.toLowerCase().indexOf(lq);
            if (idx >= 0) {
              const start = Math.max(0, idx - 26);
              const end = Math.min(bodyText.length, idx + q.length + 54);
              snippets[it.id] = (start > 0 ? "..." : "") + bodyText.slice(start, end) + (end < bodyText.length ? "..." : "");
            }
          }
          done += 1;
          updateProgress();
        }
      };

      const queue = items.slice();
      await Promise.all([worker(queue), worker(queue), worker(queue)]);
      if (this._colSearchToken !== token) return;

      // Keep cache compact (max 150 posts)
      const keys = Object.keys(cache);
      if (keys.length > 150) {
        for (const k of keys.slice(0, keys.length - 150)) delete cache[k];
      }
      writeJSONLocal(cacheKey, cache);

      this.state.colSnippets = snippets;
      this.state.colSearching = false;
      const matchedCount = items.filter((it) => it.title.toLowerCase().includes(lq) || snippets[it.id]).length;
      this.state.colProgress = `正文检索完成：匹配 ${matchedCount} / ${total} 条`;
      this.renderList(false);
    }

    highlightText(text, query) {
      const safe = esc(text);
      const q = String(query || "").trim();
      if (!q) return safe;
      const escapedQ = esc(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return safe.replace(new RegExp(`(${escapedQ})`, "gi"), '<mark class="nsc-match-mark">$1</mark>');
    }

    async handleToggleTheme() {
      const order = ["dark", "light", "system"];
      const nextTheme = order[(order.indexOf(this.prefs.theme) + 1) % order.length];
      let nextPalette = this.prefs.palette || "charcoal";
      if (nextTheme === "dark" && (nextPalette === "paper" || nextPalette === "mist")) nextPalette = "charcoal";
      else if (nextTheme === "light" && (nextPalette === "charcoal" || nextPalette === "obsidian")) nextPalette = "paper";
      this.prefs = await ns.savePrefs({ theme: nextTheme, palette: nextPalette });
      this.syncTheme(nextTheme);
      this.renderSidebar();
      const label = nextTheme === "system" ? "跟随系统" : nextTheme === "light" ? "浅色" : "深色";
      this.toast(`主题已切换：${label}`, "info");
    }

    async handleToggleSidebar() {
      const next = !this.prefs.sidebarCollapsed;
      this.prefs = await ns.savePrefs({ sidebarCollapsed: next });
      this.rootEl.classList.toggle("sidebar-collapsed", next);
      this.renderDetail(true);
    }

    async handleToggleListCol() {
      const next = !this.prefs.listCollapsed;
      this.prefs = await ns.savePrefs({ listCollapsed: next });
      this.syncListLayout();
      this.renderDetail(true);
    }

    handlePointerDown(e) {
      const handle = e.target.closest(".nsc-resize-handle");
      if (!handle) return;
      e.preventDefault();
      const startX = e.clientX;
      const startW = Math.max(240, Math.min(500, Number(this.prefs.listWidth) || 320));
      let curW = startW;
      this.rootEl.classList.add("is-resizing");
      const onMove = (ev) => {
        curW = Math.max(240, Math.min(500, Math.round(startW + (ev.clientX - startX))));
        this.rootEl.style.setProperty("--list-w", `${curW}px`);
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        this.rootEl.classList.remove("is-resizing");
        if (curW !== startW) {
          ns.savePrefs({ listWidth: curW }).then((p) => {
            this.prefs = p;
          });
        }
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    }

    handleDblClick(e) {
      if (e.target.closest(".nsc-resize-handle")) {
        ns.savePrefs({ listWidth: 320 }).then((p) => {
          this.prefs = p;
          this.syncListLayout();
          this.toast("列表宽度已重置为 320px", "info");
        });
      }
    }

    handlePointerOver(e) {
      if (!ns.api || !ns.api.prefetchPost) return;
      const item = e.target.closest(".nsc-thread-item[data-id]");
      if (!item || item.dataset.notifKind === "message") return;
      const id = Number(item.dataset.id || 0);
      if (!id || id === this._lastPrefetchId) return;
      if (this._prefetchTimer) clearTimeout(this._prefetchTimer);
      this._prefetchTimer = setTimeout(() => {
        this._lastPrefetchId = id;
        ns.api.prefetchPost(id, Number(item.dataset.page || 1));
      }, 50);
    }

    handlePointerOut(e) {
      const item = e.target.closest(".nsc-thread-item[data-id]");
      if (!item) return;
      const rel = e.relatedTarget;
      if (rel && item.contains(rel)) return;
      if (this._prefetchTimer) {
        clearTimeout(this._prefetchTimer);
        this._prefetchTimer = null;
      }
      this._lastPrefetchId = 0;
    }

    isComposerShouldStayOpen() {
      return Boolean(
        this.state.replyText.trim() ||
          this.state.replyQuote ||
          this.state.replyPreview ||
          this.state.replySending ||
          (this.state.popover && (this.state.popover.type === "sticker-picker" || this.state.popover.type === "quick-reply"))
      );
    }

    handleFocusIn(e) {
      if (e.target && e.target.closest("#nsc-composer-box")) {
        if (this._composerCollapseTimer) {
          clearTimeout(this._composerCollapseTimer);
          this._composerCollapseTimer = null;
        }
        if (!this.state.composerExpanded) {
          this.state.composerExpanded = true;
          this.renderComposerState();
          const ta = this.rootEl.querySelector("#nsc-reply-input");
          if (ta) {
            ta.focus();
            const len = ta.value.length;
            ta.setSelectionRange(len, len);
          }
        }
      }
    }

    handleFocusOut(e) {
      if (!e.target || !e.target.closest("#nsc-composer-box")) return;
      if (this._composerCollapseTimer) clearTimeout(this._composerCollapseTimer);
      this._composerCollapseTimer = setTimeout(() => {
        const active = this.shadow.activeElement;
        if (active && active.closest && active.closest("#nsc-composer-box")) return;
        if (this.isComposerShouldStayOpen()) return;
        if (this.state.composerExpanded) {
          this.state.composerExpanded = false;
          this.renderComposerState();
        }
      }, 180);
    }

    handleDragOver(e) {
      const box = e.target.closest("#nsc-composer-box");
      if (!box) return;
      const types = (e.dataTransfer && e.dataTransfer.types) || [];
      if (Array.from(types).includes("Files")) {
        e.preventDefault();
        box.classList.add("is-dragover");
        if (!this.state.composerExpanded) {
          this.state.composerExpanded = true;
          this.renderComposerState();
        }
      }
    }

    handleDragLeave(e) {
      const box = e.target.closest("#nsc-composer-box");
      if (!box) return;
      if (e.relatedTarget && box.contains(e.relatedTarget)) return;
      box.classList.remove("is-dragover");
    }

    async handleDrop(e) {
      const box = e.target.closest("#nsc-composer-box");
      if (!box) return;
      box.classList.remove("is-dragover");
      const imgFile = this.extractImageFile(e.dataTransfer);
      if (!imgFile) return;
      e.preventDefault();
      try {
        const md = await this.uploadImageFile(imgFile);
        if (md) {
          this.state.composerExpanded = true;
          let ta = this.rootEl.querySelector("#nsc-reply-input");
          if (!ta) {
            this.renderComposerState();
            ta = this.rootEl.querySelector("#nsc-reply-input");
          }
          if (ta) this.insertAtTextarea(ta, `\n${md}\n`);
          else {
            this.state.replyText = `${this.state.replyText}\n${md}\n`;
            ns.saveDraft(`reply:${this.state.postId}`, this.state.replyText);
          }
        }
      } catch (err) {
        this.toast(err.message || "图片上传失败", "error");
      }
    }

    async handleToggleCollect() {
      if (!this.state.post) return;
      if (!this.state.user.signedIn) {
        this.toast("请先登录 NodeSeek 账号", "error");
        return;
      }
      const nextAdd = !this.state.post.collected;
      try {
        await ns.api.toggleCollection(this.state.post.id, nextAdd);
        this.state.post.collected = nextAdd;
        const curCnt = Number(this.state.post.collectionCount || 0);
        this.state.post.collectionCount = Math.max(0, curCnt + (nextAdd ? 1 : -1));
        this.toast(nextAdd ? "已加入官方收藏" : "已取消收藏", "success");
        this.renderDetail(true);
      } catch (err) {
        this.toast(err.message || "收藏操作失败", "error");
      }
    }

    async handleSendReply() {
      if (!this.state.post || this.state.replySending) return;
      if (!this.state.user.signedIn) {
        this.toast("请先切回原站登录账号后再回复", "error");
        return;
      }
      let content = this.state.replyText.trim();
      if (!content) {
        this.toast("请输入回复内容", "info");
        return;
      }
      if (this.state.replyQuote) {
        content = `> @${this.state.replyQuote.author} (#${this.state.replyQuote.floor})\n\n${content}`;
      }
      this.state.replySending = true;
      this.renderComposerState();
      try {
        await ns.api.createComment(this.state.post.id, content);
        this.state.replyText = "";
        this.state.replyQuote = null;
        this.state.replyPreview = false;
        this.state.composerExpanded = false;
        await ns.saveDraft(`reply:${this.state.post.id}`, "");
        this.toast("回复已发布", "success");
        await this.loadPost(this.state.post.id, this.state.post.totalPages || this.state.postPage, false);
        const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      } catch (err) {
        this.toast(err.message || "回复发送失败", "error");
      } finally {
        this.state.replySending = false;
        this.renderComposerState();
      }
    }

    async uploadImageFile(file) {
      if (!file) return null;
      const apiKey = String(this.prefs.nodeImageKey || "").trim();
      const loadingToast = this.toast(apiKey ? "正在上传图片到 NodeImage..." : "正在自动连接 NodeImage 上传图片...", "info", true);
      let res;
      try {
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = String(reader.result || "");
            const idx = dataUrl.indexOf(",");
            resolve(idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl);
          };
          reader.onerror = () => reject(new Error("读取图片失败"));
          reader.readAsDataURL(file);
        });
        const ext = ((file.type && file.type.split("/")[1]) || "png").replace(/[^a-z0-9]/gi, "").toLowerCase() || "png";
        const safeName = file.name && /\.[a-z0-9]+$/i.test(file.name) ? file.name : `paste-${Date.now()}.${ext === "jpeg" ? "jpg" : ext}`;
        res = await ns.sendMessage({
          type: "NSC_UPLOAD_IMAGE",
          payload: {
            apiKey,
            base64,
            mime: file.type || "image/png",
            filename: safeName
          }
        });
      } finally {
        if (loadingToast && loadingToast.remove) loadingToast.remove();
      }
      if (!res || !res.ok) {
        const msg = (res && res.error) || "图片上传失败";
        if (/401|403|登录|api\s*key|unauth/i.test(msg)) {
          throw new Error("未检测到 NodeImage 登录态，请先打开 nodeimage.com 登录或在「设置」中点自动获取/填写 API Key");
        }
        throw new Error(msg);
      }
      if (res.data && res.data.apiKey && res.data.apiKey !== apiKey) {
        this.prefs = await ns.savePrefs({ nodeImageKey: res.data.apiKey });
      }
      this.toast("图片已上传到 NodeImage", "success");
      return res.data.markdown;
    }

    async fetchAndSaveNodeImageKey(updateInput = false) {
      this.toast("正在从 NodeImage 登录态获取 API Key...", "info");
      const res = await ns.sendMessage({ type: "NSC_FETCH_NODEIMAGE_KEY" });
      if (!res || !res.ok || !res.apiKey) {
        throw new Error((res && res.error) || "获取失败，请确认已在浏览器登录 nodeimage.com");
      }
      this.prefs = await ns.savePrefs({ nodeImageKey: res.apiKey });
      if (updateInput) {
        const inp = this.modalHost.querySelector("#nsc-set-nodeimage");
        if (inp) inp.value = res.apiKey;
      }
      this.toast("已自动获取并保存 NodeImage API Key", "success");
      return res.apiKey;
    }

    extractImageFile(dt) {
      if (!dt) return null;
      const items = Array.from(dt.items || []);
      for (const it of items) {
        if (it && it.kind === "file" && it.type && it.type.startsWith("image/")) {
          const f = it.getAsFile();
          if (f) return f;
        }
      }
      const files = Array.from(dt.files || []);
      for (const f of files) {
        if (f && ((f.type && f.type.startsWith("image/")) || /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(f.name || ""))) {
          return f;
        }
      }
      return null;
    }

    pushMdHistory(ta) {
      if (!ta || !ta.id) return;
      if (!this._mdHist) this._mdHist = new Map();
      let st = this._mdHist.get(ta.id);
      if (!st) {
        st = { undo: [], redo: [] };
        this._mdHist.set(ta.id, st);
      }
      const snap = {
        value: ta.value,
        start: typeof ta.selectionStart === "number" ? ta.selectionStart : ta.value.length,
        end: typeof ta.selectionEnd === "number" ? ta.selectionEnd : ta.value.length
      };
      const top = st.undo[st.undo.length - 1];
      if (!top || top.value !== snap.value) {
        st.undo.push(snap);
        if (st.undo.length > 80) st.undo.shift();
        st.redo = [];
      }
    }

    setTextareaState(ta, value, start, end) {
      if (!ta) return;
      ta.value = value;
      ta.focus();
      const s = Math.max(0, Math.min(value.length, start));
      const e = Math.max(s, Math.min(value.length, end));
      ta.selectionStart = s;
      ta.selectionEnd = e;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }

    applyMdFormat(ta, fmt) {
      if (!ta) return;
      if (!this._mdHist) this._mdHist = new Map();
      const st = this._mdHist.get(ta.id) || { undo: [], redo: [] };
      this._mdHist.set(ta.id, st);

      if (fmt === "undo") {
        if (!st.undo.length) return;
        const cur = {
          value: ta.value,
          start: typeof ta.selectionStart === "number" ? ta.selectionStart : ta.value.length,
          end: typeof ta.selectionEnd === "number" ? ta.selectionEnd : ta.value.length
        };
        const prev = st.undo.pop();
        st.redo.push(cur);
        this.setTextareaState(ta, prev.value, prev.start, prev.end);
        return;
      }
      if (fmt === "redo") {
        if (!st.redo.length) return;
        const cur = {
          value: ta.value,
          start: typeof ta.selectionStart === "number" ? ta.selectionStart : ta.value.length,
          end: typeof ta.selectionEnd === "number" ? ta.selectionEnd : ta.value.length
        };
        const next = st.redo.pop();
        st.undo.push(cur);
        this.setTextareaState(ta, next.value, next.start, next.end);
        return;
      }

      this.pushMdHistory(ta);
      const val = ta.value;
      const start = typeof ta.selectionStart === "number" ? ta.selectionStart : val.length;
      const end = typeof ta.selectionEnd === "number" ? ta.selectionEnd : val.length;
      const sel = val.slice(start, end);
      const before = val.slice(0, start);
      const after = val.slice(end);

      const toggleWrap = (marker, placeholder) => {
        const len = marker.length;
        // Already wrapped outside selection
        if (before.endsWith(marker) && after.startsWith(marker)) {
          const nextVal = before.slice(0, -len) + sel + after.slice(len);
          this.setTextareaState(ta, nextVal, start - len, end - len);
          return;
        }
        // Already wrapped inside selection
        if (sel.length >= len * 2 && sel.startsWith(marker) && sel.endsWith(marker)) {
          const inner = sel.slice(len, -len);
          this.setTextareaState(ta, before + inner + after, start, start + inner.length);
          return;
        }
        const text = sel || placeholder;
        const nextVal = before + marker + text + marker + after;
        this.setTextareaState(ta, nextVal, start + len, start + len + text.length);
      };

      const prefixSelectedLines = (fn) => {
        const lineStart = before.lastIndexOf("\n") + 1;
        const nextNl = after.indexOf("\n");
        const lineEnd = nextNl === -1 ? val.length : end + nextNl;
        const block = val.slice(lineStart, lineEnd);
        const lines = block.split("\n");
        const nextBlock = fn(lines).join("\n");
        const nextVal = val.slice(0, lineStart) + nextBlock + val.slice(lineEnd);
        this.setTextareaState(ta, nextVal, lineStart, lineStart + nextBlock.length);
      };

      switch (fmt) {
        case "bold":
          toggleWrap("**", "粗体文字");
          break;
        case "italic":
          toggleWrap("*", "斜体文字");
          break;
        case "strike":
          toggleWrap("~~", "删除线文字");
          break;
        case "inline-code":
          toggleWrap("`", "code");
          break;
        case "code-block": {
          const text = sel || "// 代码内容";
          const padBefore = before && !before.endsWith("\n") ? "\n" : "";
          const padAfter = after && !after.startsWith("\n") ? "\n" : "";
          const ins = `${padBefore}\`\`\`\n${text}\n\`\`\`${padAfter}`;
          const codeStart = start + padBefore.length + 4;
          this.setTextareaState(ta, before + ins + after, codeStart, codeStart + text.length);
          break;
        }
        case "heading":
          prefixSelectedLines((lines) =>
            lines.map((l) => {
              if (/^###\s+/.test(l)) return l.replace(/^###\s+/, "# ");
              if (/^##\s+/.test(l)) return l.replace(/^##\s+/, "### ");
              if (/^#\s+/.test(l)) return l.replace(/^#\s+/, "");
              return `## ${l || "标题"}`;
            })
          );
          break;
        case "ul":
          prefixSelectedLines((lines) => {
            const allList = lines.every((l) => /^[-*]\s+/.test(l) || !l.trim());
            return lines.map((l) => (allList ? l.replace(/^[-*]\s+/, "") : `- ${l.replace(/^[-*]\s+/, "")}`));
          });
          break;
        case "ol":
          prefixSelectedLines((lines) => {
            const allOl = lines.every((l) => /^\d+\.\s+/.test(l) || !l.trim());
            return lines.map((l, i) => (allOl ? l.replace(/^\d+\.\s+/, "") : `${i + 1}. ${l.replace(/^\d+\.\s+/, "")}`));
          });
          break;
        case "quote":
          prefixSelectedLines((lines) => {
            const allQ = lines.every((l) => /^>\s?/.test(l) || !l.trim());
            return lines.map((l) => (allQ ? l.replace(/^>\s?/, "") : `> ${l}`));
          });
          break;
        case "callout": {
          const text = sel || "在这里输入提示内容";
          const padBefore = before && !before.endsWith("\n") ? "\n" : "";
          const ins = `${padBefore}> [!note] 提示\n> ${text}\n`;
          const innerStart = start + padBefore.length + "> [!note] 提示\n> ".length;
          this.setTextareaState(ta, before + ins + after, innerStart, innerStart + text.length);
          break;
        }
        case "link": {
          const isURL = /^https?:\/\/\S+$/i.test(sel.trim());
          if (isURL) {
            const ins = `[链接文字](${sel.trim()})`;
            this.setTextareaState(ta, before + ins + after, start + 1, start + 5);
          } else {
            const text = sel || "链接文字";
            const ins = `[${text}](https://)`;
            const urlStart = start + text.length + 3;
            this.setTextareaState(ta, before + ins + after, urlStart, urlStart + 8);
          }
          break;
        }
        case "table": {
          const padBefore = before && !before.endsWith("\n") ? "\n\n" : "";
          const tpl = `${padBefore}| 列1 | 列2 | 列3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |\n`;
          this.setTextareaState(ta, before + tpl + after, start + padBefore.length + 2, start + padBefore.length + 4);
          break;
        }
        case "hr": {
          const padBefore = before && !before.endsWith("\n") ? "\n\n" : before.endsWith("\n\n") ? "" : "\n";
          const tpl = `${padBefore}---\n\n`;
          this.setTextareaState(ta, before + tpl + after, start + tpl.length, start + tpl.length);
          break;
        }
        case "clear": {
          const cleaned = sel
            .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*]\s+|\d+\.\s+)/gm, "")
            .replace(/\*\*(.*?)\*\*/g, "$1")
            .replace(/~~(.*?)~~/g, "$1")
            .replace(/\*(.*?)\*/g, "$1")
            .replace(/`([^`\n]+)`/g, "$1");
          if (sel) {
            this.setTextareaState(ta, before + cleaned + after, start, start + cleaned.length);
          } else {
            this.toast("请先选中要清除格式的文字", "info");
          }
          break;
        }
      }
    }

    buildMdToolbarHTML(targetId, textVal = "") {
      const btn = (fmt, title, iconHTML) =>
        `<button type="button" class="nsc-md-btn" data-modal-action="md-fmt" data-target="${targetId}" data-fmt="${fmt}" title="${title}">${iconHTML}</button>`;
      const len = String(textVal || "").length;
      return `
        <div class="nsc-md-toolbar" role="toolbar" aria-label="Markdown 工具栏">
          ${btn("bold", "加粗 (Ctrl+B)", I.bold(13))}
          ${btn("italic", "斜体 (Ctrl+I)", I.italic(13))}
          ${btn("strike", "删除线 (Ctrl+Shift+X)", I.strike(13))}
          ${btn("heading", "标题（循环 H2/H3/H1）", I.heading(13))}
          <span class="nsc-md-sep"></span>
          ${btn("ul", "无序列表", I.listUl(13))}
          ${btn("ol", "有序列表", I.listOl(13))}
          ${btn("quote", "引用", I.quote(13))}
          ${btn("callout", "插入 Callout 提示框", '<span class="nsc-mono" style="font-size:11px;font-weight:600">!</span>')}
          <span class="nsc-md-sep"></span>
          ${btn("link", "超链接 (Ctrl+K)", I.link(13))}
          ${btn("inline-code", "行内代码", I.code(13))}
          ${btn("code-block", "代码块", '<span class="nsc-mono" style="font-size:10px;font-weight:600">{}</span>')}
          ${btn("table", "插入表格", I.table(13))}
          ${btn("hr", "分割线", I.hr(13))}
          <span class="nsc-md-sep"></span>
          ${btn("undo", "撤销 (Ctrl+Z)", I.undo(13))}
          ${btn("redo", "重做 (Ctrl+Y)", I.redo(13))}
          ${btn("clear", "清除选中文字格式", I.eraser(13))}
          <span class="nsc-word-count" id="${targetId}-count">${len} 字</span>
        </div>
      `;
    }

    insertAtTextarea(textarea, snippet) {
      if (!textarea) return;
      this.pushMdHistory(textarea);
      const start = typeof textarea.selectionStart === "number" ? textarea.selectionStart : textarea.value.length;
      const end = typeof textarea.selectionEnd === "number" ? textarea.selectionEnd : textarea.value.length;
      const next = textarea.value.slice(0, start) + snippet + textarea.value.slice(end);
      this.setTextareaState(textarea, next, start + snippet.length, start + snippet.length);
    }

    openPopover(popoverData) {
      if (
        this.state.popover &&
        this.state.popover.type === popoverData.type &&
        this.state.popover.uid === popoverData.uid
      ) {
        this.closePopover();
        return;
      }
      this.state.popover = popoverData;
      this.renderPopover();
      if (popoverData.type === "user" && popoverData.uid) {
        ns.api.fetchUserInfo(popoverData.uid).then((info) => {
          if (info && this.state.popover && this.state.popover.type === "user" && this.state.popover.uid === popoverData.uid) {
            this.state.popover.info = info;
            this.renderPopover();
          }
        });
      }
      if (popoverData.type === "self" && this.state.user.signedIn && this.state.user.uid) {
        ns.api.fetchUserInfo(this.state.user.uid).then((info) => {
          if (info) {
            this.state.user = Object.assign({}, this.state.user, info, { signedIn: true });
            this.renderSidebar();
            if (this.state.popover && this.state.popover.type === "self") this.renderPopover();
          }
        });
      }
    }

    closePopover() {
      if (!this.state.popover) return;
      this.state.popover = null;
      this.popoverHost.innerHTML = "";
    }

    handleOutsideClick(e) {
      if (!this.state.popover) return;
      if (e.target.closest(".nsc-popover") || e.target.closest("[data-popover-trigger]")) return;
      this.closePopover();
    }

    handleKeyDown(e) {
      if (e.key === "Escape") {
        if (this.state.popover) {
          this.closePopover();
          return;
        }
        if (this.state.modal) {
          this.state.modal = null;
          this.renderModal();
        }
        return;
      }
      const active = this.shadow.activeElement;
      const isTyping = active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT");
      const isMdEditor = active && (active.id === "nsc-reply-input" || active.id === "nsc-new-content" || active.id === "nsc-edit-content");

      if ((e.ctrlKey || e.metaKey) && isMdEditor) {
        const lk = e.key.toLowerCase();
        if (lk === "b") {
          e.preventDefault();
          this.applyMdFormat(active, "bold");
          return;
        }
        if (lk === "i") {
          e.preventDefault();
          this.applyMdFormat(active, "italic");
          return;
        }
        if (e.shiftKey && lk === "x") {
          e.preventDefault();
          this.applyMdFormat(active, "strike");
          return;
        }
        if (lk === "k") {
          e.preventDefault();
          this.applyMdFormat(active, "link");
          return;
        }
        if (lk === "z" && !e.shiftKey) {
          const st = this._mdHist && this._mdHist.get(active.id);
          if (st && st.undo.length) {
            e.preventDefault();
            this.applyMdFormat(active, "undo");
            return;
          }
        }
        if ((lk === "y" || (lk === "z" && e.shiftKey))) {
          const st = this._mdHist && this._mdHist.get(active.id);
          if (st && st.redo.length) {
            e.preventDefault();
            this.applyMdFormat(active, "redo");
            return;
          }
        }
        if (e.key === "Enter") {
          e.preventDefault();
          if (active.id === "nsc-reply-input") this.handleSendReply();
          else if (active.id === "nsc-new-content") {
            const sub = this.modalHost.querySelector('[data-modal-action="submit-new-post"]');
            if (sub) sub.click();
          } else if (active.id === "nsc-edit-content") {
            const sub = this.modalHost.querySelector('[data-modal-action="submit-edit-post"]');
            if (sub) sub.click();
          }
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        this.openSearchModal();
        return;
      }
      if (e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        this.openNewPostModal();
        return;
      }
      if (e.altKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        this.onSwitchOriginal();
        return;
      }
      if (e.altKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        this.handleToggleListCol();
        return;
      }

      if (!isTyping && !this.state.modal) {
        if (e.key === "/") {
          e.preventDefault();
          this.openSearchModal();
        } else if (e.key.toLowerCase() === "r") {
          e.preventDefault();
          this.state.page = 1;
          this.loadList(false);
          if (this.state.rightMode === "post" && this.state.postId) this.loadPost(this.state.postId, 1, false);
        } else if (e.key.toLowerCase() === "j" || e.key.toLowerCase() === "k") {
          const items = (this.state.items || []).filter((it) => it && (it.id || it.postId));
          if (!items.length) return;
          e.preventDefault();
          const curId = Number(this.state.postId || 0);
          const idx = items.findIndex((it) => Number(it.id || it.postId) === curId);
          const dir = e.key.toLowerCase() === "j" ? 1 : -1;
          const nextIdx = idx === -1 ? (dir > 0 ? 0 : items.length - 1) : Math.max(0, Math.min(items.length - 1, idx + dir));
          const target = items[nextIdx];
          if (target) {
            const tid = Number(target.id || target.postId);
            const tpage = Number(target.page || 1);
            this.openPost(tid, tpage);
            const row = this.rootEl.querySelector(`.nsc-thread-item[data-id="${tid}"]`);
            if (row) row.scrollIntoView({ block: "nearest" });
          }
        } else if (e.key === "[" && this.state.page > 1 && this.state.view !== "notifications" && this.state.view !== "history") {
          e.preventDefault();
          this.state.page -= 1;
          if (this.state.view === "feed") this.pushURL(buildFeedPath(this.state.category, this.state.page));
          this.loadList(false);
        } else if (e.key === "]" && this.state.hasMore && this.state.view !== "notifications" && this.state.view !== "history") {
          e.preventDefault();
          this.state.page += 1;
          if (this.state.view === "feed") this.pushURL(buildFeedPath(this.state.category, this.state.page));
          this.loadList(false);
        } else if (e.key === "g" && !e.shiftKey) {
          const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
          if (scroller) {
            e.preventDefault();
            scroller.scrollTo({ top: 0, behavior: "smooth" });
          }
        } else if (e.key === "G" && e.shiftKey) {
          const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
          if (scroller) {
            e.preventDefault();
            scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" });
          }
        }
      }
    }

    handleInput(e) {
      const target = e.target;
      if (target && target.id === "nsc-reply-input") {
        this.state.replyText = target.value;
        ns.saveDraft(`reply:${this.state.postId}`, target.value);
      } else if (target && target.id === "nsc-post-filter-input") {
        this.state.postFilter = target.value;
        this.applyPostFilterDOM();
      } else if (target && target.id === "nsc-col-search-input") {
        this.state.colQuery = target.value;
        if (this.state.colMode === "title" || !target.value.trim()) {
          if (!target.value.trim()) this.state.colSnippets = {};
          this.renderColListBodyOnly();
        }
      }
    }

    applyPostFilterDOM() {
      const q = String(this.state.postFilter || "").trim().toLowerCase();
      const nodes = this.rootEl.querySelectorAll(".nsc-detail-scroll article.nsc-msg:not(.op)");
      let shown = 0;
      nodes.forEach((art) => {
        if (!q) {
          art.style.display = "";
          shown++;
          return;
        }
        const match = (art.textContent || "").toLowerCase().includes(q);
        art.style.display = match ? "" : "none";
        if (match) shown++;
      });
      const stat = this.rootEl.querySelector("#nsc-post-filter-stat");
      if (stat) stat.textContent = q ? `匹配 ${shown} / ${nodes.length} 楼` : `共 ${nodes.length} 楼已加载`;
    }

    buildVoteCountHTML(n) {
      return Number(n || 0) > 0 ? `<span class="nsc-vote-cnt nsc-mono">${Number(n)}</span>` : "";
    }

    renderColListBodyOnly() {
      const oldInput = this.rootEl.querySelector("#nsc-col-search-input");
      const pos = oldInput ? oldInput.selectionStart : null;
      this.renderList(false);
      const nextInput = this.rootEl.querySelector("#nsc-col-search-input");
      if (nextInput) {
        nextInput.focus();
        if (pos !== null) nextInput.setSelectionRange(pos, pos);
      }
    }

    updateModalPreview(previewId, mdText) {
      const box = this.modalHost.querySelector(`#${previewId}`);
      if (!box) return;
      const raw = String(mdText || "");
      box.innerHTML = raw.trim()
        ? ns.renderSimpleMarkdown(raw)
        : '<span style="color:var(--fg-muted);font-size:12.5px">预览为空，输入 Markdown 或粘贴图片后实时显示</span>';
      this.enhanceProse(box);
    }

    syncModalDraftFields() {
      const m = this.state.modal;
      if (!m) return;
      if (m.type === "new") {
        const titleEl = this.modalHost.querySelector("#nsc-new-title");
        const catEl = this.modalHost.querySelector("#nsc-new-cat");
        const rankEl = this.modalHost.querySelector("#nsc-new-rank");
        const contentEl = this.modalHost.querySelector("#nsc-new-content");
        if (titleEl) m.title = titleEl.value;
        if (catEl) m.category = catEl.value;
        if (rankEl) m.rank = Number(rankEl.value || 0);
        if (contentEl) m.content = contentEl.value;
      } else if (m.type === "edit") {
        const titleEl = this.modalHost.querySelector("#nsc-edit-title");
        const rankEl = this.modalHost.querySelector("#nsc-edit-rank");
        const contentEl = this.modalHost.querySelector("#nsc-edit-content");
        if (titleEl) m.editTitle = titleEl.value;
        if (rankEl) m.editRank = Number(rankEl.value || 0);
        if (contentEl) m.editContent = contentEl.value;
      }
    }

    handleModalInput(e) {
      const id = e.target && e.target.id;
      const m = this.state.modal;
      if (id === "nsc-new-title" || id === "nsc-new-content") {
        const title = (this.modalHost.querySelector("#nsc-new-title") || {}).value || "";
        const content = (this.modalHost.querySelector("#nsc-new-content") || {}).value || "";
        const cntEl = this.modalHost.querySelector("#nsc-new-content-count");
        if (cntEl) cntEl.textContent = `${content.length} 字`;
        if (m && m.type === "new") {
          m.title = title;
          m.content = content;
          if (m.previewMode === "split") this.updateModalPreview("nsc-new-preview", content);
        }
        ns.saveDraft("newpost:draft", JSON.stringify({ title, content }));
      } else if (id === "nsc-edit-title" || id === "nsc-edit-content") {
        const title = (this.modalHost.querySelector("#nsc-edit-title") || {}).value || "";
        const content = (this.modalHost.querySelector("#nsc-edit-content") || {}).value || "";
        const cntEl = this.modalHost.querySelector("#nsc-edit-content-count");
        if (cntEl) cntEl.textContent = `${content.length} 字`;
        if (m && m.type === "edit") {
          m.editTitle = title;
          m.editContent = content;
          if (m.previewMode === "split") this.updateModalPreview("nsc-edit-preview", content);
        }
      }
    }

    async handlePaste(e) {
      const target = e.target;
      if (!target || target.id !== "nsc-reply-input") return;
      const imgFile = this.extractImageFile(e.clipboardData);
      if (!imgFile) return;
      e.preventDefault();
      if (!this.state.composerExpanded) {
        this.state.composerExpanded = true;
        this.renderComposerState();
      }
      try {
        const md = await this.uploadImageFile(imgFile);
        if (!md) return;
        const freshTa = this.rootEl.querySelector("#nsc-reply-input");
        if (freshTa) this.insertAtTextarea(freshTa, `\n${md}\n`);
        else {
          this.state.replyText = `${this.state.replyText}\n${md}\n`;
          ns.saveDraft(`reply:${this.state.postId}`, this.state.replyText);
        }
      } catch (err) {
        this.toast(err.message || "图片上传失败", "error");
      }
    }

    async handleModalPaste(e) {
      const target = e.target;
      if (!target || (target.id !== "nsc-new-content" && target.id !== "nsc-edit-content")) return;
      const imgFile = this.extractImageFile(e.clipboardData);
      if (!imgFile) return;
      e.preventDefault();
      const targetId = target.id;
      try {
        const md = await this.uploadImageFile(imgFile);
        if (!md) return;
        const freshTa = this.modalHost.querySelector(`#${targetId}`);
        if (freshTa) this.insertAtTextarea(freshTa, `\n${md}\n`);
      } catch (err) {
        this.toast(err.message || "图片上传失败", "error");
      }
    }

    handleModalDragOver(e) {
      const ta = e.target.closest("#nsc-new-content, #nsc-edit-content");
      if (!ta) return;
      const types = (e.dataTransfer && e.dataTransfer.types) || [];
      if (Array.from(types).includes("Files")) e.preventDefault();
    }

    async handleModalDrop(e) {
      const ta = e.target.closest("#nsc-new-content, #nsc-edit-content");
      if (!ta) return;
      const imgFile = this.extractImageFile(e.dataTransfer);
      if (!imgFile) return;
      e.preventDefault();
      const targetId = ta.id;
      try {
        const md = await this.uploadImageFile(imgFile);
        if (!md) return;
        const freshTa = this.modalHost.querySelector(`#${targetId}`);
        if (freshTa) this.insertAtTextarea(freshTa, `\n${md}\n`);
      } catch (err) {
        this.toast(err.message || "图片上传失败", "error");
      }
    }

    handleClick(e) {
      const link = e.target.closest(".nsc-prose a");
      if (link) {
        const href = link.getAttribute("href") || "";
        const pm = href.match(/^(?:https?:\/\/www\.nodeseek\.com)?\/post-(\d+)(?:-(\d+))?(?:#(\d+))?/i);
        if (pm) {
          e.preventDefault();
          const pid = Number(pm[1]);
          const fl = pm[3] ? Number(pm[3]) : 0;
          const pg = pm[2] ? Number(pm[2]) : fl > 0 ? Math.floor((fl - 1) / 10) + 1 : 1;
          this.openPost(pid, pg, fl);
          return;
        }
        const sm = href.match(/^(?:https?:\/\/www\.nodeseek\.com)?\/space\/(\d+)/i);
        if (sm) {
          e.preventDefault();
          const label = (link.textContent || "").trim().replace(/^@/, "");
          const cleanName = label && !/^https?:/i.test(label) ? label : `UID ${sm[1]}`;
          this.openProfile(Number(sm[1]), cleanName, "discussions", true);
          return;
        }
      }

      if (e.target.tagName === "IMG" && e.target.closest(".nsc-prose") && !e.target.classList.contains("sticker") && !e.target.classList.contains("nq-badge")) {
        this.state.modal = { type: "lightbox", src: e.target.src };
        this.renderModal();
        return;
      }

      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const action = btn.dataset.action;

      switch (action) {
        case "toggle-sidebar":
          this.handleToggleSidebar();
          break;
        case "toggle-list-col":
          this.handleToggleListCol();
          break;
        case "toggle-nav-group": {
          const grp = btn.dataset.group;
          if (grp) {
            this.state.navCollapse = this.state.navCollapse || {};
            this.state.navCollapse[grp] = !this.state.navCollapse[grp];
            this.renderSidebar();
          }
          break;
        }
        case "new-post":
          this.openNewPostModal();
          break;
        case "open-search":
          this.openSearchModal();
          break;
        case "cat":
          this.switchCategory(btn.dataset.slug);
          break;
        case "view-notifications":
          this.closePopover();
          this.state.view = "notifications";
          this.state.page = 1;
          this.state.mobileDetail = false;
          this.pushURL("/notification");
          this.renderSidebar();
          this.loadList(false);
          break;
        case "view-collections":
          this.closePopover();
          this.state.view = "collections";
          this.state.page = 1;
          this.state.mobileDetail = false;
          this.renderSidebar();
          this.loadList(false);
          break;
        case "view-history":
          this.closePopover();
          this.state.view = "history";
          this.state.page = 1;
          this.state.mobileDetail = false;
          this.renderSidebar();
          this.loadList(false);
          break;
        case "open-filter-center":
          this.openFilterCenter(btn.dataset.tab || "keywords");
          break;
        case "notif-tab":
          this.state.notifTab = btn.dataset.tab;
          this.loadList(false);
          break;
        case "mark-all-read":
          this.markNotifRead(this.state.notifTab, 0, true).then(() => {
            this.toast("当前分类已全部标为已读", "success");
          });
          break;
        case "checkin":
          this.handleCheckIn(this.prefs.autoCheckinMode === "random", true);
          break;
        case "toggle-theme":
          this.handleToggleTheme();
          break;
        case "open-settings":
          this.closePopover();
          this.state.modal = { type: "settings" };
          this.renderModal();
          break;
        case "switch-original":
          this.onSwitchOriginal();
          break;
        case "open-self-popover":
          this.openPopover({ type: "self", anchorRect: btn.getBoundingClientRect() });
          break;
        case "open-user-popover": {
          e.stopPropagation();
          const uid = Number(btn.dataset.uid || 0);
          if (!uid && !btn.dataset.name) break;
          this.openPopover({
            type: "user",
            uid,
            username: btn.dataset.name || `UID ${uid}`,
            avatar: btn.dataset.avatar || (uid ? `${ns.BASE_URL}/avatar/${uid}.png` : ""),
            anchorRect: btn.getBoundingClientRect()
          });
          break;
        }
        case "open-quick-reply":
          this.openPopover({ type: "quick-reply", anchorRect: btn.getBoundingClientRect() });
          break;
        case "open-sticker-picker":
          this.openPopover({
            type: "sticker-picker",
            tab: "emoji",
            targetId: btn.dataset.target || "nsc-reply-input",
            anchorRect: btn.getBoundingClientRect()
          });
          break;
        case "vote-comment": {
          const kind = btn.dataset.kind;
          const cid = Number(btn.dataset.cid || 0);
          const pid = Number(btn.dataset.pid || (this.state.post && this.state.post.id) || 0);
          if (!this.state.user.signedIn) {
            this.toast("请先登录 NodeSeek 后再操作", "error");
            break;
          }
          if (!cid && !pid) {
            this.toast("未获取到楼层或帖子 ID，请在原站操作", "info");
            break;
          }
          const isVoted = btn.classList.contains("voted");
          ns.api
            .voteComment(kind, cid, !isVoted, pid)
            .then((res) => {
              btn.classList.toggle("voted", !isVoted);
              const cntEl = btn.querySelector(".nsc-vote-cnt");
              const nextCnt =
                res && typeof res.current === "number"
                  ? res.current
                  : Math.max(0, Number((cntEl && cntEl.textContent) || 0) + (!isVoted ? 1 : -1));
              if (cntEl) {
                cntEl.textContent = nextCnt > 0 ? String(nextCnt) : "";
              } else if (nextCnt > 0) {
                const s = document.createElement("span");
                s.className = "nsc-vote-cnt nsc-mono";
                s.textContent = String(nextCnt);
                btn.appendChild(s);
              }
              if (res && typeof res.coin === "number") {
                this.state.user.coin = res.coin;
                this.renderSidebar();
              }
              const label = kind === "like" ? "鸡腿" : kind === "upvote" ? "赞" : "踩";
              const extra = kind === "like" && res && typeof res.coin === "number" ? `（剩余 ${res.coin} 鸡腿）` : "";
              this.toast((!isVoted ? `已${label}` : `已取消${label}`) + extra, "success");
            })
            .catch((err) => this.toast(err.message || "操作失败", "error"));
          break;
        }
        case "toggle-post-filter":
          this.state.postFilterOpen = !this.state.postFilterOpen;
          if (!this.state.postFilterOpen) this.state.postFilter = "";
          this.renderDetail(true);
          if (this.state.postFilterOpen) {
            const inp = this.rootEl.querySelector("#nsc-post-filter-input");
            if (inp) inp.focus();
          }
          break;
        case "clear-post-filter":
          this.state.postFilter = "";
          this.applyPostFilterDOM();
          {
            const inp = this.rootEl.querySelector("#nsc-post-filter-input");
            if (inp) { inp.value = ""; inp.focus(); }
          }
          break;
        case "jump-post-page": {
          if (!this.state.post || this.state.post.totalPages <= 1) break;
          const raw = window.prompt(`输入要跳转的页码（1 - ${this.state.post.totalPages}）：`, String(this.state.postPage || 1));
          if (raw === null) break;
          const targetPage = Math.max(1, Math.min(this.state.post.totalPages, parseInt(raw, 10) || 1));
          this.openPost(this.state.post.id, targetPage);
          break;
        }
        case "open-native-floor": {
          const floor = Number(btn.dataset.floor || 0);
          const fpage = floor > 0 ? Math.floor((floor - 1) / 10) + 1 : 1;
          this.onSwitchOriginal(`/post-${this.state.postId}-${fpage}${floor > 0 ? `#${floor}` : ""}`);
          break;
        }
        case "reveal-item":
          this._revealedIds.add(Number(btn.dataset.id));
          this.renderList(true);
          break;
        case "reveal-floor":
          this._revealedFloors.add(Number(btn.dataset.floor));
          this.renderDetail(true);
          break;
        case "refresh-list":
          this.state.page = 1;
          this.loadList(false);
          break;
        case "toggle-source": {
          const order = ["auto", "web", "rss"];
          const next = order[(order.indexOf(this.prefs.sourceMode) + 1) % order.length];
          ns.savePrefs({ sourceMode: next }).then((p) => {
            this.prefs = p;
            this.state.page = 1;
            this.toast(`数据源切换为：${next.toUpperCase()}`, "info");
            this.loadList(false);
          });
          break;
        }
        case "load-more-list":
          this.loadList(true);
          break;
        case "load-more-comments":
          if (this.state.post) this.loadPost(this.state.post.id, this.state.postMaxLoadedPage + 1, true);
          break;
        case "list-prev":
          if (this.state.page > 1) {
            this.state.page -= 1;
            if (this.state.view === "feed") this.pushURL(buildFeedPath(this.state.category, this.state.page));
            this.loadList(false);
          }
          break;
        case "list-next":
          if (this.state.hasMore) {
            this.state.page += 1;
            if (this.state.view === "feed") this.pushURL(buildFeedPath(this.state.category, this.state.page));
            this.loadList(false);
          }
          break;
        case "col-mode":
          this.state.colMode = btn.dataset.mode === "body" ? "body" : "title";
          this.renderList(false);
          break;
        case "col-search-go":
          if (this.state.colMode === "body") {
            this.runCollectionBodySearch();
          } else {
            this.renderList(false);
          }
          break;
        case "col-load-all":
          this.loadAllCollections();
          break;
        case "col-clear":
          this.state.colQuery = "";
          this.state.colSnippets = {};
          this.state.colProgress = "";
          this.renderList(false);
          break;
        case "open-post": {
          const pid = Number(btn.dataset.id);
          const ppage = Number(btn.dataset.page || 1);
          const floor = Number(btn.dataset.floor || 0);
          const notifKind = btn.dataset.notifKind || "";
          const notifId = Number(btn.dataset.notifId || 0);

          if (notifKind === "message") {
            const peerUID = Number(btn.dataset.peerUid || 0);
            const item = this.state.items.find((x) => Number(x.rawId) === notifId || (peerUID > 0 && Number(x.peerUID) === peerUID));
            this.state.rightMode = "dm";
            this.state.activeDM = item || {
              actor: btn.dataset.actor || "私信会话",
              peerUID,
              contentHTML: "",
              excerpt: "",
              createdAt: ""
            };
            this.state.mobileDetail = true;
            this.markNotifRead("message", notifId, true);
            this.renderDetail(false);
            break;
          }

          if (notifKind) {
            this.markNotifRead(notifKind, notifId, false);
          }

          if (pid) {
            if (!notifKind && this.prefs.openInNewTab) {
              window.open(`${ns.BASE_URL}/post-${pid}-${ppage}`, "_blank", "noopener");
              break;
            }
            this.state.targetFloor = floor;
            this.openPost(pid, ppage);
          }
          break;
        }
        case "open-native-dm": {
          const peerUID = Number(btn.dataset.peerUid || 0);
          const target = peerUID
            ? `/notification#/message?mode=talk&to=${peerUID}`
            : `/notification#/message?mode=list`;
          this.onSwitchOriginal(target);
          break;
        }
        case "profile-tab":
          if (this.state.profile) this.loadProfileTab(btn.dataset.tab, 1);
          break;
        case "profile-page":
          if (this.state.profile) this.loadProfileTab(this.state.profile.tab, Number(btn.dataset.page || 1));
          break;
        case "profile-toggle-block":
          if (this.state.profile) this.toggleBlacklist(this.state.profile.uid, this.state.profile.username);
          break;
        case "profile-open-note":
          if (this.state.profile) {
            const f = this.getFriend(this.state.profile.uid, this.state.profile.username);
            this.state.modal = { type: "note", uid: this.state.profile.uid, name: this.state.profile.username, note: f ? f.note : "" };
            this.renderModal();
          }
          break;
        case "profile-native":
          if (this.state.profile) this.onSwitchOriginal(`/space/${this.state.profile.uid}`);
          break;
        case "mobile-back":
          this.state.mobileDetail = false;
          this.rootEl.classList.remove("mobile-detail");
          break;
        case "toggle-only-op":
          ns.savePrefs({ onlyOP: !this.prefs.onlyOP }).then((p) => {
            this.prefs = p;
            this.renderDetail(true);
          });
          break;
        case "toggle-comment-order":
          ns.savePrefs({ commentOrder: this.prefs.commentOrder === "desc" ? "asc" : "desc" }).then((p) => {
            this.prefs = p;
            this.renderDetail(true);
          });
          break;
        case "jump-top": {
          const s = this.rootEl.querySelector(".nsc-detail-scroll");
          if (s) s.scrollTo({ top: 0, behavior: "smooth" });
          break;
        }
        case "jump-bottom": {
          const s = this.rootEl.querySelector(".nsc-detail-scroll");
          if (s) s.scrollTo({ top: s.scrollHeight, behavior: "smooth" });
          break;
        }
        case "jump-floor": {
          if (!this.state.post) break;
          const raw = window.prompt("输入要跳转的楼层号（#1 起）：", "1");
          if (raw === null) break;
          const floor = parseInt(String(raw).replace(/[^\d]/g, ""), 10);
          if (!floor || floor < 0) break;
          if (floor === 0) {
            const s = this.rootEl.querySelector(".nsc-detail-scroll");
            if (s) s.scrollTo({ top: 0, behavior: "smooth" });
            break;
          }
          const elFloor = this.rootEl.querySelector(`#nsc-floor-${floor}`);
          if (elFloor) {
            elFloor.scrollIntoView({ behavior: "smooth", block: "center" });
            elFloor.classList.remove("floor-pulse");
            void elFloor.offsetWidth;
            elFloor.classList.add("floor-pulse");
          } else {
            const targetPage = Math.floor((floor - 1) / 10) + 1;
            this.state.targetFloor = floor;
            this.openPost(this.state.post.id, targetPage);
          }
          break;
        }
        case "toggle-collect":
          this.handleToggleCollect();
          break;
        case "refresh-post":
          if (this.state.postId) this.loadPost(this.state.postId, 1, false);
          break;
        case "edit-post":
          if (this.state.post) {
            this.state.modal = { type: "edit", post: this.state.post };
            this.renderModal();
          }
          break;
        case "copy-post-link":
          navigator.clipboard
            .writeText(`${ns.BASE_URL}/post-${this.state.postId}-${this.state.postPage}`)
            .then(() => this.toast("帖子链接已复制", "success"))
            .catch(() => this.toast("复制失败", "error"));
          break;
        case "copy-floor-link": {
          const floor = Number(btn.dataset.floor || 1);
          const fpage = Math.floor((floor - 1) / 10) + 1;
          navigator.clipboard
            .writeText(`${ns.BASE_URL}/post-${this.state.postId}-${fpage}#${floor}`)
            .then(() => this.toast(`已复制 #${floor} 楼链接`, "success"))
            .catch(() => {});
          break;
        }
        case "open-native-post":
          this.onSwitchOriginal(`/post-${this.state.postId}-${this.state.postPage}`);
          break;
        case "post-page": {
          const targetPage = Number(btn.dataset.page);
          if (targetPage >= 1 && this.state.post) {
            this.openPost(this.state.post.id, targetPage);
          }
          break;
        }
        case "quote-floor": {
          this.state.replyQuote = { floor: btn.dataset.floor, author: btn.dataset.author };
          this.state.composerExpanded = true;
          this.renderComposerState();
          const ta = this.rootEl.querySelector("#nsc-reply-input");
          if (ta) ta.focus();
          break;
        }
        case "clear-quote":
          this.state.replyQuote = null;
          this.renderComposerState();
          break;
        case "toggle-preview":
          this.state.replyPreview = !this.state.replyPreview;
          this.renderComposerState();
          break;
        case "md-insert": {
          const ta = this.rootEl.querySelector("#nsc-reply-input");
          this.insertAtTextarea(ta, btn.dataset.snippet || "");
          break;
        }
        case "md-fmt": {
          const ta = this.rootEl.querySelector("#nsc-reply-input");
          this.applyMdFormat(ta, btn.dataset.fmt || "");
          break;
        }
        case "pick-image": {
          const fi = document.createElement("input");
          fi.type = "file";
          fi.accept = "image/*";
          fi.onchange = async () => {
            if (fi.files && fi.files[0]) {
              try {
                const md = await this.uploadImageFile(fi.files[0]);
                const ta = this.rootEl.querySelector("#nsc-reply-input");
                if (md) this.insertAtTextarea(ta, `\n${md}\n`);
              } catch (err) {
                this.toast(err.message || "图片上传失败", "error");
              }
            }
          };
          fi.click();
          break;
        }
        case "send-reply":
          this.handleSendReply();
          break;
        case "open-dm-target": {
          e.stopPropagation();
          const pid = Number(btn.dataset.postId || 0);
          const fl = Number(btn.dataset.floor || 0);
          const pg = Number(btn.dataset.page || (fl > 0 ? Math.floor((fl - 1) / 10) + 1 : 1));
          const notifId = Number(btn.dataset.notifId || 0);
          if (notifId > 0) this.markNotifRead("message", notifId, false);
          if (pid > 0) this.openPost(pid, pg, fl);
          break;
        }
        case "toggle-ansi-fold": {
          const wrap = btn.closest(".nsc-code-wrap");
          if (wrap) {
            const collapsed = wrap.classList.toggle("is-collapsed");
            btn.textContent = collapsed ? "展开全部" : "收起";
          }
          break;
        }
        case "toggle-poll-opt": {
          this.handlePollToggle(btn);
          break;
        }
        case "submit-poll": {
          this.handlePollSubmit(btn);
          break;
        }
        case "retry-poll":
        case "refresh-poll":
        case "load-poll": {
          const card = btn.closest(".nsc-poll-card");
          const vid = Number((card && card.dataset.voteId) || btn.dataset.voteId || 0);
          if (card && vid) {
            if (action === "load-poll") {
              if (!this._pollManualLoaded) this._pollManualLoaded = new Set();
              this._pollManualLoaded.add(vid);
            }
            this.loadPollCard(card, vid, action === "retry-poll" || action === "refresh-poll", action === "refresh-poll");
          }
          break;
        }
        case "copy-code-plain": {
          const wrap = btn.closest(".nsc-code-wrap");
          const codeEl = wrap && wrap.querySelector("code");
          if (codeEl) {
            const plain = ns.stripANSICodes ? ns.stripANSICodes(codeEl.textContent || "") : codeEl.textContent || "";
            navigator.clipboard
              .writeText(plain)
              .then(() => {
                btn.textContent = "已复制";
                setTimeout(() => { btn.textContent = "纯文本"; }, 1400);
              })
              .catch(() => {});
          }
          break;
        }
        case "copy-code": {
          const pre = btn.closest(".nsc-code-wrap") && btn.closest(".nsc-code-wrap").querySelector("code");
          if (pre) {
            navigator.clipboard
              .writeText(pre.textContent || "")
              .then(() => {
                btn.textContent = "已复制";
                setTimeout(() => {
                  btn.innerHTML = `${I.copy(12)} 复制`;
                }, 1400);
              })
              .catch(() => {});
          }
          break;
        }
      }
    }

    handlePopoverClick(e) {
      const btn = e.target.closest("[data-pop-action]");
      if (!btn) return;
      const act = btn.dataset.popAction;

      if (act === "set-checkin-mode") {
        this.setCheckinMode(btn.dataset.mode);
      } else if (act === "checkin-now") {
        this.handleCheckIn(this.prefs.autoCheckinMode === "random", true);
      } else if (act === "checkin-fixed") {
        this.setCheckinMode("fixed");
      } else if (act === "checkin-random") {
        this.setCheckinMode("random");
      } else if (act === "my-profile") {
        if (!this.state.user.uid) return;
        this.openProfile(this.state.user.uid, this.state.user.username, "discussions", true);
      } else if (act === "user-profile") {
        const uid = Number(btn.dataset.uid || 0);
        if (!uid) return;
        this.openProfile(uid, btn.dataset.name || `UID ${uid}`, "discussions", true);
      } else if (act === "user-comments") {
        const uid = Number(btn.dataset.uid || 0);
        if (!uid) return;
        this.openProfile(uid, btn.dataset.name || `UID ${uid}`, "comments", true);
      } else if (act === "toggle-block-user") {
        this.toggleBlacklist(btn.dataset.uid, btn.dataset.name);
      } else if (act === "open-note-modal") {
        const uid = Number(btn.dataset.uid || 0);
        const name = btn.dataset.name || `UID ${uid}`;
        const f = this.getFriend(uid, name);
        this.closePopover();
        this.state.modal = { type: "note", uid, name, note: f ? f.note : "" };
        this.renderModal();
      } else if (act === "open-collections") {
        this.closePopover();
        this.state.view = "collections";
        this.state.page = 1;
        this.renderSidebar();
        this.loadList(false);
      } else if (act === "open-notifications") {
        this.closePopover();
        this.state.view = "notifications";
        this.state.page = 1;
        this.renderSidebar();
        this.loadList(false);
      } else if (act === "open-history") {
        this.closePopover();
        this.state.view = "history";
        this.state.page = 1;
        this.renderSidebar();
        this.loadList(false);
      } else if (act === "open-filter-center") {
        this.openFilterCenter(btn.dataset.tab || "keywords");
      } else if (act === "open-native-space") {
        const uid = Number(btn.dataset.uid || 0);
        this.closePopover();
        if (uid) this.onSwitchOriginal(`/space/${uid}`);
      } else if (act === "go-login") {
        this.closePopover();
        this.onSwitchOriginal("/signIn.html");
      } else if (act === "qr-insert") {
        const ta = this.rootEl.querySelector("#nsc-reply-input");
        this.insertAtTextarea(ta, btn.dataset.text || "");
        this.closePopover();
      } else if (act === "qr-add") {
        const inp = this.popoverHost.querySelector("#nsc-qr-new");
        const val = (inp && inp.value.trim()) || "";
        if (!val) return;
        addQuickReply(val);
        this.toast("已添加快捷回复", "success");
        this.renderPopover();
      } else if (act === "qr-del") {
        removeQuickReply(btn.dataset.group, btn.dataset.idx);
        this.renderPopover();
      } else if (act === "picker-tab") {
        if (this.state.popover) {
          this.state.popover.tab = btn.dataset.tab;
          this.renderPopover();
        }
      } else if (act === "picker-insert") {
        const targetId = (this.state.popover && this.state.popover.targetId) || "nsc-reply-input";
        const ta = this.shadow.getElementById(targetId);
        const val = btn.dataset.value || "";
        if (ta && val) this.insertAtTextarea(ta, val);
        if (!btn.dataset.keepOpen) this.closePopover();
      } else if (act === "picker-add-custom") {
        const inp = this.popoverHost.querySelector("#nsc-custom-sticker-url");
        const nameInp = this.popoverHost.querySelector("#nsc-custom-sticker-name");
        const url = (inp && inp.value.trim()) || "";
        const name = (nameInp && nameInp.value.trim()) || "sticker";
        if (!ns.addCustomSticker(url, name)) {
          this.toast("请输入有效的 http(s):// 图片直链", "error");
          return;
        }
        this.toast("已添加到自定义表情（所有人都可见）", "success");
        this.renderPopover();
      } else if (act === "picker-del-custom") {
        ns.removeCustomSticker(btn.dataset.url || "");
        this.renderPopover();
      }
    }

    openSearchModal() {
      this.closePopover();
      this.state.modal = { type: "search" };
      this.renderModal();
    }

    async openNewPostModal() {
      this.closePopover();
      if (!this.state.user.signedIn) {
        this.toast("请先切回原站登录 NodeSeek 账号后再发帖", "error");
        return;
      }
      let draft = { title: "", content: "" };
      try {
        const raw = await ns.getDraft("newpost:draft");
        if (raw) draft = Object.assign(draft, JSON.parse(raw));
      } catch (_) {}
      this.state.modal = {
        type: "new",
        category: this.state.category === "all" ? "daily" : this.state.category,
        title: draft.title || "",
        content: draft.content || ""
      };
      this.renderModal();
    }

    handleModalClick(e) {
      if (e.target.classList.contains("nsc-backdrop")) {
        this.closePopover();
        this.state.modal = null;
        this.renderModal();
        return;
      }
      const btn = e.target.closest("[data-modal-action]");
      if (!btn) return;
      const act = btn.dataset.modalAction;

      if (act === "close") {
        this.closePopover();
        this.state.modal = null;
        this.renderModal();
        return;
      }

      if (act === "open-modal-sticker") {
        e.stopPropagation();
        this.openPopover({
          type: "sticker-picker",
          tab: "emoji",
          targetId: btn.dataset.target || "nsc-new-content",
          anchorRect: btn.getBoundingClientRect()
        });
        return;
      }

      if (act === "cmd") {
        const c = btn.dataset.cmd;
        this.state.modal = null;
        this.renderModal();
        if (c === "checkin") this.handleCheckIn(false, true);
        else if (c === "new-post") this.openNewPostModal();
        else if (c === "my-profile" && this.state.user.uid) this.openProfile(this.state.user.uid, this.state.user.username, "discussions", true);
        else if (c === "center") this.openFilterCenter("keywords");
        else if (c === "theme") this.handleToggleTheme();
        else if (c === "settings") { this.state.modal = { type: "settings" }; this.renderModal(); }
        else if (c === "original") this.onSwitchOriginal();
        return;
      }

      if (act === "submit-search") {
        const input = this.modalHost.querySelector("#nsc-modal-search");
        const q = (input && input.value.trim()) || "";
        if (!q) return;
        this.state.view = "search";
        this.state.query = q;
        this.state.page = 1;
        this.state.mobileDetail = false;
        this.state.modal = null;
        this.renderModal();
        this.renderSidebar();
        this.pushURL(`/search?q=${encodeURIComponent(q)}`);
        this.loadList(false);
        return;
      }

      if (act === "center-tab") {
        this.state.modal.tab = btn.dataset.tab;
        this.renderModal();
        return;
      }

      if (act === "center-save-kw") {
        const muteKeywords = (this.modalHost.querySelector("#nsc-c-mute").value || "").trim();
        const muteMode = this.modalHost.querySelector("#nsc-c-mutemode").value;
        const highlightKeywords = (this.modalHost.querySelector("#nsc-c-hl").value || "").trim();
        ns.savePrefs({ muteKeywords, muteMode, highlightKeywords }).then((p) => {
          this.prefs = p;
          this.toast("关键词规则已保存", "success");
          this.renderList(true);
        });
        return;
      }

      if (act === "center-add-block") {
        const raw = (this.modalHost.querySelector("#nsc-c-block-input").value || "").trim();
        if (!raw) return;
        const isNum = /^\d+$/.test(raw);
        this.toggleBlacklist(isNum ? Number(raw) : 0, isNum ? `UID ${raw}` : raw);
        return;
      }

      if (act === "center-unblock") {
        this.toggleBlacklist(Number(btn.dataset.uid || 0), btn.dataset.name || "");
        return;
      }

      if (act === "center-add-friend") {
        const name = (this.modalHost.querySelector("#nsc-c-friend-name").value || "").trim();
        const note = (this.modalHost.querySelector("#nsc-c-friend-note").value || "").trim();
        if (!name) return;
        const isNum = /^\d+$/.test(name);
        this.saveFriendNote(isNum ? Number(name) : 0, isNum ? `UID ${name}` : name, note || "关注");
        return;
      }

      if (act === "center-del-friend") {
        this.removeFriend(Number(btn.dataset.uid || 0), btn.dataset.name || "");
        return;
      }

      if (act === "center-set-checkin-mode") {
        this.setCheckinMode(btn.dataset.mode);
        return;
      }

      if (act === "center-retry-checkin") {
        this.handleCheckIn(this.prefs.autoCheckinMode === "random", true);
        return;
      }

      if (act === "save-note") {
        const note = (this.modalHost.querySelector("#nsc-note-input").value || "").trim();
        const m = this.state.modal;
        this.state.modal = null;
        this.renderModal();
        this.saveFriendNote(m.uid, m.name, note);
        return;
      }

      if (act === "del-note") {
        const m = this.state.modal;
        this.state.modal = null;
        this.renderModal();
        this.removeFriend(m.uid, m.name);
        return;
      }

      if (act === "modal-preview-mode") {
        const m = this.state.modal;
        if (!m || (m.type !== "new" && m.type !== "edit")) return;
        this.closePopover();
        this.syncModalDraftFields();
        m.previewMode = btn.dataset.mode || "edit";
        this.renderModal();
        return;
      }

      if (act === "modal-toggle-fullscreen") {
        const m = this.state.modal;
        if (!m || (m.type !== "new" && m.type !== "edit")) return;
        this.syncModalDraftFields();
        m.fullscreen = !m.fullscreen;
        this.renderModal();
        return;
      }

      if (act === "md-fmt") {
        const targetId = btn.dataset.target || "";
        const ta = targetId ? this.modalHost.querySelector(`#${targetId}`) : null;
        this.applyMdFormat(ta, btn.dataset.fmt || "");
        return;
      }

      if (act === "submit-new-post") {
        this.syncModalDraftFields();
        const m = this.state.modal || {};
        const title = String(m.title || "").trim();
        const category = m.category || "daily";
        const rank = Number(m.rank || 0);
        const content = String(m.content || "").trim();
        if (!title || !content) {
          this.toast("标题与正文不能为空", "error");
          return;
        }
        btn.disabled = true;
        ns.api
          .createDiscussion({ title, category, rank, content })
          .then(async (res) => {
            await ns.saveDraft("newpost:draft", "");
            this.toast("主题已发布", "success");
            this.closePopover();
            this.state.modal = null;
            this.renderModal();
            const newId = Number(res.postId || res.id || (res.data && res.data.id) || 0);
            this.state.page = 1;
            this.loadList(false);
            if (newId) this.openPost(newId, 1);
          })
          .catch((err) => {
            this.toast(err.message || "发帖失败", "error");
            btn.disabled = false;
          });
        return;
      }

      if (act === "submit-edit-post") {
        this.syncModalDraftFields();
        const m = this.state.modal;
        const post = m && m.post;
        if (!post) return;
        const title = String(m.editTitle !== undefined ? m.editTitle : post.title || "").trim();
        const rank = Number(m.editRank !== undefined ? m.editRank : post.rank || 0);
        const content = String(m.editContent !== undefined ? m.editContent : post.opMarkdown || "").trim();
        if (!title || !content) {
          this.toast("标题与正文不能为空", "error");
          return;
        }
        btn.disabled = true;
        ns.api
          .editDiscussion({ postId: post.id, title, rank, content })
          .then(() => {
            this.toast("修改已保存", "success");
            this.closePopover();
            this.state.modal = null;
            this.renderModal();
            this.loadPost(post.id, 1, false);
          })
          .catch((err) => {
            this.toast(err.message || "编辑失败", "error");
            btn.disabled = false;
          });
        return;
      }

      if (act === "export-backup") {
        this.exportBackup();
        return;
      }

      if (act === "import-backup") {
        this.importBackup();
        return;
      }

      if (act === "fetch-nodeimage-key") {
        this.fetchAndSaveNodeImageKey(true).catch((err) => {
          this.toast(err.message || "自动获取失败", "error");
        });
        return;
      }

      if (act === "modal-pick-image") {
        const targetId = btn.dataset.target || "nsc-new-content";
        const fi = document.createElement("input");
        fi.type = "file";
        fi.accept = "image/*";
        fi.onchange = async () => {
          if (fi.files && fi.files[0]) {
            try {
              const md = await this.uploadImageFile(fi.files[0]);
              const freshTa = this.modalHost.querySelector(`#${targetId}`);
              if (md && freshTa) this.insertAtTextarea(freshTa, `\n${md}\n`);
            } catch (err) {
              this.toast(err.message || "图片上传失败", "error");
            }
          }
        };
        fi.click();
        return;
      }

      if (act === "save-settings") {
        let theme = this.modalHost.querySelector("#nsc-set-theme").value;
        const paletteEl = this.modalHost.querySelector("#nsc-set-palette");
        const palette = paletteEl ? paletteEl.value : this.prefs.palette || "charcoal";
        const prevPalette = this.prefs.palette || "charcoal";
        if (palette !== prevPalette) {
          if (palette === "obsidian" || palette === "charcoal") theme = "dark";
          else if (palette === "paper" || palette === "mist") theme = "light";
        }
        const fontSize = this.modalHost.querySelector("#nsc-set-density").value;
        const sourceMode = this.modalHost.querySelector("#nsc-set-source").value;
        const autoLoad = this.modalHost.querySelector("#nsc-set-autoload").checked;
        const openInNewTab = this.modalHost.querySelector("#nsc-set-newtab").checked;
        const autoCheckin = this.modalHost.querySelector("#nsc-set-autocheckin").checked;
        const autoCheckinMode = this.modalHost.querySelector("#nsc-set-checkinmode").value;
        const nodeImageKey = this.modalHost.querySelector("#nsc-set-nodeimage").value.trim();
        const watchEnabled = this.modalHost.querySelector("#nsc-set-watch-on").checked;
        const watchKeywords = this.modalHost.querySelector("#nsc-set-watch-kw").value.trim();
        ns.savePrefs({ theme, palette, fontSize, sourceMode, autoLoad, openInNewTab, autoCheckin, autoCheckinMode, nodeImageKey, watchEnabled, watchKeywords }).then((p) => {
          this.prefs = p;
          this.syncTheme(p.theme);
          this.rootEl.dataset.density = p.fontSize || "normal";
          ns.sendMessage({ type: "NSC_SYNC_ALARM" }).catch(() => {});
          this.state.modal = null;
          this.state.page = 1;
          this.renderModal();
          this.renderSidebar();
          this.toast("设置已保存", "success");
          this.loadList(false);
        });
      }
    }

    enhanceProse(container) {
      if (!container) return;
      container.querySelectorAll("blockquote").forEach((bq) => {
        if (bq.dataset.nscCalloutDone) return;
        bq.dataset.nscCalloutDone = "1";
        const firstP = bq.querySelector(":scope > p");
        const raw = firstP ? firstP.innerHTML.trim() : bq.innerHTML.trim();
        const m = raw.match(/^\[!(\w+)\][+-]?(?:\s+([^<\n]+))?(?:<br\s*\/?>)?([\s\S]*)$/i);
        if (!m) return;
        const type = m[1].toLowerCase();
        const title = (m[2] || type.toUpperCase()).trim();
        const rest = (m[3] || "").trim();
        const wrap = document.createElement("div");
        wrap.className = "nsc-callout";
        wrap.dataset.callout = type;
        const head = document.createElement("div");
        head.className = "nsc-callout-title";
        head.textContent = title;
        const body = document.createElement("div");
        body.className = "nsc-callout-body";
        if (rest) body.appendChild(ns.sanitizeHTMLToFragment(`<p>${rest}</p>`));
        if (firstP) {
          let sib = firstP.nextSibling;
          while (sib) {
            const nxt = sib.nextSibling;
            body.appendChild(sib);
            sib = nxt;
          }
        }
        wrap.appendChild(head);
        if (body.childNodes.length) wrap.appendChild(body);
        bq.replaceWith(wrap);
      });

      // Code block header + copy button (with full 16/256/TrueColor ANSI support for NQ benchmarks)
      let hasAnyAnsi = false;
      container.querySelectorAll("pre").forEach((pre) => {
        if (pre.parentElement && pre.parentElement.classList.contains("nsc-code-wrap")) return;
        const codeEl = pre.querySelector("code");
        let lang = "code";
        if (codeEl && codeEl.className) {
          const m = codeEl.className.match(/language-([a-zA-Z0-9_+-]+)/);
          if (m) lang = m[1];
        }
        const rawText = (codeEl || pre).textContent || "";
        const isAnsi =
          lang.toLowerCase() === "ansi" ||
          lang.toLowerCase() === "terminal" ||
          (ns.hasANSICodes && ns.hasANSICodes(rawText));

        if (isAnsi) hasAnyAnsi = true;
        const lineCount = rawText.split("\n").length;
        const canFold = isAnsi && lineCount > 40;

        const wrap = document.createElement("div");
        wrap.className = `nsc-code-wrap${isAnsi ? " is-ansi" : ""}`;
        const bar = document.createElement("div");
        bar.className = "nsc-code-bar";
        bar.innerHTML = `<span>${esc(isAnsi && lang === "code" ? "ansi" : lang)}</span><div class="nsc-code-actions">${canFold ? `<button class="nsc-code-copy" type="button" data-action="toggle-ansi-fold">收起</button>` : ""}${isAnsi ? `<button class="nsc-code-copy" type="button" data-action="copy-code-plain" title="复制去除 ANSI 控制码后的纯文本">纯文本</button>` : ""}<button class="nsc-code-copy" type="button" data-action="copy-code">${I.copy(12)} 复制</button></div>`;

        if (isAnsi && ns.renderANSI && codeEl) {
          // Cache rendered ANSI HTML so toggles (collect / sort / onlyOP) re-render in <1ms
          if (!this._ansiCache) this._ansiCache = new Map();
          const cacheKey = `${rawText.length}:${rawText.slice(0, 64)}:${rawText.slice(-64)}`;
          let rendered = this._ansiCache.get(cacheKey);
          if (!rendered) {
            rendered = ns.renderANSI(rawText);
            if (this._ansiCache.size > 16) {
              const firstKey = this._ansiCache.keys().next().value;
              this._ansiCache.delete(firstKey);
            }
            this._ansiCache.set(cacheKey, rendered);
          }
          const tpl = document.createElement("template");
          tpl.innerHTML = rendered;
          codeEl.textContent = "";
          codeEl.appendChild(tpl.content);
        } else if (!isAnsi && ns.highlightCode && codeEl && rawText.length > 0 && rawText.length < 24000) {
          if (!this._hlCache) this._hlCache = new Map();
          const hlKey = `${rawText.length}:${rawText.slice(0, 64)}:${rawText.slice(-64)}`;
          let highlighted = this._hlCache.get(hlKey);
          if (!highlighted) {
            highlighted = ns.highlightCode(rawText);
            if (this._hlCache.size > 32) {
              const firstKey = this._hlCache.keys().next().value;
              this._hlCache.delete(firstKey);
            }
            this._hlCache.set(hlKey, highlighted);
          }
          const tpl = document.createElement("template");
          tpl.innerHTML = highlighted;
          codeEl.textContent = "";
          codeEl.appendChild(tpl.content);
        }

        pre.parentNode.insertBefore(wrap, pre);
        wrap.appendChild(bar);
        wrap.appendChild(pre);
      });

      if (hasAnyAnsi) {
        const tc = container.querySelector(".nsc-thread-container");
        if (tc) tc.classList.add("is-wide");
      }

      // Highlight @currentUser mentions unmistakably (including parent comment floor)
      const myName = this.state.user && this.state.user.signedIn ? String(this.state.user.username || "").trim() : "";
      if (myName) {
        const myLower = myName.toLowerCase();
        container.querySelectorAll(".nsc-prose").forEach((prose) => {
          let mentionedMe = false;
          prose.querySelectorAll("a").forEach((a) => {
            const txt = (a.textContent || "").trim().toLowerCase();
            if (txt === `@${myLower}` || txt === `@${myLower}:`) {
              a.classList.add("nsc-mention-me");
              mentionedMe = true;
            }
          });
          // Also catch bare @username text not wrapped in <a>
          if (!mentionedMe && (prose.textContent || "").toLowerCase().includes(`@${myLower}`)) {
            const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
            const matches = [];
            let node;
            while ((node = walker.nextNode())) {
              if (node.parentElement && node.parentElement.closest("pre, code, a.nsc-mention-me")) continue;
              if ((node.nodeValue || "").toLowerCase().includes(`@${myLower}`)) matches.push(node);
            }
            const escapedName = myName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const re = new RegExp(`(@${escapedName})(?![a-zA-Z0-9_])`, "gi");
            for (const tn of matches) {
              const parts = (tn.nodeValue || "").split(re);
              if (parts.length <= 1) continue;
              const frag = document.createDocumentFragment();
              for (const part of parts) {
                if (part.toLowerCase() === `@${myLower}`) {
                  const sp = document.createElement("span");
                  sp.className = "nsc-mention-me";
                  sp.textContent = part;
                  frag.appendChild(sp);
                  mentionedMe = true;
                } else if (part) {
                  frag.appendChild(document.createTextNode(part));
                }
              }
              tn.parentNode.replaceChild(frag, tn);
            }
          }
          if (mentionedMe) {
            const msg = prose.closest(".nsc-msg");
            if (msg && !msg.classList.contains("is-mentioning-me")) {
              msg.classList.add("is-mentioning-me");
              const authorBar = msg.querySelector(".nsc-msg-author");
              if (authorBar && !authorBar.querySelector(".nsc-mention-me-badge")) {
                const badge = document.createElement("span");
                badge.className = "nsc-mention-me-badge";
                badge.textContent = "@我";
                authorBar.appendChild(badge);
              }
            }
          }
        });
      }

      // Hydrate NodeSeek inline polls (nsapp://vote?id=N)
      if (!container.classList.contains("nsc-modal-preview") && !container.closest(".nsc-modal-preview")) {
        this.hydratePolls(container);
      }
    }

    hydratePolls(container) {
      if (!container || !ns.api || !ns.api.fetchVoteInfo) return;
      const targets = [];

      // 1) Sanitized <a data-nsapp-vote="N"> or <a>nsapp://vote?id=N</a>
      container.querySelectorAll("[data-nsapp-vote], .nsc-prose a").forEach((el) => {
        if (el.closest(".nsc-poll-card, .nsc-poll-preview-pill, pre, code")) return;
        let vid = Number(el.getAttribute("data-nsapp-vote") || 0);
        if (!vid) {
          const m = (el.textContent || "").trim().match(/^nsapp:\/\/vote\?id=(\d+)$/i);
          if (m) vid = Number(m[1]);
        }
        if (vid > 0) targets.push({ node: el, voteId: vid });
      });

      // 2) Bare text nodes containing nsapp://vote?id=N
      container.querySelectorAll(".nsc-prose").forEach((prose) => {
        const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
        const textNodes = [];
        let node;
        while ((node = walker.nextNode())) {
          if (!node.nodeValue || !/nsapp:\/\/vote\?id=\d+/i.test(node.nodeValue)) continue;
          if (node.parentElement && node.parentElement.closest("pre, code, a, .nsc-poll-card, .nsc-poll-preview-pill, [data-nsapp-vote]")) continue;
          textNodes.push(node);
        }
        for (const tn of textNodes) {
          const re = /nsapp:\/\/vote\?id=(\d+)/gi;
          const val = tn.nodeValue || "";
          let last = 0;
          let m;
          const frag = document.createDocumentFragment();
          const localCards = [];
          while ((m = re.exec(val)) !== null) {
            if (m.index > last) frag.appendChild(document.createTextNode(val.slice(last, m.index)));
            const vid = Number(m[1]);
            const ph = document.createElement("span");
            ph.setAttribute("data-nsapp-vote-inline", String(vid));
            frag.appendChild(ph);
            localCards.push({ node: ph, voteId: vid });
            last = m.index + m[0].length;
          }
          if (!localCards.length) continue;
          if (last < val.length) frag.appendChild(document.createTextNode(val.slice(last)));
          tn.parentNode.replaceChild(frag, tn);
          targets.push(...localCards);
        }
      });

      if (!targets.length) return;
      if (!this._pollManualLoaded) this._pollManualLoaded = new Set();
      const autoLoadedIds = new Set();
      const MAX_AUTO_POLLS = 5;

      for (const { node, voteId } of targets) {
        if (!node.parentNode) continue;
        const card = document.createElement("div");
        card.className = "nsc-poll-card";
        card.dataset.voteId = String(voteId);
        node.replaceWith(card);

        const shouldAutoLoad =
          autoLoadedIds.has(voteId) ||
          autoLoadedIds.size < MAX_AUTO_POLLS ||
          this._pollManualLoaded.has(voteId);
        if (shouldAutoLoad) {
          autoLoadedIds.add(voteId);
          this.loadPollCard(card, voteId, false);
        } else {
          card.innerHTML = `
            <div class="nsc-poll-loading">
              <span>投票 #${voteId}（单页超过 ${MAX_AUTO_POLLS} 个投票已按需折叠）</span>
              <div class="nsc-poll-foot-actions">
                <button type="button" class="nsc-btn sm" data-action="load-poll" data-vote-id="${voteId}">加载投票</button>
                <button type="button" class="nsc-btn ghost sm" data-action="open-native-post">原站查看</button>
              </div>
            </div>
          `;
        }
      }
    }

    async loadPollCard(card, voteId, force = false, notify = false) {
      if (!card || !voteId) return;
      if (!force && ns.api.getCachedVote) {
        const cached = ns.api.getCachedVote(voteId);
        if (cached) {
          this.renderPollCard(card, cached);
          return;
        }
      }
      card.innerHTML = `<div class="nsc-poll-loading"><span>正在加载投票 #${voteId}...</span></div>`;
      try {
        const info = await ns.api.fetchVoteInfo(voteId, force);
        if (!card.isConnected) return;
        this.renderPollCard(card, info);
        if (notify) this.toast("投票状态已刷新", "success");
      } catch (err) {
        if (!card.isConnected) return;
        const msg = esc((err && err.message) || "加载失败");
        if (notify) this.toast((err && err.message) || "刷新失败", "error");
        card.innerHTML = `
          <div class="nsc-poll-error">
            <span>投票 #${voteId} 暂不可用：${msg}</span>
            <div class="nsc-poll-foot-actions">
              <button type="button" class="nsc-btn sm" data-action="retry-poll" data-vote-id="${voteId}">重试</button>
              <button type="button" class="nsc-btn ghost sm" data-action="open-native-post">原站投票</button>
            </div>
          </div>
        `;
      }
    }

    renderPollCard(card, info) {
      if (!card || !info) return;
      if (!this._pollDataMap) this._pollDataMap = new Map();
      if (!this._pollSelections) this._pollSelections = new Map();
      this._pollDataMap.set(info.id, info);

      const signedIn = Boolean(this.state.user && this.state.user.signedIn);
      const canVote = signedIn && !info.hasVoted && !info.locked && info.items.length > 0;
      const selected = this._pollSelections.get(info.id) || new Set();
      const total = info.totalVotes >= 0 ? info.totalVotes : 0;

      const tags = [];
      tags.push(`<span class="nsc-poll-tag">${info.multiple ? (info.maxChoices > 1 && info.maxChoices < info.items.length ? `多选(最多${info.maxChoices})` : "多选") : "单选"}</span>`);
      if (info.isPublic === true) tags.push(`<span class="nsc-poll-tag">公开</span>`);
      else if (info.isPublic === false) tags.push(`<span class="nsc-poll-tag">匿名</span>`);
      if (info.hasVoted) tags.push(`<span class="nsc-poll-tag is-voted"${info._rawKeys ? ` title="字段: ${esc(info._rawKeys)}${info._itemKeys ? ` | 选项: ${esc(info._itemKeys)}` : ""}"` : ""}>已投</span>`);
      if (info.locked) tags.push(`<span class="nsc-poll-tag is-locked">已结束</span>`);

      const optsHtml = info.items.length
        ? info.items
            .map((it) => {
              const isSelected = selected.has(it.id);
              const pct = info.showResults && total > 0 && it.count >= 0 ? Math.round((it.count / total) * 100) : 0;
              const statText = info.showResults && it.count >= 0 ? `${it.count} 票 · ${pct}%` : "";
              const barHtml = info.showResults && it.count >= 0 ? `<span class="nsc-poll-bar" style="width:${pct}%"></span>` : "";
              const checkHtml = `<span class="nsc-poll-check${info.multiple ? " is-multi" : ""}">${it.voted || isSelected ? "✓" : ""}</span>`;
              if (canVote) {
                return `
                  <button type="button" class="nsc-poll-opt is-selectable${isSelected ? " is-selected" : ""}" data-action="toggle-poll-opt" data-vote-id="${info.id}" data-item-id="${it.id}">
                    ${barHtml}
                    <span class="nsc-poll-opt-left">${checkHtml}<span class="nsc-poll-opt-text">${esc(it.text)}</span></span>
                    ${statText ? `<span class="nsc-poll-stat">${statText}</span>` : ""}
                  </button>
                `;
              }
              return `
                <div class="nsc-poll-opt${it.voted ? " is-voted" : ""}">
                  ${barHtml}
                  <span class="nsc-poll-opt-left">${info.hasVoted || info.locked ? checkHtml : ""}<span class="nsc-poll-opt-text">${esc(it.text)}</span></span>
                  ${statText ? `<span class="nsc-poll-stat">${statText}</span>` : ""}
                </div>
              `;
            })
            .join("")
        : `<div class="nsc-poll-loading"><span>暂无选项</span></div>`;

      const footParts = [];
      if (info.showResults && info.totalVotes >= 0) footParts.push(`共 ${info.totalVotes} 票`);
      if (info.voterCount > 0) footParts.push(`${info.voterCount} 人参与`);
      if (!signedIn && !info.locked) footParts.push("登录后可投票");
      else if (info.pendingSync) footParts.push("已提交，等待票数同步");
      else if (canVote && !info.showResults) footParts.push("投票后查看结果");
      if (info.deadline) footParts.push(`截止 ${esc(info.deadline.slice(0, 16).replace("T", " "))}`);

      card.innerHTML = `
        <div class="nsc-poll-head">
          <div class="nsc-poll-title">${esc(info.title)}</div>
          <div class="nsc-poll-tags">${tags.join("")}</div>
        </div>
        <div class="nsc-poll-options">${optsHtml}</div>
        <div class="nsc-poll-foot">
          <span>${footParts.join(" · ") || `投票 #${info.id}`}</span>
          <div class="nsc-poll-foot-actions">
            <button type="button" class="nsc-btn ghost sm" data-action="refresh-poll" data-vote-id="${info.id}" title="刷新投票结果">刷新</button>
            <button type="button" class="nsc-btn ghost sm" data-action="open-native-post" title="在原站查看投票详情/投票人">原站</button>
            ${canVote ? `<button type="button" class="nsc-btn primary sm" data-action="submit-poll" data-vote-id="${info.id}" ${selected.size ? "" : "disabled"}>提交投票</button>` : ""}
          </div>
        </div>
      `;
    }

    handlePollToggle(btn) {
      const card = btn.closest(".nsc-poll-card");
      const voteId = Number(btn.dataset.voteId || (card && card.dataset.voteId) || 0);
      const rawItemId = btn.dataset.itemId;
      const itemId = rawItemId !== undefined && rawItemId !== "" ? Number(rawItemId) : NaN;
      if (!card || !voteId || !Number.isFinite(itemId) || itemId < 0) return;
      const info = this._pollDataMap && this._pollDataMap.get(voteId);
      if (!info || info.hasVoted || info.locked) return;
      if (!this._pollSelections) this._pollSelections = new Map();
      const sel = this._pollSelections.get(voteId) || new Set();
      if (info.multiple) {
        if (sel.has(itemId)) {
          sel.delete(itemId);
        } else {
          if (info.maxChoices > 0 && sel.size >= info.maxChoices) {
            this.toast(`最多只能选择 ${info.maxChoices} 项`, "info");
            return;
          }
          sel.add(itemId);
        }
      } else {
        sel.clear();
        sel.add(itemId);
      }
      this._pollSelections.set(voteId, sel);
      this.renderPollCard(card, info);
    }

    async handlePollSubmit(btn) {
      const card = btn.closest(".nsc-poll-card");
      const voteId = Number(btn.dataset.voteId || (card && card.dataset.voteId) || 0);
      if (!card || !voteId) return;
      const sel = this._pollSelections && this._pollSelections.get(voteId);
      const ids = sel ? Array.from(sel) : [];
      if (!ids.length) {
        this.toast("请先选择投票选项", "info");
        return;
      }
      btn.disabled = true;
      btn.textContent = "提交中...";
      card.querySelectorAll(".nsc-poll-inline-err").forEach((el) => el.remove());
      try {
        const updated = await ns.api.submitVote(voteId, ids);
        this._pollSelections.delete(voteId);
        this.toast("投票成功", "success");
        if (updated && updated.items && updated.items.length) {
          this.renderPollCard(card, updated);
          if (updated.pendingSync) {
            setTimeout(() => {
              if (card.isConnected) {
                ns.api.fetchVoteInfo(voteId, true).then((fresh) => {
                  if (card.isConnected) this.renderPollCard(card, fresh);
                }).catch(() => {});
              }
            }, 1200);
          }
        } else {
          await this.loadPollCard(card, voteId, true);
        }
      } catch (err) {
        btn.disabled = false;
        btn.textContent = "提交投票";
        const msg = (err && err.message) || "投票失败，请尝试在原站投票";
        this.toast(msg, "error");
        const foot = card.querySelector(".nsc-poll-foot");
        if (foot) {
          const hint = document.createElement("div");
          hint.className = "nsc-poll-inline-err";
          const info = this._pollDataMap && this._pollDataMap.get(voteId);
          const diag = info && info._itemKeys ? `（选项字段: ${info._itemKeys}）` : "";
          hint.innerHTML = `<span>提交失败：${esc(msg)}</span><button type="button" class="nsc-btn sm" data-action="open-native-post" title="在原站完成投票${esc(diag)}">前往原站投票</button>`;
          foot.after(hint);
        }
      }
    }

    bindListScroll() {
      const listEl = this.rootEl.querySelector(".nsc-thread-list");
      if (!listEl || listEl.dataset.scrollBound) return;
      listEl.dataset.scrollBound = "1";
      let ticking = false;
      listEl.addEventListener(
        "scroll",
        () => {
          if (ticking || !this.prefs.autoLoad || !this.state.hasMore || this.state.listLoadingMore || this.state.listLoading) return;
          ticking = true;
          setTimeout(() => {
            ticking = false;
            if (this.prefs.autoLoad && this.state.hasMore && !this.state.listLoadingMore && !this.state.listLoading) {
              if (listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 220) this.loadList(true);
            }
          }, 140);
        },
        { passive: true }
      );
    }

    bindDetailScroll() {
      const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
      if (!scroller || scroller.dataset.scrollBound) return;
      scroller.dataset.scrollBound = "1";
      const progBar = this.rootEl.querySelector("#nsc-prog-bar");
      const updateProgress = () => {
        if (!progBar) return;
        const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        const pct = max > 0 ? Math.min(100, Math.max(0, (scroller.scrollTop / max) * 100)) : 0;
        progBar.style.width = `${pct.toFixed(1)}%`;
      };
      updateProgress();
      let ticking = false;
      scroller.addEventListener(
        "scroll",
        () => {
          updateProgress();
          if (ticking || this.state.rightMode !== "post" || !this.prefs.autoLoad || !this.state.post || this.state.postLoadingMore || this.state.postLoading) return;
          if (this.state.postMaxLoadedPage >= this.state.post.totalPages) return;
          ticking = true;
          setTimeout(() => {
            ticking = false;
            if (this.state.rightMode === "post" && this.prefs.autoLoad && this.state.post && !this.state.postLoadingMore && this.state.postMaxLoadedPage < this.state.post.totalPages) {
              if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 280) {
                this.loadPost(this.state.post.id, this.state.postMaxLoadedPage + 1, true);
              }
            }
          }, 160);
        },
        { passive: true }
      );
    }

    render() {
      if (!this.rootEl.querySelector(".nsc-sidebar")) {
        this.rootEl.innerHTML = `
          <aside class="nsc-sidebar"></aside>
          <section class="nsc-list-col"></section>
          <main class="nsc-detail-col"></main>
        `;
      }
      this.rootEl.classList.toggle("mobile-detail", this.state.mobileDetail);
      this.renderSidebar();
      this.renderList(false);
      this.renderDetail(false);
      this.renderPopover();
      this.renderModal();
    }

    renderSidebar() {
      const el = this.rootEl.querySelector(".nsc-sidebar");
      if (!el) return;
      const u = this.state.user;
      const unread = this.state.unread.total || 0;
      const blCount = (this.prefs.blacklist || []).length;
      const themeLabel = this.prefs.theme === "system" ? "系统" : this.prefs.theme === "light" ? "浅色" : "深色";
      const checkedToday = this.prefs.lastCheckinDate === ns.beijingToday();

      const navCollapse = this.state.navCollapse || {};
      const wsCollapsed = Boolean(navCollapse.workspace);
      const psCollapsed = Boolean(navCollapse.personal);

      const catsHTML = ns.CATEGORIES.map((c) => {
        const active = this.state.view === "feed" && this.state.category === c.slug;
        return `<button type="button" class="nsc-nav-item ${active ? "active" : ""}" data-action="cat" data-slug="${c.slug}">
          <span class="nav-left"><span class="nav-cat-ico">${I.catIcon ? I.catIcon(c.slug, 14) : `<span class="nsc-cat-dot" style="background:${c.dot}"></span>`}</span><span>${esc(c.name)}</span></span>
        </button>`;
      }).join("");

      const rankText = u.signedIn && u.rank !== null && u.rank !== undefined ? `Lv${u.rank}` : "";

      el.innerHTML = `
        <div class="nsc-brand-row">
          <div class="nsc-brand">
            <span class="nsc-brand-name">NodeSeek Desk</span>
            <span class="nsc-brand-badge" title="当前版本 v${esc(ns.APP_VERSION || "2.4.0")}">v${esc(ns.APP_VERSION || "2.4.0")}</span>
          </div>
          <button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="折叠侧边栏">${I.sidebar(15)}</button>
        </div>

        <div class="nsc-sidebar-actions">
          <button type="button" class="nsc-new-btn" data-action="new-post">${I.plus(15)}<span>新建主题</span></button>
          <button type="button" class="nsc-search-trigger" data-action="open-search">
            <span class="left">${I.search(13)}<span>搜索 / 命令...</span></span>
            <span class="nsc-kbd">Ctrl K</span>
          </button>
        </div>

        <div class="nsc-nav-scroll nsc-scroll">
          <button type="button" class="nsc-nav-group-btn ${wsCollapsed ? "collapsed" : ""}" data-action="toggle-nav-group" data-group="workspace">
            <span>Workspace · 板块</span>
            ${I.chevronDown ? I.chevronDown(12) : ""}
          </button>
          ${wsCollapsed ? "" : catsHTML}

          <button type="button" class="nsc-nav-group-btn ${psCollapsed ? "collapsed" : ""}" data-action="toggle-nav-group" data-group="personal">
            <span>Personal · 个人</span>
            ${I.chevronDown ? I.chevronDown(12) : ""}
          </button>
          ${
            psCollapsed
              ? ""
              : `<button type="button" class="nsc-nav-item ${this.state.view === "notifications" ? "active" : ""}" data-action="view-notifications">
            <span class="nav-left">${I.bell(14)}<span>通知中心</span></span>
            ${unread > 0 ? `<span class="nsc-badge-count">${unread > 99 ? "99+" : unread}</span>` : ""}
          </button>
          <button type="button" class="nsc-nav-item ${this.state.view === "collections" ? "active" : ""}" data-action="view-collections">
            <span class="nav-left">${I.bookmark(14)}<span>官方收藏</span></span>
          </button>
          <button type="button" class="nsc-nav-item ${this.state.view === "history" ? "active" : ""}" data-action="view-history">
            <span class="nav-left">${I.history(14)}<span>浏览历史</span></span>
          </button>
          <button type="button" class="nsc-nav-item" data-action="open-filter-center" data-tab="keywords">
            <span class="nav-left">${I.shield(14)}<span>过滤与拉黑</span></span>
            ${blCount > 0 ? `<span class="nsc-mono" style="font-size:10.5px;color:var(--fg-muted)">${blCount}</span>` : ""}
          </button>
          <button type="button" class="nsc-nav-item" data-action="checkin" title="当前模式：${this.prefs.autoCheckinMode === "random" ? "随机鸡腿" : "固定 +5 鸡腿"}（点击立即签到）">
            <span class="nav-left">${I.checkCircle(14)}<span>${checkedToday ? "今日已签到" : "每日签到"}</span></span>
            <span class="nsc-mono" style="font-size:10.5px;color:${checkedToday ? "var(--accent)" : "var(--fg-muted)"}">${checkedToday ? "已签" : this.prefs.autoCheckinMode === "random" ? "随机" : "+5"}</span>
          </button>`
          }
        </div>

        <div class="nsc-sidebar-footer">
          <div class="nsc-footer-tools">
            <button type="button" class="nsc-tool-btn" data-action="toggle-theme" title="切换主题（深色/浅色/跟随系统）">${this.prefs.theme === "light" ? I.sun(13) : I.moon(13)}<span>${themeLabel}</span></button>
            <button type="button" class="nsc-tool-btn" data-action="open-settings" title="设置">${I.settings(13)}<span>设置</span></button>
            <button type="button" class="nsc-tool-btn" data-action="switch-original" title="切回原站 (Alt+O)">${I.swap(13)}<span>原站</span></button>
          </div>
          <div class="nsc-user-card" data-action="open-self-popover" data-popover-trigger="self" title="点击展开账号浮窗">
            ${
              u.signedIn && u.avatar
                ? `<img class="nsc-avatar" src="${esc(u.avatar)}" alt="" referrerpolicy="no-referrer">`
                : `<div class="nsc-avatar">${u.signedIn ? esc(initialLetter(u.username)) : I.user(14)}</div>`
            }
            <div class="nsc-user-meta">
              <div style="display:flex;align-items:center;gap:5px;min-width:0">
                <span class="nsc-user-name">${u.signedIn ? esc(u.username) : "未登录 · 点击"}</span>
                ${rankText ? `<span class="${lvBadgeClass(u.rank)}">${rankText}</span>` : ""}
              </div>
              <div class="nsc-user-sub">${u.signedIn ? `${u.coin ? `${u.coin} 鸡腿` : `UID ${u.uid}`}${u.regDays ? ` · ${u.regDays}天` : ""}` : "reuse browser session"}</div>
            </div>
          </div>
        </div>
      `;
    }

    renderLoadMore() {
      const box = this.rootEl.querySelector(".nsc-load-more");
      if (!box) return;
      if (this.state.listLoadingMore) {
        box.textContent = "正在加载更多帖子...";
      } else if (this.state.hasMore) {
        box.innerHTML = `<button type="button" class="nsc-btn sm" data-action="load-more-list">加载更多（第 ${this.state.page + 1} 页）</button>`;
      } else if (this.state.items.length > 0) {
        box.textContent = `已加载全部 ${this.state.items.length} 条`;
      } else {
        box.textContent = "";
      }
    }

    buildThreadItemHTML(it, visited, myRank, colQ) {
      const blocked = this.isBlacklisted(it.authorUID, it.author);
      const muteKw = this.matchMuteKeyword(it);
      if ((blocked || muteKw) && !this._revealedIds.has(Number(it.id))) {
        if (this.prefs.muteMode === "hide") return "";
        const reason = blocked ? `已拉黑用户 ${it.author}` : `匹配屏蔽词 [${muteKw}]`;
        return `<div class="nsc-folded-row"><span>${esc(reason)}</span><button type="button" class="nsc-btn ghost sm" data-action="reveal-item" data-id="${it.id}">查看</button></div>`;
      }
      const friend = this.getFriend(it.authorUID, it.author);
      const active = this.state.rightMode === "post" && Number(this.state.postId) === Number(it.id);
      const isVisited = visited.has(`post:${it.id}`) || visited.has(String(it.id));
      const isLocked = it.reqRank > 0 && it.reqRank > myRank;
      const isHL = this.isHighlighted(it);
      const snippet = colQ && this.state.colSnippets ? this.state.colSnippets[it.id] || "" : "";
      const cls = [
        "nsc-thread-item",
        active ? "active" : "",
        isVisited ? "is-visited" : "",
        isLocked ? "is-locked" : "",
        isHL ? "is-highlighted" : ""
      ]
        .filter(Boolean)
        .join(" ");
      return `<div class="${cls}" role="button" tabindex="0" data-action="open-post" data-id="${it.id}" data-page="1">
        <div class="nsc-thread-title">${it.isPinned ? '<span class="nsc-pin-tag">PIN</span>' : ""}${it.reqRank > 0 ? `<span class="nsc-lock-badge">${I.lock(9)}Lv${it.reqRank}</span>` : ""}${colQ ? this.highlightText(it.title, this.state.colQuery) : esc(it.title)}</div>
        ${snippet ? `<div class="nsc-thread-excerpt">${this.highlightText(snippet, this.state.colQuery)}</div>` : ""}
        <div class="nsc-thread-meta">
          <span class="nsc-meta-left">
            <span class="nsc-cat-tag">${esc(it.categoryName)}</span>
            ${
              it.authorUID
                ? `<button type="button" class="nsc-list-author-btn" data-action="open-user-popover" data-popover-trigger="user" data-uid="${it.authorUID}" data-name="${esc(it.author)}" data-avatar="${esc(it.avatar || "")}" title="查看 ${esc(it.author)} 的主页、主题与评论">${esc(it.author)}</button>`
                : `<span>${esc(it.author)}</span>`
            }
            ${friend ? `<span class="nsc-friend-badge">${I.star(9)}${esc(friend.note)}</span>` : ""}
          </span>
          <span class="nsc-meta-right">
            ${
              it.source !== "local" && it.source !== "rss"
                ? `<span class="nsc-stat" title="${Number(it.views || 0)} 次浏览">${I.eye(11)}${fmtCount(it.views)}</span><span class="nsc-stat" title="${Number(it.replies || 0)} 条评论">${I.message(11)}${fmtCount(it.replies)}</span>`
                : it.replies
                ? `<span class="nsc-stat" title="${Number(it.replies)} 条评论">${I.message(11)}${fmtCount(it.replies)}</span>`
                : ""
            }
            ${it.timeText ? `<span>${esc(it.timeText)}</span>` : ""}
          </span>
        </div>
      </div>`;
    }

    appendListItems(newItems) {
      const listEl = this.rootEl.querySelector(".nsc-thread-list");
      const loadMoreEl = listEl && listEl.querySelector(".nsc-load-more");
      if (!listEl || !loadMoreEl) {
        this.renderList(true);
        return;
      }
      const visited = getVisitedSet();
      const myRank = this.state.user.signedIn && this.state.user.rank !== null ? Number(this.state.user.rank) : 99;
      const colQ = this.state.view === "collections" ? String(this.state.colQuery || "").trim().toLowerCase() : "";
      const visible = colQ
        ? newItems.filter((it) => {
            if (String(it.title || "").toLowerCase().includes(colQ)) return true;
            if (this.state.colMode === "body" && this.state.colSnippets && this.state.colSnippets[it.id]) return true;
            return false;
          })
        : newItems;
      const html = visible.map((it) => this.buildThreadItemHTML(it, visited, myRank, colQ)).join("");
      if (html) loadMoreEl.insertAdjacentHTML("beforebegin", html);
    }

    updateListPager() {
      const pager = this.rootEl.querySelector(".nsc-pager");
      if (!pager) return;
      const prev = pager.querySelector('[data-action="list-prev"]');
      const next = pager.querySelector('[data-action="list-next"]');
      const label = pager.querySelector("span");
      if (prev) prev.disabled = this.state.page <= 1;
      if (next) next.disabled = !this.state.hasMore;
      if (label) label.textContent = `${this.state.items.length} 条 · P${this.state.page}`;
    }

    renderList(preserveScroll = false) {
      const el = this.rootEl.querySelector(".nsc-list-col");
      if (!el) return;
      this.rootEl.classList.toggle("mobile-detail", this.state.mobileDetail);

      const oldList = el.querySelector(".nsc-thread-list");
      const savedTop = preserveScroll && oldList ? oldList.scrollTop : 0;

      let title = ns.categoryName(this.state.category);
      if (this.state.view === "search") title = `搜索: ${this.state.query}`;
      else if (this.state.view === "collections") title = "官方收藏";
      else if (this.state.view === "history") title = "浏览历史";
      else if (this.state.view === "notifications") title = "通知中心";

      const tabsHTML =
        this.state.view === "notifications"
          ? `<div class="nsc-tabs">
              <button type="button" class="nsc-tab ${this.state.notifTab === "reply" ? "active" : ""}" data-action="notif-tab" data-tab="reply">回复${this.state.unread.reply > 0 ? `<span class="nsc-tab-badge">${this.state.unread.reply}</span>` : ""}</button>
              <button type="button" class="nsc-tab ${this.state.notifTab === "at" ? "active" : ""}" data-action="notif-tab" data-tab="at">@我${this.state.unread.at > 0 ? `<span class="nsc-tab-badge">${this.state.unread.at}</span>` : ""}</button>
              <button type="button" class="nsc-tab ${this.state.notifTab === "message" ? "active" : ""}" data-action="notif-tab" data-tab="message">私信${this.state.unread.message > 0 ? `<span class="nsc-tab-badge">${this.state.unread.message}</span>` : ""}</button>
              <button type="button" class="nsc-tab" data-action="mark-all-read" title="全部标为已读">全部已读</button>
            </div>`
          : this.state.view === "collections"
          ? `<div class="nsc-col-search-bar">
              <div class="nsc-col-search-row">
                <input id="nsc-col-search-input" class="nsc-input" type="search" value="${esc(this.state.colQuery || "")}" placeholder="${this.state.colMode === "body" ? "搜索收藏标题与正文（Enter 开始）" : "筛选收藏标题..."}">
                ${this.state.colQuery ? `<button type="button" class="nsc-btn ghost icon-only" style="width:28px;height:28px" data-action="col-clear" title="清除">${I.close(13)}</button>` : ""}
                <button type="button" class="nsc-btn primary sm" data-action="col-search-go" ${this.state.colSearching ? "disabled" : ""}>${this.state.colMode === "body" ? "搜正文" : "搜索"}</button>
              </div>
              <div class="nsc-col-search-meta">
                <div class="modes">
                  <button type="button" class="nsc-btn sm ${this.state.colMode !== "body" ? "active" : "ghost"}" style="height:22px;padding:0 7px;font-size:11px" data-action="col-mode" data-mode="title">仅标题</button>
                  <button type="button" class="nsc-btn sm ${this.state.colMode === "body" ? "active" : "ghost"}" style="height:22px;padding:0 7px;font-size:11px" data-action="col-mode" data-mode="body">含正文</button>
                  ${this.state.hasMore ? `<button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 7px;font-size:11px" data-action="col-load-all" ${this.state.colSearching ? "disabled" : ""}>拉取全部</button>` : ""}
                </div>
                <span id="nsc-col-progress">${esc(this.state.colProgress || "")}</span>
              </div>
            </div>`
          : "";

      const noticeHTML = this.state.listNotice ? `<div class="nsc-notice-bar"><span>${esc(this.state.listNotice)}</span></div>` : "";
      const visited = getVisitedSet();
      const myRank = this.state.user.signedIn && this.state.user.rank !== null ? Number(this.state.user.rank) : 99;

      let bodyHTML = "";
      if (this.state.listLoading) {
        bodyHTML = `<div class="nsc-skeleton"></div>`.repeat(8);
      } else if (!this.state.items.length) {
        bodyHTML = `<div class="nsc-empty" style="height:260px"><p style="margin:0">暂无内容</p></div>`;
      } else if (this.state.view === "notifications") {
        bodyHTML = this.state.items
          .map((it) => {
            const actorUid = Number(it.actorUID || it.peerUID || 0);
            const actorHTML = actorUid
              ? `<button type="button" class="nsc-list-author-btn" data-action="open-user-popover" data-popover-trigger="user" data-uid="${actorUid}" data-name="${esc(it.actor)}" title="查看 ${esc(it.actor)} 的主页、主题与评论">${esc(it.actor)}</button>`
              : esc(it.actor);
            return `<div class="nsc-thread-item ${!it.read ? "unread" : ""}" role="button" tabindex="0" data-action="open-post" data-id="${it.postId}" data-page="${it.page || 1}" data-floor="${it.floor || 0}" data-notif-id="${it.rawId || 0}" data-notif-kind="${esc(it.kind || this.state.notifTab)}" data-peer-uid="${it.peerUID || 0}" data-actor="${esc(it.actor)}">
              <div class="nsc-thread-title">${!it.read ? '<span class="nsc-unread-pill">未读</span>' : ""}${actorHTML} · ${esc(it.title)}</div>
              ${it.excerpt ? `<div class="nsc-thread-excerpt">${esc(it.excerpt)}</div>` : ""}
              <div class="nsc-thread-meta">
                <span class="nsc-meta-left">${it.kind === "message" ? (it.postId > 0 ? `<button type="button" class="nsc-dm-quick-jump" data-action="open-dm-target" data-post-id="${it.postId}" data-page="${it.page || 1}" data-floor="${it.floor || 0}" data-notif-id="${it.rawId || 0}" title="一键跳转原帖${it.floor > 0 ? ` #${it.floor} 楼` : ""}">${it.floor > 0 ? `看 #${it.floor}` : "看帖"}</button>` : '<span class="nsc-cat-tag">私信</span>') : it.floor ? `<span class="nsc-mono">#${it.floor}</span>` : ""}</span>
                <span class="nsc-meta-right">${esc(it.createdAt)}</span>
              </div>
            </div>`;
          })
          .join("");
      } else {
        const colQ = this.state.view === "collections" ? String(this.state.colQuery || "").trim().toLowerCase() : "";
        const visibleItems = colQ
          ? this.state.items.filter((it) => {
              if (String(it.title || "").toLowerCase().includes(colQ)) return true;
              if (this.state.colMode === "body" && this.state.colSnippets && this.state.colSnippets[it.id]) return true;
              return false;
            })
          : this.state.items;
        if (!visibleItems.length) {
          bodyHTML = `<div class="nsc-empty" style="height:220px"><p style="margin:0">${colQ ? "没有匹配的收藏" : "暂无内容"}</p></div>`;
        } else {
        bodyHTML = visibleItems.map((it) => this.buildThreadItemHTML(it, visited, myRank, colQ)).join("");
        }
      }

      const showPager = this.state.view !== "notifications" && this.state.view !== "history";

      el.innerHTML = `
        <div class="nsc-list-header">
          <div class="nsc-list-title-wrap">
            ${this.prefs.sidebarCollapsed ? `<button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="展开侧边栏">${I.sidebar(14)}</button>` : ""}
            <span class="nsc-list-title">${esc(title)}</span>
            <span class="nsc-source-pill ${this.state.listSource === "rss" ? "rss" : ""}" data-action="toggle-source" style="cursor:pointer" title="点击切换数据源模式">${esc(this.state.listSource)}</span>
          </div>
          <div class="nsc-list-actions">
            <button type="button" class="nsc-btn ghost icon-only" data-action="refresh-list" title="刷新 (R)">${I.refresh(13)}</button>
          </div>
        </div>
        ${tabsHTML}
        ${noticeHTML}
        <div class="nsc-thread-list nsc-scroll">
          ${bodyHTML}
          ${showPager && !this.state.listLoading ? `<div class="nsc-load-more"></div>` : ""}
        </div>
        ${
          showPager
            ? `<div class="nsc-pager">
                <button type="button" class="nsc-btn sm" data-action="list-prev" ${this.state.page <= 1 ? "disabled" : ""}>上一页</button>
                <span>${this.state.items.length} 条 · P${this.state.page}</span>
                <button type="button" class="nsc-btn sm" data-action="list-next" ${!this.state.hasMore ? "disabled" : ""}>下一页</button>
              </div>`
            : ""
        }
        <div class="nsc-resize-handle" data-resize="list" title="拖拽调整宽度，双击重置"></div>
      `;

      this.renderLoadMore();
      this.bindListScroll();
      const colInp = el.querySelector("#nsc-col-search-input");
      if (colInp && !colInp.dataset.enterBound) {
        colInp.dataset.enterBound = "1";
        colInp.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            if (this.state.colMode === "body") this.runCollectionBodySearch();
            else this.renderList(false);
          }
        });
      }
      if (preserveScroll) {
        const nextList = el.querySelector(".nsc-thread-list");
        if (nextList) nextList.scrollTop = savedTop;
      }
    }

    renderPostLoadMore() {
      const box = this.rootEl.querySelector(".nsc-post-load-more");
      if (!box || !this.state.post) return;
      if (this.state.postLoadingMore) {
        box.textContent = "正在加载后续楼层...";
      } else if (this.state.postMaxLoadedPage < this.state.post.totalPages) {
        box.innerHTML = `<button type="button" class="nsc-btn sm" data-action="load-more-comments">加载第 ${this.state.postMaxLoadedPage + 1} / ${this.state.post.totalPages} 页回复</button>`;
      } else {
        box.textContent = this.state.post.comments.length ? `已显示全部 ${this.state.post.comments.length} 条楼层` : "";
      }
    }

    renderProfileView(el) {
      const pr = this.state.profile;
      if (!pr) return;
      const info = pr.info;
      const name = (info && info.username) || pr.username;
      const avatar = (info && info.avatar) || `${ns.BASE_URL}/avatar/${pr.uid}.png`;
      const isSelf = this.state.user.signedIn && this.state.user.uid === pr.uid;
      const isBlocked = this.isBlacklisted(pr.uid, name);
      const friend = this.getFriend(pr.uid, name);

      let listHTML = "";
      if (pr.tab === "readme") {
        listHTML =
          info && info.readme
            ? `<div class="nsc-profile-readme nsc-prose">${ns.renderSimpleMarkdown(info.readme)}</div>`
            : `<div class="nsc-empty" style="height:180px"><p style="margin:0">该用户未设置个人简介</p></div>`;
      } else if (pr.loading) {
        listHTML = `<div class="nsc-skeleton" style="height:70px"></div>`.repeat(5);
      } else if (pr.error) {
        listHTML = `<div class="nsc-notice-bar" style="border-radius:9px;border:1px solid var(--border)">${esc(pr.error)}</div>`;
      } else if (!pr.items.length) {
        listHTML = `<div class="nsc-empty" style="height:180px"><p style="margin:0">暂无记录</p></div>`;
      } else if (pr.tab === "comments") {
        listHTML = pr.items
          .map(
            (it) => `<button type="button" class="nsc-profile-item" data-action="open-post" data-id="${it.postId}" data-page="${it.page || 1}" data-floor="${it.floor || 0}">
              <div class="nsc-profile-item-title">${esc(it.title)}</div>
              ${it.excerpt ? `<div class="nsc-profile-item-excerpt">${esc(it.excerpt)}</div>` : ""}
              <div class="nsc-profile-item-meta">
                ${it.floor ? `<span>#${it.floor}</span>` : ""}
                <span>${esc(it.createdAt)}</span>
              </div>
            </button>`
          )
          .join("");
      } else {
        listHTML = pr.items
          .map(
            (it) => `<button type="button" class="nsc-profile-item" data-action="open-post" data-id="${it.id || it.postId}" data-page="1">
              <div class="nsc-profile-item-title">${it.rank > 0 ? `<span class="nsc-lock-badge">${I.lock(9)}Lv${it.rank}</span>` : ""}${esc(it.title)}</div>
              <div class="nsc-profile-item-meta">
                ${it.categoryName ? `<span class="nsc-cat-tag">${esc(it.categoryName)}</span>` : ""}
                <span>${esc(it.createdAt || it.timeText || "")}</span>
              </div>
            </button>`
          )
          .join("");
      }

      const showPager = pr.tab !== "readme" && (pr.page > 1 || pr.hasMore);

      el.innerHTML = `
        <div class="nsc-detail-header">
          <div class="nsc-crumb">
            <button type="button" class="nsc-btn ghost icon-only nsc-mobile-back" data-action="mobile-back">${I.arrowLeft(14)}</button>
            ${this.prefs.sidebarCollapsed ? `<button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="展开侧边栏">${I.sidebar(14)}</button>` : ""}
            <button type="button" class="nsc-btn ghost icon-only" data-action="toggle-list-col" title="${this.prefs.listCollapsed ? "展开列表 (Alt+L)" : "收起列表 (Alt+L)"}">${I.panelList ? I.panelList(14) : I.sidebar(14)}</button>
            <span>space</span><span>/</span><strong>${esc(name)}</strong>
          </div>
          <div class="nsc-detail-toolbar">
            <button type="button" class="nsc-btn sm" data-action="profile-native">${I.external(13)}<span>原站主页</span></button>
          </div>
        </div>
        <div class="nsc-detail-scroll nsc-scroll">
          <div class="nsc-profile-wrap">
            <div class="nsc-profile-banner">
              <div class="nsc-profile-top">
                <img class="nsc-profile-avatar" src="${esc(avatar)}" alt="" referrerpolicy="no-referrer">
                <div class="nsc-profile-info">
                  <div class="nsc-profile-name-row">
                    <span class="nsc-profile-name">${esc(name)}</span>
                    ${info ? `<span class="${lvBadgeClass(info.rank)}">Lv${info.rank}</span>` : ""}
                    ${friend ? `<span class="nsc-friend-badge">${I.star(10)}${esc(friend.note)}</span>` : ""}
                    ${isBlocked ? `<span class="nsc-lock-badge" style="color:var(--danger);background:var(--danger-soft)">已拉黑</span>` : ""}
                  </div>
                  <div class="nsc-profile-sub">
                    <span>UID ${pr.uid}</span>
                    ${info && info.joinedDate ? `<span>${I.calendar(12)} ${esc(info.joinedDate)} 加入</span>` : ""}
                    ${info && info.regDays >= 0 ? `<span style="color:var(--accent)">已注册 ${info.regDays} 天</span>` : ""}
                  </div>
                </div>
                ${
                  !isSelf
                    ? `<div class="nsc-profile-actions">
                        <button type="button" class="nsc-btn sm ${friend ? "active" : ""}" data-action="profile-open-note">${I.star(12)}<span>${friend ? "改备注" : "关注"}</span></button>
                        <button type="button" class="nsc-btn sm ${isBlocked ? "danger" : ""}" data-action="profile-toggle-block">${I.ban(12)}<span>${isBlocked ? "取消拉黑" : "拉黑"}</span></button>
                      </div>`
                    : ""
                }
              </div>

              <div class="nsc-profile-stats-grid">
                <div class="nsc-profile-stat"><div class="val">${info ? `Lv${info.rank}` : "..."}</div><div class="lbl">等级</div></div>
                <div class="nsc-profile-stat"><div class="val">${info ? info.regDays : "..."}</div><div class="lbl">注册天数</div></div>
                <div class="nsc-profile-stat"><div class="val">${info ? info.coin : "..."}</div><div class="lbl">鸡腿</div></div>
                <button type="button" class="nsc-profile-stat ${pr.tab === "discussions" ? "active" : ""}" data-action="profile-tab" data-tab="discussions" title="点击查看全部主题"><div class="val">${info ? info.nPost : "..."}</div><div class="lbl">主题</div></button>
                <button type="button" class="nsc-profile-stat ${pr.tab === "comments" ? "active" : ""}" data-action="profile-tab" data-tab="comments" title="点击查看全部评论"><div class="val">${info ? info.nComment : "..."}</div><div class="lbl">评论</div></button>
              </div>

              ${info && info.bio ? `<div class="nsc-profile-bio">${esc(info.bio)}</div>` : ""}
            </div>

            <div class="nsc-profile-tabs">
              <button type="button" class="nsc-btn sm ${pr.tab === "discussions" ? "active" : "ghost"}" data-action="profile-tab" data-tab="discussions">主题${info && info.nPost ? ` (${info.nPost})` : ""}</button>
              <button type="button" class="nsc-btn sm ${pr.tab === "comments" ? "active" : "ghost"}" data-action="profile-tab" data-tab="comments">评论${info && info.nComment ? ` (${info.nComment})` : ""}</button>
              ${info && info.readme ? `<button type="button" class="nsc-btn sm ${pr.tab === "readme" ? "active" : "ghost"}" data-action="profile-tab" data-tab="readme">简介</button>` : ""}
              ${isSelf ? `<button type="button" class="nsc-btn sm ${pr.tab === "collections" ? "active" : "ghost"}" data-action="profile-tab" data-tab="collections">收藏</button>` : ""}
            </div>

            ${listHTML}

            ${
              showPager
                ? `<div class="nsc-floor-pager">
                    <button type="button" class="nsc-btn sm" data-action="profile-page" data-page="${pr.page - 1}" ${pr.page <= 1 ? "disabled" : ""}>上一页</button>
                    <span>第 ${pr.page} 页</span>
                    <button type="button" class="nsc-btn sm" data-action="profile-page" data-page="${pr.page + 1}" ${!pr.hasMore ? "disabled" : ""}>下一页</button>
                  </div>`
                : ""
            }
          </div>
        </div>
      `;
      this.enhanceProse(el);
    }

    renderDetail(preserveScroll = false) {
      const el = this.rootEl.querySelector(".nsc-detail-col");
      if (!el) return;

      if (this.state.rightMode === "dm" && this.state.activeDM) {
        const dm = this.state.activeDM;
        const hasTargetPost = Number(dm.postId || 0) > 0;
        const targetLabel = dm.floor > 0 ? `查看评论 #${dm.floor}` : "查看原帖";
        const linkedUID = Number(dm.linkedUserUID || 0);
        const linkedName = dm.linkedUserName || (linkedUID ? `UID ${linkedUID}` : "");
        const showLinkedUserBtn = linkedUID > 0 && linkedUID !== Number(dm.peerUID || 0);
        el.innerHTML = `
          <div class="nsc-detail-header">
            <div class="nsc-crumb">
              <button type="button" class="nsc-btn ghost icon-only nsc-mobile-back" data-action="mobile-back">${I.arrowLeft(14)}</button>
              <span>message</span><span>/</span><strong>${esc(dm.actor || "私信会话")}</strong>
            </div>
            <div class="nsc-detail-toolbar">
              ${showLinkedUserBtn ? `<button type="button" class="nsc-btn sm" data-action="open-user-popover" data-popover-trigger="user" data-uid="${linkedUID}" data-name="${esc(linkedName)}">${I.user(13)}<span>${esc(linkedName)}</span></button>` : ""}
              ${dm.peerUID && !dm.isSystem ? `<button type="button" class="nsc-btn sm" data-action="open-user-popover" data-popover-trigger="user" data-uid="${dm.peerUID}" data-name="${esc(dm.actor || "")}">${I.user(13)}<span>对方资料</span></button>` : ""}
              ${hasTargetPost ? `<button type="button" class="nsc-btn primary sm" data-action="open-dm-target" data-post-id="${dm.postId}" data-page="${dm.page || 1}" data-floor="${dm.floor || 0}">${I.link(13)}<span>${targetLabel}</span></button>` : `<button type="button" class="nsc-btn primary sm" data-action="open-native-dm" data-peer-uid="${dm.peerUID || 0}">${I.external(13)}<span>打开完整对话并回复</span></button>`}
            </div>
          </div>
          <div class="nsc-detail-scroll nsc-scroll">
            <div class="nsc-dm-wrap">
              <div class="nsc-dm-card">
                <div class="nsc-msg-head" style="margin-bottom:0">
                  <div class="nsc-msg-author">
                    ${
                      dm.peerUID
                        ? `<img class="nsc-avatar" src="${esc(ns.BASE_URL + "/avatar/" + dm.peerUID + ".png")}" alt="" referrerpolicy="no-referrer">`
                        : `<span class="nsc-avatar">${esc(initialLetter(dm.actor))}</span>`
                    }
                    <div>
                      <div style="font-size:14.5px;font-weight:600">${esc(dm.actor || "私信会话")}</div>
                      <div class="nsc-floor-badge">${dm.peerUID ? `UID ${dm.peerUID} · ` : ""}${esc(dm.createdAt || "")}</div>
                    </div>
                  </div>
                </div>
                <div class="nsc-dm-bubble nsc-prose">${dm.contentHTML || `<p>${esc(dm.excerpt || "（无消息预览）")}</p>`}</div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;gap:8px;flex-wrap:wrap">
                  <span style="font-size:12px;color:var(--fg-muted)">${hasTargetPost ? "点击文中链接或右侧按钮可直接在工作台跳转。" : "该私信已同步标记为已读。"}</span>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    ${hasTargetPost ? `<button type="button" class="nsc-btn ghost sm" data-action="open-native-dm" data-peer-uid="${dm.peerUID || 0}">${I.external(12)}<span>原站私信</span></button><button type="button" class="nsc-btn primary sm" data-action="open-dm-target" data-post-id="${dm.postId}" data-page="${dm.page || 1}" data-floor="${dm.floor || 0}">${I.link(13)}<span>${targetLabel}</span></button>` : `<button type="button" class="nsc-btn primary sm" data-action="open-native-dm" data-peer-uid="${dm.peerUID || 0}">${I.reply(13)}<span>前往原站回复私信</span></button>`}
                  </div>
                </div>
              </div>
            </div>
          </div>
        `;
        this.enhanceProse(el);
        return;
      }

      if (this.state.rightMode === "profile" && this.state.profile) {
        this.renderProfileView(el);
        return;
      }

      const oldScroller = el.querySelector(".nsc-detail-scroll");
      const savedTop = preserveScroll && oldScroller ? oldScroller.scrollTop : 0;

      if (this.state.rightMode === "empty" || !this.state.postId) {
        el.innerHTML = `
          <div class="nsc-detail-header">
            <div class="nsc-crumb">
              ${this.prefs.sidebarCollapsed ? `<button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="展开侧边栏">${I.sidebar(14)}</button>` : ""}
              <button type="button" class="nsc-btn ghost icon-only" data-action="toggle-list-col" title="${this.prefs.listCollapsed ? "展开列表 (Alt+L)" : "收起列表 (Alt+L)"}">${I.panelList ? I.panelList(14) : I.sidebar(14)}</button>
              <span>nodeseek</span><span>/</span><strong>${esc(this.state.category)}</strong>
            </div>
            <div class="nsc-detail-toolbar">
              <button type="button" class="nsc-btn sm" data-action="switch-original">${I.external(13)}<span>切回原站</span></button>
            </div>
          </div>
          <div class="nsc-empty">
            <div class="nsc-empty-icon">${I.message(22)}</div>
            <h2>NodeSeek Desk</h2>
            <p>支持无限浏览全部帖子、应用内个人主页与注册天数、固定 +5 自动签到、拉黑与关键词过滤、Callout 与快捷回复。</p>
            <div class="nsc-shortcut-grid">
              <span class="nsc-shortcut-pill"><span class="nsc-kbd">Ctrl K</span> 搜索/命令</span>
              <span class="nsc-shortcut-pill"><span class="nsc-kbd">J / K</span> 上下帖</span>
              <span class="nsc-shortcut-pill"><span class="nsc-kbd">Alt L</span> 收起列表</span>
              <span class="nsc-shortcut-pill"><span class="nsc-kbd">Alt N</span> 发新帖</span>
              <span class="nsc-shortcut-pill"><span class="nsc-kbd">R</span> 刷新</span>
              <span class="nsc-shortcut-pill"><span class="nsc-kbd">Alt O</span> 切回原站</span>
            </div>
          </div>
        `;
        return;
      }

      if (this.state.postLoading) {
        el.innerHTML = `
          <div class="nsc-detail-header">
            <div class="nsc-crumb">
              <button type="button" class="nsc-btn ghost icon-only nsc-mobile-back" data-action="mobile-back">${I.arrowLeft(14)}</button>
              ${this.prefs.sidebarCollapsed ? `<button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="展开侧边栏">${I.sidebar(14)}</button>` : ""}
              <button type="button" class="nsc-btn ghost icon-only" data-action="toggle-list-col" title="${this.prefs.listCollapsed ? "展开列表 (Alt+L)" : "收起列表 (Alt+L)"}">${I.panelList ? I.panelList(14) : I.sidebar(14)}</button>
              <span>loading #${this.state.postId}...</span>
            </div>
          </div>
          <div class="nsc-detail-scroll nsc-scroll">
            <div class="nsc-thread-container">
              <div class="nsc-skeleton" style="height:36px;width:72%"></div>
              <div class="nsc-skeleton" style="height:180px;margin-top:16px"></div>
              <div class="nsc-skeleton" style="height:96px;margin-top:12px"></div>
            </div>
          </div>
        `;
        return;
      }

      if (this.state.postError || !this.state.post) {
        el.innerHTML = `
          <div class="nsc-detail-header">
            <div class="nsc-crumb">
              <button type="button" class="nsc-btn ghost icon-only nsc-mobile-back" data-action="mobile-back">${I.arrowLeft(14)}</button>
              ${this.prefs.sidebarCollapsed ? `<button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="展开侧边栏">${I.sidebar(14)}</button>` : ""}
              <button type="button" class="nsc-btn ghost icon-only" data-action="toggle-list-col" title="${this.prefs.listCollapsed ? "展开列表 (Alt+L)" : "收起列表 (Alt+L)"}">${I.panelList ? I.panelList(14) : I.sidebar(14)}</button>
              <span>#${this.state.postId}</span>
            </div>
            <div class="nsc-detail-toolbar">
              <button type="button" class="nsc-btn sm" data-action="open-native-post">${I.external(13)} 原站打开</button>
            </div>
          </div>
          <div class="nsc-empty">
            <h2>无法加载该帖子</h2>
            <p>${esc(this.state.postError || "可能是网络异常或需要原站验证权限")}</p>
            <button type="button" class="nsc-btn primary" data-action="open-native-post">在原站打开</button>
          </div>
        `;
        return;
      }

      const p = this.state.post;
      const isAuthor =
        this.state.user.signedIn &&
        ((this.state.user.uid > 0 && this.state.user.uid === p.authorUID) ||
          (this.state.user.username && this.state.user.username === p.author));

      let comments = this.prefs.onlyOP ? p.comments.filter((c) => c.isOP) : p.comments.slice();
      if (this.prefs.commentOrder === "desc") comments.reverse();

      const commentsHTML = comments
        .map((c) => {
          const blocked = this.isBlacklisted(c.authorUID, c.author);
          if (blocked && !this._revealedFloors.has(c.floor)) {
            if (this.prefs.muteMode === "hide") return "";
            return `<div class="nsc-blocked-comment"><span>已拉黑用户 ${esc(c.author)} 的回复（#${c.floor}）</span><button type="button" class="nsc-btn ghost sm" data-action="reveal-floor" data-floor="${c.floor}">临时查看</button></div>`;
          }
          const friend = this.getFriend(c.authorUID, c.author);
          const isMyReply = this.state.user.signedIn && this.state.user.uid > 0 && Number(c.authorUID) === Number(this.state.user.uid);
          return `<article class="nsc-msg" id="nsc-floor-${c.floor}">
            <div class="nsc-msg-head">
              <div class="nsc-msg-author">
                <button type="button" class="nsc-author-trigger" data-action="open-user-popover" data-popover-trigger="user" data-uid="${c.authorUID || 0}" data-name="${esc(c.author)}" data-avatar="${esc(c.avatar || "")}">
                  ${
                    c.avatar
                      ? `<img class="nsc-avatar sm" src="${esc(c.avatar)}" alt="" referrerpolicy="no-referrer">`
                      : `<span class="nsc-avatar sm">${esc(initialLetter(c.author))}</span>`
                  }
                  <span>${esc(c.author)}</span>
                  ${renderLvBadge(null, c.authorUID)}
                </button>
                ${friend ? `<span class="nsc-friend-badge">${I.star(9)}${esc(friend.note)}</span>` : ""}
                ${c.isOP ? '<span class="nsc-op-badge">OP</span>' : ""}
                <button type="button" class="nsc-floor-badge" data-action="copy-floor-link" data-floor="${c.floor}" title="点击复制 #${c.floor} 楼直链">#${c.floor}</button>
                <span class="nsc-floor-badge" title="${esc(c.createdAt)}">${esc(c.timeShort || c.createdAt)}</span>
              </div>
              <div class="nsc-msg-actions">
                <button type="button" class="nsc-vote-btn" data-action="vote-comment" data-kind="like" data-cid="${c.commentId || 0}" data-pid="${p.id}" title="加鸡腿（消耗鸡腿）">🍗${this.buildVoteCountHTML(c.likes)}</button>
                <button type="button" class="nsc-vote-btn" data-action="vote-comment" data-kind="upvote" data-cid="${c.commentId || 0}" data-pid="${p.id}" title="赞同">${I.thumbsUp(12)}${this.buildVoteCountHTML(c.upvotes)}</button>
                <button type="button" class="nsc-vote-btn" data-action="vote-comment" data-kind="dislike" data-cid="${c.commentId || 0}" data-pid="${p.id}" title="反对">${I.thumbsDown(12)}${this.buildVoteCountHTML(c.dislikes)}</button>
                ${isMyReply ? `<button type="button" class="nsc-btn ghost icon-only" style="width:26px;height:26px" data-action="open-native-floor" data-floor="${c.floor}" title="在原站编辑/删除此评论">${I.edit(12)}</button>` : ""}
                <button type="button" class="nsc-btn ghost icon-only" style="width:26px;height:26px" data-action="copy-floor-link" data-floor="${c.floor}" title="复制 #${c.floor} 楼直链">${I.link(12)}</button>
                <button type="button" class="nsc-btn ghost sm" data-action="quote-floor" data-floor="${c.floor}" data-author="${esc(c.author)}" title="引用回复">${I.reply(13)} 回复</button>
              </div>
            </div>
            <div class="nsc-prose">${c.contentHTML}</div>
          </article>`;
        })
        .join("");

      const floorPager =
        p.totalPages > 1
          ? `<div class="nsc-floor-pager">
              <button type="button" class="nsc-btn sm" data-action="post-page" data-page="${p.page - 1}" ${p.page <= 1 ? "disabled" : ""}>上一页</button>
              <button type="button" class="nsc-btn ghost sm nsc-mono" data-action="jump-post-page" title="点击输入页码跳转">${this.state.postMaxLoadedPage} / ${p.totalPages}</button>
              <button type="button" class="nsc-btn sm" data-action="post-page" data-page="${this.state.postMaxLoadedPage + 1}" ${this.state.postMaxLoadedPage >= p.totalPages ? "disabled" : ""}>下一页</button>
            </div>`
          : "";

      const opFriend = this.getFriend(p.authorUID, p.author);
      const opVotes = p.opVotes || { likes: 0, upvotes: 0, dislikes: 0 };

      el.innerHTML = `
        <div class="nsc-detail-header">
          <div class="nsc-crumb">
            <button type="button" class="nsc-btn ghost icon-only nsc-mobile-back" data-action="mobile-back">${I.arrowLeft(14)}</button>
            ${this.prefs.sidebarCollapsed ? `<button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="展开侧边栏">${I.sidebar(14)}</button>` : ""}
            <button type="button" class="nsc-btn ghost icon-only" data-action="toggle-list-col" title="${this.prefs.listCollapsed ? "展开列表 (Alt+L)" : "收起列表 (Alt+L)"}">${I.panelList ? I.panelList(14) : I.sidebar(14)}</button>
            <span>${esc(p.categoryName)}</span>
            <span>/</span>
            <strong>#${p.id}</strong>
          </div>
          <div class="nsc-detail-toolbar">
            <button type="button" class="nsc-btn sm ${this.prefs.onlyOP ? "active" : ""}" data-action="toggle-only-op">只看楼主</button>
            <button type="button" class="nsc-btn sm ${this.prefs.commentOrder === "desc" ? "active" : ""}" data-action="toggle-comment-order" title="切换评论顺序">${I.sort(12)}<span>${this.prefs.commentOrder === "desc" ? "倒序" : "正序"}</span></button>
            <button type="button" class="nsc-btn sm ${p.collected ? "active" : ""}" data-action="toggle-collect" title="同步官方收藏">${p.collected ? I.bookmarkFill(13) : I.bookmark(13)}<span>${p.collected ? "已收藏" : "收藏"}${p.collectionCount > 0 ? ` ${p.collectionCount}` : ""}</span></button>
            <button type="button" class="nsc-btn ghost icon-only ${this.state.postFilterOpen ? "active" : ""}" data-action="toggle-post-filter" title="在已加载楼层中搜索关键词">${I.search(13)}</button>
            ${isAuthor ? `<button type="button" class="nsc-btn sm" data-action="edit-post" title="编辑帖子">${I.edit(13)} 编辑</button>` : ""}
            <button type="button" class="nsc-btn ghost icon-only" data-action="copy-post-link" title="复制链接">${I.copy(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="refresh-post" title="刷新帖子">${I.refresh(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="open-native-post" title="在原站打开（举报/管理/原站功能）">${I.external(13)}</button>
          </div>
        </div>
        <div class="nsc-read-progress"><div id="nsc-prog-bar"></div></div>

        <div class="nsc-detail-scroll nsc-scroll">
          <div class="nsc-thread-container">
            ${p.fallbackNotice ? `<div class="nsc-notice-bar" style="margin-bottom:16px;border-radius:9px;border:1px solid var(--border)">${esc(p.fallbackNotice)}</div>` : ""}

            <header class="nsc-post-head">
              <h1 class="nsc-post-h1">${esc(p.title)}</h1>
              <div class="nsc-post-byline">
                <span class="nsc-cat-tag">${esc(p.categoryName)}</span>
                ${p.rank > 0 ? `<span class="nsc-lock-badge" style="margin-right:0">${I.lock(9)} 阅读 ≥ Lv${p.rank}</span>` : ""}
                <span class="nsc-stat nsc-mono" title="${Number(p.views || 0)} 次浏览">${I.eye(12)}${fmtCount(p.views)}</span>
                <span class="nsc-stat nsc-mono" title="${Number(p.replies || 0)} 条评论">${I.message(12)}${fmtCount(p.replies)}</span>
                <span class="nsc-mono">${esc(p.publishedAt || "")}</span>
              </div>
            </header>

            ${
              p.page === 1 || p.contentHTML
                ? `<article class="nsc-msg op">
                    <div class="nsc-msg-head">
                      <div class="nsc-msg-author">
                        <button type="button" class="nsc-author-trigger" data-action="open-user-popover" data-popover-trigger="user" data-uid="${p.authorUID || 0}" data-name="${esc(p.author || "楼主")}" data-avatar="${esc(p.avatar || "")}">
                          ${
                            p.avatar
                              ? `<img class="nsc-avatar sm" src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer">`
                              : `<span class="nsc-avatar sm">${esc(initialLetter(p.author))}</span>`
                          }
                          <span>${esc(p.author || "楼主")}</span>
                          ${renderLvBadge(null, p.authorUID)}
                        </button>
                        ${opFriend ? `<span class="nsc-friend-badge">${I.star(9)}${esc(opFriend.note)}</span>` : ""}
                        <span class="nsc-op-badge">OP</span>
                        <button type="button" class="nsc-floor-badge" data-action="copy-post-link" title="点击复制主楼链接">#0</button>
                      </div>
                      <div class="nsc-msg-actions">
                        <button type="button" class="nsc-vote-btn" data-action="vote-comment" data-kind="like" data-cid="${p.opCommentId || 0}" data-pid="${p.id}" title="给楼主加鸡腿（消耗鸡腿）">🍗${this.buildVoteCountHTML(opVotes.likes)}</button>
                        <button type="button" class="nsc-vote-btn" data-action="vote-comment" data-kind="upvote" data-cid="${p.opCommentId || 0}" data-pid="${p.id}" title="赞同">${I.thumbsUp(12)}${this.buildVoteCountHTML(opVotes.upvotes)}</button>
                        <button type="button" class="nsc-vote-btn" data-action="vote-comment" data-kind="dislike" data-cid="${p.opCommentId || 0}" data-pid="${p.id}" title="反对">${I.thumbsDown(12)}${this.buildVoteCountHTML(opVotes.dislikes)}</button>
                        ${isAuthor ? `<button type="button" class="nsc-btn ghost icon-only" style="width:26px;height:26px" data-action="edit-post" title="编辑主楼">${I.edit(12)}</button>` : ""}
                        <button type="button" class="nsc-btn ghost icon-only" style="width:26px;height:26px" data-action="copy-post-link" title="复制帖子直链">${I.link(12)}</button>
                        <button type="button" class="nsc-btn ghost sm" data-action="quote-floor" data-floor="0" data-author="${esc(p.author || "楼主")}" title="引用回复楼主">${I.reply(13)} 回复</button>
                      </div>
                    </div>
                    <div class="nsc-prose">${p.contentHTML || "<p><em>（正文为空或需登录查看）</em></p>"}</div>
                  </article>`
                : ""
            }

            <div class="nsc-comments-header">
              <span>${comments.length} 条回复${this.prefs.onlyOP ? "（仅楼主）" : ""}</span>
              ${
                p.totalPages > 1
                  ? `<button type="button" class="nsc-floor-badge" data-action="jump-post-page" title="点击输入页码跳转">已加载 ${this.state.postMaxLoadedPage} / ${p.totalPages} 页</button>`
                  : `<span>已加载 ${this.state.postMaxLoadedPage} / ${p.totalPages} 页</span>`
              }
            </div>

            ${
              this.state.postFilterOpen
                ? `<div class="nsc-post-filter-bar">
                    ${I.search(13)}
                    <input id="nsc-post-filter-input" class="nsc-input" type="search" value="${esc(this.state.postFilter || "")}" placeholder="筛选已加载楼层中的关键词或用户名...">
                    <span id="nsc-post-filter-stat" class="nsc-mono" style="font-size:11px;color:var(--fg-muted);white-space:nowrap"></span>
                    <button type="button" class="nsc-btn ghost icon-only" style="width:24px;height:24px" data-action="clear-post-filter" title="清除">${I.close(12)}</button>
                  </div>`
                : ""
            }

            ${commentsHTML || `<p style="color:var(--fg-muted);font-size:13px;text-align:center;padding:18px 0">暂无符合条件的回复</p>`}
            <div class="nsc-load-more nsc-post-load-more"></div>
            ${floorPager}
          </div>
        </div>

        <div class="nsc-jump-bar">
          <button type="button" data-action="jump-top" title="回到顶部 (G)">${I.arrowUp(14)}</button>
          <button type="button" data-action="jump-floor" title="跳转到楼层">${I.hash ? I.hash(13) : "#"}</button>
          <button type="button" data-action="jump-bottom" title="跳到底部 (Shift+G)">${I.arrowDown(14)}</button>
        </div>

        <div class="nsc-composer-dock">
          <div class="nsc-composer" id="nsc-composer-box"></div>
        </div>
      `;

      this.enhanceProse(el);
      this.renderComposerState();
      this.renderPostLoadMore();
      this.bindDetailScroll();
      if (this.state.postFilterOpen && this.state.postFilter) this.applyPostFilterDOM();
      if (preserveScroll) {
        const nextScroller = el.querySelector(".nsc-detail-scroll");
        if (nextScroller) nextScroller.scrollTop = savedTop;
        this.hydrateLevelsForCurrentPost();
      }
    }

    renderComposerState() {
      const box = this.rootEl.querySelector("#nsc-composer-box");
      if (!box) return;
      const expanded = Boolean(this.state.composerExpanded || this.isComposerShouldStayOpen());
      box.classList.toggle("is-compact", !expanded);

      if (!expanded) {
        box.innerHTML = `
          <div class="nsc-composer-compact-row">
            <textarea id="nsc-reply-input" rows="1" placeholder="${this.state.user.signedIn ? "回复此主题...（支持拖拽 / 粘贴图片）" : "请先登录 NodeSeek 后回复..."}">${esc(this.state.replyText)}</textarea>
            <button type="button" class="nsc-send-btn" data-action="send-reply" ${this.state.replySending ? "disabled" : ""} title="发送回复">${I.arrowUp(15)}</button>
          </div>
        `;
        return;
      }

      const quoteHTML = this.state.replyQuote
        ? `<div class="nsc-quote-chip">回复 #${esc(this.state.replyQuote.floor)} @${esc(this.state.replyQuote.author)} <button type="button" data-action="clear-quote" title="取消引用">${I.close(12)}</button></div>`
        : "";
      const editorHTML = this.state.replyPreview
        ? `<div class="nsc-preview-box nsc-prose">${ns.renderSimpleMarkdown(this.state.replyText) || '<span style="color:var(--fg-muted)">预览为空</span>'}</div>`
        : `<textarea id="nsc-reply-input" placeholder="${this.state.user.signedIn ? "输入 Markdown 回复...（Ctrl+Enter 发送，支持 Ctrl+V 粘贴 / 拖拽图片）" : "请先登录 NodeSeek 后回复..."}">${esc(this.state.replyText)}</textarea>`;

      box.innerHTML = `
        ${quoteHTML}
        ${editorHTML}
        <div class="nsc-composer-bar">
          <div class="nsc-composer-tools">
            <button type="button" class="nsc-btn ghost sm ${this.state.replyPreview ? "active" : ""}" data-action="toggle-preview">${this.state.replyPreview ? "编辑" : "预览"}</button>
            <button type="button" class="nsc-btn ghost sm" data-action="open-sticker-picker" data-target="nsc-reply-input" data-popover-trigger="sticker-picker" title="表情与论坛贴图（所有人可见）">${I.smile(14)}<span>表情</span></button>
            <button type="button" class="nsc-btn ghost sm" data-action="open-quick-reply" data-popover-trigger="quick-reply" title="快捷回复">${I.zap(13)}<span>快捷</span></button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="bold" title="加粗 (Ctrl+B)">${I.bold(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="italic" title="斜体 (Ctrl+I)">${I.italic(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="strike" title="删除线 (Ctrl+Shift+X)">${I.strike(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="inline-code" title="行内代码">${I.code(14)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="code-block" title="代码块"><span class="nsc-mono" style="font-size:10px">{}</span></button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="callout" title="插入 Callout"><span class="nsc-mono" style="font-size:10px">!</span></button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="link" title="超链接 (Ctrl+K)">${I.link(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="undo" title="撤销 (Ctrl+Z)">${I.undo(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="pick-image" title="上传图片 (NodeImage)">${I.image(14)}</button>
          </div>
          <div style="display:flex;align-items:center">
            <span class="nsc-composer-hint">Ctrl+Enter</span>
            <button type="button" class="nsc-send-btn" data-action="send-reply" ${this.state.replySending ? "disabled" : ""} title="发送回复">${I.arrowUp(15)}</button>
          </div>
        </div>
      `;
    }

    positionPopover(popEl, rect, width = 276) {
      const pad = 10;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let left = rect.left;
      if (left + width > vw - pad) left = vw - width - pad;
      if (left < pad) left = pad;

      popEl.style.left = `${left}px`;
      if (rect.top > vh * 0.55) {
        popEl.style.bottom = `${Math.max(pad, vh - rect.top + 8)}px`;
        popEl.style.top = "auto";
      } else {
        popEl.style.top = `${Math.min(vh - pad - 240, rect.bottom + 8)}px`;
        popEl.style.bottom = "auto";
      }
    }

    renderPopover() {
      const p = this.state.popover;
      if (!p) {
        this.popoverHost.innerHTML = "";
        return;
      }

      if (p.type === "self") {
        const u = this.state.user;
        const checkedToday = this.prefs.lastCheckinDate === ns.beijingToday();
        const isRandom = this.prefs.autoCheckinMode === "random";
        const unread = this.state.unread.total || 0;
        const body = u.signedIn
          ? `
            <button type="button" class="nsc-pop-head is-clickable" data-pop-action="my-profile" title="点击打开我的主页">
              ${u.avatar ? `<img class="nsc-pop-avatar" src="${esc(u.avatar)}" alt="" referrerpolicy="no-referrer">` : `<div class="nsc-pop-avatar">${esc(initialLetter(u.username))}</div>`}
              <div style="min-width:0;flex:1">
                <div class="nsc-pop-name-row">
                  <span class="nsc-pop-name">${esc(u.username)}</span>
                  ${u.rank !== null && u.rank !== undefined ? `<span class="${lvBadgeClass(u.rank)}">Lv${u.rank}</span>` : ""}
                </div>
                <div class="nsc-pop-uid">UID ${u.uid || "-"}${u.regDays ? ` · 已注册 ${u.regDays} 天` : ""}</div>
              </div>
            </button>
            <div class="nsc-pop-stats">
              <div class="nsc-pop-stat"><div class="val">${u.regDays || "-"}</div><div class="lbl">注册天数</div></div>
              <button type="button" class="nsc-pop-stat" data-pop-action="open-filter-center" data-tab="checkin" title="查看签到日志"><div class="val">${u.coin || 0}</div><div class="lbl">鸡腿</div></button>
              <button type="button" class="nsc-pop-stat" data-pop-action="my-profile" title="查看我的全部主题"><div class="val">${u.nPost || "-"}</div><div class="lbl">主题</div></button>
            </div>
            <div class="nsc-pop-checkin-box">
              <div class="nsc-pop-checkin-label">
                <span>签到模式</span>
                <span class="nsc-mono" style="color:var(--accent)">${isRandom ? "随机" : "固定 +5"}</span>
              </div>
              <div class="nsc-seg" role="group" aria-label="签到模式选择">
                <button type="button" class="nsc-seg-btn ${!isRandom ? "active" : ""}" data-pop-action="set-checkin-mode" data-mode="fixed" aria-pressed="${!isRandom}">
                  <span class="nsc-seg-dot"></span>
                  <span>固定 +5</span>
                </button>
                <button type="button" class="nsc-seg-btn ${isRandom ? "active" : ""}" data-pop-action="set-checkin-mode" data-mode="random" aria-pressed="${isRandom}">
                  <span class="nsc-seg-dot"></span>
                  <span>随机</span>
                </button>
              </div>
              <button type="button" class="nsc-pop-checkin-action ${checkedToday ? "is-done" : ""}" data-pop-action="checkin-now">
                <span class="left">${I.checkCircle(14)}<span>${checkedToday ? "今日已签到" : "立即签到"}</span></span>
                <span class="hint">${checkedToday ? "重试" : isRandom ? "随机模式" : "+5 鸡腿"}</span>
              </button>
            </div>
            <div class="nsc-pop-menu">
              <button type="button" class="nsc-pop-item" data-pop-action="my-profile"><span class="left">${I.user(14)}<span>我的个人主页</span></span></button>
              <button type="button" class="nsc-pop-item" data-pop-action="open-collections"><span class="left">${I.bookmark(14)}<span>官方收藏</span></span></button>
              <button type="button" class="nsc-pop-item" data-pop-action="open-notifications"><span class="left">${I.bell(14)}<span>通知中心</span></span>${unread > 0 ? `<span class="nsc-pop-badge">${unread > 99 ? "99+" : unread}</span>` : ""}</button>
              <button type="button" class="nsc-pop-item" data-pop-action="open-filter-center" data-tab="checkin"><span class="left">${I.shield(14)}<span>过滤 / 拉黑 / 签到日志</span></span></button>
              <div class="nsc-pop-sep"></div>
              <button type="button" class="nsc-pop-item" data-pop-action="open-native-space" data-uid="${u.uid}"><span class="left">${I.external(14)}<span>打开原站主页</span></span></button>
            </div>
          `
          : `
            <div style="padding:6px 4px 10px">
              <div style="font-weight:600;margin-bottom:4px">未登录 NodeSeek</div>
              <div style="font-size:12px;color:var(--fg-muted)">登录后自动复用会话，支持每日自动签到(+5)、发帖回帖、主页与拉黑。</div>
            </div>
            <button type="button" class="nsc-btn primary" style="width:100%" data-pop-action="go-login">前往原站登录</button>
          `;
        this.popoverHost.innerHTML = `<div class="nsc-popover">${body}</div>`;
        this.positionPopover(this.popoverHost.firstElementChild, p.anchorRect, 276);
        return;
      }

      if (p.type === "user") {
        const info = p.info || null;
        const name = (info && info.username) || p.username;
        const avatar = (info && info.avatar) || p.avatar;
        const rank = info ? info.rank : null;
        const isBlocked = this.isBlacklisted(p.uid, name);
        const friend = this.getFriend(p.uid, name);
        this.popoverHost.innerHTML = `
          <div class="nsc-popover">
            ${
              p.uid
                ? `<button type="button" class="nsc-pop-head is-clickable" data-pop-action="user-profile" data-uid="${p.uid}" data-name="${esc(name)}" title="点击打开 ${esc(name)} 的主页">`
                : `<div class="nsc-pop-head">`
            }
              ${avatar ? `<img class="nsc-pop-avatar" src="${esc(avatar)}" alt="" referrerpolicy="no-referrer">` : `<div class="nsc-pop-avatar">${esc(initialLetter(name))}</div>`}
              <div style="min-width:0;flex:1">
                <div class="nsc-pop-name-row">
                  <span class="nsc-pop-name">${esc(name)}</span>
                  ${rank !== null ? `<span class="${lvBadgeClass(rank)}">Lv${rank}</span>` : ""}
                  ${friend ? `<span class="nsc-friend-badge">${I.star(9)}${esc(friend.note)}</span>` : ""}
                </div>
                <div class="nsc-pop-uid">${p.uid ? `UID ${p.uid}` : "loading..."}${info && info.regDays ? ` · 已注册 ${info.regDays} 天` : ""}</div>
              </div>
            ${p.uid ? `</button>` : `</div>`}
            <div class="nsc-pop-stats">
              <div class="nsc-pop-stat"><div class="val">${info ? info.regDays : "..."}</div><div class="lbl">注册天数</div></div>
              ${
                p.uid
                  ? `<button type="button" class="nsc-pop-stat" data-pop-action="user-profile" data-uid="${p.uid}" data-name="${esc(name)}" title="查看 ${esc(name)} 的全部主题"><div class="val">${info ? info.nPost : "..."}</div><div class="lbl">主题</div></button>
                     <button type="button" class="nsc-pop-stat" data-pop-action="user-comments" data-uid="${p.uid}" data-name="${esc(name)}" title="查看 ${esc(name)} 的全部评论"><div class="val">${info ? info.nComment : "..."}</div><div class="lbl">评论</div></button>`
                  : `<div class="nsc-pop-stat"><div class="val">${info ? info.nPost : "..."}</div><div class="lbl">主题</div></div>
                     <div class="nsc-pop-stat"><div class="val">${info ? info.nComment : "..."}</div><div class="lbl">评论</div></div>`
              }
            </div>
            ${info && info.bio ? `<div style="font-size:12px;color:var(--fg-secondary);padding:0 2px 8px;word-break:break-word">${esc(info.bio)}</div>` : ""}
            <div class="nsc-pop-menu">
              ${p.uid ? `<button type="button" class="nsc-pop-item" data-pop-action="user-profile" data-uid="${p.uid}" data-name="${esc(name)}"><span class="left">${I.user(14)}<span>查看完整主页 & 主题</span></span></button>` : ""}
              ${p.uid ? `<button type="button" class="nsc-pop-item" data-pop-action="user-comments" data-uid="${p.uid}" data-name="${esc(name)}"><span class="left">${I.message(14)}<span>查看 TA 的全部评论</span></span></button>` : ""}
              <button type="button" class="nsc-pop-item" data-pop-action="open-note-modal" data-uid="${p.uid}" data-name="${esc(name)}"><span class="left">${I.star(14)}<span>${friend ? "编辑关注备注" : "特别关注 / 备注"}</span></span></button>
              <button type="button" class="nsc-pop-item" data-pop-action="toggle-block-user" data-uid="${p.uid}" data-name="${esc(name)}" style="color:${isBlocked ? "var(--accent)" : "var(--danger)"}"><span class="left">${I.ban(14)}<span>${isBlocked ? "取消拉黑该用户" : "拉黑此用户"}</span></span></button>
              ${p.uid ? `<div class="nsc-pop-sep"></div><button type="button" class="nsc-pop-item" data-pop-action="open-native-space" data-uid="${p.uid}"><span class="left">${I.external(14)}<span>在原站打开主页</span></span></button>` : ""}
            </div>
          </div>`;
        this.positionPopover(this.popoverHost.firstElementChild, p.anchorRect, 276);
        return;
      }

      if (p.type === "sticker-picker") {
        this.popoverHost.style.zIndex = "2147483150";
        const tab = p.tab || "emoji";
        let body = "";
        if (tab === "emoji") {
          body = (ns.EMOJI_GROUPS || [])
            .map(
              (g) => `<div class="nsc-picker-group-title">${esc(g.name)}</div>
                <div class="nsc-emoji-grid">
                  ${g.items.map((em) => `<button type="button" class="nsc-emoji-btn" data-pop-action="picker-insert" data-value="${esc(em)}" data-keep-open="1">${em}</button>`).join("")}
                </div>`
            )
            .join("");
        } else if (tab === "kaomoji") {
          body = `<div class="nsc-kaomoji-grid">
            ${(ns.KAOMOJI || []).map((k) => `<button type="button" class="nsc-kaomoji-btn" data-pop-action="picker-insert" data-value="${esc(k)}">${esc(k)}</button>`).join("")}
          </div>`;
        } else if (tab === "custom") {
          const list = ns.getCustomStickers ? ns.getCustomStickers() : [];
          body = `
            <div style="display:flex;gap:5px;margin-bottom:8px">
              <input id="nsc-custom-sticker-url" class="nsc-input" style="padding:4px 7px;font-size:12px" placeholder="公开表情图直链 https://...">
              <input id="nsc-custom-sticker-name" class="nsc-input" style="width:72px;padding:4px 7px;font-size:12px" placeholder="名称">
              <button type="button" class="nsc-btn primary sm" data-pop-action="picker-add-custom">收藏</button>
            </div>
            <div class="nsc-sticker-grid">
              ${list
                .map(
                  (s) => `<div style="position:relative">
                    <button type="button" class="nsc-sticker-btn" style="width:100%" data-pop-action="picker-insert" data-value="${esc(`![${s.name}](${s.url})`)}" title="${esc(s.name)}">
                      <img src="${esc(s.url)}" alt="${esc(s.name)}" loading="lazy" referrerpolicy="no-referrer">
                    </button>
                    <button type="button" data-pop-action="picker-del-custom" data-url="${esc(s.url)}" style="position:absolute;top:-2px;right:-2px;width:15px;height:15px;border-radius:999px;border:none;background:var(--danger);color:#fff;font-size:10px;line-height:1;cursor:pointer" title="删除">×</button>
                  </div>`
                )
                .join("") || `<div style="grid-column:1/-1;color:var(--fg-muted);font-size:12px;text-align:center;padding:18px 0">添加公开图片直链后，插入为标准 Markdown，所有坛友都能直接看到</div>`}
            </div>`;
        } else {
          const grp = (ns.OFFICIAL_STICKER_GROUPS || []).find((g) => g.id === tab);
          if (grp) {
            body = `<div class="nsc-sticker-grid">
              ${grp.items
                .map(
                  (s) => `<button type="button" class="nsc-sticker-btn" data-pop-action="picker-insert" data-value="${esc(`:${s.name}:`)}" title="${esc(s.name)} (原站代码 :${esc(s.name)}:)">
                    <img src="${esc(s.url)}" alt="${esc(s.name)}" loading="lazy" referrerpolicy="no-referrer" data-fallback="${esc(s.fallbackUrl || "")}">
                  </button>`
                )
                .join("")}
            </div>
            <div class="nsc-field-hint" style="margin-top:8px">插入原站原生表情代码（如 :ac01:），发帖和评论与原站显示完全一致。</div>`;
          }
        }

        const tabs = [
          { id: "emoji", label: "Emoji" },
          ...(ns.OFFICIAL_STICKER_GROUPS || []).map((g) => ({ id: g.id, label: g.name })),
          { id: "kaomoji", label: "颜文字" },
          { id: "custom", label: "自定义" }
        ];
        this.popoverHost.innerHTML = `
          <div class="nsc-popover picker">
            <div class="nsc-picker-tabs">
              ${tabs.map((t) => `<button type="button" class="nsc-picker-tab ${tab === t.id ? "active" : ""}" data-pop-action="picker-tab" data-tab="${t.id}">${esc(t.label)}</button>`).join("")}
            </div>
            <div class="nsc-picker-scroll nsc-scroll">${body}</div>
          </div>`;

        // Auto fallback .png <-> .gif and hide non-existent sticker IDs cleanly
        this.popoverHost.querySelectorAll("img[data-fallback]").forEach((img) => {
          img.addEventListener("error", () => {
            const fb = img.dataset.fallback;
            if (fb && img.src !== fb) {
              img.dataset.fallback = "";
              img.src = fb;
              const btn = img.closest("button");
              if (btn && !btn.dataset.value?.startsWith(":")) btn.dataset.value = `![${img.alt}](${fb})`;
            } else {
              const btn = img.closest("button");
              if (btn) btn.style.display = "none";
            }
          });
        });
        this.positionPopover(this.popoverHost.firstElementChild, p.anchorRect, 356);
        return;
      }

      this.popoverHost.style.zIndex = "2147483080";
      if (p.type === "quick-reply") {
        const list = getQuickReplies();
        const rows = list
          .map(
            (it) => `<div class="nsc-pop-qr-row">
              <button type="button" class="nsc-pop-item" data-pop-action="qr-insert" data-text="${esc(it.text)}" title="${esc(it.text)}"><span class="text">${esc(it.title)}</span></button>
              ${!it.builtin ? `<button type="button" class="nsc-btn ghost icon-only" style="width:24px;height:24px" data-pop-action="qr-del" data-group="${esc(it.group)}" data-idx="${it.idx}" title="删除">${I.close(11)}</button>` : ""}
            </div>`
          )
          .join("");
        this.popoverHost.innerHTML = `
          <div class="nsc-popover wide">
            <div style="font-size:12.5px;font-weight:600;padding-bottom:6px;border-bottom:1px solid var(--border)">快捷回复（兼容 Nodeseek Pro）</div>
            <div class="nsc-pop-qr-list nsc-scroll">${rows}</div>
            <div style="display:flex;gap:6px;padding-top:6px;border-top:1px solid var(--border)">
              <input id="nsc-qr-new" class="nsc-input" style="padding:5px 8px;font-size:12.5px" placeholder="添加新的常用回复...">
              <button type="button" class="nsc-btn primary sm" data-pop-action="qr-add">添加</button>
            </div>
          </div>`;
        this.positionPopover(this.popoverHost.firstElementChild, p.anchorRect, 320);
      }
    }

    renderModal() {
      const m = this.state.modal;
      if (!m) {
        this.modalHost.innerHTML = "";
        return;
      }

      if (m.type === "lightbox") {
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop nsc-lightbox" data-modal-action="close">
            <img src="${esc(m.src)}" alt="" referrerpolicy="no-referrer">
          </div>`;
        return;
      }

      if (m.type === "search") {
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal" style="max-width:500px">
              <div class="nsc-modal-head">
                <span>搜索 & 命令面板</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body">
                <input id="nsc-modal-search" class="nsc-input" type="search" value="${esc(this.state.query)}" placeholder="输入关键词搜索帖子，或选择下方快捷命令..." autofocus>
                <div class="nsc-cmd-list">
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="checkin"><span class="left">${I.checkCircle(14)} 立即签到（固定 +5 鸡腿）</span><span class="hint">Attendance</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="new-post"><span class="left">${I.plus(14)} 新建主题</span><span class="hint">Alt+N</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="my-profile"><span class="left">${I.user(14)} 打开我的个人主页</span><span class="hint">Space</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="center"><span class="left">${I.shield(14)} 过滤、拉黑与签到日志</span><span class="hint">Manage</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="theme"><span class="left">${I.moon(14)} 切换深色 / 浅色 / 跟随系统</span><span class="hint">Theme</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="original"><span class="left">${I.swap(14)} 切回原站 NodeSeek</span><span class="hint">Alt+O</span></button>
                </div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="submit-search">搜索帖子</button>
              </div>
            </div>
          </div>`;
        const inp = this.modalHost.querySelector("#nsc-modal-search");
        if (inp) {
          inp.focus();
          inp.select();
          inp.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              this.modalHost.querySelector('[data-modal-action="submit-search"]').click();
            }
          });
        }
        return;
      }

      if (m.type === "note") {
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal" style="max-width:420px">
              <div class="nsc-modal-head">
                <span>关注与备注 · ${esc(m.name)}</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-field">
                  <label>备注标签（会显示在列表和楼层作者旁）</label>
                  <input id="nsc-note-input" class="nsc-input" value="${esc(m.note || "")}" placeholder="例如：大佬 / 靠谱卖家 / 拼车队友">
                </div>
              </div>
              <div class="nsc-modal-foot">
                ${this.getFriend(m.uid, m.name) ? `<button type="button" class="nsc-btn danger" data-modal-action="del-note">取消关注</button>` : ""}
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="save-note">保存</button>
              </div>
            </div>
          </div>`;
        return;
      }

      if (m.type === "center") {
        const tab = m.tab || "keywords";
        let body = "";
        if (tab === "keywords") {
          body = `
            <div class="nsc-field">
              <label>屏蔽关键词（逗号或换行分隔）</label>
              <textarea id="nsc-c-mute" class="nsc-textarea" style="min-height:80px" placeholder="例如：推广, 抽奖, 水贴">${esc(this.prefs.muteKeywords || "")}</textarea>
            </div>
            <div class="nsc-field">
              <label>屏蔽方式</label>
              <select id="nsc-c-mutemode" class="nsc-select">
                <option value="fold" ${this.prefs.muteMode !== "hide" ? "selected" : ""}>折叠提示（可临时展开）</option>
                <option value="hide" ${this.prefs.muteMode === "hide" ? "selected" : ""}>彻底隐藏</option>
              </select>
            </div>
            <div class="nsc-field">
              <label>高亮关键词（逗号或换行分隔，琥珀色左边框）</label>
              <textarea id="nsc-c-hl" class="nsc-textarea" style="min-height:70px" placeholder="例如：dmit, 瓦工, 免费">${esc(this.prefs.highlightKeywords || "")}</textarea>
            </div>
            <div style="display:flex;justify-content:flex-end">
              <button type="button" class="nsc-btn primary" data-modal-action="center-save-kw">保存关键词规则</button>
            </div>
          `;
        } else if (tab === "blacklist") {
          const list = Array.isArray(this.prefs.blacklist) ? this.prefs.blacklist : [];
          body = `
            <div style="display:flex;gap:8px">
              <input id="nsc-c-block-input" class="nsc-input" placeholder="输入用户名或 UID 后点击拉黑">
              <button type="button" class="nsc-btn danger" data-modal-action="center-add-block">拉黑</button>
            </div>
            <div class="nsc-entity-list">
              ${
                list.length
                  ? list
                      .map(
                        (b) => `<div class="nsc-entity-row">
                          <div><strong>${esc(b.name || `UID ${b.uid}`)}</strong><div class="meta">${b.uid ? `UID ${b.uid} · ` : ""}${esc(b.time || "")}</div></div>
                          <button type="button" class="nsc-btn sm" data-modal-action="center-unblock" data-uid="${b.uid || 0}" data-name="${esc(b.name || "")}">解除</button>
                        </div>`
                      )
                      .join("")
                  : `<div class="nsc-empty" style="height:120px"><p style="margin:0">暂无拉黑用户（点击任意用户头像也能一键拉黑）</p></div>`
              }
            </div>
          `;
        } else if (tab === "friends") {
          const list = Array.isArray(this.prefs.friends) ? this.prefs.friends : [];
          body = `
            <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px">
              <input id="nsc-c-friend-name" class="nsc-input" placeholder="用户名或 UID">
              <input id="nsc-c-friend-note" class="nsc-input" placeholder="备注标签">
              <button type="button" class="nsc-btn primary" data-modal-action="center-add-friend">添加</button>
            </div>
            <div class="nsc-entity-list">
              ${
                list.length
                  ? list
                      .map(
                        (f) => `<div class="nsc-entity-row">
                          <div style="display:flex;align-items:center;gap:8px"><strong>${esc(f.name)}</strong><span class="nsc-friend-badge">${I.star(9)}${esc(f.note)}</span></div>
                          <button type="button" class="nsc-btn ghost sm" data-modal-action="center-del-friend" data-uid="${f.uid || 0}" data-name="${esc(f.name || "")}">${I.trash(13)}</button>
                        </div>`
                      )
                      .join("")
                  : `<div class="nsc-empty" style="height:120px"><p style="margin:0">暂无特别关注用户</p></div>`
              }
            </div>
          `;
        } else if (tab === "checkin") {
          const logs = Array.isArray(this.prefs.checkinLogs) ? this.prefs.checkinLogs : [];
          const isRandom = this.prefs.autoCheckinMode === "random";
          body = `
            <div class="nsc-switch-row" style="flex-wrap:wrap">
              <div>
                <div style="font-size:13px;font-weight:500">自动签到：${this.prefs.autoCheckin ? "已开启" : "已关闭"} · 当前模式：${isRandom ? "随机鸡腿" : "固定 +5 鸡腿"}</div>
                <div class="nsc-field-hint" style="margin:2px 0 0">上次完成日期：${esc(this.prefs.lastCheckinDate || "尚未签到")}</div>
              </div>
              <div style="display:flex;align-items:center;gap:8px">
                <div class="nsc-seg" style="width:168px" role="group" aria-label="默认签到模式">
                  <button type="button" class="nsc-seg-btn ${!isRandom ? "active" : ""}" data-modal-action="center-set-checkin-mode" data-mode="fixed" aria-pressed="${!isRandom}">
                    <span class="nsc-seg-dot"></span><span>固定 +5</span>
                  </button>
                  <button type="button" class="nsc-seg-btn ${isRandom ? "active" : ""}" data-modal-action="center-set-checkin-mode" data-mode="random" aria-pressed="${isRandom}">
                    <span class="nsc-seg-dot"></span><span>随机</span>
                  </button>
                </div>
                <button type="button" class="nsc-btn primary sm" data-modal-action="center-retry-checkin">立即签到</button>
              </div>
            </div>
            <div class="nsc-entity-list">
              ${
                logs.length
                  ? logs
                      .map(
                        (l) => `<div class="nsc-entity-row">
                          <div><strong>${esc(l.msg || (l.ok ? "签到成功" : "记录"))}</strong><div class="meta">${esc(l.date)} ${esc(l.time || "")} · ${l.mode === "random" ? "随机" : "固定+5"}</div></div>
                          <span class="nsc-mono" style="color:${l.ok ? "var(--accent)" : "var(--fg-muted)"}">${l.gain ? `+${l.gain}` : "-"}</span>
                        </div>`
                      )
                      .join("")
                  : `<div class="nsc-empty" style="height:120px"><p style="margin:0">暂无签到记录</p></div>`
              }
            </div>
          `;
        }

        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal wide">
              <div class="nsc-modal-head">
                <span>过滤、拉黑与签到中心</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
              </div>
              <div class="nsc-center-tabs">
                <button type="button" class="nsc-center-tab ${tab === "keywords" ? "active" : ""}" data-modal-action="center-tab" data-tab="keywords">关键词</button>
                <button type="button" class="nsc-center-tab ${tab === "blacklist" ? "active" : ""}" data-modal-action="center-tab" data-tab="blacklist">黑名单 (${(this.prefs.blacklist || []).length})</button>
                <button type="button" class="nsc-center-tab ${tab === "friends" ? "active" : ""}" data-modal-action="center-tab" data-tab="friends">关注与备注 (${(this.prefs.friends || []).length})</button>
                <button type="button" class="nsc-center-tab ${tab === "checkin" ? "active" : ""}" data-modal-action="center-tab" data-tab="checkin">签到日志</button>
              </div>
              <div class="nsc-modal-body">${body}</div>
            </div>
          </div>`;
        return;
      }

      if (m.type === "new") {
        const mode = m.previewMode || "edit";
        const isFull = Boolean(m.fullscreen);
        const rankVal = Number(m.rank || 0);
        const catOpts = ns.CATEGORIES.filter((c) => c.slug !== "all")
          .map((c) => `<option value="${c.slug}" ${c.slug === m.category ? "selected" : ""}>${esc(c.name)}</option>`)
          .join("");
        const toolbarHTML = mode !== "preview" ? this.buildMdToolbarHTML("nsc-new-content", m.content || "") : "";
        const editorBodyHTML =
          mode === "preview"
            ? `<div id="nsc-new-preview" class="nsc-modal-preview nsc-prose"></div>`
            : mode === "split"
            ? `${toolbarHTML}<div class="nsc-editor-split">
                <textarea id="nsc-new-content" class="nsc-textarea" placeholder="支持 Markdown 与 > [!note] Callout 语法...">${esc(m.content || "")}</textarea>
                <div id="nsc-new-preview" class="nsc-modal-preview nsc-prose"></div>
              </div>`
            : `${toolbarHTML}<textarea id="nsc-new-content" class="nsc-textarea" placeholder="支持 Markdown 与 > [!note] Callout 语法...">${esc(m.content || "")}</textarea>`;
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal ${isFull ? "fullscreen" : mode === "split" ? "split" : "wide"}">
              <div class="nsc-modal-head">
                <span>新建主题（自动保存草稿）</span>
                <div style="display:flex;align-items:center;gap:4px">
                  <button type="button" class="nsc-btn ghost icon-only" data-modal-action="modal-toggle-fullscreen" title="${isFull ? "退出全屏" : "全屏编辑"}">${isFull ? I.minimize(14) : I.maximize(14)}</button>
                  <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
                </div>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-field">
                  <label>标题</label>
                  <input id="nsc-new-title" class="nsc-input" value="${esc(m.title || "")}" placeholder="输入主题标题">
                </div>
                <div class="nsc-field-row">
                  <div class="nsc-field">
                    <label>板块</label>
                    <select id="nsc-new-cat" class="nsc-select">${catOpts}</select>
                  </div>
                  <div class="nsc-field">
                    <label>阅读权限</label>
                    <select id="nsc-new-rank" class="nsc-select">
                      <option value="0" ${rankVal === 0 ? "selected" : ""}>公开（所有人可见）</option>
                      <option value="1" ${rankVal === 1 ? "selected" : ""}>Lv1+</option>
                      <option value="2" ${rankVal === 2 ? "selected" : ""}>Lv2+</option>
                      <option value="3" ${rankVal === 3 ? "selected" : ""}>Lv3+</option>
                      <option value="4" ${rankVal === 4 ? "selected" : ""}>Lv4+</option>
                      <option value="5" ${rankVal === 5 ? "selected" : ""}>Lv5+</option>
                      <option value="6" ${rankVal === 6 ? "selected" : ""}>Lv6+</option>
                      <option value="255" ${rankVal === 255 ? "selected" : ""}>仅自己可见</option>
                    </select>
                  </div>
                </div>
                <div class="nsc-field nsc-editor-field">
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;gap:8px;flex-wrap:wrap">
                    <div class="nsc-editor-mode-bar" role="group" aria-label="编辑模式">
                      <button type="button" class="nsc-editor-mode-btn ${mode === "edit" ? "active" : ""}" data-modal-action="modal-preview-mode" data-mode="edit">编辑</button>
                      <button type="button" class="nsc-editor-mode-btn ${mode === "preview" ? "active" : ""}" data-modal-action="modal-preview-mode" data-mode="preview">预览</button>
                      <button type="button" class="nsc-editor-mode-btn ${mode === "split" ? "active" : ""}" data-modal-action="modal-preview-mode" data-mode="split">对照</button>
                    </div>
                    <div style="display:flex;gap:4px">
                      ${mode !== "preview" ? `<button type="button" class="nsc-btn ghost sm" data-modal-action="modal-pick-image" data-target="nsc-new-content">${I.image(13)}<span>上传图片</span></button><button type="button" class="nsc-btn ghost sm" data-modal-action="open-modal-sticker" data-popover-trigger="sticker-picker" data-target="nsc-new-content">${I.smile(13)}<span>表情 / 贴图</span></button>` : `<span class="nsc-field-hint" style="margin:0">实时预览中</span>`}
                    </div>
                  </div>
                  ${editorBodyHTML}
                </div>
              </div>
              <div class="nsc-modal-foot">
                <span class="nsc-field-hint" style="margin:0 auto 0 0">Ctrl+B 加粗 · Ctrl+I 斜体 · Ctrl+Enter 发布</span>
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="submit-new-post">发布主题</button>
              </div>
            </div>
          </div>`;
        if (mode !== "edit") this.updateModalPreview("nsc-new-preview", m.content || "");
        return;
      }

      if (m.type === "edit") {
        const p = m.post;
        const mode = m.previewMode || "edit";
        const isFull = Boolean(m.fullscreen);
        const curTitle = m.editTitle !== undefined ? m.editTitle : p.title || "";
        const curRank = m.editRank !== undefined ? Number(m.editRank) : Number(p.rank || 0);
        const curContent = m.editContent !== undefined ? m.editContent : p.opMarkdown || "";
        const toolbarHTML = mode !== "preview" ? this.buildMdToolbarHTML("nsc-edit-content", curContent) : "";
        const editorBodyHTML =
          mode === "preview"
            ? `<div id="nsc-edit-preview" class="nsc-modal-preview nsc-prose"></div>`
            : mode === "split"
            ? `${toolbarHTML}<div class="nsc-editor-split">
                <textarea id="nsc-edit-content" class="nsc-textarea">${esc(curContent)}</textarea>
                <div id="nsc-edit-preview" class="nsc-modal-preview nsc-prose"></div>
              </div>`
            : `${toolbarHTML}<textarea id="nsc-edit-content" class="nsc-textarea">${esc(curContent)}</textarea>`;
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal ${isFull ? "fullscreen" : mode === "split" ? "split" : "wide"}">
              <div class="nsc-modal-head">
                <span>编辑主题 #${p.id}</span>
                <div style="display:flex;align-items:center;gap:4px">
                  <button type="button" class="nsc-btn ghost icon-only" data-modal-action="modal-toggle-fullscreen" title="${isFull ? "退出全屏" : "全屏编辑"}">${isFull ? I.minimize(14) : I.maximize(14)}</button>
                  <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
                </div>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-field">
                  <label>标题</label>
                  <input id="nsc-edit-title" class="nsc-input" value="${esc(curTitle)}">
                </div>
                <div class="nsc-field">
                  <label>阅读权限</label>
                  <select id="nsc-edit-rank" class="nsc-select">
                    <option value="0" ${curRank === 0 ? "selected" : ""}>公开</option>
                    <option value="1" ${curRank === 1 ? "selected" : ""}>Lv1+</option>
                    <option value="2" ${curRank === 2 ? "selected" : ""}>Lv2+</option>
                    <option value="3" ${curRank === 3 ? "selected" : ""}>Lv3+</option>
                    <option value="4" ${curRank === 4 ? "selected" : ""}>Lv4+</option>
                    <option value="5" ${curRank === 5 ? "selected" : ""}>Lv5+</option>
                    <option value="6" ${curRank === 6 ? "selected" : ""}>Lv6+</option>
                    <option value="255" ${curRank === 255 ? "selected" : ""}>仅自己可见</option>
                  </select>
                </div>
                <div class="nsc-field nsc-editor-field">
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;gap:8px;flex-wrap:wrap">
                    <div class="nsc-editor-mode-bar" role="group" aria-label="编辑模式">
                      <button type="button" class="nsc-editor-mode-btn ${mode === "edit" ? "active" : ""}" data-modal-action="modal-preview-mode" data-mode="edit">编辑</button>
                      <button type="button" class="nsc-editor-mode-btn ${mode === "preview" ? "active" : ""}" data-modal-action="modal-preview-mode" data-mode="preview">预览</button>
                      <button type="button" class="nsc-editor-mode-btn ${mode === "split" ? "active" : ""}" data-modal-action="modal-preview-mode" data-mode="split">对照</button>
                    </div>
                    <div style="display:flex;gap:4px">
                      ${mode !== "preview" ? `<button type="button" class="nsc-btn ghost sm" data-modal-action="modal-pick-image" data-target="nsc-edit-content">${I.image(13)}<span>上传图片</span></button><button type="button" class="nsc-btn ghost sm" data-modal-action="open-modal-sticker" data-popover-trigger="sticker-picker" data-target="nsc-edit-content">${I.smile(13)}<span>表情 / 贴图</span></button>` : `<span class="nsc-field-hint" style="margin:0">实时预览中</span>`}
                    </div>
                  </div>
                  ${editorBodyHTML}
                  ${!p.opMarkdown ? '<div class="nsc-field-hint">未提取到原始 Markdown，建议核对后再提交保存。</div>' : ""}
                </div>
              </div>
              <div class="nsc-modal-foot">
                <span class="nsc-field-hint" style="margin:0 auto 0 0">Ctrl+B 加粗 · Ctrl+I 斜体 · Ctrl+Enter 保存</span>
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="submit-edit-post">保存修改</button>
              </div>
            </div>
          </div>`;
        if (mode !== "edit") this.updateModalPreview("nsc-edit-preview", curContent);
        return;
      }

      if (m.type === "settings") {
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal">
              <div class="nsc-modal-head">
                <span>NodeSeek Desk 设置</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-field-row">
                  <div class="nsc-field">
                    <label>外观主题</label>
                    <select id="nsc-set-theme" class="nsc-select">
                      <option value="dark" ${this.prefs.theme === "dark" ? "selected" : ""}>深色 (Dark)</option>
                      <option value="light" ${this.prefs.theme === "light" ? "selected" : ""}>浅色 (Light)</option>
                      <option value="system" ${this.prefs.theme === "system" ? "selected" : ""}>跟随系统</option>
                    </select>
                  </div>
                  <div class="nsc-field">
                    <label>配色预设</label>
                    <select id="nsc-set-palette" class="nsc-select">
                      <option value="charcoal" ${!this.prefs.palette || this.prefs.palette === "charcoal" ? "selected" : ""}>Warm Charcoal（暖炭深）</option>
                      <option value="obsidian" ${this.prefs.palette === "obsidian" ? "selected" : ""}>Obsidian（极夜黑）</option>
                      <option value="paper" ${this.prefs.palette === "paper" ? "selected" : ""}>Warm Paper（暖纸浅）</option>
                      <option value="mist" ${this.prefs.palette === "mist" ? "selected" : ""}>Cool Mist（雾蓝浅）</option>
                    </select>
                  </div>
                </div>
                <div class="nsc-field">
                  <label>排版密度</label>
                  <select id="nsc-set-density" class="nsc-select">
                    <option value="compact" ${this.prefs.fontSize === "compact" ? "selected" : ""}>紧凑</option>
                    <option value="normal" ${!this.prefs.fontSize || this.prefs.fontSize === "normal" ? "selected" : ""}>标准</option>
                    <option value="relaxed" ${this.prefs.fontSize === "relaxed" ? "selected" : ""}>宽松</option>
                  </select>
                </div>
                <div class="nsc-field-row">
                  <div class="nsc-field">
                    <label>列表数据源</label>
                    <select id="nsc-set-source" class="nsc-select">
                      <option value="auto" ${this.prefs.sourceMode === "auto" ? "selected" : ""}>智能（网页优先，RSS 兜底）</option>
                      <option value="web" ${this.prefs.sourceMode === "web" ? "selected" : ""}>仅网页</option>
                      <option value="rss" ${this.prefs.sourceMode === "rss" ? "selected" : ""}>仅官方 RSS</option>
                    </select>
                  </div>
                  <div class="nsc-field">
                    <label>自动签到方式</label>
                    <select id="nsc-set-checkinmode" class="nsc-select">
                      <option value="fixed" ${this.prefs.autoCheckinMode !== "random" ? "selected" : ""}>固定 5 鸡腿（默认）</option>
                      <option value="random" ${this.prefs.autoCheckinMode === "random" ? "selected" : ""}>随机鸡腿</option>
                    </select>
                  </div>
                </div>
                <div class="nsc-switch-row">
                  <div>
                    <div style="font-size:13px;font-weight:500">每日后台自动签到</div>
                    <div class="nsc-field-hint" style="margin:2px 0 0">按北京时间每天自动执行一次，记录可在「签到日志」查看</div>
                  </div>
                  <input id="nsc-set-autocheckin" type="checkbox" ${this.prefs.autoCheckin !== false ? "checked" : ""}>
                </div>
                <div class="nsc-switch-row">
                  <div>
                    <div style="font-size:13px;font-weight:500">瀑布流无限加载（帖子 & 评论）</div>
                    <div class="nsc-field-hint" style="margin:2px 0 0">下滑到底部自动追加下一页</div>
                  </div>
                  <input id="nsc-set-autoload" type="checkbox" ${this.prefs.autoLoad !== false ? "checked" : ""}>
                </div>
                <div class="nsc-switch-row">
                  <div>
                    <div style="font-size:13px;font-weight:500">新标签页打开帖子</div>
                    <div class="nsc-field-hint" style="margin:2px 0 0">开启后点击列表帖子会在新标签页打开</div>
                  </div>
                  <input id="nsc-set-newtab" type="checkbox" ${this.prefs.openInNewTab ? "checked" : ""}>
                </div>
                <div style="display:flex;gap:8px">
                  <button type="button" class="nsc-btn" style="flex:1" data-modal-action="export-backup">📦 导出配置备份</button>
                  <button type="button" class="nsc-btn" style="flex:1" data-modal-action="import-backup">♻️ 还原配置备份</button>
                </div>
                <div class="nsc-field">
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;gap:8px">
                    <label style="margin:0">NodeImage 图床（粘贴 / 拖拽自动上传）</label>
                    <div style="display:flex;gap:6px;align-items:center">
                      <a href="https://www.nodeimage.com" target="_blank" rel="noopener" style="font-size:11.5px;color:var(--accent);text-decoration:none">打开 NodeImage</a>
                      <button type="button" class="nsc-btn sm" data-modal-action="fetch-nodeimage-key">自动获取 Key</button>
                    </div>
                  </div>
                  <input id="nsc-set-nodeimage" type="password" class="nsc-input" value="${esc(this.prefs.nodeImageKey || "")}" placeholder="留空时会自动尝试复用 nodeimage.com 登录态获取">
                  <div class="nsc-field-hint">支持在回复框、发帖框、编辑框直接 Ctrl+V 粘贴或拖入截图；若自动获取失败，请先登录 nodeimage.com 或手动填入 API Key。</div>
                </div>
                <div class="nsc-switch-row">
                  <div>
                    <div style="font-size:13px;font-weight:500">RSS 关键词蹲鸡通知</div>
                    <div class="nsc-field-hint" style="margin:2px 0 0">浏览器运行时每 2 分钟巡检官方 RSS 并弹出桌面通知</div>
                  </div>
                  <input id="nsc-set-watch-on" type="checkbox" ${this.prefs.watchEnabled ? "checked" : ""}>
                </div>
                <div class="nsc-field">
                  <label>蹲鸡关键词规则（逗号“或”，+“且”）</label>
                  <input id="nsc-set-watch-kw" class="nsc-input" value="${esc(this.prefs.watchKeywords || "")}" placeholder="例如：dmit+eb, 瓦工, rn+10刀">
                </div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="save-settings">保存设置</button>
              </div>
            </div>
          </div>`;
      }
    }
  }

  ns.CodexApp = CodexApp;
})();


/* --- content/content.js --- */
/* Content script entry: safety bypass, Shadow DOM isolation, takeover toggle */
(() => {
  const ns = __nsc_scope;
  const ROOT_ID = "ns-codex-workbench-host";

  // Avoid interfering with Cloudflare challenges, sign-in, registration, or 2FA pages
  function isBypassPage() {
    const path = location.pathname.toLowerCase();
    if (
      path.startsWith("/signin") ||
      path.startsWith("/register") ||
      path.startsWith("/forgot") ||
      path.startsWith("/verify") ||
      path.startsWith("/2fa") ||
      path.startsWith("/captcha")
    ) {
      return true;
    }
    const title = (document.title || "").toLowerCase();
    if (title.includes("just a moment") || title.includes("attention required")) {
      return true;
    }
    if (document.querySelector("#challenge-running, #challenge-form, .cf-browser-verification")) {
      return true;
    }
    return false;
  }

  let hostEl = null;
  let shadow = null;
  let app = null;
  let restorePill = null;
  let savedOverflow = "";
  const HIDE_STYLE_ID = "nsc-native-suspend-style";

  function resolveBootBg(themePref, palettePref) {
    const resolved = ns.resolveTheme(themePref || "dark");
    const pal = palettePref || "charcoal";
    if (resolved === "light") {
      return pal === "mist" ? "#f8fafc" : "#f7f6f3";
    }
    return pal === "obsidian" ? "#0c0c0c" : "#141414";
  }

  function setNativeSuspended(active, themePref, palettePref) {
    if (active) {
      const bg = resolveBootBg(themePref, palettePref);
      const css = `
        html[data-nsc-active="1"] { overflow: hidden !important; background: ${bg} !important; }
        html[data-nsc-active="1"] body { background: ${bg} !important; }
        html[data-nsc-active="1"] body > :not(#${ROOT_ID}) {
          display: none !important;
        }
      `;
      let s = document.getElementById(HIDE_STYLE_ID);
      if (!s) {
        s = document.createElement("style");
        s.id = HIDE_STYLE_ID;
        (document.head || document.documentElement).appendChild(s);
      }
      if (s.textContent !== css) s.textContent = css;
      document.documentElement.setAttribute("data-nsc-active", "1");
    } else {
      document.documentElement.removeAttribute("data-nsc-active");
    }
  }

  // Run synchronously at document-start so the original NodeSeek skin never flashes on refresh
  function applyPrePaintShield() {
    if (isBypassPage()) return;
    const hint = ns.readBootHint ? ns.readBootHint() : null;
    if (hint && hint.enabled === false) return;
    const theme = (hint && hint.theme) || (ns.DEFAULT_PREFS && ns.DEFAULT_PREFS.theme) || "dark";
    const palette = (hint && hint.palette) || (ns.DEFAULT_PREFS && ns.DEFAULT_PREFS.palette) || "charcoal";
    setNativeSuspended(true, theme, palette);
  }
  applyPrePaintShield();

  function ensureHost() {
    if (hostEl && hostEl.isConnected) return;
    hostEl = document.getElementById(ROOT_ID);
    if (!hostEl) {
      hostEl = document.createElement("div");
      hostEl.id = ROOT_ID;
      hostEl.style.all = "initial";
      hostEl.style.position = "fixed";
      hostEl.style.inset = "0";
      hostEl.style.zIndex = "2147483000";
      hostEl.style.pointerEvents = "auto";
      document.documentElement.appendChild(hostEl);
    }
    shadow = hostEl.shadowRoot || hostEl.attachShadow({ mode: "open" });
    if (!shadow.querySelector("style[data-nsc]")) {
      const style = document.createElement("style");
      style.dataset.nsc = "1";
      style.textContent = ns.styles;
      shadow.appendChild(style);
    }
  }

  function unmountRestorePill() {
    if (restorePill) {
      restorePill.remove();
      restorePill = null;
    }
  }

  function mountRestorePill(onEnable) {
    ensureHost();
    hostEl.style.inset = "auto";
    hostEl.style.width = "0";
    hostEl.style.height = "0";
    if (restorePill) return;
    restorePill = document.createElement("button");
    restorePill.type = "button";
    restorePill.className = "nsc-restore-pill";
    restorePill.innerHTML = `${ns.icons.swap(14)}<span>返回 NodeSeek Desk</span>`;
    restorePill.addEventListener("click", onEnable);
    shadow.appendChild(restorePill);
  }

  function mountApp(prefs) {
    unmountRestorePill();
    ensureHost();
    hostEl.dataset.theme = ns.resolveTheme(prefs.theme);
    hostEl.style.inset = "0";
    hostEl.style.width = "100vw";
    hostEl.style.height = "100vh";
    if (app) {
      app.applyPrefs(prefs);
      return;
    }
    savedOverflow = document.documentElement.style.overflow || "";
    document.documentElement.style.overflow = "hidden";
    setNativeSuspended(true, prefs.theme, prefs.palette);
    app = new ns.CodexApp(shadow, prefs, async (navigatePath) => {
      await ns.savePrefs({ enabled: false });
      unmountApp();
      if (navigatePath) {
        location.href = ns.BASE_URL + navigatePath;
        return;
      }
      mountRestorePill(async () => {
        const next = await ns.savePrefs({ enabled: true });
        mountApp(next);
      });
    }, hostEl);
  }

  function unmountApp() {
    if (app) {
      app.destroy();
      app = null;
    }
    document.documentElement.style.overflow = savedOverflow;
    setNativeSuspended(false);
  }

  async function boot() {
    if (isBypassPage()) {
      unmountApp();
      return;
    }
    const prefs = await ns.getPrefs();
    if (prefs.enabled) {
      mountApp(prefs);
    } else {
      setNativeSuspended(false);
      mountRestorePill(async () => {
        const next = await ns.savePrefs({ enabled: true });
        mountApp(next);
      });
    }
  }

  // Listen to popup toggle / prefs updates / Tampermonkey menu commands
  ns.ext.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== "object") return;
    if (isBypassPage()) return;
    if (msg.type === "NSC_PREFS_UPDATED" && msg.prefs) {
      if (msg.prefs.enabled) {
        mountApp(msg.prefs);
      } else {
        unmountApp();
        mountRestorePill(async () => {
          const next = await ns.savePrefs({ enabled: true });
          mountApp(next);
        });
      }
    } else if ((msg.type === "NSC_TRIGGER_CHECKIN" || msg.type === "NSC_RETRY_CHECKIN") && app) {
      app.handleCheckIn(app.prefs.autoCheckinMode === "random", true);
    } else if (msg.type === "NSC_OPEN_FILTER_CENTER" && app) {
      app.openFilterCenter("keywords");
    } else if (msg.type === "NSC_OPEN_SETTINGS" && app) {
      app.openSettingsModal();
    } else if (msg.type === "NSC_EXPORT_CONFIG" && app) {
      app.exportBackup();
    } else if (msg.type === "NSC_IMPORT_CONFIG" && app) {
      app.importBackup();
    }
  });

  // If we have a sync boot hint saying enabled, mount early as soon as DOM is interactive (avoiding wait for slow resources)
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();

})();
