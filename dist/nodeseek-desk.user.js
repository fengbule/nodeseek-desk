// ==UserScript==
// @name         NodeSeek Desk
// @namespace    https://github.com/fengbule/nodeseek-desk
// @version      2.10.6
// @description  NodeSeek Desk — 极简三栏工作台：新帖/新评排序、应用内直发私信与完整对话、定时屏蔽关键词、去 AFF 推广链接净化、NS 热榜与交易抽奖速览、多页筛选排序、搜索个人/UID、多图缩放灯箱、板块自定义排序、信任参考分、签名档开关、最近关闭恢复、出/收鸡模板、悬浮价值计算器、抽奖统计与跟踪、交易状态、投票卡片、NodeImage 自动传图、原站资料设置快捷中心与自动签到。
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
/*
 * Credits / 致谢与参考来源:
 * - NodeSeek Issue Templates (by vico): https://github.com/ruoqianfengshao/nodeseek-issue-template
 *   (参考融入：出/收鸡模板、剩余价值与汇率计算器、交易状态切换、抽奖配置与跟踪、我的回复标记、呼叫管理)
 * - Nodeseek Pro: https://greasyfork.org/scripts/567109
 * - NodeSeek++ / nodeseek-sou / NS Connect / Nodeseek Pro Max / NodeSeek 增强助手 (功能与交互灵感参考)
 * - NodeImage: https://www.nodeimage.com
 */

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
    if (/^\/(signin|register|forgot|verify|2fa|captcha|jump)/i.test(location.pathname)) return;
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
  ns.APP_VERSION = "2.10.6";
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
    feedTimeSort: "reply", // "reply" (新评优先) | "post" (新帖优先)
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
    tempMuteKeywords: [], // [{ kw, expiresAt, createdAt, label }]
    muteMode: "fold", // "fold" | "hide"
    highlightKeywords: "",
    blacklist: [], // [{ uid, name, time }]
    friends: [], // [{ uid, name, note, time }]
    watchKeywords: "",
    watchEnabled: false,
    enableTradeTemplates: true,
    enableCalculator: true,
    enableLuckyTools: true,
    enableAdminCall: true,
    enableTradeStatus: true,
    enableRepliedBadge: true,
    hideSignatures: false,
    cleanAff: false,
    affWhitelist: "",
    categoryOrder: [],
    hiddenCategories: []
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
  const USER_HINT_KEY = "nsc_user_hint_v1";

  ns.readUserHint = function () {
    try {
      if (typeof localStorage === "undefined") return null;
      const raw = localStorage.getItem(USER_HINT_KEY);
      if (!raw) return null;
      const u = JSON.parse(raw);
      return u && u.uid ? u : null;
    } catch (_) {
      return null;
    }
  };

  ns.saveUserHint = function (user) {
    try {
      if (typeof localStorage === "undefined") return;
      if (!user || !user.signedIn || !user.uid) return;
      localStorage.setItem(
        USER_HINT_KEY,
        JSON.stringify({
          signedIn: true,
          uid: Number(user.uid),
          username: String(user.username || ""),
          avatar: String(user.avatar || ""),
          rank: user.rank !== undefined ? user.rank : null,
          coin: Number(user.coin || 0)
        })
      );
    } catch (_) {}
  };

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
    // Ensure OP author/uid stay populated on page 2+ (where opEl is absent)
    if (postData && postData.op) {
      if (!opUID) opUID = Number(postData.op.uid || postData.op.member_id || postData.op.id || 0);
      if (!opAuthor) opAuthor = String(postData.op.name || postData.op.member_name || postData.op.username || "").trim();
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
        const numVote = (...vals) => {
          for (const v of vals) {
            if (v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v))) return Math.max(0, Number(v));
          }
          return 0;
        };
        const votes = {
          likes: numVote(pc.like, pc.likes, pc.likeCount, pc.like_count, pc.nLike, pc.n_like, pc.chicken),
          upvotes: numVote(pc.upvote, pc.upvotes, pc.upvoteCount, pc.upvote_count, pc.nUpvote, pc.n_upvote),
          dislikes: numVote(pc.dislike, pc.dislikes, pc.dislikeCount, pc.dislike_count, pc.nDislike, pc.n_dislike, pc.downvote, pc.downvotes, pc.downvoteCount, pc.down_count, pc.nDownvote, pc.opp, pc.opposition)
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

    // Fallback: extract OP (#0) comment ID directly from DOM data attributes (never use floor DOM id)
    if (!opCommentId && opEl) {
      const attrId = Number(opEl.getAttribute("data-comment-id") || 0);
      const innerCidEl = opEl.querySelector("[data-comment-id]");
      const innerCid = innerCidEl ? Number(innerCidEl.getAttribute("data-comment-id") || 0) : 0;
      opCommentId = attrId || innerCid || 0;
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

      const commentId =
        Number(el.getAttribute("data-comment-id") || 0) ||
        commentIdByFloor.get(floor) ||
        0;

      const isOP =
        Boolean(el.querySelector('.op-badge, .is-op, [title*="楼主"]')) ||
        (opUID > 0 && a.uid === opUID) ||
        (opAuthor && opAuthor !== "坛友" && a.name === opAuthor);

      const readDomVote = (selList, iconSel) => {
        for (const s of selList) {
          const hit = el.querySelector(s);
          if (hit) {
            const n = extractInt(hit.textContent);
            if (n > 0) return n;
          }
        }
        const ico = el.querySelector(iconSel);
        if (ico) {
          const wrap = ico.closest("button, span, a, .menu-item");
          if (wrap) {
            const n = extractInt(wrap.textContent);
            if (n > 0) return n;
          }
        }
        return 0;
      };
      const baseMeta = commentMetaByFloor.get(floor) || { likes: 0, upvotes: 0, dislikes: 0 };
      const meta = {
        likes: baseMeta.likes || readDomVote([".like-count", ".chicken-count"], 'use[href*="drumstick"], use[href*="chicken"], use[href*="like"]'),
        upvotes: baseMeta.upvotes || readDomVote([".upvote-count"], 'use[href*="thumbs-up"], use[href*="upvote"]'),
        dislikes: baseMeta.dislikes || readDomVote([".dislike-count", ".downvote-count", '[data-vote="dislike"]'], 'use[href*="thumbs-down"], use[href*="dislike"], use[href*="downvote"]')
      };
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

  async function computeDynamicSign(method, urlStr, bodyStr = "") {
    try {
      if (!globalThis.crypto || !crypto.subtle || typeof TextEncoder === "undefined") {
        return "a".repeat(40);
      }
      const payload = [
        String(method || "GET").toUpperCase(),
        urlStr,
        (globalThis.navigator && navigator.userAgent) || "",
        bodyStr || ""
      ].join("\n\n");
      const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(payload));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch (_) {
      return "a".repeat(40);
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
        it.vote_item_id ?? it.voteItemId ?? it.item_id ?? it.itemId ?? it.id ??
        it.option_id ?? it.optionId ?? idx + 1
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

  async function signedVoteFetch(method, path, bodyObj = null) {
    const fullUrl = `${ns.BASE_URL}${path}`;
    const bodyStr = bodyObj !== null ? JSON.stringify(bodyObj) : "";
    const headers = {
      Accept: "application/json, text/plain, */*"
    };
    if (bodyObj !== null) headers["Content-Type"] = "application/json";
    headers["x-dynamic-sign"] = await computeDynamicSign(method, fullUrl, bodyStr);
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
      const err = new Error(
        isChallengeHTML(resp.status, text)
          ? "触发 Cloudflare 验证，请在原站完成投票"
          : `投票接口返回非 JSON (HTTP ${resp.status})`
      );
      err.status = resp.status;
      err.isChallenge = isChallengeHTML(resp.status, text);
      throw err;
    }
    const errMsg = String((json && (json.message || json.msg || json.error)) || "");
    if (!resp.ok) {
      const err = new Error(errMsg || `投票请求失败 (HTTP ${resp.status})`);
      err.status = resp.status;
      throw err;
    }
    if (json && (json.success === false || json.ok === false)) {
      const err = new Error(errMsg || "提交投票失败");
      err.status = resp.status;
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
    // Preserve line breaks for plain-text DMs without HTML block tags
    if (!/<(p|div|br|ul|ol|li|pre|blockquote)\b/i.test(prepared)) {
      prepared = prepared.replace(/\r?\n/g, "<br>");
    }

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
        const raw = await signedVoteFetch("GET", `/api/vote/info/${id}`, null);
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

      // Exact official NodeSeek contract (from vote bundle):
      // POST /api/vote/voteforitem with JSON body { ids: [vote_item_id, ...] } and x-dynamic-sign
      const raw = await signedVoteFetch("POST", "/api/vote/voteforitem", { ids });
      optimisticVotes.set(id, { ids, at: Date.now() });
      voteCache.delete(id);

      // Fast path if POST ever includes updated items with counts
      const direct = normalizeVoteInfo(id, raw);
      if (direct.items.length && direct.showResults) {
        voteCache.set(id, { at: Date.now(), data: direct });
        return direct;
      }

      // Official flow: refresh GET /api/vote/info/<voteId>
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

    _feedCache: new Map(),
    _feedInflight: new Map(),

    _feedKey(category = "all", page = 1, sourceMode = "auto", timeSort = "reply") {
      return `${ns.normalizeCategory(category)}:${Math.max(1, Number(page) || 1)}:${sourceMode || "auto"}:${timeSort || "reply"}`;
    },

    seedFeedCache(category, page, sourceMode, timeSort, data) {
      if (!data || !Array.isArray(data.items) || !data.items.length) return;
      const key = this._feedKey(category, page, sourceMode, timeSort);
      if (this._feedCache.size > 16) {
        const first = this._feedCache.keys().next().value;
        this._feedCache.delete(first);
      }
      this._feedCache.set(key, { at: Date.now(), data });
    },

    invalidateFeed() {
      this._feedCache.clear();
    },

    prefetchFeed(category = "all", page = 1, sourceMode = "auto", timeSort = "reply") {
      if (sourceMode === "rss") return;
      const key = this._feedKey(category, page, sourceMode, timeSort);
      const hit = this._feedCache.get(key);
      if (hit && Date.now() - hit.at < 30000) return;
      if (this._feedInflight.has(key)) return;
      this.fetchFeed(category, page, sourceMode, timeSort, false).catch(() => {});
    },

    async fetchFeed(category = "all", page = 1, sourceMode = "auto", timeSort = "reply", bypassCache = false) {
      const cat = ns.normalizeCategory(category);
      if (sourceMode === "rss") {
        const rss = await this.fetchRSS();
        const items = cat === "all" ? rss.items : rss.items.filter((i) => i.category === cat);
        return { items, hasMore: false, source: "rss", user: null };
      }
      const key = this._feedKey(cat, page, sourceMode, timeSort);
      if (!bypassCache) {
        const hit = this._feedCache.get(key);
        if (hit && Date.now() - hit.at < 30000) return hit.data;
        if (this._feedInflight.has(key)) return await this._feedInflight.get(key);
      }
      const basePath =
        cat === "all"
          ? page <= 1
            ? "/"
            : `/page-${page}`
          : page <= 1
          ? `/categories/${cat}`
          : `/categories/${cat}/page-${page}`;
      const path = timeSort === "post" ? `${basePath}?sortBy=postTime` : basePath;
      const task = (async () => {
        try {
          const doc = await fetchHTML(path);
          const parsed = parseFeedDocument(doc, cat);
          if (timeSort === "post" && Array.isArray(parsed.items) && parsed.items.length > 1) {
            // Ensure newest-created posts appear first even if server ignores sortBy param
            const pinned = parsed.items.filter((it) => it.isPinned);
            const normal = parsed.items.filter((it) => !it.isPinned).sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
            parsed.items = pinned.concat(normal);
          }
          this.seedFeedCache(cat, page, sourceMode, timeSort, parsed);
          return parsed;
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
        } finally {
          this._feedInflight.delete(key);
        }
      })();
      this._feedInflight.set(key, task);
      return await task;
    },

    async fetchMultipleFeedPages(category = "all", startPage = 1, count = 3, sourceMode = "auto", timeSort = "reply") {
      const safeCount = Math.max(1, Math.min(5, Number(count) || 3));
      const base = Math.max(1, Number(startPage) || 1);
      const pages = [];
      for (let i = 0; i < safeCount; i++) pages.push(base + i);
      const settled = await Promise.allSettled(
        pages.map((p) => this.fetchFeed(category, p, sourceMode === "rss" ? "rss" : "web", timeSort))
      );
      const seen = new Set();
      const merged = [];
      let lastHasMore = false;
      let lastPage = base;
      let source = "web";
      let user = null;
      let okCount = 0;
      for (let i = 0; i < settled.length; i++) {
        const s = settled[i];
        if (s.status !== "fulfilled" || !s.value) continue;
        okCount += 1;
        const r = s.value;
        lastPage = Math.max(lastPage, pages[i]);
        lastHasMore = Boolean(r.hasMore);
        if (r.source) source = r.source;
        if (r.user && r.user.signedIn && !user) user = r.user;
        for (const it of r.items || []) {
          if (!it || !it.id || seen.has(it.id)) continue;
          seen.add(it.id);
          merged.push(it);
        }
        if (r.source === "rss") break;
      }
      if (!okCount) {
        return await this.fetchFeed(category, base, sourceMode);
      }
      return { items: merged, hasMore: lastHasMore, lastPage, fetchedPages: okCount, source, user };
    },

    _discoverCache: null,

    async fetchDiscoverHub(force = false) {
      if (!force && this._discoverCache && Date.now() - this._discoverCache.at < 90000) {
        return this._discoverCache.data;
      }
      const [p1Res, p2Res, tradeRes] = await Promise.allSettled([
        this.fetchFeed("all", 1, "web"),
        this.fetchFeed("all", 2, "web"),
        this.fetchFeed("trade", 1, "web")
      ]);
      let allItems = [];
      let source = "web";
      for (const r of [p1Res, p2Res]) {
        if (r.status === "fulfilled" && r.value && Array.isArray(r.value.items)) {
          allItems = allItems.concat(r.value.items);
        }
      }
      let tradeItems =
        tradeRes.status === "fulfilled" && tradeRes.value && Array.isArray(tradeRes.value.items)
          ? tradeRes.value.items.slice(0, 30)
          : [];
      if (!allItems.length) {
        const rss = await this.fetchRSS();
        allItems = rss.items || [];
        source = "rss";
        if (!tradeItems.length) tradeItems = allItems.filter((i) => i.category === "trade").slice(0, 30);
      }
      const seen = new Set();
      const deduped = [];
      for (const it of allItems) {
        if (!it || !it.id || seen.has(it.id)) continue;
        seen.add(it.id);
        deduped.push(it);
      }
      const hot = ns.extras ? ns.extras.computeHotRank(deduped) : deduped.slice(0, 25);
      const lucky = ns.extras
        ? deduped.filter((it) => ns.extras.isLuckyPostTitle(it.title)).slice(0, 25)
        : deduped.filter((it) => /抽奖|开奖|lucky/i.test(it.title || "")).slice(0, 25);
      const data = { hot, trade: tradeItems, lucky, source, updatedAt: Date.now() };
      this._discoverCache = { at: Date.now(), data };
      return data;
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

    seedPostCache(post, page = 1) {
      if (!post || !post.id) return;
      const key = `${Number(post.id)}:${Number(page) || 1}`;
      if (this._postCache.size > 25) {
        const first = this._postCache.keys().next().value;
        this._postCache.delete(first);
      }
      this._postCache.set(key, { at: Date.now(), data: post });
      warmPollsFromPost(post);
    },

    prefetchPost(postID, page = 1) {
      const key = `${Number(postID)}:${Number(page) || 1}`;
      const hit = this._postCache.get(key);
      if (hit && Date.now() - hit.at < 60000) return;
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
        if (hit && Date.now() - hit.at < 60000) return hit.data;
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
      this.invalidateFeed();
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

    _dmThreads: new Map(),
    _dmFullLoaded: new Set(),
    _dmDiag: new Map(),

    getDMThread(peerUID) {
      const id = Number(peerUID || 0);
      if (!id) return [];
      const arr = this._dmThreads.get(id);
      return Array.isArray(arr) ? arr : [];
    },

    getDMDiag(peerUID) {
      return this._dmDiag.get(Number(peerUID || 0)) || "";
    },

    async fetchNotifications(kind = "reply", meUID = 0) {
      const map = {
        reply: "/api/notification/reply-to-me/list",
        at: "/api/notification/at-me/list",
        message: "/api/notification/message/list"
      };
      const raw = await getJSON(map[kind] || map.reply);
      if (raw.success === false) throw new Error(raw.message || "获取通知失败（请先登录）");
      const list = kind === "message" ? raw.msgArray || raw.messages || raw.data || raw.list || [] : raw.data || raw.list || raw.msgArray || [];

      if (kind === "message") {
        const seenPeer = new Set();
        const threadBuckets = new Map();
        const out = [];
        for (let idx = 0; idx < list.length; idx++) {
          const m = list[idx];
          const talkToObj = m && typeof m.talkTo === "object" && m.talkTo ? m.talkTo : null;
          const senderID = Number(m.sender_id ?? m.senderId ?? m.from_member_id ?? m.from_uid ?? 0);
          const receiverID = Number(m.receiver_id ?? m.receiverId ?? m.receiverUid ?? m.to_member_id ?? m.to_uid ?? 0);
          const talkToUID = Number((talkToObj && (talkToObj.member_id || talkToObj.uid || talkToObj.id)) || 0);
          const isFromMe = meUID > 0 && senderID === Number(meUID);
          const peerUID = talkToUID || (isFromMe ? receiverID : (senderID || receiverID));
          const peerName =
            (talkToObj && (talkToObj.member_name || talkToObj.name || talkToObj.username)) ||
            (isFromMe ? (m.receiver_name || m.receiverName || m.to_name || "私信会话") : (m.sender_name || m.senderName || m.from_name || "私信会话"));
          const isSystem = peerUID === 5230 || /系统通知/.test(peerName);
          const rawId = Number(m.max_id ?? m.id ?? m.msg_id ?? m.notification_id ?? 0);
          const dmInfo = formatDMContent(m.content || m.message || m.msg || m.body || m.text || "");
          const entry = {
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
            createdAt: String(m.created_at || m.createdAt || "").slice(0, 16).replace("T", " ")
          };
          if (peerUID > 0 && !isSystem) {
            if (!threadBuckets.has(peerUID)) threadBuckets.set(peerUID, []);
            threadBuckets.get(peerUID).push(entry);
          }
          // Deduplicate non-system peer threads in list; keep every system notification visible
          if (peerUID > 0 && !isSystem) {
            if (seenPeer.has(peerUID)) continue;
            seenPeer.add(peerUID);
          }
          out.push(entry);
        }
        for (const [puid, arr] of threadBuckets.entries()) {
          arr.reverse(); // chronological order for chat bubbles
          // Never overwrite a full thread already fetched from /api/notification/message/with/<uid>
          const existing = this._dmThreads.get(puid);
          if (!this._dmFullLoaded.has(puid) && (!existing || existing.length <= arr.length)) {
            this._dmThreads.set(puid, arr);
          }
        }
        return out;
      }

      return list.map((m, idx) => {
        const rawId = Number(m.id ?? m.notification_id ?? m.reply_id ?? m.at_id ?? m.msg_id ?? m.max_id ?? 0);
        const postId = Number(m.post_id ?? m.postId ?? 0);
        const floor = Number(m.floor_id ?? m.floorId ?? m.floor ?? 0);
        const page = floor > 0 ? Math.floor((floor - 1) / 10) + 1 : 1;
        const actorUID = Number(m.commenter_id ?? m.from_member_id ?? m.sender_id ?? m.member_id ?? 0);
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
          title: m.title || m.post_title || (postId ? `帖子 #${postId}` : "通知"),
          excerpt,
          read: Boolean(m.viewed || m.read),
          createdAt: String(m.created_at || m.createdAt || "").slice(0, 16).replace("T", " ")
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
      if (all === true) {
        return await postJSON(`${path}?all=true`, {}, false);
      }
      // Never auto-escalate single-item markRead to ?all=true (avoids wiping other unread red dots!)
      if (!cleanIds.length) {
        return { success: false, skipped: true };
      }
      if (kind === "message") {
        return await postJSON(path, { ids: cleanIds }, false);
      }
      return await postJSON(path, { [bodyKey]: cleanIds }, false);
    },

    async fetchDMThread(peerUID, meUID = 0, peerName = "", meName = "") {
      const id = Number(peerUID || 0);
      if (!id) return [];
      const resp = await fetch(`${ns.BASE_URL}/api/notification/message/with/${id}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          Accept: "application/json, text/plain, */*"
        }
      });
      const text = await resp.text();
      let raw = {};
      try {
        raw = JSON.parse(text);
      } catch (_) {
        throw new Error(isChallengeHTML(resp.status, text) ? "触发 Cloudflare 验证，请稍后重试" : `获取私信记录失败 (HTTP ${resp.status})`);
      }
      if (!resp.ok || (raw && raw.success === false)) {
        throw new Error((raw && (raw.message || raw.msg)) || `获取私信记录失败 (HTTP ${resp.status})`);
      }

      // Smart recursive extractor for NodeSeek DM array shapes (depth 1-2)
      const ARRAY_KEYS = ["msgArray", "messages", "msgList", "talkArray", "talkList", "talk", "conversation", "records", "rows", "items", "list", "data", "result", "msgs"];
      const findArray = (obj, depth = 0) => {
        if (Array.isArray(obj)) return obj;
        if (!obj || typeof obj !== "object" || depth > 2) return null;
        for (const k of ARRAY_KEYS) {
          if (Array.isArray(obj[k])) return obj[k];
        }
        for (const k of ["data", "result", "talk", "conversation"]) {
          if (obj[k] && typeof obj[k] === "object") {
            const inner = findArray(obj[k], depth + 1);
            if (Array.isArray(inner)) return inner;
          }
        }
        return null;
      };
      const list = findArray(raw) || [];
      if (!list.length && raw && typeof raw === "object") {
        this._dmDiag.set(id, Object.keys(raw).slice(0, 10).join(", "));
      } else {
        this._dmDiag.delete(id);
      }

      const peerObjName =
        (raw.talkTo && (raw.talkTo.member_name || raw.talkTo.name || raw.talkTo.username)) ||
        (raw.user && (raw.user.member_name || raw.user.name || raw.user.username)) ||
        (raw.peer && (raw.peer.member_name || raw.peer.name)) ||
        peerName ||
        `UID ${id}`;
      const me = Number(meUID || 0);
      const myNameLower = String(meName || "").trim().toLowerCase();
      const parsed = list.map((m, idx) => {
        const senderObj = m && typeof m.sender === "object" && m.sender ? m.sender : null;
        const recvObj = m && typeof m.receiver === "object" && m.receiver ? m.receiver : null;
        const senderID = Number(
          m.sender_id ?? m.senderId ?? m.from_id ?? m.from_member_id ?? m.fromUid ?? m.senderUid ??
          (typeof m.from === "number" || /^\d+$/.test(String(m.from || "")) ? m.from : 0) ??
          (senderObj && (senderObj.member_id || senderObj.uid || senderObj.id)) ??
          0
        );
        const receiverID = Number(
          m.receiver_id ?? m.receiverId ?? m.to_id ?? m.to_member_id ?? m.receiverUid ??
          (typeof m.to === "number" || /^\d+$/.test(String(m.to || "")) ? m.to : 0) ??
          (recvObj && (recvObj.member_id || recvObj.uid || recvObj.id)) ??
          0
        );
        const senderName = String(
          m.sender_name ?? m.senderName ?? m.from_name ??
          (senderObj && (senderObj.member_name || senderObj.name || senderObj.username)) ??
          ""
        ).trim();
        let isFromMe = false;
        if (typeof m.isFromMe === "boolean") isFromMe = m.isFromMe;
        else if (typeof m.isSelf === "boolean") isFromMe = m.isSelf;
        else if (typeof m.is_me === "boolean") isFromMe = m.is_me;
        else if (m.direction === "out" || m.direction === "sent") isFromMe = true;
        else if (m.direction === "in" || m.direction === "received") isFromMe = false;
        else if (senderID > 0 && me > 0) isFromMe = senderID === me;
        else if (senderID > 0) isFromMe = senderID !== id;
        else if (receiverID > 0) isFromMe = receiverID === id;
        else if (myNameLower && senderName) isFromMe = senderName.toLowerCase() === myNameLower;

        const rawContent = String(m.content ?? m.message ?? m.text ?? m.markdown ?? m.body ?? m.msg ?? "");
        const dmInfo = formatDMContent(rawContent);
        const rawId = Number(m.id ?? m.msg_id ?? m.message_id ?? m.max_id ?? 0);
        const rawTime = String(m.created_at ?? m.createdAt ?? m.time ?? m.send_time ?? m.updated_at ?? "");
        const ts = Date.parse(rawTime) || 0;
        return {
          id: rawId || idx + 1,
          rawId,
          kind: "message",
          actor: isFromMe ? (senderName || meName || "我") : (senderName || peerObjName),
          actorUID: senderID || (isFromMe ? me : id),
          peerUID: id,
          isFromMe,
          isSystem: id === 5230 || /系统通知/.test(peerObjName),
          postId: dmInfo.postId,
          floor: dmInfo.floor,
          page: dmInfo.page,
          linkedUserUID: dmInfo.linkedUserUID,
          linkedUserName: dmInfo.linkedUserName,
          title: "站内私信",
          excerpt: dmInfo.excerpt,
          contentHTML: dmInfo.contentHTML,
          read: true,
          createdAt: rawTime ? rawTime.slice(0, 16).replace("T", " ") : "",
          _ts: ts
        };
      });
      parsed.sort((a, b) => {
        if (a._ts && b._ts && a._ts !== b._ts) return a._ts - b._ts;
        return (a.rawId || a.id) - (b.rawId || b.id);
      });
      this._dmThreads.set(id, parsed);
      this._dmFullLoaded.add(id);
      return parsed;
    },

    async sendDMMessage(peerUID, content, markdown = true) {
      const receiverUid = Number(peerUID || 0);
      const text = String(content || "").trim();
      const fallbackURL = receiverUid ? `/notification#/message?mode=talk&to=${receiverUid}` : `/notification#/message?mode=list`;
      if (!receiverUid || !text) throw new Error("收信人或内容不能为空");
      try {
        // Verified live NodeSeek contract (from Chrome DevTools):
        // POST /api/notification/message/send { receiverUid, content, markdown: true } (no csrf-token, no x-dynamic-sign)
        const resp = await fetch(`${ns.BASE_URL}/api/notification/message/send`, {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/plain, */*"
          },
          body: JSON.stringify({ receiverUid, content: text, markdown: Boolean(markdown) })
        });
        const respText = await resp.text();
        let res = {};
        try {
          res = JSON.parse(respText);
        } catch (_) {
          if (isChallengeHTML(resp.status, respText)) {
            return { ok: false, error: "触发 Cloudflare 验证，请稍后重试", fallbackURL };
          }
          return { ok: false, error: `发送响应异常 (HTTP ${resp.status})`, fallbackURL };
        }
        if (resp.ok && (!res || res.success !== false)) {
          return { ok: true, res, fallbackURL };
        }
        return { ok: false, error: (res && (res.message || res.msg || res.error)) || `发送失败 (HTTP ${resp.status})`, fallbackURL };
      } catch (err) {
        return { ok: false, error: err.message || "网络异常，私信发送失败", fallbackURL };
      }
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


/* --- content/trade-tools.js --- */
/*
 * NodeSeek Desk — Trade Templates, Value Calculator, Lucky Draw, Trade Status,
 * My Replies Tracker & Admin Call Module.
 *
 * Adapted from & inspired by:
 *   NodeSeek Issue Templates (by vico)
 *   https://github.com/ruoqianfengshao/nodeseek-issue-template
 */
(() => {
  const ns = (__nsc_scope = __nsc_scope || {});

  const REF_REPO_URL = "https://github.com/ruoqianfengshao/nodeseek-issue-template";
  const STORAGE_KEYS = {
    tgContact: "nsc_tg_contact_v1",
    sellPrefs: "nsc_sell_tpl_prefs_v1",
    buyPrefs: "nsc_buy_tpl_prefs_v1",
    sellDraft: "nsc_sell_tpl_draft_v1",
    buyDraft: "nsc_buy_tpl_draft_v1",
    rateCache: "nsc_fx_rates_v1",
    luckyRecords: "nsc_lucky_records_v1",
    luckyPending: "nsc_lucky_pending_v1",
    repliedPosts: "nsc_replied_posts_v1"
  };

  const CYCLE_MONTHS = {
    "月付": 1,
    "季付": 3,
    "半年付": 6,
    "年付": 12,
    "两年付": 24,
    "三年付": 36,
    "五年付": 60
  };

  const SELL_CURRENCIES = {
    "USD 美元": "USD",
    "CNY 人民币": "CNY",
    "EUR 欧元": "EUR",
    "GBP 英镑": "GBP",
    "JPY 日元": "JPY",
    "KRW 韩元": "KRW",
    "AUD 澳元": "AUD",
    "HKD 港元": "HKD",
    "TWD 新台币": "TWD",
    "CAD 加拿大元": "CAD",
    "SGD 新加坡元": "SGD"
  };

  // 32 currencies supported by open.er-api.com
  const CALC_CURRENCIES = {
    "CNY 人民币": "CNY", "USD 美元": "USD", "EUR 欧元": "EUR", "GBP 英镑": "GBP",
    "JPY 日元": "JPY", "KRW 韩元": "KRW", "HKD 港元": "HKD", "TWD 新台币": "TWD",
    "MOP 澳门元": "MOP", "SGD 新加坡元": "SGD", "MYR 马来西亚林吉特": "MYR", "THB 泰铢": "THB",
    "PHP 菲律宾比索": "PHP", "VND 越南盾": "VND", "IDR 印尼盾": "IDR", "INR 印度卢比": "INR",
    "AUD 澳元": "AUD", "NZD 新西兰元": "NZD", "CAD 加拿大元": "CAD", "CHF 瑞士法郎": "CHF",
    "SEK 瑞典克朗": "SEK", "NOK 挪威克朗": "NOK", "DKK 丹麦克朗": "DKK", "PLN 波兰兹罗提": "PLN",
    "CZK 捷克克朗": "CZK", "RUB 卢布": "RUB", "TRY 土耳其里拉": "TRY", "AED 迪拉姆": "AED",
    "SAR 里亚尔": "SAR", "BRL 巴西雷亚尔": "BRL", "MXN 墨西哥比索": "MXN", "ZAR 南非兰特": "ZAR"
  };

  const OPTIONS = {
    vendors: ["搬瓦工", "DMIT", "RackNerd", "Vultr", "CloudCone", "BuyVM", "Hetzner", "Linode", "DigitalOcean", "Lightlayer", "狗妈咪", "奶爸", "Vmiss", "阿里云", "腾讯云", "火山云", "华为云"],
    cpu: ["0.5C", "1C", "2C", "3C", "4C", "6C", "8C"],
    memory: ["0.5G", "1G", "2G", "3G", "4G", "6G", "8G"],
    disk: ["10G", "20G", "30G", "40G", "50G", "80G", "100G"],
    bandwidth: ["50M", "100M", "200M", "500M", "1G", "2.5G", "10G"],
    traffic: ["200G", "300G", "500G", "1T", "2T", "4T", "不限流量"],
    renewalCycle: Object.keys(CYCLE_MONTHS)
  };

  const SELL_PRESET_TAGS = ["原邮出", "改邮出", "实名", "包中介", "不包中介", "包 push", "不包 push", "先机后款", "先款后机", "支付宝口令红包", "无 PP 争议"];
  const SELL_TAG_GROUPS = {
    "原邮出": "transfer", "改邮出": "transfer",
    "包中介": "broker", "不包中介": "broker",
    "包 push": "push", "不包 push": "push",
    "先机后款": "payment", "先款后机": "payment"
  };

  const BUY_PRICE_MODES = [
    ["remainingValue", "剩余价值收"],
    ["discount", "剩余价值折收"],
    ["premium", "剩余价值加价收"],
    ["total", "总价收"],
    ["remainingValueMinus", "剩余价值减额收"],
    ["offer", "带价聊"]
  ];
  const BUY_PRESET_TAGS = ["原邮", "改邮", "包中介", "不包中介", "先机后款", "先款后机", "站内私信"];
  const BUY_TAG_GROUPS = {
    "原邮": "transfer", "改邮": "transfer",
    "包中介": "broker", "不包中介": "broker",
    "先机后款": "payment", "先款后机": "payment",
    "站内私信": "contact"
  };

  const DEFAULT_SELL_TITLE_FIELDS = ["askingPrice", "vendor", "model", "cpu", "memory", "disk", "bandwidth", "traffic"];
  const SELL_TITLE_FIELD_OPTIONS = [
    ["askingPrice", "预出总价"], ["askingPremium", "溢价"], ["vendor", "厂商"], ["model", "型号"],
    ["cpu", "CPU"], ["memory", "内存"], ["disk", "硬盘"], ["bandwidth", "带宽"],
    ["traffic", "流量"], ["renewalCycle", "周期"], ["transferTags", "标签"]
  ];
  const BUY_TITLE_FIELD_OPTIONS = [
    ["price", "收购方式"], ["vendor", "厂商"], ["model", "型号"], ["cpu", "CPU"],
    ["memory", "内存"], ["disk", "硬盘"], ["bandwidth", "带宽"], ["traffic", "流量"],
    ["renewal", "续费"], ["tags", "标签"]
  ];
  const DEFAULT_BUY_TITLE_FIELDS = ["price", "vendor", "model", "cpu", "memory", "disk", "bandwidth", "traffic"];

  const ADMIN_CALL_PRESETS = [
    { key: "admin", label: "@admin", text: "@admin" },
    { key: "minus", label: "-10+1 @admin", text: "-10+1 @admin" },
    { key: "ai", label: "发现 AI 申请击毙", text: "发现 AI，申请击毙 @admin" },
    { key: "ad", label: "广告未发推广", text: "广告未发推广，申请处理 @admin" },
    { key: "trade", label: "违规交易/拼车", text: "违规交易/拼车，申请处理 @admin" },
    { key: "beg", label: "赛博乞讨", text: "赛博乞讨，申请处理 @admin" },
    { key: "offtopic", label: "建政/搬运", text: "建政/搬运，不适合讨论，申请处理 @admin" },
    { key: "sensitive", label: "敏感信息发内版", text: "敏感信息发内版，申请处理 @admin" },
    { key: "spam", label: "恶意水贴", text: "恶意水贴，申请处理 @admin" }
  ];

  const LUCKY_PLACEHOLDER = "__POST_ID__";
  const LUCKY_DEFAULT_HEADING = "# 🎁 抽奖信息";
  const LUCKY_REPLY_OPTIONS = [
    ["any", "任意回复"],
    ["contains", "包含回复"],
    ["exact", "固定回复"]
  ];

  const VALUE_CARD_THEMES = {
    emerald: { label: "极光绿", c1: "#0f2027", c2: "#203a43", c3: "#2c5364", accent: "#34d399", fg: "#f8fafc", sub: "#cbd5e1" },
    obsidian: { label: "曜石暗", c1: "#0b0b0c", c2: "#18181b", c3: "#27272a", accent: "#f5b942", fg: "#fafafa", sub: "#a1a1aa" },
    paper: { label: "暖纸白", c1: "#f7f5f0", c2: "#ebe7de", c3: "#e2ddd2", accent: "#0f8a6b", fg: "#18181b", sub: "#52525b" },
    indigo: { label: "星夜蓝", c1: "#1e1b4b", c2: "#312e81", c3: "#1e293b", accent: "#818cf8", fg: "#f8fafc", sub: "#c7d2fe" }
  };

  function readLS(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeLS(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  function todayISO() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function parseDateUTC(raw) {
    const m = String(raw || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? dt : null;
  }

  function diffDays(later, earlier) {
    return Math.max(0, Math.round((later.getTime() - earlier.getTime()) / 86400000));
  }

  function addMonthsUTC(date, months) {
    const res = new Date(date.getTime());
    const origDay = res.getUTCDate();
    res.setUTCDate(1);
    res.setUTCMonth(res.getUTCMonth() + months);
    const endOfMonth = new Date(Date.UTC(res.getUTCFullYear(), res.getUTCMonth() + 1, 0)).getUTCDate();
    res.setUTCDate(Math.min(origDay, endOfMonth));
    return res;
  }

  function normalizeDateYMD(raw) {
    const m = String(raw || "").trim().match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
    if (!m) return "";
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${y}-${p(mo)}-${p(d)}`;
  }

  function mapCurrencyToken(tok) {
    const s = String(tok || "").trim().toUpperCase();
    const table = {
      "$": "USD 美元", "USD": "USD 美元", "刀": "USD 美元", "美元": "USD 美元", "美金": "USD 美元",
      "¥": "CNY 人民币", "￥": "CNY 人民币", "CNY": "CNY 人民币", "RMB": "CNY 人民币", "元": "CNY 人民币", "人民币": "CNY 人民币", "块": "CNY 人民币",
      "€": "EUR 欧元", "EUR": "EUR 欧元", "欧": "EUR 欧元", "欧元": "EUR 欧元",
      "£": "GBP 英镑", "GBP": "GBP 英镑", "镑": "GBP 英镑", "英镑": "GBP 英镑",
      "HK$": "HKD 港元", "HKD": "HKD 港元", "港元": "HKD 港元", "港币": "HKD 港元",
      "S$": "SGD 新加坡元", "SGD": "SGD 新加坡元", "新币": "SGD 新加坡元",
      "C$": "CAD 加拿大元", "CAD": "CAD 加拿大元", "加元": "CAD 加拿大元",
      "A$": "AUD 澳元", "AUD": "AUD 澳元", "澳元": "AUD 澳元",
      "JPY": "JPY 日元", "日元": "JPY 日元",
      "KRW": "KRW 韩元", "韩元": "KRW 韩元",
      "TWD": "TWD 新台币", "新台币": "TWD 新台币"
    };
    if (table[s]) return table[s];
    return Object.keys(CALC_CURRENCIES).find((k) => k.startsWith(s + " ")) || "";
  }

  function mapCycleToken(tok) {
    const s = String(tok || "").trim().toLowerCase();
    if (/五年|5\s*年|5\s*yr/.test(s)) return "五年付";
    if (/三年|3\s*年|3\s*yr/.test(s)) return "三年付";
    if (/两年|二年|2\s*年|2\s*yr/.test(s)) return "两年付";
    if (/半年|semi/.test(s)) return "半年付";
    if (/季|quarter|\/q\b/.test(s)) return "季付";
    if (/年|year|annual|\/yr\b/.test(s)) return "年付";
    if (/月|month|\/mo\b/.test(s)) return "月付";
    return "";
  }

  // Extract renewal amount, currency, billing cycle, expiry date, and asking price from any NodeSeek post
  function parseTradeParamsFromPost(post) {
    if (!post) return { amount: "", currency: "USD 美元", cycle: "月付", expiryDate: "", askingPrice: "", matchedCount: 0 };
    const title = String(post.title || "");
    const rawMd = String(post.opMarkdown || "");
    const rawHtml = String(post.contentHTML || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(?:p|div|li|tr|h\d)>/gi, "\n").replace(/<[^>]+>/g, " ");
    const text = `${title}\n${rawMd || rawHtml}`.replace(/\r/g, "").replace(/[ \t]+/g, " ");

    let amount = "";
    let currency = "";
    let cycle = "";
    let expiryDate = "";
    let askingPrice = "";

    // 1) Structured template line: - **续费**：USD 49.9 / 年付  OR  | 续费 | USD 49.9 / 年付 |
    const mTplRenew = text.match(/续费[金额参考]*\s*(?:\*\*)?\s*[：:|]\s*(HK\$|S\$|C\$|A\$|[A-Z]{3}|[¥￥$€£])?\s*([\d]+(?:\.\d+)?)\s*(USD|CNY|EUR|GBP|JPY|HKD|SGD|TWD|CAD|AUD|KRW|刀|元|欧|欧元|英镑|日元|港元|港币|新币|加元|澳元|人民币)?(?:\s*[\/每]\s*(五年付?|三年付?|两年付?|半年付?|季付?|年付?|月付?|mo|month|yr|year|quarter))?/i);
    if (mTplRenew) {
      amount = mTplRenew[2];
      currency = mapCurrencyToken(mTplRenew[1] || mTplRenew[3] || "");
      if (mTplRenew[4]) cycle = mapCycleToken(mTplRenew[4]);
    }

    // 2) Cycle + amount informal Chinese/English: 年付 49.9 刀, 月付$5.99, €5.99/month, 49.9 USD/yr
    if (!amount) {
      const mCycAmt = text.match(/(五年付?|三年付?|两年付?|二年付?|半年付?|季付?|年付?|月付?|每月|每年|每季)\s*(?:续费)?\s*(HK\$|S\$|C\$|A\$|[A-Z]{3}|[¥￥$€£])?\s*([\d]+(?:\.\d+)?)\s*(USD|CNY|RMB|EUR|GBP|JPY|HKD|SGD|TWD|CAD|AUD|KRW|刀|元|美元|美金|欧|欧元|英镑|日元|港元|港币|新币|加元|澳元|人民币)?/i);
      if (mCycAmt) {
        cycle = mapCycleToken(mCycAmt[1]);
        amount = mCycAmt[3];
        currency = mapCurrencyToken(mCycAmt[2] || mCycAmt[4] || "");
      }
    }
    if (!amount) {
      const mSym = text.match(/(HK\$|S\$|C\$|A\$|[€£$¥￥])\s*([\d]+(?:\.\d+)?)\s*(?:\/|每|\s)\s*(五年|三年|两年|半年|季|年|月|mo|month|yr|year|quarter)/i);
      if (mSym) {
        currency = mapCurrencyToken(mSym[1]);
        amount = mSym[2];
        cycle = mapCycleToken(mSym[3]);
      }
    }
    if (!amount) {
      const mCode = text.match(/([\d]+(?:\.\d+)?)\s*(USD|CNY|RMB|EUR|GBP|JPY|HKD|SGD|TWD|CAD|AUD|KRW|刀|欧元|英镑|日元|港元|港币|新币|加元|澳元)\s*(?:\/|每|\s)\s*(五年|三年|两年|半年|季|年|月|mo|month|yr|year|quarter)?/i);
      if (mCode) {
        amount = mCode[1];
        currency = mapCurrencyToken(mCode[2]);
        if (mCode[3]) cycle = mapCycleToken(mCode[3]);
      }
    }

    // 3) Fallback cycle detection
    if (!cycle) {
      const mCyc = text.match(/(五年付|三年付|两年付|半年付|季付|年付|月付|monthly|quarterly|annual|yearly|semi-annual|\/mo\b|\/yr\b|\/year\b|\/month\b)/i);
      if (mCyc) cycle = mapCycleToken(mCyc[1]);
    }

    // 4) Expiry date (prefer explicitly labeled, fallback to any valid future/recent date)
    const mExp = text.match(/(?:到期|过期|有效期|expires?|exp\.?|next\s*due|valid\s*until)(?:\*\*)?[^0-9\n]{0,12}(\d{4}\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2})/i);
    if (mExp) {
      expiryDate = normalizeDateYMD(mExp[1]);
    }
    if (!expiryDate) {
      const allDates = text.match(/\d{4}\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}/g) || [];
      const today = todayISO();
      for (const ds of allDates) {
        const ymd = normalizeDateYMD(ds);
        if (ymd && ymd >= today) {
          expiryDate = ymd;
          break;
        }
      }
    }

    // 5) Asking price (for instant premium/discount diff)
    const mAskTpl = text.match(/预出总价\s*(?:\*\*)?\s*[：:|]\s*¥?\s*([\d]+(?:\.\d+)?)/);
    const mAskLbl = text.match(/(?:明盘|一口价|售价|出价|总价|出)\s*[：:]?\s*[¥￥]?\s*([\d]+(?:\.\d+)?)\s*(?:元|r|块|rmb|cny)?/i);
    const mAskPre = title.match(/[¥￥]\s*([\d]+(?:\.\d+)?)/) || title.match(/([\d]+(?:\.\d+)?)\s*(?:元|r|块)?\s*出/i);
    if (mAskTpl) askingPrice = mAskTpl[1];
    else if (mAskPre) askingPrice = mAskPre[1];
    else if (mAskLbl && mAskLbl[1] !== amount) askingPrice = mAskLbl[1];

    const matchedCount = [amount, currency, cycle, expiryDate, askingPrice].filter(Boolean).length;
    return {
      amount: amount || "",
      currency: currency || "USD 美元",
      cycle: cycle || "月付",
      expiryDate: expiryDate || "",
      askingPrice: askingPrice || "",
      matchedCount
    };
  }

  function parseLuckyImportInput(rawInput) {
    const s = String(rawInput || "").trim();
    if (!s) return null;
    const fromLink = parseLuckyLinkFromText(s);
    if (fromLink) return fromLink;
    const pm = s.match(/post-(\d+)/i) || s.match(/^(\d{4,})$/);
    if (pm) {
      return { postId: Number(pm[1]), time: 0, count: 1, start: 1, dedupe: true };
    }
    return null;
  }

  // Exact backward whole-cycle remaining value formula (no month-end drift)
  function calcRemainingValue(values) {
    const expiry = parseDateUTC(values && values.expiryDate);
    const trade = parseDateUTC((values && values.tradeDate) || todayISO());
    const amount = Number(values && values.renewalAmount);
    const months = CYCLE_MONTHS[values && values.renewalCycle];
    if (!expiry || !trade || !Number.isFinite(amount) || amount < 0 || !months) return null;
    const daysLeft = diffDays(expiry, trade);
    if (expiry.getTime() <= trade.getTime()) {
      return { amount, daysLeft: 0, cycles: 0, partial: 0, cyclesLeft: 0, value: 0 };
    }
    let cycles = 0;
    let end = expiry;
    let start = addMonthsUTC(expiry, -months);
    let guard = 0;
    while (start.getTime() >= trade.getTime() && guard < 240) {
      end = start;
      cycles += 1;
      start = addMonthsUTC(expiry, -(cycles + 1) * months);
      guard += 1;
    }
    const span = Math.max(1, diffDays(end, start));
    const partial = diffDays(end, trade) / span;
    const cyclesLeft = cycles + partial;
    return {
      amount,
      daysLeft,
      cycles,
      partial,
      cyclesLeft,
      value: Math.round((amount * cyclesLeft + Number.EPSILON) * 100) / 100
    };
  }

  function currencyCode(label) {
    const s = String(label || "").trim();
    if (!s) return "USD";
    if (CALC_CURRENCIES[s]) return CALC_CURRENCIES[s];
    const m = s.match(/^([A-Z]{3})\b/);
    return m ? m[1] : s;
  }

  function fmtMoney(num) {
    const n = Number(num);
    if (!Number.isFinite(n)) return "";
    return (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2).replace(/\.?0+$/, "");
  }

  // Exchange rate table (base CNY or any currency) via open.er-api.com with 6h cache
  const fxInflight = new Map();
  async function fetchExchangeRates(baseCode = "USD") {
    const code = currencyCode(baseCode).toUpperCase();
    const cacheAll = readLS(STORAGE_KEYS.rateCache, {});
    const cached = cacheAll && cacheAll[code];
    if (cached && cached.rates && Date.now() - Number(cached.updatedAt || 0) < 6 * 3600 * 1000) {
      return cached;
    }
    if (fxInflight.has(code)) return await fxInflight.get(code);
    const task = (async () => {
      try {
        const resp = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(code)}`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const json = await resp.json();
        if (!json || !json.rates) throw new Error("无效汇率数据");
        const entry = { base: code, rates: json.rates, updatedAt: Date.now() };
        const next = readLS(STORAGE_KEYS.rateCache, {});
        next[code] = entry;
        writeLS(STORAGE_KEYS.rateCache, next);
        return entry;
      } catch (err) {
        if (cached && cached.rates) return cached;
        throw err;
      }
    })();
    fxInflight.set(code, task);
    task.finally(() => fxInflight.delete(code));
    return await task;
  }

  function convertCurrency(amount, fromCode, toCode, rateEntry) {
    const a = Number(amount);
    if (!Number.isFinite(a)) return null;
    const f = currencyCode(fromCode).toUpperCase();
    const t = currencyCode(toCode).toUpperCase();
    if (f === t) return a;
    if (!rateEntry || !rateEntry.rates) return null;
    const rFrom = rateEntry.base === f ? 1 : Number(rateEntry.rates[f] || 0);
    const rTo = rateEntry.base === t ? 1 : Number(rateEntry.rates[t] || 0);
    if (!rFrom || !rTo) return null;
    return (a / rFrom) * rTo;
  }

  function emptyMachine() {
    return {
      vendor: "", model: "", cpu: "", memory: "", disk: "",
      bandwidth: "", traffic: "", remainingTraffic: "",
      renewalCycle: "月付", renewalAmount: "", currency: "USD 美元",
      expiryDate: "", tradeDate: todayISO(),
      nqUrl: "", tqUrl: "", askingPrice: "", askingPremium: "",
      remarks: "", transferTags: []
    };
  }

  function normalizeTG(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (/^https?:\/\//i.test(s)) return s;
    const handle = s.replace(/^@/, "");
    return handle ? `https://t.me/${handle}` : s;
  }

  function buildSellTitle(machines, opts = {}) {
    const list = (Array.isArray(machines) ? machines : [machines]).filter(Boolean);
    if (!list.length) return "";
    const fields = Array.isArray(opts.titleFields) && opts.titleFields.length ? opts.titleFields : DEFAULT_SELL_TITLE_FIELDS;
    const m = list[0];
    const parts = [];
    for (const f of fields) {
      if (f === "askingPrice" && m.askingPrice) parts.push(`¥${fmtMoney(m.askingPrice)}`);
      else if (f === "askingPremium" && m.askingPremium) parts.push(`溢价¥${fmtMoney(m.askingPremium)}`);
      else if (f === "transferTags" && Array.isArray(m.transferTags) && m.transferTags.length) parts.push(m.transferTags.join("/"));
      else if (m[f]) parts.push(String(m[f]).trim());
    }
    const core = parts.filter(Boolean).join(" ").trim();
    const prefix = list.length > 1 ? `【出${list.length}台】` : "【出】";
    return `${prefix}${core || [m.vendor, m.model].filter(Boolean).join(" ") || "闲置小鸡"}`.trim();
  }

  function buildSellMarkdown(machines, opts = {}, cnyRates = null) {
    const list = (Array.isArray(machines) ? machines : [machines]).filter(Boolean);
    if (!list.length) return "";
    const format = opts.format === "table" ? "table" : "text";
    const tg = String(opts.tgContact || "").trim();
    const postRemarks = String(opts.postRemarks || "").trim();
    const sections = [];

    list.forEach((m, idx) => {
      const calc = calcRemainingValue(m);
      const code = currencyCode(m.currency);
      const cnyVal = calc && cnyRates ? convertCurrency(calc.value, code, "CNY", cnyRates) : null;
      const cnyRenew = m.renewalAmount && cnyRates ? convertCurrency(Number(m.renewalAmount), code, "CNY", cnyRates) : null;
      const heading = list.length > 1 ? `### #${idx + 1} ${[m.vendor, m.model].filter(Boolean).join(" · ") || "机器配置"}` : `### ${[m.vendor, m.model].filter(Boolean).join(" · ") || "机器配置"}`;
      const rows = [];
      if (m.vendor) rows.push(["厂商", m.vendor]);
      if (m.model) rows.push(["型号", m.model]);
      if (m.cpu) rows.push(["CPU", m.cpu]);
      if (m.memory) rows.push(["内存", m.memory]);
      if (m.disk) rows.push(["硬盘", m.disk]);
      if (m.bandwidth) rows.push(["带宽", m.bandwidth]);
      if (m.traffic) rows.push(["流量", m.remainingTraffic ? `${m.traffic}（剩余 ${m.remainingTraffic}）` : m.traffic]);
      if (m.renewalAmount) {
        const renewText = `${code} ${fmtMoney(m.renewalAmount)} / ${m.renewalCycle || "月付"}${cnyRenew !== null && code !== "CNY" ? `（约 ¥${fmtMoney(cnyRenew)}）` : ""}`;
        rows.push(["续费", renewText]);
      }
      if (m.expiryDate) rows.push(["到期", m.expiryDate]);
      if (m.tradeDate && calc) rows.push(["交易日", m.tradeDate]);
      if (calc) {
        const rvText = `${code} ${fmtMoney(calc.value)}${cnyVal !== null && code !== "CNY" ? `（约 ¥${fmtMoney(cnyVal)}）` : ""} · 剩 ${calc.daysLeft} 天 / ${calc.cyclesLeft.toFixed(2)} 周期`;
        rows.push(["剩余价值", rvText]);
      }
      if (m.askingPrice) rows.push(["预出总价", `¥${fmtMoney(m.askingPrice)}`]);
      else if (m.askingPremium) {
        const estTotal = cnyVal !== null ? `（约 ¥${fmtMoney(cnyVal + Number(m.askingPremium))}）` : "";
        rows.push(["预出溢价", `剩余价值 + ¥${fmtMoney(m.askingPremium)}${estTotal}`]);
      }
      if (Array.isArray(m.transferTags) && m.transferTags.length) rows.push(["交易标签", m.transferTags.join(" / ")]);
      if (m.nqUrl) rows.push(["NQ 测试", `[点击查看](${m.nqUrl})`]);
      if (m.tqUrl) rows.push(["TQ 测试", `[点击查看](${m.tqUrl})`]);
      if (m.remarks) rows.push(["备注", m.remarks]);

      const lines = [heading];
      if (format === "table" && rows.length) {
        lines.push("", "| 项目 | 内容 |", "| --- | --- |");
        rows.forEach(([k, v]) => lines.push(`| ${k} | ${String(v).replace(/\|/g, "\\|").replace(/\n/g, " ")} |`));
      } else {
        rows.forEach(([k, v]) => lines.push(`- **${k}**：${v}`));
      }
      sections.push(lines.join("\n"));
    });

    const tail = [];
    if (postRemarks) tail.push(`**说明**：${postRemarks}`);
    if (tg) {
      const link = normalizeTG(tg);
      tail.push(`**TG 联系**：[${tg}](${link})`);
    }
    if (opts.cardMarkdown) tail.push(opts.cardMarkdown);
    if (tail.length) sections.push(tail.join("\n\n"));
    return sections.join("\n\n");
  }

  // Parse an existing sell post Markdown back into form fields for re-editing
  function parseSellMarkdownToForm(md) {
    const raw = String(md || "");
    if (!raw.trim()) return null;
    const m = emptyMachine();
    const pick = (label) => {
      const reBullet = new RegExp(`^(?:[-*]\\s*)?\\*\\*${label}\\*\\*\\s*[：:]\\s*(.+)$`, "m");
      const reTable = new RegExp(`^\\|\\s*${label}\\s*\\|\\s*([^|]+?)\\s*\\|`, "m");
      const hit = raw.match(reBullet) || raw.match(reTable);
      return hit ? hit[1].trim() : "";
    };
    const extractUrl = (val) => {
      const mm = String(val || "").match(/https?:\/\/[^\s)]+/);
      return mm ? mm[0] : "";
    };
    m.vendor = pick("厂商");
    m.model = pick("型号");
    m.cpu = pick("CPU");
    m.memory = pick("内存");
    m.disk = pick("硬盘");
    m.bandwidth = pick("带宽");
    const tr = pick("流量");
    if (tr) {
      const rm = tr.match(/^([^（(]+?)(?:[（(]剩余\s*([^）)]+)[）)])?$/);
      m.traffic = rm ? rm[1].trim() : tr;
      if (rm && rm[2]) m.remainingTraffic = rm[2].trim();
    }
    const renew = pick("续费");
    if (renew) {
      const rm = renew.match(/([A-Z]{3})\s+([\d.]+)\s*\/\s*([^\s（(]+)/);
      if (rm) {
        const foundCur = Object.keys(SELL_CURRENCIES).find((k) => k.startsWith(rm[1]));
        if (foundCur) m.currency = foundCur;
        m.renewalAmount = rm[2];
        m.renewalCycle = rm[3];
      }
    }
    m.expiryDate = pick("到期");
    const td = pick("交易日");
    if (td && /^\d{4}-\d{2}-\d{2}$/.test(td)) m.tradeDate = td;
    const price = pick("预出总价");
    if (price) m.askingPrice = (price.match(/[\d.]+/) || [""])[0];
    const prem = pick("预出溢价");
    if (prem) m.askingPremium = (prem.match(/\+\s*¥?([\d.]+)/) || prem.match(/([\d.]+)/) || ["", ""])[1];
    const tags = pick("交易标签");
    if (tags) m.transferTags = tags.split(/\s*[\/、,，]\s*/).filter(Boolean);
    m.nqUrl = extractUrl(pick("NQ 测试"));
    m.tqUrl = extractUrl(pick("TQ 测试"));
    m.remarks = pick("备注");
    const tg = pick("TG 联系");
    const postRemarks = pick("说明");
    const hasAny = Boolean(m.vendor || m.model || m.cpu || m.memory || m.renewalAmount || m.askingPrice);
    if (!hasAny) return null;
    return {
      machines: [m],
      tgContact: tg ? (tg.match(/^\[([^\]]+)\]/) ? tg.match(/^\[([^\]]+)\]/)[1] : tg) : "",
      postRemarks: postRemarks || ""
    };
  }

  function buyPriceText(form) {
    const mode = form.priceMode || "remainingValue";
    const val = Number(form.priceValue);
    const hasVal = form.priceValue !== "" && Number.isFinite(val);
    if (mode === "remainingValue") return "剩余价值收";
    if (mode === "discount") return hasVal && val >= 0.1 && val <= 9.9 ? `剩余价值 ${fmtMoney(val)} 折收` : "剩余价值折收";
    if (mode === "premium") return hasVal && val > 0 ? `剩余价值 + ¥${fmtMoney(val)} 收` : "剩余价值加价收";
    if (mode === "remainingValueMinus") return hasVal && val > 0 ? `剩余价值 − ¥${fmtMoney(val)} 收` : "剩余价值减额收";
    if (mode === "total") return hasVal && val > 0 ? `总价 ¥${fmtMoney(val)} 收` : "总价收";
    return "带价聊";
  }

  function buildBuyTitle(form) {
    const fields = Array.isArray(form.titleFields) && form.titleFields.length ? form.titleFields : DEFAULT_BUY_TITLE_FIELDS;
    const price = buyPriceText(form);
    const renewal = form.renewalAmount ? `${currencyCode(form.currency)} ${fmtMoney(form.renewalAmount)}/${form.renewalCycle || "年付"}` : "";
    const map = {
      price,
      vendor: form.vendor,
      model: form.model,
      cpu: form.cpu,
      memory: form.memory,
      disk: form.disk,
      bandwidth: form.bandwidth,
      traffic: form.traffic,
      renewal,
      tags: Array.isArray(form.tags) ? form.tags.join("/") : ""
    };
    const core = fields.map((f) => String(map[f] || "").trim()).filter(Boolean).join(" ");
    return `【收】${core || "闲置小鸡"}`.trim();
  }

  function buildBuyMarkdown(form) {
    const lines = ["### 收购需求"];
    const rows = [];
    if (form.vendor) rows.push(["厂商", form.vendor]);
    if (form.model) rows.push(["型号", form.model]);
    if (form.cpu) rows.push(["CPU", form.cpu]);
    if (form.memory) rows.push(["内存", form.memory]);
    if (form.disk) rows.push(["硬盘", form.disk]);
    if (form.bandwidth) rows.push(["带宽", form.bandwidth]);
    if (form.traffic) rows.push(["流量", form.traffic]);
    if (form.renewalAmount) rows.push(["续费参考", `${currencyCode(form.currency)} ${fmtMoney(form.renewalAmount)} / ${form.renewalCycle || "年付"}`]);
    rows.push(["收购方式", buyPriceText(form)]);
    if (Array.isArray(form.tags) && form.tags.length) rows.push(["交易要求", form.tags.join(" / ")]);
    if (form.remarks) rows.push(["备注", form.remarks]);
    rows.forEach(([k, v]) => lines.push(`- **${k}**：${v}`));
    if (form.tgContact) {
      const link = normalizeTG(form.tgContact);
      lines.push("", `**TG 联系**：[${form.tgContact}](${link})`);
    }
    return lines.join("\n");
  }

  // Remaining value PNG card generator (1200x550, 100% local offline Canvas — no external background fetch)
  function renderValueCardDataURL(machine, calc, themeKey = "emerald", cnyValue = null, customBg = "") {
    return new Promise((resolve, reject) => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 1200;
        canvas.height = 550;
        const ctx = canvas.getContext("2d");
        const t = VALUE_CARD_THEMES[themeKey] || VALUE_CARD_THEMES.emerald;

        const drawContent = () => {
          // Subtle glass card panel
          ctx.fillStyle = themeKey === "paper" ? "rgba(255,255,255,0.78)" : "rgba(0,0,0,0.42)";
          const rx = 44, ry = 40, rw = 1112, rh = 470, r = 24;
          ctx.beginPath();
          ctx.moveTo(rx + r, ry);
          ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, r);
          ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, r);
          ctx.arcTo(rx, ry + rh, rx, ry, r);
          ctx.arcTo(rx, ry, rx + rw, ry, r);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = themeKey === "paper" ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.12)";
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.fillStyle = t.accent;
          ctx.font = "600 22px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.fillText("VPS REMAINING VALUE", 88, 108);

          const title = [machine.vendor, machine.model].filter(Boolean).join(" · ") || "服务器剩余价值卡片";
          ctx.fillStyle = t.fg;
          ctx.font = "700 44px -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', sans-serif";
          ctx.fillText(title.slice(0, 28), 88, 168);

          const specs = [machine.cpu, machine.memory, machine.disk, machine.bandwidth, machine.traffic].filter(Boolean).join("  ·  ");
          ctx.fillStyle = t.sub;
          ctx.font = "500 24px -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', sans-serif";
          ctx.fillText(specs || "配置详情见正文", 88, 218);

          // Main value display
          const code = currencyCode(machine.currency);
          ctx.fillStyle = t.fg;
          ctx.font = "700 72px ui-monospace, SFMono-Regular, Menlo, monospace";
          const mainVal = cnyValue !== null ? `¥${fmtMoney(cnyValue)}` : `${code} ${fmtMoney(calc.value)}`;
          ctx.fillText(mainVal, 88, 336);

          if (cnyValue !== null && code !== "CNY") {
            ctx.fillStyle = t.sub;
            ctx.font = "500 26px ui-monospace, SFMono-Regular, Menlo, monospace";
            ctx.fillText(`(${code} ${fmtMoney(calc.value)})`, 88, 382);
          }

          // Right-side summary metrics
          const metrics = [
            ["续费", `${code} ${fmtMoney(machine.renewalAmount)} / ${machine.renewalCycle || "月付"}`],
            ["到期日期", machine.expiryDate || "-"],
            ["剩余天数", `${calc.daysLeft} 天 (${calc.cyclesLeft.toFixed(2)} 周期)`],
            ...(machine.askingPrice ? [["预出总价", `¥${fmtMoney(machine.askingPrice)}`]] : [])
          ];
          metrics.forEach(([k, v], i) => {
            const my = 278 + i * 52;
            ctx.fillStyle = t.sub;
            ctx.font = "500 20px -apple-system, 'PingFang SC', sans-serif";
            ctx.fillText(k, 740, my);
            ctx.fillStyle = t.fg;
            ctx.font = "600 24px ui-monospace, SFMono-Regular, Menlo, monospace";
            ctx.fillText(String(v), 850, my);
          });

          ctx.fillStyle = t.sub;
          ctx.font = "500 18px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.fillText(`计算基准日：${machine.tradeDate || todayISO()}  ·  Generated by NodeSeek Desk`, 88, 468);

          resolve(canvas.toDataURL("image/png"));
        };

        const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
        grad.addColorStop(0, t.c1);
        grad.addColorStop(0.55, t.c2);
        grad.addColorStop(1, t.c3);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        if (customBg && customBg.startsWith("data:image/")) {
          const img = new Image();
          img.onload = () => {
            const scale = Math.max(canvas.width / img.width, canvas.height / img.height);
            const dw = img.width * scale, dh = img.height * scale;
            ctx.drawImage(img, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
            ctx.fillStyle = "rgba(0,0,0,0.28)";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            drawContent();
          };
          img.onerror = drawContent;
          img.src = customBg;
        } else {
          drawContent();
        }
      } catch (err) {
        reject(err);
      }
    });
  }

  // Trade status helpers
  const STATUS_TAG_RE = /[【\[]\s*(已出|不出了|不出|出|已收|不收了|不收|收)\s*[】\]]/;
  function detectTradeType(title, category) {
    const t = String(title || "").trim();
    if (/^[【\[]\s*(?:已出|不出了|不出|已收|不收了|不收|互换|置换|合租|拼车|讨论|求助|问|避雷|曝光)\s*[】\]]/.test(t)) return "";
    if (/^[【\[]\s*(?:出|卖|出鸡|慢出|明盘出|剩余价值出)/.test(t)) return "sell";
    if (/^[【\[]\s*(?:收|求|收鸡|求购|诚收|高价收|剩余价值收)/.test(t)) return "buy";
    if (category === "trade") {
      if (/(?:^|\s)(?:出鸡|明盘出|剩余价值出|慢出|急出|出个|出一台|出台)/.test(t)) return "sell";
      if (/(?:^|\s)(?:收鸡|求购|诚收|收个|收一台|收台|剩余价值收)/.test(t)) return "buy";
    }
    return "";
  }

  function applyTradeStatusTitle(title, status) {
    const base = String(title || "")
      .trim()
      .replace(/^[【\[]\s*(?:已出|不出了|不出|出|已收|不收了|不收|收)\s*[】\]]\s*/, "")
      .trim();
    return `【${status}】${base}`;
  }

  // Lucky draw helpers
  function luckyDefaultTimeInput() {
    const d = new Date(Date.now() + 24 * 3600 * 1000);
    d.setSeconds(0, 0);
    const offset = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - offset).toISOString().slice(0, 16);
  }

  function luckyTimestampFromInput(val) {
    const ts = new Date(String(val || "").trim().replace(" ", "T")).getTime();
    return Number.isFinite(ts) ? ts : 0;
  }

  function luckyNormalizeTimestamp(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
  }

  function buildLuckyLink(cfg, postId, allowDefaultTime = false) {
    if (cfg && cfg.rawUrl && /^https?:\/\/www\.nodeseek\.com\/lucky\?/i.test(cfg.rawUrl)) {
      const cleanRaw = String(cfg.rawUrl).replace(/&amp;/gi, "&").trim();
      if (!postId || cleanRaw.includes(`post=${postId}`)) return cleanRaw;
    }
    const norm = luckyNormalizeTimestamp(cfg && cfg.time);
    const time = norm || (allowDefaultTime ? Date.now() + 24 * 3600 * 1000 : 0);
    if (!time) return "";
    const q = [
      ["post", postId],
      ["time", time],
      ["count", Math.max(1, Math.floor(Number(cfg.count) || 1))],
      ["start", Math.max(0, Math.floor(Number(cfg.start) || 1))],
      ["duplicate", cfg.dedupe !== false ? "false" : "true"],
      ["mode", "view"]
    ].map(([k, v]) => `${k}=${v}`).join("&");
    return `https://www.nodeseek.com/lucky?${q}`;
  }

  function buildLuckyMarkdown(cfg, postId = LUCKY_PLACEHOLDER) {
    const lines = [];
    const heading = typeof cfg.heading === "string" ? cfg.heading.trim() : LUCKY_DEFAULT_HEADING;
    if (heading) lines.push(heading, "");
    const show = cfg.show || {};
    if (show.participation !== false) {
      const parts = [];
      if (cfg.requireLike) parts.push("点赞本帖");
      if (cfg.reply === "contains" && cfg.replyText) parts.push("回复内容需包含");
      else if (cfg.reply === "exact" && cfg.replyText) parts.push("回复内容需为");
      else parts.push("回复本帖");
      lines.push(`参与方式：${parts.join("，且")}`);
      if ((cfg.reply === "contains" || cfg.reply === "exact") && cfg.replyText) {
        lines.push(`> ${String(cfg.replyText).trim()}`, "");
      }
      if (cfg.fallback !== false && (cfg.requireLike || cfg.reply !== "any")) {
        lines.push("不满足条件时顺延至下一位");
      }
    }
    if (show.time !== false) {
      const dt = new Date(luckyNormalizeTimestamp(cfg.time) || (Date.now() + 24 * 3600 * 1000));
      const p = (n) => String(n).padStart(2, "0");
      lines.push(`开奖时间：${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())} ${p(dt.getHours())}:${p(dt.getMinutes())}`);
    }
    if (show.count !== false) {
      lines.push(`中奖人数：${Math.max(1, Math.floor(Number(cfg.count) || 1))} 人`);
    }
    lines.push(`开奖链接：[点此查看](${buildLuckyLink(cfg, postId, true)})`);
    return lines.join("\n");
  }

  function parseLuckyLinkFromText(text) {
    const s = String(text || "").replace(/&amp;/gi, "&");
    const m = s.match(/https?:\/\/[^\s)"'<>]*\/lucky\?[^\s)"'<>]*/) || s.match(/\/lucky\?[^\s)"'<>]*/);
    if (!m) return null;
    try {
      const cleaned = m[0].replace(/[.,;]+$/, "");
      const u = new URL(cleaned, ns.BASE_URL || "https://www.nodeseek.com");
      const postId = Number(u.searchParams.get("post") || 0);
      if (!postId) return null;
      return {
        postId,
        rawUrl: u.toString(),
        time: luckyNormalizeTimestamp(u.searchParams.get("time")),
        count: Math.max(1, Number(u.searchParams.get("count") || 1)),
        start: Math.max(0, Number(u.searchParams.get("start") || 1)),
        dedupe: u.searchParams.get("duplicate") !== "true"
      };
    } catch (_) {
      return null;
    }
  }

  function buildLuckyAnnounce(title, body, winners, postId) {
    const baseTitle = String(title || "").trim().replace(/^[【\[]\s*(?:已开奖|开奖)\s*[】\]]\s*/, "").trim();
    const newTitle = `【已开奖】${baseTitle}`;
    const lines = (Array.isArray(winners) ? winners : []).map((w) => {
      const nm = String(w.name || w).trim().replace(/^@/, "");
      const fl = Number(w.floor || 0);
      if (fl > 0) {
        const pg = Math.floor((fl - 1) / 10) + 1;
        return `@${nm} [#${fl}](https://www.nodeseek.com/post-${postId}-${pg}#${fl}) 恭喜中奖🎁`;
      }
      return `@${nm} 恭喜中奖🎁`;
    });
    const block = `\n\n---\n\n### 🎉 中奖名单\n\n${lines.join("\n")}`;
    return { title: newTitle, content: `${String(body || "").trim()}${block}` };
  }

  const LUCKY_DISMISSED_KEY = "nsc_lucky_dismissed_v1";
  let _luckyCache = null;
  let _luckyDismissedCache = null;

  function getLuckyDismissedSet() {
    if (_luckyDismissedCache !== null) return _luckyDismissedCache;
    const arr = readLS(LUCKY_DISMISSED_KEY, []);
    _luckyDismissedCache = new Set(Array.isArray(arr) ? arr.map(String) : []);
    return _luckyDismissedCache;
  }

  function saveLuckyDismissedSet(set) {
    _luckyDismissedCache = set;
    writeLS(LUCKY_DISMISSED_KEY, Array.from(set).slice(-200));
  }

  function isLuckyDismissed(postId, role) {
    const pid = Number(postId || 0);
    if (!pid) return false;
    const s = getLuckyDismissedSet();
    return s.has(`${pid}:${role || "participant"}`) || s.has(`${pid}:*`);
  }

  function getLuckyRecords() {
    if (_luckyCache !== null) return _luckyCache;
    const arr = readLS(STORAGE_KEYS.luckyRecords, []);
    _luckyCache = Array.isArray(arr) ? arr : [];
    return _luckyCache;
  }

  function saveLuckyRecords(list) {
    _luckyCache = Array.isArray(list) ? list : [];
    writeLS(STORAGE_KEYS.luckyRecords, _luckyCache);
  }

  function upsertLuckyRecord(rec, opts = {}) {
    if (!rec || !rec.postId) return;
    const pid = Number(rec.postId);
    const role = rec.role === "host" ? "host" : "participant";
    if (opts.manual) {
      const ds = getLuckyDismissedSet();
      if (ds.delete(`${pid}:${role}`) || ds.delete(`${pid}:*`)) saveLuckyDismissedSet(ds);
    } else if (isLuckyDismissed(pid, role)) {
      return;
    }
    const list = getLuckyRecords().slice();
    const idx = list.findIndex((r) => Number(r.postId) === pid && (r.role === "host" ? "host" : "participant") === role);
    const merged = Object.assign({ createdAt: Date.now(), viewed: false, announced: false }, idx >= 0 ? list[idx] : {}, rec, { postId: pid, role });
    if (idx >= 0) list[idx] = merged;
    else list.unshift(merged);
    saveLuckyRecords(list.slice(0, 80));
  }

  function removeLuckyRecord(postId, role) {
    const pid = Number(postId);
    const normRole = role ? (role === "host" ? "host" : "participant") : "";
    const ds = getLuckyDismissedSet();
    ds.add(`${pid}:${normRole || "*"}`);
    saveLuckyDismissedSet(ds);
    saveLuckyRecords(getLuckyRecords().filter((r) => !(Number(r.postId) === pid && (!normRole || (r.role === "host" ? "host" : "participant") === normRole))));
  }

  function markLuckyViewed(postId) {
    const pid = Number(postId);
    const list = getLuckyRecords();
    let changed = false;
    list.forEach((r) => {
      if (Number(r.postId) === pid && !r.viewed) {
        r.viewed = true;
        changed = true;
      }
    });
    if (changed) saveLuckyRecords(list);
  }

  function getLuckyBadgeCount() {
    const now = Date.now();
    return getLuckyRecords().filter((r) => {
      const due = r.time > 0 && now >= r.time;
      if (r.role === "host") return due && !r.announced;
      return due && !r.viewed && !r.result;
    }).length;
  }

  function setLuckyResult(postId, role, patch = {}) {
    const pid = Number(postId);
    if (!pid) return;
    const list = getLuckyRecords().slice();
    const idx = list.findIndex((r) => Number(r.postId) === pid && (!role || r.role === role));
    if (idx < 0) return;
    list[idx] = Object.assign({}, list[idx], patch);
    if (patch.result) list[idx].viewed = true;
    saveLuckyRecords(list);
  }

  function clearFinishedLucky(role = "") {
    const now = Date.now();
    const prev = getLuckyRecords();
    const list = prev.filter((r) => {
      if (role && r.role !== role) return true;
      const isHostDone = r.role === "host" && Boolean(r.announced);
      const isPartDone = r.role !== "host" && (r.result === "lost" || r.result === "won" || (r.time > 0 && now > r.time + 7 * 86400000 && r.viewed));
      return !(isHostDone || isPartDone);
    });
    const removed = prev.length - list.length;
    if (removed > 0) saveLuckyRecords(list);
    return removed;
  }

  function getLuckyStats(records = null, now = Date.now()) {
    const list = Array.isArray(records) ? records : getLuckyRecords();
    let hostTotal = 0, partTotal = 0, upcoming = 0, pendingAction = 0, won = 0, lost = 0, announced = 0;
    for (const r of list) {
      const due = r.time > 0 && now >= r.time;
      if (r.role === "host") {
        hostTotal += 1;
        if (r.announced) announced += 1;
        else if (due) pendingAction += 1;
        else upcoming += 1;
      } else {
        partTotal += 1;
        if (r.result === "won") won += 1;
        else if (r.result === "lost") lost += 1;
        else if (due) pendingAction += 1;
        else upcoming += 1;
      }
    }
    const decided = won + lost;
    const winRate = decided > 0 ? Math.round((won / decided) * 100) : null;
    return { total: list.length, hostTotal, partTotal, upcoming, pendingAction, won, lost, announced, decided, winRate };
  }

  function formatLuckyCountdown(timeMs, now = Date.now()) {
    const t = Number(timeMs || 0);
    if (!t) return "时间未设";
    const diff = t - now;
    const abs = Math.abs(diff);
    const d = Math.floor(abs / 86400000);
    const h = Math.floor((abs % 86400000) / 3600000);
    const m = Math.max(1, Math.floor((abs % 3600000) / 60000));
    const span = d > 0 ? `${d}天${h}小时` : h > 0 ? `${h}小时${m}分` : `${m}分钟`;
    return diff > 0 ? `还剩 ${span}` : `已开奖 ${span}前`;
  }

  // My Replies tracker (in-memory cached to avoid per-row JSON.parse during list renders)
  let _repliedMapCache = null;

  function getRepliedMap() {
    if (_repliedMapCache !== null) return _repliedMapCache;
    const obj = readLS(STORAGE_KEYS.repliedPosts, {});
    _repliedMapCache = obj && typeof obj === "object" ? obj : {};
    return _repliedMapCache;
  }

  function recordMyReply(postId, floor = 0) {
    const pid = Number(postId || 0);
    if (!pid) return;
    const map = getRepliedMap();
    const entry = map[pid] || { floors: [], at: Date.now() };
    const fl = Number(floor || 0);
    if (fl > 0 && !entry.floors.includes(fl)) {
      entry.floors.push(fl);
      entry.floors.sort((a, b) => a - b);
    }
    entry.at = Date.now();
    map[pid] = entry;
    // Cap to 200 most recent posts
    const keys = Object.keys(map);
    if (keys.length > 200) {
      keys.sort((a, b) => (map[a].at || 0) - (map[b].at || 0));
      keys.slice(0, keys.length - 200).forEach((k) => delete map[k]);
    }
    _repliedMapCache = map;
    writeLS(STORAGE_KEYS.repliedPosts, map);
  }

  function hasRepliedPost(postId) {
    const map = getRepliedMap();
    return Boolean(map[Number(postId || 0)]);
  }

  function getMyReplyFloors(postId) {
    const map = getRepliedMap();
    const entry = map[Number(postId || 0)];
    return entry && Array.isArray(entry.floors) ? entry.floors : [];
  }

  ns.tradeTools = {
    REF_REPO_URL,
    STORAGE_KEYS,
    CYCLE_MONTHS,
    SELL_CURRENCIES,
    CALC_CURRENCIES,
    OPTIONS,
    SELL_PRESET_TAGS,
    SELL_TAG_GROUPS,
    BUY_PRICE_MODES,
    BUY_PRESET_TAGS,
    BUY_TAG_GROUPS,
    SELL_TITLE_FIELD_OPTIONS,
    DEFAULT_SELL_TITLE_FIELDS,
    BUY_TITLE_FIELD_OPTIONS,
    DEFAULT_BUY_TITLE_FIELDS,
    ADMIN_CALL_PRESETS,
    LUCKY_PLACEHOLDER,
    LUCKY_DEFAULT_HEADING,
    LUCKY_REPLY_OPTIONS,
    VALUE_CARD_THEMES,
    readLS,
    writeLS,
    todayISO,
    currencyCode,
    fmtMoney,
    calcRemainingValue,
    fetchExchangeRates,
    convertCurrency,
    emptyMachine,
    buildSellTitle,
    buildSellMarkdown,
    parseSellMarkdownToForm,
    buyPriceText,
    buildBuyTitle,
    buildBuyMarkdown,
    renderValueCardDataURL,
    detectTradeType,
    applyTradeStatusTitle,
    luckyDefaultTimeInput,
    luckyTimestampFromInput,
    luckyNormalizeTimestamp,
    buildLuckyLink,
    buildLuckyMarkdown,
    parseLuckyLinkFromText,
    buildLuckyAnnounce,
    getLuckyRecords,
    isLuckyDismissed,
    upsertLuckyRecord,
    removeLuckyRecord,
    markLuckyViewed,
    getLuckyBadgeCount,
    setLuckyResult,
    clearFinishedLucky,
    getLuckyStats,
    formatLuckyCountdown,
    recordMyReply,
    hasRepliedPost,
    getMyReplyFloors,
    parseTradeParamsFromPost,
    parseLuckyImportInput,
    STATUS_TAG_RE
  };
})();


/* --- content/extras.js --- */
/*
 * NodeSeek Desk — v2.6.0 Extras Module
 * Pure helpers for: user trust score, feed multi-page filter/sort,
 * recently closed posts, custom sidebar category order & visibility,
 * hot/trade/lucky hub classification, and inline preview excerpt extraction.
 *
 * Inspired by:
 *   - NodeSeek++ (lightbox, DM, trust score, recently closed)
 *   - nodeseek-sou (multi-page fetch, sort & filter)
 *   - NS Connect (category customization, signature toggle)
 *   - Nodeseek Pro Max (inline list preview)
 *   - weiruan-nodeseek-EnhancedAssistant (trade & lucky quick hub)
 */
(() => {
  const ns = (__nsc_scope = __nsc_scope || {});

  const RECENTLY_CLOSED_KEY = "nsc_recently_closed_v1";
  const RECENTLY_CLOSED_MAX = 25;

  function readLS(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeLS(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  // ===== 1. Local User Trust / Activity Score (0-100) =====
  function calcUserTrustScore(info) {
    if (!info || typeof info !== "object") {
      return { score: 0, tier: "未知", level: "neutral", summary: "信息加载中" };
    }
    const rank = Math.max(0, Number(info.rank || 0));
    const regDays = Math.max(0, Number(info.regDays || 0));
    const nPost = Math.max(0, Number(info.nPost || 0));
    const nComment = Math.max(0, Number(info.nComment || 0));
    const coin = Math.max(0, Number(info.coin || 0));

    // Weighted sub-scores (sum max = 100)
    const rankPts = Math.min(30, rank * 5); // Lv6 => 30
    const agePts = Math.min(25, Math.round(Math.log1p(regDays) / Math.log1p(730) * 25)); // 2yr => 25
    const actPts = Math.min(25, Math.round(Math.log1p(nPost * 3 + nComment) / Math.log1p(1500) * 25));
    const coinPts = Math.min(20, Math.round(Math.log1p(coin) / Math.log1p(5000) * 20));
    const score = Math.max(0, Math.min(100, rankPts + agePts + actPts + coinPts));

    let tier = "新号";
    let level = "low";
    if (score >= 82) { tier = "极佳"; level = "high"; }
    else if (score >= 66) { tier = "靠谱"; level = "good"; }
    else if (score >= 48) { tier = "正常"; level = "mid"; }
    else if (score >= 30) { tier = "观察"; level = "warn"; }

    const summary = `等级 ${rankPts}/30 · 注册 ${agePts}/25 · 活跃 ${actPts}/25 · 鸡腿 ${coinPts}/20（本地参考分，非官方信用）`;
    return { score, tier, level, summary };
  }

  // ===== 2. Feed Age Parsing, Filter & Sort =====
  function parseItemAgeDays(item, nowMs = Date.now()) {
    const raw = String((item && (item.timeTitle || item.timeText)) || "").trim();
    if (!raw) return Infinity;
    const cnRel = raw.match(/(\d+)\s*(秒|分钟|分|小时|天|周|个月|月|年)\s*前/);
    if (cnRel) {
      const n = Number(cnRel[1]) || 0;
      const u = cnRel[2];
      if (u === "秒") return n / 86400;
      if (u === "分钟" || u === "分") return n / 1440;
      if (u === "小时") return n / 24;
      if (u === "天") return n;
      if (u === "周") return n * 7;
      if (u === "个月" || u === "月") return n * 30;
      if (u === "年") return n * 365;
    }
    const enRel = raw.match(/(\d+)\s*(s|sec|m|min|h|hr|d|day|w|week|mo|month|y|year)s?\s*ago/i);
    if (enRel) {
      const n = Number(enRel[1]) || 0;
      const u = enRel[2].toLowerCase();
      if (u === "s" || u === "sec") return n / 86400;
      if (u === "m" || u === "min") return n / 1440;
      if (u === "h" || u === "hr") return n / 24;
      if (u === "d" || u === "day") return n;
      if (u === "w" || u === "week") return n * 7;
      if (u === "mo" || u === "month") return n * 30;
      if (u === "y" || u === "year") return n * 365;
    }
    if (/刚刚|just now/i.test(raw)) return 0;
    const normalized = raw.replace(/\s+/, "T");
    const ts = Date.parse(normalized);
    if (!Number.isNaN(ts)) return Math.max(0, (nowMs - ts) / 86400000);
    const md = raw.match(/^(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{1,2}))?/);
    if (md) {
      const now = new Date(nowMs);
      let yr = now.getFullYear();
      const dt = new Date(yr, Number(md[1]) - 1, Number(md[2]), Number(md[3] || 0), Number(md[4] || 0));
      if (dt.getTime() - nowMs > 86400000 * 2) dt.setFullYear(yr - 1);
      return Math.max(0, (nowMs - dt.getTime()) / 86400000);
    }
    return Infinity;
  }

  function filterAndSortFeed(items, opts = {}) {
    const arr = Array.isArray(items) ? items.slice() : [];
    const sort = opts.sort || "default"; // "default" | "views" | "replies"
    const maxRank = Number(opts.maxRank || 0); // 0 = no limit, >0 => reqRank <= maxRank
    const days = Number(opts.days || 0); // 0 = no limit
    const nowMs = Number(opts.nowMs || Date.now());

    let out = arr;
    if (maxRank > 0) {
      out = out.filter((it) => Number(it.reqRank || 0) <= maxRank);
    }
    if (days > 0) {
      out = out.filter((it) => parseItemAgeDays(it, nowMs) <= days);
    }
    if (sort === "views") {
      out.sort((a, b) => (Number(b.views || 0) - Number(a.views || 0)) || (Number(b.replies || 0) - Number(a.replies || 0)));
    } else if (sort === "replies") {
      out.sort((a, b) => (Number(b.replies || 0) - Number(a.replies || 0)) || (Number(b.views || 0) - Number(a.views || 0)));
    }
    return out;
  }

  // ===== 3. Recently Closed Posts (max 25) =====
  function getRecentlyClosed() {
    const arr = readLS(RECENTLY_CLOSED_KEY, []);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((it) => it && Number(it.postId || it.id || 0) > 0)
      .map((it) => ({
        id: Number(it.postId || it.id),
        postId: Number(it.postId || it.id),
        title: String(it.title || `主题 #${it.postId || it.id}`),
        category: String(it.category || "all"),
        categoryName: String(it.categoryName || ns.categoryName(it.category || "all")),
        author: String(it.author || "坛友"),
        authorUID: Number(it.uid || it.authorUID || 0),
        avatar: it.uid || it.authorUID ? `${ns.BASE_URL}/avatar/${Number(it.uid || it.authorUID)}.png` : "",
        views: 0,
        replies: 0,
        timeText: it.closedAt ? String(it.closedAt).slice(5, 16).replace("T", " ") : "",
        timeTitle: String(it.closedAt || ""),
        closedAt: String(it.closedAt || ""),
        page: Number(it.page || 1),
        reqRank: 0,
        isPinned: false,
        source: "local"
      }));
  }

  function recordRecentlyClosed(post, page = 1) {
    const pid = Number((post && (post.id || post.postId)) || 0);
    if (!pid) return;
    const arr = readLS(RECENTLY_CLOSED_KEY, []);
    const list = Array.isArray(arr) ? arr.filter((x) => Number(x.postId || x.id) !== pid) : [];
    list.unshift({
      postId: pid,
      title: String(post.title || `主题 #${pid}`),
      category: String(post.category || "all"),
      categoryName: String(post.categoryName || ""),
      uid: Number(post.authorUID || 0),
      author: String(post.author || ""),
      page: Number(page || post.page || 1),
      closedAt: new Date().toISOString()
    });
    writeLS(RECENTLY_CLOSED_KEY, list.slice(0, RECENTLY_CLOSED_MAX));
  }

  function removeRecentlyClosed(postId) {
    const pid = Number(postId || 0);
    const arr = readLS(RECENTLY_CLOSED_KEY, []);
    if (!Array.isArray(arr)) return;
    writeLS(RECENTLY_CLOSED_KEY, arr.filter((x) => Number(x.postId || x.id) !== pid));
  }

  function clearRecentlyClosed() {
    writeLS(RECENTLY_CLOSED_KEY, []);
  }

  // ===== 4. Custom Sidebar Category Order & Visibility =====
  function getOrderedCategories(prefs, includeHidden = false) {
    const base = Array.isArray(ns.CATEGORIES) ? ns.CATEGORIES : [];
    const bySlug = new Map(base.map((c) => [c.slug, c]));
    const savedOrder = Array.isArray(prefs && prefs.categoryOrder) ? prefs.categoryOrder : [];
    const hiddenSet = new Set(Array.isArray(prefs && prefs.hiddenCategories) ? prefs.hiddenCategories : []);
    hiddenSet.delete("all"); // Never allow hiding 广场

    const ordered = [];
    const used = new Set();
    for (const slug of savedOrder) {
      const cat = bySlug.get(slug);
      if (cat && !used.has(slug)) {
        ordered.push(cat);
        used.add(slug);
      }
    }
    for (const cat of base) {
      if (!used.has(cat.slug)) ordered.push(cat);
    }
    return ordered
      .map((c) => Object.assign({}, c, { hidden: hiddenSet.has(c.slug) }))
      .filter((c) => includeHidden || !c.hidden);
  }

  // ===== 5. Discover Hub Classification =====
  function classifyTradeBadge(title) {
    const t = String(title || "").trim();
    if (/^[【\[]\s*已出\s*[】\]]/.test(t)) return { label: "已出", cls: "done" };
    if (/^[【\[]\s*已收\s*[】\]]/.test(t)) return { label: "已收", cls: "done" };
    if (/^[【\[]\s*(?:不出|不出了|不收|不收了)\s*[】\]]/.test(t)) return { label: "结束", cls: "done" };
    if (/^[【\[]\s*(?:出|卖|出鸡)/.test(t)) return { label: "出", cls: "sell" };
    if (/^[【\[]\s*(?:收|求|收鸡)/.test(t)) return { label: "收", cls: "buy" };
    return null;
  }

  function isLuckyPostTitle(title) {
    return /抽奖|开奖|\/lucky\?|楼抽|送出?\d|抽\s*\d+\s*(?:个|名|台|份|位|鸡腿|刀|u|元)|福[利袋]/i.test(String(title || ""));
  }

  function computeHotRank(items) {
    const seen = new Set();
    const out = [];
    for (const it of Array.isArray(items) ? items : []) {
      const id = Number(it && it.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const views = Math.max(0, Number(it.views || 0));
      const replies = Math.max(0, Number(it.replies || 0));
      const heat = replies * 4 + Math.log1p(views) * 6 + (it.isFeatured ? 30 : 0);
      out.push(Object.assign({}, it, { heatScore: Math.round(heat) }));
    }
    out.sort((a, b) => (b.heatScore - a.heatScore) || (Number(b.replies || 0) - Number(a.replies || 0)));
    return out.slice(0, 25);
  }

  // ===== 6. Inline Preview Plain-Text Extractor =====
  function htmlToPlainText(html, maxLen = 220) {
    const raw = String(html || "")
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/\s+/g, " ")
      .trim();
    return raw.length > maxLen ? raw.slice(0, maxLen) + "…" : raw;
  }

  // ===== 7. Anti-AFF Link Cleaner =====
  const AFF_COUNT_KEY = "nsc_aff_cleaned_total_v1";
  const AFF_PARAMS = new Set([
    "aff", "affid", "aff_id", "affcode", "aff_code", "affkey", "aff_key",
    "aff_pid", "aff_uid", "affiliate", "affiliate_id",
    "ref", "refid", "ref_id", "refcode", "ref_code", "referrer", "referral", "referral_code",
    "invite", "inviter", "invite_code", "invited_by",
    "promoter", "partner_id", "via", "fpr",
    "a_aid", "a_bid", "a_cid",
    "clickid", "click_id", "irclickid", "sub_aff_id", "cps", "cpa",
    "gclid", "fbclid", "msclkid",
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id"
  ]);
  const HOST_AFF_PARAMS = [
    { match: (h) => /(?:^|\.)amazon\./i.test(h), params: ["tag", "linkcode", "camp", "creative"] },
    { match: (h) => /(?:^|\.)(?:aliyun|alibabacloud)\.com$/i.test(h), params: ["usercode", "spm", "scm", "p_trace"] },
    { match: (h) => /(?:^|\.)cloud\.tencent\.com$/i.test(h), params: ["cps_key", "fromsource", "from"] },
    { match: (h) => /(?:^|\.)vultr\.com$/i.test(h), params: ["ref", "refcode"] },
    { match: (h) => /(?:^|\.)digitalocean\.com$/i.test(h), params: ["refcode"] }
  ];
  const PURE_REF_SHORTLINKS = [
    {
      match: (h, p) => h === "m.do.co" && /^\/c\/[a-z0-9_-]+/i.test(p),
      target: "https://www.digitalocean.com/",
      reason: "DigitalOcean 推广短链"
    },
    {
      match: (h, p) => h === "refer.hetzner.cloud" && /^\/[a-z0-9_-]+/i.test(p),
      target: "https://www.hetzner.com/cloud",
      reason: "Hetzner 推广短链"
    }
  ];

  function parseWhitelistHosts(raw) {
    return String(raw || "")
      .split(/[,，\n\s]+/)
      .map((s) => s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
      .filter(Boolean);
  }

  function isWhitelistedHost(host, whitelistHosts) {
    const h = String(host || "").toLowerCase();
    return whitelistHosts.some((w) => h === w || h.endsWith("." + w));
  }

  function cleanAffURL(rawUrl, whitelistRaw = "", _depth = 0) {
    const original = String(rawUrl || "").trim();
    if (!original || _depth > 2) return { url: original, changed: false, reasons: [], original };
    let parsed;
    try {
      parsed = new URL(original, ns.BASE_URL || "https://www.nodeseek.com");
    } catch (_) {
      return { url: original, changed: false, reasons: [], original };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { url: original, changed: false, reasons: [], original };
    }
    let host = parsed.hostname.toLowerCase();
    // Unwrap NodeSeek /jump?to=... first so nested AFF links get cleaned
    if ((host === "www.nodeseek.com" || host === "nodeseek.com") && parsed.pathname === "/jump") {
      const to = parsed.searchParams.get("to");
      if (to) {
        const inner = cleanAffURL(to, whitelistRaw, _depth + 1);
        return {
          url: inner.url,
          changed: inner.changed,
          reasons: inner.reasons,
          original: inner.original,
          isPureRefShortlink: Boolean(inner.isPureRefShortlink)
        };
      }
      return { url: original, changed: false, reasons: [], original };
    }
    if (host === "www.nodeseek.com" || host === "nodeseek.com") {
      return { url: original, changed: false, reasons: [], original };
    }

    const whitelistHosts = Array.isArray(whitelistRaw) ? whitelistRaw : parseWhitelistHosts(whitelistRaw);
    if (whitelistHosts.length && isWhitelistedHost(host, whitelistHosts)) {
      return { url: original, changed: false, reasons: [], original };
    }

    const reasons = [];
    let changed = false;

    // 1. Dedicated referral shortlink domains
    for (const rule of PURE_REF_SHORTLINKS) {
      if (rule.match(host, parsed.pathname)) {
        return { url: rule.target, changed: true, reasons: [rule.reason], original, isPureRefShortlink: true };
      }
    }

    // 2. Classic WHMCS /aff.php rewrite (preserves product pid/gid/rp without affiliate cookie)
    if (/\/aff\.php$/i.test(parsed.pathname)) {
      const pid = parsed.searchParams.get("pid");
      const gid = parsed.searchParams.get("gid");
      const rp = parsed.searchParams.get("rp");
      const redir = parsed.searchParams.get("to") || parsed.searchParams.get("url") || parsed.searchParams.get("redirect");
      if (redir && /^https?:\/\//i.test(redir)) {
        const inner = cleanAffURL(redir, whitelistHosts, _depth + 1);
        return { url: inner.url, changed: true, reasons: ["aff.php 跳转"].concat(inner.reasons), original };
      }
      if (rp && rp.startsWith("/")) {
        const inner = cleanAffURL(`${parsed.origin}${rp}`, whitelistHosts, _depth + 1);
        return { url: inner.url, changed: true, reasons: ["aff.php -> 直达商品"].concat(inner.reasons), original };
      }
      if (pid && /^\d+$/.test(pid)) {
        return { url: `${parsed.origin}/cart.php?a=add&pid=${pid}`, changed: true, reasons: ["aff.php -> 直达商品"], original };
      }
      if (gid && /^\d+$/.test(gid)) {
        return { url: `${parsed.origin}/cart.php?gid=${gid}`, changed: true, reasons: ["aff.php -> 直达分组"], original };
      }
      return { url: `${parsed.origin}/`, changed: true, reasons: ["aff.php -> 官网首页"], original };
    }

    // 3. Path-based referral segment stripping (e.g. /aff/123, /ref/abc, /invite/xyz, /referral/foo)
    const pathRefRe = /\/(aff|ref|invite|referral|promoter)\/[A-Za-z0-9_-]{3,40}\/?$/i;
    if (pathRefRe.test(parsed.pathname)) {
      const m = parsed.pathname.match(pathRefRe);
      const nextPath = parsed.pathname.replace(pathRefRe, "/") || "/";
      parsed.pathname = nextPath;
      reasons.push(`/${m[1]}/...`);
      changed = true;
    }

    // 4. Query parameter stripping (general + host-specific)
    const extraParams = new Set();
    for (const hr of HOST_AFF_PARAMS) {
      if (hr.match(host)) hr.params.forEach((p) => extraParams.add(p.toLowerCase()));
    }
    const delKeys = [];
    for (const [k] of parsed.searchParams.entries()) {
      const lk = k.toLowerCase();
      if (AFF_PARAMS.has(lk) || extraParams.has(lk)) {
        delKeys.push(k);
      }
    }
    if (delKeys.length) {
      const unique = Array.from(new Set(delKeys));
      for (const k of unique) {
        parsed.searchParams.delete(k);
        reasons.push(k);
      }
      changed = true;
    }

    // 5. Hash query fragment stripping (e.g. #/?ref=abc or #aff=123)
    if (parsed.hash && /[?&#](?:aff|ref|refcode|invite|utm_|clickid)/i.test(parsed.hash)) {
      const qIdx = parsed.hash.indexOf("?");
      if (qIdx >= 0) {
        const prefix = parsed.hash.slice(0, qIdx + 1);
        const hp = new URLSearchParams(parsed.hash.slice(qIdx + 1));
        const hDel = [];
        for (const [k] of hp.entries()) {
          const lk = k.toLowerCase();
          if (AFF_PARAMS.has(lk) || extraParams.has(lk)) hDel.push(k);
        }
        if (hDel.length) {
          for (const k of new Set(hDel)) {
            hp.delete(k);
            reasons.push(`#${k}`);
          }
          const rest = hp.toString();
          parsed.hash = rest ? `${prefix}${rest}` : prefix.slice(0, -1);
          changed = true;
        }
      }
    }

    return {
      url: changed ? parsed.href : original,
      changed,
      reasons: Array.from(new Set(reasons)).slice(0, 6),
      original
    };
  }

  function getAffCleanedTotal() {
    const v = Number(readLS(AFF_COUNT_KEY, 0) || 0);
    return Number.isFinite(v) && v > 0 ? v : 0;
  }

  function addAffCleanedCount(delta = 1) {
    const n = Math.max(0, Math.floor(Number(delta) || 0));
    if (!n) return getAffCleanedTotal();
    const next = getAffCleanedTotal() + n;
    writeLS(AFF_COUNT_KEY, next);
    return next;
  }

  // ===== 8. Temporary / Timed Keyword Mute =====
  function pruneExpiredTempMutes(list, now = Date.now()) {
    if (!Array.isArray(list)) return [];
    return list.filter((it) => it && String(it.kw || "").trim() && Number(it.expiresAt || 0) > now);
  }

  function formatRemainingTime(expiresAt, now = Date.now()) {
    const diff = Number(expiresAt || 0) - now;
    if (diff <= 0) return "已过期";
    const totalMin = Math.max(1, Math.ceil(diff / 60000));
    const d = Math.floor(totalMin / 1440);
    const h = Math.floor((totalMin % 1440) / 60);
    const m = totalMin % 60;
    if (d > 0) return `剩 ${d}天${h > 0 ? `${h}小时` : ""}`;
    if (h > 0) return `剩 ${h}小时${m > 0 ? `${m}分` : ""}`;
    return `剩 ${m}分钟`;
  }

  function matchTempMute(item, list, now = Date.now()) {
    if (!Array.isArray(list) || !list.length) return null;
    const hay = `${(item && item.title) || ""} ${(item && item.author) || ""}`.toLowerCase();
    if (!hay.trim()) return null;
    for (const entry of list) {
      if (!entry) continue;
      const kw = String(entry.kw || "").trim().toLowerCase();
      const exp = Number(entry.expiresAt || 0);
      if (kw && exp > now && hay.includes(kw)) {
        return entry;
      }
    }
    return null;
  }

  function parseTempMuteDurationMs(amount, unit = "days") {
    const n = Number(amount || 0);
    if (!Number.isFinite(n) || n <= 0) return 0;
    const clamped = Math.min(365, n);
    if (unit === "hours") return Math.round(Math.min(720, clamped) * 3600000);
    return Math.round(clamped * 86400000);
  }

  ns.extras = {
    RECENTLY_CLOSED_KEY,
    RECENTLY_CLOSED_MAX,
    calcUserTrustScore,
    parseItemAgeDays,
    filterAndSortFeed,
    getRecentlyClosed,
    recordRecentlyClosed,
    removeRecentlyClosed,
    clearRecentlyClosed,
    getOrderedCategories,
    classifyTradeBadge,
    isLuckyPostTitle,
    computeHotRank,
    htmlToPlainText,
    cleanAffURL,
    getAffCleanedTotal,
    addAffCleanedCount,
    pruneExpiredTempMutes,
    formatRemainingTime,
    matchTempMute,
    parseTempMuteDurationMs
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

  let _visitedSetCache = null;
  let _visitedArrCache = null;

  function getVisitedSet() {
    if (_visitedSetCache !== null) return _visitedSetCache;
    const arr = readJSONLocal(VISITED_KEY, []);
    _visitedArrCache = Array.isArray(arr) ? arr : [];
    _visitedSetCache = new Set(_visitedArrCache.map(String));
    return _visitedSetCache;
  }

  function markVisited(postId) {
    if (!postId) return;
    const key = `post:${postId}`;
    const set = getVisitedSet();
    if (!Array.isArray(_visitedArrCache)) _visitedArrCache = [];
    const list = _visitedArrCache.filter((x) => x !== key && x !== String(postId));
    list.push(key);
    if (list.length > 4000) list.splice(0, list.length - 4000);
    _visitedArrCache = list;
    if (set.size > 4050) {
      _visitedSetCache = new Set(list.map(String));
    } else {
      set.add(key);
    }
    writeJSONLocal(VISITED_KEY, list);
  }

  function invalidateVisitedCache() {
    _visitedSetCache = null;
    _visitedArrCache = null;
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

        histQuery: "",
        histMode: "title", // "title" | "body"
        histTab: "all", // "all" | "closed"
        histSearching: false,
        histProgress: "",
        histSnippets: {},

        feedFilterOpen: false,
        feedSort: "default", // "default" | "views" | "replies"
        feedMaxRank: 0,
        feedDays: 0,
        feedMultiLoading: false,

        dmReplyDraft: "",
        dmSending: false,
        dmLastError: "",
        dmLoading: false,
        dmLoadError: "",

        floatCalc: null, // { open, x, y, targetId, calc, rates, rateStatus, matchedCount, sourcePostId }

        popover: null,
        modal: null // null | { type: "search" | "new" | "edit" | "settings" | "center" | "lightbox" | "note" | "discover-hub", ... }
      };

      this.rootEl = document.createElement("div");
      this.rootEl.className = "nsc-app";
      this.rootEl.dataset.density = prefs.fontSize || "normal";
      this.rootEl.dataset.hideSig = prefs.hideSignatures ? "1" : "0";
      if (prefs.sidebarCollapsed) this.rootEl.classList.add("sidebar-collapsed");
      this.syncListLayout();

      this.popoverHost = document.createElement("div");
      this.popoverHost.className = "nsc-popover-host";

      this.modalHost = document.createElement("div");

      this.calcHost = document.createElement("div");
      this.calcHost.className = "nsc-float-calc-host";

      this.toastHost = document.createElement("div");
      this.toastHost.className = "nsc-toast-host";

      this.syncTheme(prefs.theme);

      this.shadow.appendChild(this.rootEl);
      this.shadow.appendChild(this.popoverHost);
      this.shadow.appendChild(this.modalHost);
      this.shadow.appendChild(this.calcHost);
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
      this._onImgError = (e) => {
        const img = e.target;
        if (!img || img.tagName !== "IMG") return;
        if (img.dataset.nscRefRetried === "1") return;
        const src = img.getAttribute("src") || "";
        if (!src || src.startsWith("data:") || src.startsWith("blob:")) return;
        img.dataset.nscRefRetried = "1";
        const cur = (img.getAttribute("referrerpolicy") || "origin").toLowerCase();
        img.setAttribute("referrerpolicy", cur === "no-referrer" ? "origin" : "no-referrer");
        const orig = src;
        img.src = "";
        img.src = orig;
      };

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
      this.modalHost.addEventListener("wheel", (e) => this.handleLightboxWheel(e), { passive: false });
      this.modalHost.addEventListener("pointerdown", (e) => this.handleLightboxPointerDown(e));
      this.modalHost.addEventListener("dblclick", (e) => this.handleLightboxDblClick(e));
      this.rootEl.addEventListener("change", (e) => this.handleRootChange(e));
      this.popoverHost.addEventListener("click", this._onPopoverClick);
      this.calcHost.addEventListener("click", (e) => this.handleFloatCalcClick(e));
      this.calcHost.addEventListener("input", (e) => this.handleFloatCalcInput(e));
      this.calcHost.addEventListener("change", (e) => this.handleFloatCalcInput(e));
      this.calcHost.addEventListener("pointerdown", (e) => this.handleFloatCalcDragStart(e));
      this.shadow.addEventListener("error", this._onImgError, true);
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
      this.rootEl.dataset.hideSig = nextPrefs.hideSignatures ? "1" : "0";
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
      const hay = `${item.title || ""} ${item.author || ""}`.toLowerCase();
      if (Array.isArray(this.prefs.tempMuteKeywords) && this.prefs.tempMuteKeywords.length && ns.extras && ns.extras.matchTempMute) {
        const hitTemp = ns.extras.matchTempMute(item, this.prefs.tempMuteKeywords);
        if (hitTemp) {
          return `${hitTemp.kw} · ${ns.extras.formatRemainingTime(hitTemp.expiresAt)}`;
        }
      }
      const rawMute = this.prefs.muteKeywords || "";
      if (this._muteKwRaw !== rawMute) {
        this._muteKwRaw = rawMute;
        this._muteKwArr = parseKeywords(rawMute);
      }
      const mutes = this._muteKwArr || [];
      if (!mutes.length) return "";
      return mutes.find((kw) => hay.includes(kw)) || "";
    }

    isHighlighted(item) {
      const rawHL = this.prefs.highlightKeywords || "";
      if (this._hlKwRaw !== rawHL) {
        this._hlKwRaw = rawHL;
        this._hlKwArr = parseKeywords(rawHL);
      }
      const kws = this._hlKwArr || [];
      if (!kws.length) return false;
      const title = String(item.title || "").toLowerCase();
      return kws.some((kw) => title.includes(kw));
    }

    async init() {
      // Paint cached user identity on frame 1 so sidebar never flashes logged-out
      if (ns.readUserHint) {
        const cachedU = ns.readUserHint();
        if (cachedU) this.state.user = Object.assign({}, this.state.user, cachedU);
      }
      try {
        const u = ns.api.extractUserFromDoc(document);
        if (u && u.signedIn) {
          this.state.user = Object.assign({}, this.state.user, u);
          if (ns.saveUserHint) ns.saveUserHint(this.state.user);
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

      let usedSSRFeed = false;
      let usedSSRPost = false;
      const canTrySSR = typeof document !== "undefined" && this.prefs.sourceMode !== "rss";

      if (canTrySSR && this.state.view === "feed") {
        const wantPostSort = (this.prefs.feedTimeSort || "reply") === "post";
        const urlHasPostSort = typeof location !== "undefined" && /[?&]sortBy=postTime\b/i.test(location.search || "");
        const hasSSRList = Boolean(
          document.querySelector && document.querySelector("ul.post-list:not(.topic-carousel-panel) > li, .post-list-item")
        );
        if (hasSSRList && (!wantPostSort || urlHasPostSort) && ns.api.parseFeedDocument) {
          try {
            const parsed = ns.api.parseFeedDocument(document, this.state.category);
            if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
              if (wantPostSort && parsed.items.length > 1) {
                const pinned = parsed.items.filter((it) => it.isPinned);
                const normal = parsed.items.filter((it) => !it.isPinned).sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
                parsed.items = pinned.concat(normal);
              }
              this.state.items = parsed.items;
              this.state.hasMore = Boolean(parsed.hasMore);
              this.state.listSource = "web";
              this.state.listLoading = false;
              this.state.listNotice = "";
              if (parsed.user && parsed.user.signedIn && !this.state.user.signedIn) {
                this.state.user = Object.assign({}, this.state.user, parsed.user);
                if (ns.saveUserHint) ns.saveUserHint(this.state.user);
              }
              if (ns.api.seedFeedCache) {
                ns.api.seedFeedCache(this.state.category, this.state.page, this.prefs.sourceMode, this.prefs.feedTimeSort || "reply", parsed);
              }
              usedSSRFeed = true;
            }
          } catch (_) {}
        }
      }

      if (canTrySSR && route.postId && ns.api.parsePostDocument) {
        const hasSSRPost = Boolean(
          document.querySelector && document.querySelector("h1.post-title, .nsk-post h1, article.post-content, .post-content")
        );
        if (hasSSRPost) {
          try {
            const parsedPost = ns.api.parsePostDocument(document, route.postId, route.postPage || 1);
            if (parsedPost && (parsedPost.contentHTML || (parsedPost.comments && parsedPost.comments.length > 0))) {
              if (parsedPost.user && parsedPost.user.signedIn && !this.state.user.signedIn) {
                this.state.user = Object.assign({}, this.state.user, parsedPost.user);
              }
              this.state.post = parsedPost;
              this.state.postMaxLoadedPage = parsedPost.page || route.postPage || 1;
              this.state.postLoading = false;
              this.state.postError = "";
              markVisited(route.postId);
              addHistory(parsedPost);
              if (ns.api.seedPostCache) ns.api.seedPostCache(parsedPost, route.postPage || 1);
              usedSSRPost = true;
            }
          } catch (_) {}
        }
      }

      this.render();

      const tasks = [];
      if (!usedSSRFeed) tasks.push(this.loadList(false));
      if (route.profileUid) {
        tasks.push(this.openProfile(route.profileUid, `UID ${route.profileUid}`, "discussions", false));
      } else if (route.postId && !usedSSRPost) {
        tasks.push(this.loadPost(route.postId, route.postPage || 1, false));
      } else if (usedSSRPost) {
        this.hydrateLevelsForCurrentPost();
        const ssrPostId = route.postId;
        ns.getDraft(`reply:${ssrPostId}`).then((draft) => {
          if (draft && Number(this.state.postId) === Number(ssrPostId) && !this.state.replyText) {
            this.state.replyText = draft;
            const ta = this.rootEl.querySelector("#nsc-reply-input");
            if (ta && !ta.value) ta.value = draft;
          }
        }).catch(() => {});
      }
      tasks.push(this.refreshUnread());
      tasks.push(this.refreshSelfProfile());
      await Promise.allSettled(tasks);

      // Silent daily auto check-in (default fixed +5 🍗)
      this.maybeAutoCheckin();

      this._unreadTimer = setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) return;
        this.refreshUnread();
        this.maybeAutoCheckin();
      }, 90000);
    }

    async refreshSelfProfile() {
      if (!this.state.user.signedIn || !this.state.user.uid) return;
      const info = await ns.api.fetchUserInfo(this.state.user.uid);
      if (info) {
        this.state.user = Object.assign({}, this.state.user, info, { signedIn: true });
        if (ns.saveUserHint) ns.saveUserHint(this.state.user);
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

    async loadList(append = false, bypassCache = false) {
      if (append) {
        if (this.state.listLoadingMore || !this.state.hasMore || this.state.listLoading) return;
        this.state.listLoadingMore = true;
        this.renderLoadMore();
      } else {
        this.state.listLoading = true;
        this.state.listNotice = "";
        this.renderList(false);
      }

      const listToken = (this._listReqToken = (this._listReqToken || 0) + 1);
      const targetPage = append ? this.state.page + 1 : this.state.page;
      let appendedItems = [];
      let appendFailed = false;

      try {
        let res;
        if (this.state.view === "history") {
          this.state.items =
            this.state.histTab === "closed" && ns.extras
              ? ns.extras.getRecentlyClosed()
              : getHistoryList();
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
          if (this._listReqToken !== listToken) return;
          this.state.items = notifItems;
          this.state.hasMore = false;
          this.state.listSource = "web";
          this.state.listLoading = false;
          this.state.listLoadingMore = false;
          this.renderList(false);
          this.refreshUnread();
          return;
        } else {
          res = await ns.api.fetchFeed(this.state.category, targetPage, this.prefs.sourceMode, this.prefs.feedTimeSort || "reply", bypassCache);
        }
        if (this._listReqToken !== listToken) return;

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
        if (this._listReqToken !== listToken) return;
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
          const opUidRef = Number(this.state.post.authorUID || 0);
          const opNameRef = String(this.state.post.author || "").trim();
          const added = (next.comments || [])
            .filter((c) => !existFloors.has(c.floor))
            .map((c) => {
              if (!c.isOP && ((opUidRef > 0 && Number(c.authorUID) === opUidRef) || (opNameRef && opNameRef !== "坛友" && c.author === opNameRef))) {
                return Object.assign({}, c, { isOP: true });
              }
              return c;
            });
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
        if (this.state.post && this.state.post.id && ns.extras) {
          ns.extras.recordRecentlyClosed(this.state.post, this.state.postPage || 1);
        }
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

      const reqToken = (this._postReqToken = (this._postReqToken || 0) + 1);
      const draftPromise = ns.getDraft(`reply:${postId}`).catch(() => "");
      const postPromise = ns.api.fetchPost(postId, page);
      this.state.replyText = "";

      draftPromise.then((draft) => {
        if (this._postReqToken !== reqToken || Number(this.state.postId) !== Number(postId)) return;
        if (draft && !this.state.replyText) {
          this.state.replyText = draft;
          const ta = this.rootEl.querySelector("#nsc-reply-input");
          if (ta && !ta.value) ta.value = draft;
        }
      });

      try {
        const post = await postPromise;
        if (this._postReqToken !== reqToken) return;
        if (post.user && post.user.signedIn && !this.state.user.signedIn) {
          this.state.user = Object.assign({}, this.state.user, post.user);
          this.renderSidebar();
          this.refreshSelfProfile();
        }
        this.state.post = post;
        this.state.postMaxLoadedPage = post.page || page;
        addHistory(post);
      } catch (err) {
        if (this._postReqToken !== reqToken) return;
        this.state.post = null;
        this.state.postError = err.message || "加载帖子失败";
      } finally {
        if (this._postReqToken !== reqToken) return;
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
      let otherUnreadLeft = 0;
      if (this.state.view === "notifications" && this.state.notifTab === kind) {
        for (const it of this.state.items) {
          if (!it.read && (markAll || (rawId > 0 && Number(it.rawId) === Number(rawId)))) {
            it.read = true;
            decremented += 1;
          } else if (!it.read) {
            otherUnreadLeft += 1;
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
        const res = await ns.api.markNotificationsRead(kind, rawId > 0 ? [rawId] : [], markAll === true);
        // Only escalate to ?all=true when the user explicitly clicked "全部已读"
        if (markAll === true && res && res.success === false) {
          await ns.api.markNotificationsRead(kind, [], true);
        }
      } catch (_) {
        if (markAll === true) {
          try {
            await ns.api.markNotificationsRead(kind, [], true);
          } catch (__) {}
        }
      }
      await this.refreshUnread();
    }

    async hydrateLevelsForCurrentPost() {
      if (!this.state.post) return;
      const pid = Number(this.state.post.id || 0);
      const token = (this._lvHydrateToken = (this._lvHydrateToken || 0) + 1);
      const uids = new Set();
      if (this.state.post.authorUID) uids.add(this.state.post.authorUID);
      for (const c of this.state.post.comments || []) {
        if (c.authorUID) uids.add(c.authorUID);
      }
      const applyBadge = (uid, rank) => {
        this.shadow.querySelectorAll(`[data-uid-lv="${uid}"]`).forEach((el) => {
          el.textContent = `Lv${rank}`;
          el.className = lvBadgeClass(rank);
          el.style.display = "inline-flex";
        });
      };
      // Pass 1: apply cached user ranks instantaneously (0 network cost)
      const toFetch = [];
      for (const uid of uids) {
        const hit = ns.api._userCache && ns.api._userCache.get(Number(uid));
        if (hit && Date.now() - hit.at < 300000 && hit.data) {
          applyBadge(uid, hit.data.rank);
        } else {
          toFetch.push(uid);
        }
      }
      // Pass 2: cap uncached lookups to 8 per post & abort if user switched posts
      const limited = toFetch.slice(0, 8);
      if (!limited.length) return;
      await Promise.allSettled(
        limited.map(async (uid) => {
          if (this._lvHydrateToken !== token || !this.state.post || Number(this.state.post.id) !== pid) return;
          const info = await ns.api.fetchUserInfo(uid);
          if (!info || this._lvHydrateToken !== token || !this.state.post || Number(this.state.post.id) !== pid) return;
          applyBadge(uid, info.rank);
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
            if (ls.nsx_visited_posts) {
              writeJSONLocal(VISITED_KEY, ls.nsx_visited_posts);
              invalidateVisitedCache();
            }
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

    renderHistListBodyOnly() {
      const listEl = this.rootEl.querySelector(".nsc-thread-list");
      if (!listEl) return;
      const visited = getVisitedSet();
      const myRank = this.state.user.signedIn && this.state.user.rank !== null ? Number(this.state.user.rank) : 99;
      const q = String(this.state.histQuery || "").trim();
      const lq = q.toLowerCase();
      const visible = lq
        ? this.state.items.filter((it) => {
            if (String(it.title || "").toLowerCase().includes(lq)) return true;
            if (this.state.histMode === "body" && this.state.histSnippets && this.state.histSnippets[it.id]) return true;
            return false;
          })
        : this.state.items;
      listEl.innerHTML = visible.length
        ? visible.map((it) => this.buildThreadItemHTML(it, visited, myRank, q, this.state.histSnippets)).join("")
        : `<div class="nsc-empty" style="height:220px"><p style="margin:0">${lq ? "没有匹配的历史记录" : "暂无内容"}</p></div>`;
    }

    async runHistoryBodySearch() {
      const q = String(this.state.histQuery || "").trim();
      if (!q) {
        this.state.histSnippets = {};
        this.renderList(false);
        return;
      }
      const lq = q.toLowerCase();
      const cacheKey = "nsc_col_body_cache_v1";
      const cache = readJSONLocal(cacheKey, {}) || {};
      const items = this.state.items.slice();
      const snippets = {};
      this.state.histSearching = true;
      let done = 0;
      const total = items.length;
      const token = (this._histSearchToken = (this._histSearchToken || 0) + 1);
      const updateProgress = () => {
        this.state.histProgress = `正文检索 ${done} / ${total}...`;
        const el = this.rootEl.querySelector("#nsc-hist-progress");
        if (el) el.textContent = this.state.histProgress;
      };
      updateProgress();

      const worker = async (queue) => {
        while (queue.length && this._histSearchToken === token) {
          const it = queue.shift();
          let bodyText = typeof cache[it.id] === "string" ? cache[it.id] : null;
          if (bodyText === null && !String(it.title || "").toLowerCase().includes(lq)) {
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
      if (this._histSearchToken !== token) return;

      const keys = Object.keys(cache);
      if (keys.length > 200) {
        for (const k of keys.slice(0, keys.length - 200)) delete cache[k];
      }
      writeJSONLocal(cacheKey, cache);

      this.state.histSnippets = snippets;
      this.state.histSearching = false;
      const matchedCount = items.filter((it) => String(it.title || "").toLowerCase().includes(lq) || snippets[it.id]).length;
      this.state.histProgress = `正文检索完成：匹配 ${matchedCount} / ${total} 条`;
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
      if (!handle) {
        // Start prefetching immediately on press-down (~80-120ms head start before click, zero sweep noise)
        if (ns.api && ns.api.prefetchPost) {
          const item = e.target.closest(".nsc-thread-item[data-id]");
          if (item && item.dataset.notifKind !== "message") {
            const id = Number(item.dataset.id || 0);
            if (id) {
              this._lastPrefetchId = id;
              ns.api.prefetchPost(id, Number(item.dataset.page || 1));
            }
          }
        }
        return;
      }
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
      if (!ns.api) return;
      const navBtn = e.target.closest(".nsc-nav-item[data-cat]");
      if (navBtn && ns.api.prefetchFeed) {
        const cat = navBtn.dataset.cat;
        if (cat && cat !== this._lastPrefetchCat) {
          if (this._catPrefetchTimer) clearTimeout(this._catPrefetchTimer);
          this._catPrefetchTimer = setTimeout(() => {
            this._lastPrefetchCat = cat;
            ns.api.prefetchFeed(cat, 1, this.prefs.sourceMode, this.prefs.feedTimeSort || "reply");
          }, 80);
        }
        return;
      }
      if (!ns.api.prefetchPost) return;
      const item = e.target.closest(".nsc-thread-item[data-id]");
      if (!item || item.dataset.notifKind === "message") return;
      const id = Number(item.dataset.id || 0);
      if (!id || id === this._lastPrefetchId) return;
      if (this._prefetchTimer) clearTimeout(this._prefetchTimer);
      this._prefetchTimer = setTimeout(() => {
        this._lastPrefetchId = id;
        ns.api.prefetchPost(id, Number(item.dataset.page || 1));
      }, 65);
    }

    handlePointerOut(e) {
      const navBtn = e.target.closest(".nsc-nav-item[data-cat]");
      if (navBtn) {
        const rel = e.relatedTarget;
        if (!rel || !navBtn.contains(rel)) {
          if (this._catPrefetchTimer) {
            clearTimeout(this._catPrefetchTimer);
            this._catPrefetchTimer = null;
          }
          this._lastPrefetchCat = "";
        }
        return;
      }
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
        const replyPid = Number(this.state.post.id);
        const maxLoadedFloor = (this.state.post.comments || []).reduce((mx, c) => Math.max(mx, Number(c.floor || 0)), 0);
        const estFloor = Math.max(maxLoadedFloor, Number(this.state.post.replies || 0)) + 1;
        if (ns.tradeTools) {
          ns.tradeTools.recordMyReply(replyPid, estFloor);
          const lucky = ns.tradeTools.parseLuckyLinkFromText(this.state.post.opMarkdown || this.state.post.contentHTML || "");
          if (lucky && lucky.postId === replyPid) {
            ns.tradeTools.upsertLuckyRecord({
              postId: replyPid,
              title: this.state.post.title || `抽奖帖 #${replyPid}`,
              role: "participant",
              time: lucky.time,
              count: lucky.count,
              start: lucky.start,
              dedupe: lucky.dedupe
            });
          }
        }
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
      if (this.state.modal && this.state.modal.type === "lightbox") {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          this.stepLightbox(-1);
          return;
        }
        if (e.key === "ArrowRight") {
          e.preventDefault();
          this.stepLightbox(1);
          return;
        }
        if (e.key === "+" || e.key === "=") {
          e.preventDefault();
          this.zoomLightbox(0.25);
          return;
        }
        if (e.key === "-") {
          e.preventDefault();
          this.zoomLightbox(-0.25);
          return;
        }
        if (e.key === "0") {
          e.preventDefault();
          this.resetLightboxZoom();
          return;
        }
      }
      const active = this.shadow.activeElement;
      const isTyping = active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT");
      const isMdEditor = active && (active.id === "nsc-reply-input" || active.id === "nsc-new-content" || active.id === "nsc-edit-content");
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && active && active.id === "nsc-dm-reply-input") {
        e.preventDefault();
        this.handleSendDMReply();
        return;
      }
      if (active && active.id === "nsc-lk-import-inp" && e.key === "Enter") {
        e.preventDefault();
        const addBtn = this.modalHost.querySelector('[data-modal-action="lucky-import-manual"]');
        if (addBtn) addBtn.click();
        return;
      }
      if (active && active.id === "nsc-lk-note-inp") {
        if (e.key === "Enter") {
          e.preventDefault();
          const saveBtn = this.modalHost.querySelector('[data-modal-action="lucky-save-note"]');
          if (saveBtn) saveBtn.click();
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          const cancelBtn = this.modalHost.querySelector('[data-modal-action="lucky-cancel-note"]');
          if (cancelBtn) cancelBtn.click();
          return;
        }
      }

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
          if (ns.api.invalidateFeed) ns.api.invalidateFeed();
          this.loadList(false, true);
          if (this.state.rightMode === "post" && this.state.postId) {
            if (ns.api.invalidatePost) ns.api.invalidatePost(this.state.postId);
            this.loadPost(this.state.postId, 1, false);
          }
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
      } else if (target && target.id === "nsc-hist-search-input") {
        this.state.histQuery = target.value;
        if (this.state.histMode === "title" || !target.value.trim()) {
          if (!target.value.trim()) this.state.histSnippets = {};
          this.renderHistListBodyOnly();
        }
      } else if (target && target.id === "nsc-dm-reply-input") {
        this.state.dmReplyDraft = target.value;
      }
    }

    handleRootChange(e) {
      const t = e.target;
      if (!t) return;
      if (t.id === "nsc-ff-rank") {
        this.state.feedMaxRank = Number(t.value || 0);
        this.renderList(false);
      } else if (t.id === "nsc-ff-days") {
        this.state.feedDays = Number(t.value || 0);
        this.renderList(false);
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
        // Fallback unwrap for any /jump?to=... external redirect link (plus anti-AFF cleaning)
        if (/^(?:https?:\/\/www\.nodeseek\.com)?\/jump\?/i.test(href)) {
          try {
            const parsed = new URL(href, ns.BASE_URL);
            const to = parsed.searchParams.get("to");
            if (to) {
              const inner = new URL(to);
              if (inner.protocol === "http:" || inner.protocol === "https:") {
                e.preventDefault();
                let finalUrl = inner.href;
                if (this.prefs.cleanAff && ns.extras && ns.extras.cleanAffURL) {
                  const res = ns.extras.cleanAffURL(finalUrl, this.prefs.affWhitelist || "");
                  if (res.changed) {
                    finalUrl = res.url;
                    ns.extras.addAffCleanedCount(1);
                    this.toast(`已净化 AFF（${res.reasons.join(", ")}）`, "info");
                  }
                }
                window.open(finalUrl, "_blank", "noopener,noreferrer");
                return;
              }
            }
          } catch (_) {}
        }
        // Click-time anti-AFF safety net for any external link
        if (this.prefs.cleanAff && ns.extras && ns.extras.cleanAffURL && /^https?:\/\//i.test(href) && !/^https?:\/\/(?:www\.)?nodeseek\.com\b/i.test(href) && !link.dataset.nscAffCleaned) {
          const res = ns.extras.cleanAffURL(href, this.prefs.affWhitelist || "");
          if (res.changed) {
            e.preventDefault();
            link.setAttribute("href", res.url);
            link.dataset.nscAffCleaned = "1";
            ns.extras.addAffCleanedCount(1);
            this.toast(`已净化 AFF（${res.reasons.join(", ")}）`, "info");
            window.open(res.url, "_blank", "noopener,noreferrer");
            return;
          }
        }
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
        const scope = e.target.closest(".nsc-thread-container, .nsc-dm-wrap, .nsc-profile-wrap") || e.target.closest(".nsc-prose");
        const allImgs = Array.from(scope.querySelectorAll(".nsc-prose img"))
          .filter((im) => !im.classList.contains("sticker") && !im.classList.contains("nq-badge") && im.src);
        const images = allImgs.map((im) => ({
          src: im.currentSrc || im.src,
          alt: im.alt || "",
          refPol: im.getAttribute("referrerpolicy") || (ns.resolveImageReferrerPolicy ? ns.resolveImageReferrerPolicy(im.src) : "origin")
        }));
        const idx = Math.max(0, allImgs.indexOf(e.target));
        this.state.modal = {
          type: "lightbox",
          src: images[idx] ? images[idx].src : e.target.src,
          images: images.length ? images : [{ src: e.target.src, alt: e.target.alt || "", refPol: "origin" }],
          index: idx,
          zoom: 1,
          tx: 0,
          ty: 0
        };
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
        case "open-admin-call":
          this.openPopover({
            type: "admin-call",
            targetId: btn.dataset.target || "nsc-reply-input",
            anchorRect: btn.getBoundingClientRect()
          });
          break;
        case "open-calculator":
          this.openCalculatorModal(btn.dataset.target || "nsc-reply-input");
          break;
        case "open-lucky-tracker":
          this.openLuckyTrackerModal();
          break;
        case "open-lucky-announce":
          this.openLuckyAnnounceModal();
          break;
        case "set-trade-status":
          this.handleSetTradeStatus(btn.dataset.status || "", btn);
          break;
        case "jump-my-floor": {
          const fl = Number(btn.dataset.floor || 0);
          if (fl > 0) {
            const target = this.rootEl.querySelector(`#nsc-floor-${fl}`);
            if (target) {
              target.scrollIntoView({ behavior: "smooth", block: "center" });
              target.classList.remove("floor-pulse");
              void target.offsetWidth;
              target.classList.add("floor-pulse");
            } else {
              const pg = Math.floor((fl - 1) / 10) + 1;
              if (this.state.postId) this.openPost(this.state.postId, pg, fl);
            }
          }
          break;
        }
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
              // Persist updated vote count in memory so re-renders (onlyOP/sort) keep it
              if (this.state.post && Number(this.state.post.id) === pid) {
                const field = kind === "like" ? "likes" : kind === "upvote" ? "upvotes" : "dislikes";
                if (cid > 0 && cid === Number(this.state.post.opCommentId || 0)) {
                  this.state.post.opVotes = this.state.post.opVotes || { likes: 0, upvotes: 0, dislikes: 0 };
                  this.state.post.opVotes[field] = nextCnt;
                } else if (cid > 0 && Array.isArray(this.state.post.comments)) {
                  const targetC = this.state.post.comments.find((c) => Number(c.commentId) === cid);
                  if (targetC) targetC[field] = nextCnt;
                }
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
          if (ns.api.invalidateFeed) ns.api.invalidateFeed();
          this.loadList(false, true);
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
        case "hist-mode":
          this.state.histMode = btn.dataset.mode === "body" ? "body" : "title";
          this.renderList(false);
          break;
        case "hist-search-go":
          if (this.state.histMode === "body") {
            this.runHistoryBodySearch();
          } else {
            this.renderList(false);
          }
          break;
        case "hist-clear":
          this.state.histQuery = "";
          this.state.histSnippets = {};
          this.state.histProgress = "";
          this.renderList(false);
          break;
        case "hist-tab":
          this.state.histTab = btn.dataset.tab === "closed" ? "closed" : "all";
          this.state.histQuery = "";
          this.state.histSnippets = {};
          this.state.histProgress = "";
          this.loadList(false);
          break;
        case "closed-clear":
          if (ns.extras) ns.extras.clearRecentlyClosed();
          this.toast("已清空最近关闭记录", "info");
          this.loadList(false);
          break;
        case "toggle-feed-filter":
          this.state.feedFilterOpen = !this.state.feedFilterOpen;
          this.renderList(true);
          break;
        case "feed-sort":
          this.state.feedSort = btn.dataset.sort || "default";
          this.renderList(false);
          break;
        case "feed-filter-reset":
          this.state.feedSort = "default";
          this.state.feedMaxRank = 0;
          this.state.feedDays = 0;
          this.renderList(false);
          break;
        case "feed-multi-fetch":
          this.handleMultiFetchFeed(Number(btn.dataset.count || 3));
          break;
        case "open-discover-hub":
          this.openDiscoverHub(btn.dataset.tab || "hot");
          break;
        case "open-dm-with-user": {
          e.stopPropagation();
          const uid = Number(btn.dataset.uid || 0);
          const name = btn.dataset.name || "";
          if (uid > 0) this.openDMWithUser(uid, name);
          break;
        }
        case "dm-send-reply":
          this.handleSendDMReply();
          break;
        case "dm-refresh-thread":
          if (this.state.activeDM && this.state.activeDM.peerUID && !this.state.activeDM.isSystem) {
            this.openDMWithUser(this.state.activeDM.peerUID, this.state.activeDM.actor || "", true);
          }
          break;
        case "set-feed-time-sort": {
          const mode = btn.dataset.mode === "post" ? "post" : "reply";
          if ((this.prefs.feedTimeSort || "reply") === mode) break;
          ns.savePrefs({ feedTimeSort: mode }).then((p) => {
            this.prefs = p;
            this.state.page = 1;
            this.toast(mode === "post" ? "已切换为：新帖优先（按发布时间）" : "已切换为：新评优先（按最新回复）", "info");
            this.loadList(false);
          });
          break;
        }
        case "open-account-links":
          this.closePopover();
          this.state.modal = { type: "account-links" };
          this.renderModal();
          break;
        case "dm-copy-draft": {
          const text = String(this.state.dmReplyDraft || "").trim();
          if (text && navigator.clipboard) {
            navigator.clipboard.writeText(text).then(() => this.toast("已复制私信草稿", "success")).catch(() => {});
          }
          break;
        }
        case "open-tip-transfer": {
          const uid = Number(btn.dataset.uid || 0);
          window.open(`${ns.BASE_URL}${uid ? `/space/${uid}?nsc_native=1` : "/credit"}`, "_blank", "noopener");
          break;
        }
        case "open-post": {
          const pid = Number(btn.dataset.id);
          const ppage = Number(btn.dataset.page || 1);
          const floor = Number(btn.dataset.floor || 0);
          const notifKind = btn.dataset.notifKind || "";
          const notifId = Number(btn.dataset.notifId || 0);

          if (notifKind === "message") {
            const peerUID = Number(btn.dataset.peerUid || 0);
            const item = this.state.items.find((x) => (notifId > 0 && Number(x.rawId) === notifId) || (peerUID > 0 && Number(x.peerUID) === peerUID));
            this.state.rightMode = "dm";
            this.state.activeDM = item || {
              actor: btn.dataset.actor || "私信会话",
              peerUID,
              contentHTML: "",
              excerpt: "",
              createdAt: ""
            };
            this.state.dmReplyDraft = "";
            this.state.dmLastError = "";
            this.state.dmLoadError = "";
            this.state.mobileDetail = true;
            if (item && !item.read && notifId > 0) {
              this.markNotifRead("message", notifId, false);
            }
            const shouldFetchThread = peerUID > 0 && !(this.state.activeDM && this.state.activeDM.isSystem) && ns.api.fetchDMThread;
            this.state.dmLoading = Boolean(shouldFetchThread);
            this.renderDetail(false);
            if (shouldFetchThread) {
              const token = (this._dmFetchToken = (this._dmFetchToken || 0) + 1);
              ns.api.fetchDMThread(peerUID, this.state.user.uid, this.state.activeDM.actor, this.state.user.username)
                .then((thread) => {
                  if (this._dmFetchToken !== token) return;
                  this.state.dmLoading = false;
                  this.state.dmLoadError = "";
                  if (this.state.rightMode === "dm" && this.state.activeDM && Number(this.state.activeDM.peerUID) === peerUID) {
                    if (thread && thread.length) {
                      this.state.activeDM = Object.assign({}, this.state.activeDM, {
                        actor: this.state.activeDM.actor || thread[thread.length - 1].actor,
                        createdAt: thread[thread.length - 1].createdAt || this.state.activeDM.createdAt
                      });
                    }
                    this.renderDetail(true);
                    const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
                    if (scroller) scroller.scrollTop = scroller.scrollHeight;
                  }
                })
                .catch((err) => {
                  if (this._dmFetchToken !== token) return;
                  this.state.dmLoading = false;
                  this.state.dmLoadError = (err && err.message) || "加载对话记录失败";
                  if (this.state.rightMode === "dm" && this.state.activeDM && Number(this.state.activeDM.peerUID) === peerUID) {
                    this.renderDetail(true);
                  }
                });
            }
            break;
          }

          if (notifKind) {
            const nItem = this.state.items.find((x) => notifId > 0 && Number(x.rawId) === notifId);
            if (nItem && !nItem.read && notifId > 0) {
              this.markNotifRead(notifKind, notifId, false);
            }
          }

          if (pid) {
            if (!notifKind && this.prefs.openInNewTab) {
              window.open(`${ns.BASE_URL}/post-${pid}-${ppage}`, "_blank", "noopener");
              break;
            }
            this.state.targetFloor = floor;
            this.openPost(pid, ppage);
          } else if (notifKind) {
            this.toast("该通知未关联有效帖子（可能已被删除）", "info");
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
      } else if (act === "open-tip-transfer") {
        const uid = Number(btn.dataset.uid || 0);
        this.closePopover();
        window.open(`${ns.BASE_URL}${uid ? `/space/${uid}?nsc_native=1` : "/credit"}`, "_blank", "noopener");
      } else if (act === "open-account-links") {
        this.closePopover();
        this.state.modal = { type: "account-links" };
        this.renderModal();
      } else if (act === "open-dm-with-user") {
        const uid = Number(btn.dataset.uid || 0);
        const name = btn.dataset.name || "";
        this.closePopover();
        if (uid > 0) this.openDMWithUser(uid, name);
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
      } else if (act === "admin-call-insert") {
        const targetId = (this.state.popover && this.state.popover.targetId) || "nsc-reply-input";
        const ta = this.shadow.getElementById(targetId) || this.modalHost.querySelector(`#${targetId}`);
        const val = btn.dataset.text || "";
        if (ta && val) {
          this.state.composerExpanded = true;
          this.insertAtTextarea(ta, `${val} `);
        } else if (val && navigator.clipboard) {
          navigator.clipboard.writeText(val).then(() => this.toast("已复制呼叫文案", "success")).catch(() => {});
        }
        this.closePopover();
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
      if (e.target && e.target.id === "nsc-lb-img") return;
      const btn = e.target.closest("[data-modal-action]");
      if (!btn) return;
      const act = btn.dataset.modalAction;

      if (act === "close") {
        this.closePopover();
        this.state.modal = null;
        this.renderModal();
        return;
      }

      if (act === "lb-prev") { this.stepLightbox(-1); return; }
      if (act === "lb-next") { this.stepLightbox(1); return; }
      if (act === "lb-zoom-in") { this.zoomLightbox(0.3); return; }
      if (act === "lb-zoom-out") { this.zoomLightbox(-0.3); return; }
      if (act === "lb-zoom-reset") { this.resetLightboxZoom(); return; }
      if (act === "lb-download") { this.downloadLightboxImage(); return; }

      if (act === "hub-tab" && this.state.modal && this.state.modal.type === "discover-hub") {
        this.state.modal.tab = btn.dataset.tab || "hot";
        this.renderModal();
        return;
      }
      if (act === "hub-refresh" && this.state.modal && this.state.modal.type === "discover-hub") {
        this.loadDiscoverHubData(true);
        return;
      }
      if (act === "hub-open-post" && this.state.modal && this.state.modal.type === "discover-hub") {
        const pid = Number(btn.dataset.id || 0);
        this.state.modal = null;
        this.renderModal();
        if (pid > 0) this.openPost(pid, 1);
        return;
      }

      if (act === "cat-move-up" || act === "cat-move-down" || act === "cat-toggle-hide" || act === "cat-reset-order") {
        const m = this.state.modal;
        if (!m || m.type !== "settings") return;
        const slug = btn.dataset.slug || "";
        const curOrdered = ns.extras ? ns.extras.getOrderedCategories(m._catDraft || this.prefs, true) : ns.CATEGORIES.map((c) => Object.assign({}, c, { hidden: false }));
        const order = curOrdered.map((c) => c.slug);
        const hidden = new Set(curOrdered.filter((c) => c.hidden).map((c) => c.slug));
        if (act === "cat-reset-order") {
          m._catDraft = { categoryOrder: [], hiddenCategories: [] };
        } else if (act === "cat-toggle-hide" && slug && slug !== "all") {
          if (hidden.has(slug)) hidden.delete(slug);
          else hidden.add(slug);
          m._catDraft = { categoryOrder: order, hiddenCategories: Array.from(hidden) };
        } else if (act === "cat-move-up" && slug) {
          const i = order.indexOf(slug);
          if (i > 0) { const tmp = order[i - 1]; order[i - 1] = order[i]; order[i] = tmp; }
          m._catDraft = { categoryOrder: order, hiddenCategories: Array.from(hidden) };
        } else if (act === "cat-move-down" && slug) {
          const i = order.indexOf(slug);
          if (i >= 0 && i < order.length - 1) { const tmp = order[i + 1]; order[i + 1] = order[i]; order[i] = tmp; }
          m._catDraft = { categoryOrder: order, hiddenCategories: Array.from(hidden) };
        }
        const catBox = this.modalHost.querySelector(".nsc-cat-mgr-list");
        if (catBox && ns.extras) {
          catBox.innerHTML = ns.extras.getOrderedCategories(m._catDraft || this.prefs, true).map((c, idx, arr) => `<div class="nsc-cat-mgr-row">
            <span class="nsc-cat-mgr-left">
              <input type="checkbox" data-modal-action="cat-toggle-hide" data-slug="${c.slug}" ${c.hidden ? "" : "checked"} ${c.slug === "all" ? "disabled" : ""} title="${c.slug === "all" ? "广场不可隐藏" : "显示/隐藏此板块"}">
              <span style="color:${c.hidden ? "var(--fg-muted)" : "var(--fg)"}">${esc(c.name)}</span>
            </span>
            <span class="nsc-cat-mgr-btns">
              <button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px" data-modal-action="cat-move-up" data-slug="${c.slug}" ${idx === 0 ? "disabled" : ""}>↑</button>
              <button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px" data-modal-action="cat-move-down" data-slug="${c.slug}" ${idx === arr.length - 1 ? "disabled" : ""}>↓</button>
            </span>
          </div>`).join("");
        } else {
          this.renderModal();
        }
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

      if (act === "search-mode-tab" && this.state.modal && this.state.modal.type === "search") {
        const inp = this.modalHost.querySelector("#nsc-modal-search");
        this.state.modal.draft = inp ? inp.value : (this.state.modal.draft || "");
        this.state.modal.mode = btn.dataset.mode === "user" ? "user" : "post";
        this.renderModal();
        return;
      }

      if (act === "search-user-open" && this.state.modal && this.state.modal.type === "search") {
        const uid = Number(btn.dataset.uid || 0);
        const name = btn.dataset.name || "";
        this.state.modal = null;
        this.renderModal();
        if (uid > 0) this.openProfile(uid, name, "discussions", true);
        return;
      }

      if (act === "search-user-dm" && this.state.modal && this.state.modal.type === "search") {
        const uid = Number(btn.dataset.uid || 0);
        const name = btn.dataset.name || "";
        this.state.modal = null;
        this.renderModal();
        if (uid > 0) this.openDMWithUser(uid, name);
        return;
      }

      if (act === "submit-search") {
        const input = this.modalHost.querySelector("#nsc-modal-search");
        const q = (input && input.value.trim()) || "";
        if (!q) return;
        const mode = (this.state.modal && this.state.modal.mode) || "post";
        if (mode === "user") {
          this.state.modal.draft = q;
          this.runModalUserSearch(q);
          return;
        }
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

      if (act === "center-toggle-aff") {
        ns.savePrefs({ cleanAff: !this.prefs.cleanAff }).then((p) => {
          this.prefs = p;
          this.toast(p.cleanAff ? "已开启去 AFF 推广链接净化" : "已关闭去 AFF", "info");
          this.renderModal();
          if (this.state.rightMode === "post" && this.state.post) this.renderDetail(true);
        });
        return;
      }

      if (act === "center-add-tempmute") {
        const kwInp = this.modalHost.querySelector("#nsc-tm-kw");
        const amtInp = this.modalHost.querySelector("#nsc-tm-amt");
        const unitSel = this.modalHost.querySelector("#nsc-tm-unit");
        const rawKw = (kwInp && kwInp.value.trim()) || "";
        const kws = parseKeywords(rawKw);
        if (!kws.length) {
          this.toast("请输入要临时屏蔽的关键词", "info");
          return;
        }
        const amt = Number((amtInp && amtInp.value) || 2);
        const unit = (unitSel && unitSel.value) || "days";
        const ms = ns.extras ? ns.extras.parseTempMuteDurationMs(amt, unit) : Math.max(1, amt) * 86400000;
        if (ms <= 0) {
          this.toast("请输入有效的屏蔽时长", "error");
          return;
        }
        const now = Date.now();
        const expiresAt = now + ms;
        const label = `${amt}${unit === "hours" ? "小时" : "天"}`;
        const cur = ns.extras ? ns.extras.pruneExpiredTempMutes(this.prefs.tempMuteKeywords, now) : (this.prefs.tempMuteKeywords || []).slice();
        const kwSet = new Set(kws);
        const next = cur.filter((x) => !kwSet.has(String(x.kw || "").toLowerCase()));
        for (const kw of kws) {
          next.unshift({ kw, expiresAt, createdAt: now, label });
        }
        ns.savePrefs({ tempMuteKeywords: next }).then((p) => {
          this.prefs = p;
          this.toast(`已定时屏蔽 ${kws.length} 个词（${label}后自动解除）`, "success");
          this.renderModal();
          this.renderList(true);
        });
        return;
      }

      if (act === "center-del-tempmute") {
        const targetKw = String(btn.dataset.kw || "").toLowerCase();
        const now = Date.now();
        const next = (ns.extras ? ns.extras.pruneExpiredTempMutes(this.prefs.tempMuteKeywords, now) : (this.prefs.tempMuteKeywords || []))
          .filter((x) => String(x.kw || "").toLowerCase() !== targetKw);
        ns.savePrefs({ tempMuteKeywords: next }).then((p) => {
          this.prefs = p;
          this.toast(`已解除临时屏蔽：${btn.dataset.kw}`, "info");
          this.renderModal();
          this.renderList(true);
        });
        return;
      }

      if (act === "center-tm-preset") {
        const amtInp = this.modalHost.querySelector("#nsc-tm-amt");
        const unitSel = this.modalHost.querySelector("#nsc-tm-unit");
        if (amtInp) amtInp.value = btn.dataset.amt || "2";
        if (unitSel) unitSel.value = btn.dataset.unit || "days";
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

      if (this.handleTradeModalAction(act, btn)) return;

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
            // Auto-complete lucky draw link __POST_ID__ and register host record
            if (newId > 0 && ns.tradeTools && content.includes(ns.tradeTools.LUCKY_PLACEHOLDER)) {
              const replacedContent = content.replaceAll(ns.tradeTools.LUCKY_PLACEHOLDER, String(newId));
              try {
                await ns.api.editDiscussion({ postId: newId, title, rank, content: replacedContent });
                const draw = ns.tradeTools.parseLuckyLinkFromText(replacedContent);
                if (draw) {
                  ns.tradeTools.upsertLuckyRecord({
                    postId: newId,
                    title,
                    role: "host",
                    time: draw.time,
                    count: draw.count,
                    start: draw.start,
                    dedupe: draw.dedupe
                  });
                }
                this.toast("已自动补全开奖链接并加入抽奖跟踪", "success");
              } catch (err) {
                this.toast(`帖子已发布，但自动补全开奖链接失败：${err.message || err}`, "error");
              }
            }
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
        const enableTradeTemplates = this.modalHost.querySelector("#nsc-set-tpl").checked;
        const enableCalculator = this.modalHost.querySelector("#nsc-set-calc").checked;
        const enableLuckyTools = this.modalHost.querySelector("#nsc-set-lucky").checked;
        const enableAdminCall = this.modalHost.querySelector("#nsc-set-admincall").checked;
        const enableTradeStatus = this.modalHost.querySelector("#nsc-set-tradestatus").checked;
        const enableRepliedBadge = this.modalHost.querySelector("#nsc-set-replied").checked;
        const hideSigEl = this.modalHost.querySelector("#nsc-set-hidesig");
        const hideSignatures = hideSigEl ? hideSigEl.checked : Boolean(this.prefs.hideSignatures);
        const cleanAffEl = this.modalHost.querySelector("#nsc-set-cleanaff");
        const cleanAff = cleanAffEl ? cleanAffEl.checked : Boolean(this.prefs.cleanAff);
        const affWlEl = this.modalHost.querySelector("#nsc-set-affwl");
        const affWhitelist = affWlEl ? affWlEl.value.trim() : String(this.prefs.affWhitelist || "");
        const catDraft = this.state.modal && this.state.modal._catDraft;
        const categoryOrder = catDraft ? catDraft.categoryOrder : (this.prefs.categoryOrder || []);
        const hiddenCategories = catDraft ? catDraft.hiddenCategories : (this.prefs.hiddenCategories || []);
        ns.savePrefs({ theme, palette, fontSize, sourceMode, autoLoad, openInNewTab, autoCheckin, autoCheckinMode, nodeImageKey, watchEnabled, watchKeywords, enableTradeTemplates, enableCalculator, enableLuckyTools, enableAdminCall, enableTradeStatus, enableRepliedBadge, hideSignatures, cleanAff, affWhitelist, categoryOrder, hiddenCategories }).then((p) => {
          this.prefs = p;
          this.syncTheme(p.theme);
          this.rootEl.dataset.density = p.fontSize || "normal";
          this.rootEl.dataset.hideSig = p.hideSignatures ? "1" : "0";
          ns.sendMessage({ type: "NSC_SYNC_ALARM" }).catch(() => {});
          this.state.modal = null;
          this.state.page = 1;
          this.renderModal();
          this.renderSidebar();
          this.toast("设置已保存", "success");
          this.loadList(false);
          if (this.state.rightMode === "post" && this.state.post) this.renderDetail(true);
        });
      }
    }

    applyAffCleanDOM(container) {
      if (!container || !this.prefs.cleanAff || !ns.extras || !ns.extras.cleanAffURL) return 0;
      const wl = this.prefs.affWhitelist || "";
      let count = 0;
      container.querySelectorAll('.nsc-prose a[href^="http"]').forEach((a) => {
        if (a.dataset.nscAffCleaned === "1") return;
        const rawHref = a.getAttribute("href") || "";
        const res = ns.extras.cleanAffURL(rawHref, wl);
        if (!res || !res.changed) return;
        a.dataset.nscAffCleaned = "1";
        a.dataset.nscAffOrig = res.original;
        a.setAttribute("href", res.url);
        a.setAttribute("rel", "noopener noreferrer nofollow");
        const reasonStr = (res.reasons || []).join(", ");
        a.title = `已去 AFF（${reasonStr}）\n直链：${res.url}`;
        const pill = document.createElement("span");
        pill.className = "nsc-aff-pill";
        pill.textContent = "已去AFF";
        pill.title = `原链接含推广参数（${reasonStr}），已自动改写为：\n${res.url}`;
        a.after(pill);
        count += 1;
      });
      if (count > 0) {
        ns.extras.addAffCleanedCount(count);
        const byline = container.querySelector(".nsc-post-byline");
        if (byline && !byline.querySelector(".nsc-aff-summary-pill")) {
          const sum = document.createElement("button");
          sum.type = "button";
          sum.className = "nsc-aff-summary-pill";
          sum.dataset.action = "open-settings";
          sum.title = "本帖已自动净化 AFF 推广链接，点击可调整去 AFF 开关或白名单";
          sum.textContent = `🛡 已净化 ${count} 处 AFF`;
          byline.appendChild(sum);
        }
      }
      return count;
    }

    enhanceProse(container) {
      if (!container) return;
      this.applyAffCleanDOM(container);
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
      else if (canVote && !info.showResults) footParts.push("投票后查看结果 · 提交后不可修改");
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

      const orderedCats = ns.extras ? ns.extras.getOrderedCategories(this.prefs, false) : ns.CATEGORIES;
      const catsHTML = orderedCats.map((c) => {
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
          <button type="button" class="nsc-nav-item" data-action="open-discover-hub" data-tab="hot" title="NS 热榜、最新交易与最新抽奖速览（点击按需拉取）">
            <span class="nav-left">${I.sparkle ? I.sparkle(14) : I.star(14)}<span>热榜与速览</span></span>
            <span class="nsc-mono" style="font-size:10px;color:var(--amber)">HOT</span>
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
          </button>
          ${this.prefs.enableLuckyTools !== false ? (() => {
            const lBadge = ns.tradeTools ? ns.tradeTools.getLuckyBadgeCount() : 0;
            return `<button type="button" class="nsc-nav-item" data-action="open-lucky-tracker" title="我发起与参与的抽奖跟踪">
              <span class="nav-left">${I.star(14)}<span>抽奖跟踪</span></span>
              ${lBadge > 0 ? `<span class="nsc-badge-count">${lBadge}</span>` : ""}
            </button>`;
          })() : ""}`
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

    buildThreadItemHTML(it, visited, myRank, colQ, snippetMap = null) {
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
      const snips = snippetMap || this.state.colSnippets;
      const snippet = colQ && snips ? snips[it.id] || "" : "";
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
        <div class="nsc-thread-title">${it.isPinned ? '<span class="nsc-pin-tag">PIN</span>' : ""}${it.reqRank > 0 ? `<span class="nsc-lock-badge">${I.lock(9)}Lv${it.reqRank}</span>` : ""}${colQ ? this.highlightText(it.title, colQ) : esc(it.title)}</div>
        ${snippet ? `<div class="nsc-thread-excerpt">${this.highlightText(snippet, colQ)}</div>` : ""}
        <div class="nsc-thread-meta">
          <span class="nsc-meta-left">
            <span class="nsc-cat-tag">${esc(it.categoryName)}</span>
            ${this.prefs.enableRepliedBadge !== false && ns.tradeTools && ns.tradeTools.hasRepliedPost(it.id) ? `<span class="nsc-replied-pill" title="你曾回复过此主题">已回</span>` : ""}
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
          : this.state.view === "history"
          ? `<div class="nsc-tabs">
              <button type="button" class="nsc-tab ${this.state.histTab !== "closed" ? "active" : ""}" data-action="hist-tab" data-tab="all">全部历史</button>
              <button type="button" class="nsc-tab ${this.state.histTab === "closed" ? "active" : ""}" data-action="hist-tab" data-tab="closed">最近关闭</button>
              ${this.state.histTab === "closed" ? `<button type="button" class="nsc-tab" data-action="closed-clear" title="清空最近关闭记录">清空</button>` : ""}
            </div>
            <div class="nsc-col-search-bar">
              <div class="nsc-col-search-row">
                <input id="nsc-hist-search-input" class="nsc-input" type="search" value="${esc(this.state.histQuery || "")}" placeholder="${this.state.histMode === "body" ? "搜索历史标题与正文（Enter 开始）" : "筛选历史标题..."}">
                ${this.state.histQuery ? `<button type="button" class="nsc-btn ghost icon-only" style="width:28px;height:28px" data-action="hist-clear" title="清除">${I.close(13)}</button>` : ""}
                <button type="button" class="nsc-btn primary sm" data-action="hist-search-go" ${this.state.histSearching ? "disabled" : ""}>${this.state.histMode === "body" ? "搜正文" : "搜索"}</button>
              </div>
              <div class="nsc-col-search-meta">
                <div class="modes">
                  <button type="button" class="nsc-btn sm ${this.state.histMode !== "body" ? "active" : "ghost"}" style="height:22px;padding:0 7px;font-size:11px" data-action="hist-mode" data-mode="title">仅标题</button>
                  <button type="button" class="nsc-btn sm ${this.state.histMode === "body" ? "active" : "ghost"}" style="height:22px;padding:0 7px;font-size:11px" data-action="hist-mode" data-mode="body">含正文</button>
                </div>
                <span id="nsc-hist-progress">${esc(this.state.histProgress || "")}</span>
              </div>
            </div>`
          : (this.state.view === "feed" || this.state.view === "search") && this.state.feedFilterOpen
          ? `<div class="nsc-feed-filter-bar">
              <div class="nsc-ff-row">
                <span style="color:var(--fg-muted);font-size:10.5px">排序</span>
                <button type="button" class="nsc-ff-chip ${this.state.feedSort === "default" ? "active" : ""}" data-action="feed-sort" data-sort="default">默认</button>
                <button type="button" class="nsc-ff-chip ${this.state.feedSort === "views" ? "active" : ""}" data-action="feed-sort" data-sort="views">浏览↓</button>
                <button type="button" class="nsc-ff-chip ${this.state.feedSort === "replies" ? "active" : ""}" data-action="feed-sort" data-sort="replies">评论↓</button>
                ${(this.state.feedSort !== "default" || this.state.feedMaxRank > 0 || this.state.feedDays > 0) ? `<button type="button" class="nsc-ff-chip" data-action="feed-filter-reset" style="margin-left:auto">重置</button>` : ""}
              </div>
              <div class="nsc-ff-row">
                <select id="nsc-ff-rank" class="nsc-ff-select" title="按阅读等级上限过滤">
                  <option value="0" ${!this.state.feedMaxRank ? "selected" : ""}>等级不限</option>
                  <option value="1" ${this.state.feedMaxRank === 1 ? "selected" : ""}>≤ Lv1</option>
                  <option value="2" ${this.state.feedMaxRank === 2 ? "selected" : ""}>≤ Lv2</option>
                  <option value="3" ${this.state.feedMaxRank === 3 ? "selected" : ""}>≤ Lv3</option>
                  <option value="4" ${this.state.feedMaxRank === 4 ? "selected" : ""}>≤ Lv4</option>
                  <option value="5" ${this.state.feedMaxRank === 5 ? "selected" : ""}>≤ Lv5</option>
                </select>
                <select id="nsc-ff-days" class="nsc-ff-select" title="按发布时间过滤">
                  <option value="0" ${!this.state.feedDays ? "selected" : ""}>时间不限</option>
                  <option value="1" ${this.state.feedDays === 1 ? "selected" : ""}>1 天内</option>
                  <option value="3" ${this.state.feedDays === 3 ? "selected" : ""}>3 天内</option>
                  <option value="7" ${this.state.feedDays === 7 ? "selected" : ""}>7 天内</option>
                  <option value="30" ${this.state.feedDays === 30 ? "selected" : ""}>30 天内</option>
                </select>
                ${this.state.view === "feed" ? `<button type="button" class="nsc-ff-chip" data-action="feed-multi-fetch" data-count="3" ${this.state.feedMultiLoading ? "disabled" : ""} style="margin-left:auto" title="一次性追加拉取 3 页帖子用于排序筛选">${this.state.feedMultiLoading ? "拉取中..." : "+3页"}</button><button type="button" class="nsc-ff-chip" data-action="feed-multi-fetch" data-count="5" ${this.state.feedMultiLoading ? "disabled" : ""} title="一次性追加拉取 5 页帖子">+5页</button>` : ""}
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
        const activeSearchQ =
          this.state.view === "collections"
            ? String(this.state.colQuery || "").trim()
            : this.state.view === "history"
            ? String(this.state.histQuery || "").trim()
            : "";
        const activeSearchMode = this.state.view === "history" ? this.state.histMode : this.state.colMode;
        const activeSnippets = this.state.view === "history" ? this.state.histSnippets : this.state.colSnippets;
        const colQ = activeSearchQ.toLowerCase();
        let visibleItems = colQ
          ? this.state.items.filter((it) => {
              if (String(it.title || "").toLowerCase().includes(colQ)) return true;
              if (activeSearchMode === "body" && activeSnippets && activeSnippets[it.id]) return true;
              return false;
            })
          : this.state.items;
        if ((this.state.view === "feed" || this.state.view === "search") && ns.extras && (this.state.feedSort !== "default" || this.state.feedMaxRank > 0 || this.state.feedDays > 0)) {
          visibleItems = ns.extras.filterAndSortFeed(visibleItems, {
            sort: this.state.feedSort,
            maxRank: this.state.feedMaxRank,
            days: this.state.feedDays
          });
        }
        if (!visibleItems.length) {
          bodyHTML = `<div class="nsc-empty" style="height:220px"><p style="margin:0">${colQ ? (this.state.view === "history" ? "没有匹配的历史记录" : "没有匹配的收藏") : (this.state.feedMaxRank || this.state.feedDays ? "当前筛选条件下暂无帖子" : "暂无内容")}</p></div>`;
        } else {
        bodyHTML = visibleItems.map((it) => this.buildThreadItemHTML(it, visited, myRank, activeSearchQ, activeSnippets)).join("");
        }
      }

      const showPager = this.state.view !== "notifications" && this.state.view !== "history";

      el.innerHTML = `
        <div class="nsc-list-header">
          <div class="nsc-list-title-wrap">
            ${this.prefs.sidebarCollapsed ? `<button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="展开侧边栏">${I.sidebar(14)}</button>` : ""}
            <span class="nsc-list-title">${esc(title)}</span>
            <span class="nsc-source-pill ${this.state.listSource === "rss" ? "rss" : ""}" data-action="toggle-source" style="cursor:pointer" title="点击切换数据源模式">${esc(this.state.listSource)}</span>
            ${this.state.view === "feed" ? `<div class="nsc-time-sort-seg" role="group" aria-label="排序方式">
              <button type="button" class="nsc-time-sort-btn ${(this.prefs.feedTimeSort || "reply") !== "post" ? "active" : ""}" data-action="set-feed-time-sort" data-mode="reply" title="按最新回复排序（新评优先）">新评</button>
              <button type="button" class="nsc-time-sort-btn ${this.prefs.feedTimeSort === "post" ? "active" : ""}" data-action="set-feed-time-sort" data-mode="post" title="按发帖时间排序（新帖优先）">新帖</button>
            </div>` : ""}
          </div>
          <div class="nsc-list-actions">
            ${(this.state.view === "feed" || this.state.view === "search") ? `<button type="button" class="nsc-btn ghost icon-only ${this.state.feedFilterOpen || this.state.feedSort !== "default" || this.state.feedMaxRank > 0 || this.state.feedDays > 0 ? "active" : ""}" data-action="toggle-feed-filter" title="筛选 / 排序 / 多页拉取">${I.sort ? I.sort(13) : "⇅"}</button>` : ""}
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
      const histInp = el.querySelector("#nsc-hist-search-input");
      if (histInp && !histInp.dataset.enterBound) {
        histInp.dataset.enterBound = "1";
        histInp.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            if (this.state.histMode === "body") this.runHistoryBodySearch();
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
            ${isSelf ? `<button type="button" class="nsc-btn sm" data-action="open-account-links">${I.edit(13)}<span>编辑资料 / 设置</span></button>` : ""}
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
                    ${info && ns.extras ? (() => { const tr = ns.extras.calcUserTrustScore(info); return `<span class="nsc-trust-pill ${tr.level}" title="${esc(tr.summary)}">信誉 ${tr.score} · ${tr.tier}</span>`; })() : ""}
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
                        <button type="button" class="nsc-btn primary sm" data-action="open-dm-with-user" data-uid="${pr.uid}" data-name="${esc(name)}" title="直接给 ${esc(name)} 发私信">${I.message(12)}<span>私信</span></button>
                        <button type="button" class="nsc-btn sm" data-action="open-tip-transfer" data-uid="${pr.uid}" title="前往原站打赏鸡腿或转账">🍗 打赏</button>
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
        const threadMsgs = (!dm.isSystem && dm.peerUID && ns.api.getDMThread) ? ns.api.getDMThread(dm.peerUID) : [];
        const dmDiag = (!dm.isSystem && dm.peerUID && ns.api.getDMDiag) ? ns.api.getDMDiag(dm.peerUID) : "";
        let bubblesHTML = "";
        if (this.state.dmLoading && !threadMsgs.length) {
          bubblesHTML = `<div class="nsc-dm-bubble" style="color:var(--fg-muted);font-size:13px">正在加载与 ${esc(dm.actor || "对方")} 的完整对话记录...</div>`;
        } else if (threadMsgs.length > 0) {
          bubblesHTML = `<div class="nsc-dm-thread">${threadMsgs.map((tm) => `<div class="nsc-dm-msg-row ${tm.isFromMe ? "is-me" : ""}">
              <div class="nsc-dm-msg-bubble nsc-prose">${tm.contentHTML || `<p>${esc(tm.excerpt || "")}</p>`}</div>
              <div class="nsc-dm-msg-time">${tm.isFromMe ? "我 · " : `${esc(tm.actor || "")} · `}${esc(tm.createdAt || "")}</div>
            </div>`).join("")}</div>`;
        } else if (this.state.dmLoadError) {
          bubblesHTML = `<div class="nsc-dm-inline-err" style="margin-top:12px"><span>对话记录加载失败：${esc(this.state.dmLoadError)}</span><button type="button" class="nsc-btn sm" data-action="dm-refresh-thread">重试</button></div>`;
        } else if (dm.contentHTML || dm.excerpt) {
          bubblesHTML = `<div class="nsc-dm-bubble nsc-prose">${dm.contentHTML || `<p>${esc(dm.excerpt || "")}</p>`}</div>`;
        } else {
          bubblesHTML = `<div class="nsc-dm-bubble" style="color:var(--fg-muted);font-size:12.5px">${dmDiag ? `暂未解析到对方消息记录（接口返回字段：${esc(dmDiag)}，可点右上角刷新或去原站查看）` : "暂无历史消息记录，可在下方直接发送第一条私信。"}</div>`;
        }
        const canReplyInline = !dm.isSystem && Number(dm.peerUID || 0) > 0;
        el.innerHTML = `
          <div class="nsc-detail-header">
            <div class="nsc-crumb">
              <button type="button" class="nsc-btn ghost icon-only nsc-mobile-back" data-action="mobile-back">${I.arrowLeft(14)}</button>
              <span>message</span><span>/</span><strong>${esc(dm.actor || "私信会话")}</strong>
            </div>
            <div class="nsc-detail-toolbar">
              ${canReplyInline ? `<button type="button" class="nsc-btn ghost icon-only" data-action="dm-refresh-thread" title="刷新与对方的完整对话记录" ${this.state.dmLoading ? "disabled" : ""}>${I.refresh(13)}</button>` : ""}
              ${showLinkedUserBtn ? `<button type="button" class="nsc-btn sm" data-action="open-user-popover" data-popover-trigger="user" data-uid="${linkedUID}" data-name="${esc(linkedName)}">${I.user(13)}<span>${esc(linkedName)}</span></button>` : ""}
              ${dm.peerUID && !dm.isSystem ? `<button type="button" class="nsc-btn sm" data-action="open-user-popover" data-popover-trigger="user" data-uid="${dm.peerUID}" data-name="${esc(dm.actor || "")}">${I.user(13)}<span>对方资料</span></button>` : ""}
              ${hasTargetPost ? `<button type="button" class="nsc-btn primary sm" data-action="open-dm-target" data-post-id="${dm.postId}" data-page="${dm.page || 1}" data-floor="${dm.floor || 0}">${I.link(13)}<span>${targetLabel}</span></button>` : `<button type="button" class="nsc-btn sm" data-action="open-native-dm" data-peer-uid="${dm.peerUID || 0}">${I.external(13)}<span>原站完整对话</span></button>`}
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
                      <div class="nsc-floor-badge">${dm.peerUID ? `UID ${dm.peerUID} · ` : ""}${esc(dm.createdAt || "")}${threadMsgs.length > 1 ? ` · 共 ${threadMsgs.length} 条缓存对话` : ""}</div>
                    </div>
                  </div>
                </div>
                ${bubblesHTML}
                ${canReplyInline ? `<div class="nsc-dm-composer">
                  <textarea id="nsc-dm-reply-input" class="nsc-textarea" style="min-height:74px" placeholder="发送私信给 ${esc(dm.actor || "")}（支持 Markdown，Ctrl+Enter 发送）">${esc(this.state.dmReplyDraft || "")}</textarea>
                  ${this.state.dmLastError ? `<div class="nsc-dm-inline-err">
                    <span>${esc(this.state.dmLastError)}</span>
                    <div style="display:flex;gap:6px;flex-wrap:wrap">
                      <button type="button" class="nsc-btn sm" data-action="dm-copy-draft">复制草稿</button>
                      <a class="nsc-btn primary sm" href="${esc(`${ns.BASE_URL}/notification#/message?mode=talk&to=${dm.peerUID || 0}`)}" target="_blank" rel="noopener noreferrer">${I.external(12)}<span>新标签去原站发送</span></a>
                    </div>
                  </div>` : ""}
                  <div class="nsc-dm-composer-foot">
                    <span style="font-size:11.5px;color:var(--fg-muted)">支持 Markdown 与 Ctrl+Enter 快捷发送（已直连原站私信接口）。</span>
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                      <a class="nsc-btn ghost sm" href="${esc(`${ns.BASE_URL}/notification#/message?mode=talk&to=${dm.peerUID || 0}`)}" target="_blank" rel="noopener noreferrer">${I.external(12)}<span>原站对话</span></a>
                      <button type="button" class="nsc-btn primary sm" data-action="dm-send-reply" ${this.state.dmSending ? "disabled" : ""}>${I.reply(13)}<span>${this.state.dmSending ? "发送中..." : "发送私信"}</span></button>
                    </div>
                  </div>
                </div>` : `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;gap:8px;flex-wrap:wrap">
                  <span style="font-size:12px;color:var(--fg-muted)">${hasTargetPost ? "点击文中链接或右侧按钮可直接在工作台跳转。" : "系统通知仅作提醒查看。"}</span>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    ${hasTargetPost ? `<button type="button" class="nsc-btn primary sm" data-action="open-dm-target" data-post-id="${dm.postId}" data-page="${dm.page || 1}" data-floor="${dm.floor || 0}">${I.link(13)}<span>${targetLabel}</span></button>` : `<button type="button" class="nsc-btn primary sm" data-action="open-native-dm" data-peer-uid="${dm.peerUID || 0}">${I.external(13)}<span>打开原站消息页</span></button>`}
                  </div>
                </div>`}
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
              ${this.prefs.enableCalculator !== false ? `<button type="button" class="nsc-btn sm ${this.state.floatCalc && this.state.floatCalc.open ? "active" : ""}" data-action="open-calculator" title="打开可拖动悬浮价值计算器（自动读取当前帖参数）">计算器</button>` : ""}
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
          const isOPFloor = Boolean(
            c.isOP ||
            (p.authorUID > 0 && Number(c.authorUID) === Number(p.authorUID)) ||
            (p.author && p.author !== "坛友" && c.author === p.author)
          );
          return `<article class="nsc-msg ${isOPFloor ? "is-op-reply" : ""}" id="nsc-floor-${c.floor}">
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
                ${isOPFloor ? '<span class="nsc-op-badge" title="此楼为楼主本人的回复">楼主</span>' : ""}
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
      const tt = ns.tradeTools;
      const tradeType = isAuthor && this.prefs.enableTradeStatus !== false && tt ? tt.detectTradeType(p.title, p.category) : "";
      const tradeStatusBtns = tradeType
        ? (tradeType === "sell"
            ? `<span class="nsc-trade-status-group"><button type="button" class="nsc-btn sm primary" data-action="set-trade-status" data-status="已出">已出</button><button type="button" class="nsc-btn sm" data-action="set-trade-status" data-status="不出了">不出了</button></span>`
            : `<span class="nsc-trade-status-group"><button type="button" class="nsc-btn sm primary" data-action="set-trade-status" data-status="已收">已收</button><button type="button" class="nsc-btn sm" data-action="set-trade-status" data-status="不收了">不收了</button></span>`)
        : "";
      const luckyDraw = tt ? tt.parseLuckyLinkFromText(p.opMarkdown || p.contentHTML || "") : null;
      const isLuckyAnnounced = /[【\[]\s*(?:已开奖|开奖)\s*[】\]]/.test(String(p.title || ""));
      const luckyAnnounceBtn =
        isAuthor && this.prefs.enableLuckyTools !== false && luckyDraw && luckyDraw.time > 0 && Date.now() >= luckyDraw.time && !isLuckyAnnounced
          ? `<button type="button" class="nsc-btn sm primary" data-action="open-lucky-announce" title="开奖时间已到，公布中奖名单">🎁 公布中奖</button>`
          : "";
      // Auto-detect my replies in loaded comments + auto-track lucky draws I hosted or joined
      if (tt && this.state.user && this.state.user.signedIn) {
        const myUid = Number(this.state.user.uid || 0);
        const myName = String(this.state.user.username || "").trim();
        let repliedInThisPost = false;
        for (const c of p.comments || []) {
          if ((myUid > 0 && Number(c.authorUID) === myUid) || (myName && c.author === myName)) {
            tt.recordMyReply(p.id, c.floor);
            repliedInThisPost = true;
          }
        }
          if (luckyDraw && luckyDraw.postId === Number(p.id) && this.prefs.enableLuckyTools !== false) {
          if (isAuthor) {
            tt.upsertLuckyRecord({
              postId: p.id, title: p.title, role: "host",
              rawUrl: luckyDraw.rawUrl || "",
              time: luckyDraw.time, count: luckyDraw.count, start: luckyDraw.start, dedupe: luckyDraw.dedupe,
              announced: isLuckyAnnounced
            });
          } else if (repliedInThisPost) {
            tt.upsertLuckyRecord({
              postId: p.id, title: p.title, role: "participant",
              rawUrl: luckyDraw.rawUrl || "",
              time: luckyDraw.time, count: luckyDraw.count, start: luckyDraw.start, dedupe: luckyDraw.dedupe
            });
          }
        }
      }
      const myFloors = this.prefs.enableRepliedBadge !== false && tt ? tt.getMyReplyFloors(p.id) : [];
      const myRepliesBarHTML = myFloors.length
        ? `<div class="nsc-my-replies-bar"><span>我的回复：</span>${myFloors.slice(0, 12).map((fl) => `<button type="button" class="nsc-btn sm" style="height:22px;padding:0 7px;font-size:11px" data-action="jump-my-floor" data-floor="${fl}">#${fl}</button>`).join("")}</div>`
        : "";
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
            ${this.prefs.enableCalculator !== false ? `<button type="button" class="nsc-btn sm ${this.state.floatCalc && this.state.floatCalc.open ? "active" : ""}" data-action="open-calculator" title="悬浮价值计算器（自动读取当前帖续费与到期日）">计算器</button>` : ""}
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
                        <span class="nsc-op-badge" title="主楼作者">楼主</span>
                        <button type="button" class="nsc-floor-badge" data-action="copy-post-link" title="点击复制主楼链接">#0</button>
                        ${tradeStatusBtns}
                        ${luckyAnnounceBtn}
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

            ${myRepliesBarHTML}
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
        // Apply cached user levels instantaneously without firing redundant fetches on scroll-preserved re-renders
        if (ns.api._userCache && this.state.post) {
          this.shadow.querySelectorAll("[data-uid-lv]").forEach((badge) => {
            const uid = Number(badge.dataset.uidLv || 0);
            const hit = uid && ns.api._userCache.get(uid);
            if (hit && hit.data) {
              badge.textContent = `Lv${hit.data.rank}`;
              badge.className = lvBadgeClass(hit.data.rank);
              badge.style.display = "inline-flex";
            }
          });
        }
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
            ${this.prefs.enableAdminCall !== false ? `<button type="button" class="nsc-btn ghost sm" data-action="open-admin-call" data-target="nsc-reply-input" data-popover-trigger="admin-call" title="快捷 @admin 呼叫管理"><span>@管理</span></button>` : ""}
            ${this.prefs.enableCalculator !== false ? `<button type="button" class="nsc-btn ghost sm" data-action="open-calculator" data-target="nsc-reply-input" title="剩余价值 & 汇率计算器"><span>计算器</span></button>` : ""}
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
              <button type="button" class="nsc-pop-item" data-pop-action="open-account-links"><span class="left">${I.edit(14)}<span>编辑简介 / 原站设置</span></span></button>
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
                  ${info && ns.extras ? (() => { const tr = ns.extras.calcUserTrustScore(info); return `<span class="nsc-trust-pill ${tr.level}" title="${esc(tr.summary)}">${tr.score}分</span>`; })() : ""}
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
            ${p.uid && (!this.state.user.signedIn || Number(this.state.user.uid) !== Number(p.uid)) ? `<div class="nsc-pop-dm-row">
              <button type="button" class="nsc-pop-dm-btn" data-pop-action="open-dm-with-user" data-uid="${p.uid}" data-name="${esc(name)}" title="直接给 ${esc(name)} 发私信">${I.message(14)}<span>给 TA 发私信</span></button>
            </div>` : ""}
            <div class="nsc-pop-menu">
              ${p.uid ? `<button type="button" class="nsc-pop-item" data-pop-action="user-profile" data-uid="${p.uid}" data-name="${esc(name)}"><span class="left">${I.user(14)}<span>查看完整主页 & 主题</span></span></button>` : ""}
              ${p.uid ? `<button type="button" class="nsc-pop-item" data-pop-action="user-comments" data-uid="${p.uid}" data-name="${esc(name)}"><span class="left">${I.message(14)}<span>查看 TA 的全部评论</span></span></button>` : ""}
              ${p.uid ? `<button type="button" class="nsc-pop-item" data-pop-action="open-tip-transfer" data-uid="${p.uid}"><span class="left"><span>🍗</span><span>鸡腿打赏 / 转账入口</span></span></button>` : ""}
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
      if (p.type === "admin-call") {
        const presets = (ns.tradeTools && ns.tradeTools.ADMIN_CALL_PRESETS) || [];
        const rows = presets
          .map(
            (it) => `<button type="button" class="nsc-pop-item" data-pop-action="admin-call-insert" data-text="${esc(it.text)}" title="${esc(it.text)}"><span class="text">${esc(it.label)}</span></button>`
          )
          .join("");
        this.popoverHost.innerHTML = `
          <div class="nsc-popover" style="width:240px">
            <div style="font-size:12px;font-weight:600;padding-bottom:6px;margin-bottom:4px;border-bottom:1px solid var(--border)">呼叫管理</div>
            <div class="nsc-pop-qr-list nsc-scroll" style="max-height:280px">${rows}</div>
          </div>`;
        this.positionPopover(this.popoverHost.firstElementChild, p.anchorRect, 240);
        return;
      }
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
        const imgs = Array.isArray(m.images) && m.images.length
          ? m.images
          : [{ src: m.src, alt: "", refPol: ns.resolveImageReferrerPolicy ? ns.resolveImageReferrerPolicy(m.src) : "origin" }];
        const idx = Math.max(0, Math.min(imgs.length - 1, Number(m.index || 0)));
        const cur = imgs[idx];
        const zoom = Number(m.zoom || 1);
        const tx = Number(m.tx || 0);
        const ty = Number(m.ty || 0);
        const refPol = cur.refPol || (ns.resolveImageReferrerPolicy ? ns.resolveImageReferrerPolicy(cur.src) : "origin");
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop nsc-lightbox">
            ${imgs.length > 1 ? `<button type="button" class="nsc-lightbox-nav prev" data-modal-action="lb-prev" title="上一张 (←)">‹</button>` : ""}
            <div class="nsc-lightbox-stage ${zoom > 1.01 ? "is-zoomed" : ""}" data-modal-action="close">
              <img id="nsc-lb-img" src="${esc(cur.src)}" alt="${esc(cur.alt || "")}" referrerpolicy="${esc(refPol)}" style="transform:translate(${tx}px, ${ty}px) scale(${zoom})">
            </div>
            ${imgs.length > 1 ? `<button type="button" class="nsc-lightbox-nav next" data-modal-action="lb-next" title="下一张 (→)">›</button>` : ""}
            <div class="nsc-lightbox-bar">
              ${imgs.length > 1 ? `<span class="nsc-mono">${idx + 1} / ${imgs.length}</span><span class="nsc-lb-sep"></span>` : ""}
              <button type="button" class="nsc-lb-btn" data-modal-action="lb-zoom-out" title="缩小 (-)">−</button>
              <button type="button" class="nsc-lb-btn nsc-mono" id="nsc-lb-zoom-val" data-modal-action="lb-zoom-reset" title="重置缩放 (0)">${Math.round(zoom * 100)}%</button>
              <button type="button" class="nsc-lb-btn" data-modal-action="lb-zoom-in" title="放大 (+)">+</button>
              <span class="nsc-lb-sep"></span>
              <a class="nsc-lb-btn" href="${esc(cur.src)}" target="_blank" rel="noopener noreferrer" referrerpolicy="${esc(refPol)}">原图</a>
              <button type="button" class="nsc-lb-btn" data-modal-action="lb-download">下载</button>
              <button type="button" class="nsc-lb-btn" data-modal-action="close">关闭</button>
            </div>
          </div>`;
        return;
      }

      if (m.type === "discover-hub") {
        const tab = m.tab || "hot";
        const data = m.data || null;
        let listHTML = "";
        if (m.loading) {
          listHTML = `<div class="nsc-skeleton" style="height:56px;margin-bottom:6px"></div>`.repeat(6);
        } else if (m.error) {
          listHTML = `<div class="nsc-notice-bar" style="border-radius:9px;border:1px solid var(--border)">${esc(m.error)}</div>`;
        } else if (!data) {
          listHTML = `<div class="nsc-empty" style="height:180px"><p style="margin:0">暂无数据</p></div>`;
        } else {
          const rows = tab === "trade" ? data.trade || [] : tab === "lucky" ? data.lucky || [] : data.hot || [];
          if (!rows.length) {
            listHTML = `<div class="nsc-empty" style="height:180px"><p style="margin:0">${tab === "lucky" ? "近期前 2 页暂未识别到抽奖帖" : "暂无记录"}</p></div>`;
          } else {
            listHTML = rows.map((it, i) => {
              const badge = tab === "trade" && ns.extras ? ns.extras.classifyTradeBadge(it.title) : null;
              return `<button type="button" class="nsc-hub-item" data-modal-action="hub-open-post" data-id="${it.id}">
                <span class="nsc-hub-rank ${i < 3 ? "top" : ""}">${i + 1}</span>
                <div class="nsc-hub-body">
                  <div class="nsc-hub-title">${badge ? `<span class="nsc-trade-pill ${badge.cls}">${badge.label}</span>` : ""}${esc(it.title)}</div>
                  <div class="nsc-hub-meta">
                    <span class="nsc-cat-tag">${esc(it.categoryName || "")}</span>
                    <span>${esc(it.author || "")}</span>
                    ${it.views ? `<span class="nsc-mono">${fmtCount(it.views)} 浏览</span>` : ""}
                    ${it.replies ? `<span class="nsc-mono">${fmtCount(it.replies)} 评论</span>` : ""}
                    ${it.timeText ? `<span>${esc(it.timeText)}</span>` : ""}
                  </div>
                </div>
              </button>`;
            }).join("");
          }
        }
        const updText = data && data.updatedAt ? `缓存于 ${new Date(data.updatedAt).toTimeString().slice(0, 8)} · ${String(data.source || "web").toUpperCase()}` : "按需拉取，不占用后台资源";
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal" style="max-width:640px">
              <div class="nsc-modal-head">
                <span>🔥 热榜与速览</span>
                <div style="display:flex;align-items:center;gap:6px">
                  <button type="button" class="nsc-btn sm" data-modal-action="hub-refresh" ${m.loading ? "disabled" : ""}>${I.refresh(12)}<span>${m.loading ? "刷新中..." : "刷新"}</span></button>
                  <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
                </div>
              </div>
              <div class="nsc-modal-body" style="padding-top:10px">
                <div class="nsc-tpl-tabs">
                  <button type="button" class="nsc-tpl-tab ${tab === "hot" ? "active" : ""}" data-modal-action="hub-tab" data-tab="hot">🔥 NS 热榜</button>
                  <button type="button" class="nsc-tpl-tab ${tab === "trade" ? "active" : ""}" data-modal-action="hub-tab" data-tab="trade">💰 最新交易</button>
                  <button type="button" class="nsc-tpl-tab ${tab === "lucky" ? "active" : ""}" data-modal-action="hub-tab" data-tab="lucky">🎁 最新抽奖</button>
                  <span class="nsc-mono" style="margin-left:auto;font-size:10.5px;color:var(--fg-muted)">${esc(updText)}</span>
                </div>
                <div style="max-height:58vh;overflow-y:auto;padding-right:2px">${listHTML}</div>
              </div>
            </div>
          </div>`;
        return;
      }

      if (m.type === "search") {
        const mode = m.mode === "user" ? "user" : "post";
        const val = m.draft !== undefined ? m.draft : (mode === "user" ? "" : this.state.query);
        let userResultsHTML = "";
        if (mode === "user") {
          if (m.userSearching) {
            userResultsHTML = `<div class="nsc-skeleton" style="height:48px;margin-top:8px"></div>`.repeat(3);
          } else if (m.userError) {
            userResultsHTML = `<div class="nsc-notice-bar" style="margin-top:8px;border-radius:8px;border:1px solid var(--border)">${esc(m.userError)}</div>`;
          } else if (Array.isArray(m.userResults)) {
            if (!m.userResults.length) {
              userResultsHTML = `<div class="nsc-empty" style="height:100px;margin-top:8px"><p style="margin:0;font-size:12.5px">未找到匹配用户。可尝试直接输入数字 UID（如 81230）精准查找。</p></div>`;
            } else {
              userResultsHTML = `<div class="nsc-user-result-list">${m.userResults.map((u) => {
                const tr = u.regDays !== undefined && ns.extras ? ns.extras.calcUserTrustScore(u) : null;
                return `<div class="nsc-user-result-card">
                  <div class="nsc-user-result-left">
                    ${u.avatar ? `<img class="nsc-avatar sm" src="${esc(u.avatar)}" alt="" referrerpolicy="no-referrer">` : `<span class="nsc-avatar sm">${esc(initialLetter(u.username))}</span>`}
                    <div class="nsc-user-result-meta">
                      <div class="nsc-user-result-name">
                        <span>${esc(u.username)}</span>
                        ${u.rank !== null && u.rank !== undefined ? `<span class="${lvBadgeClass(u.rank)}">Lv${u.rank}</span>` : ""}
                        ${tr ? `<span class="nsc-trust-pill ${tr.level}" title="${esc(tr.summary)}">${tr.score}分</span>` : ""}
                      </div>
                      <div class="nsc-user-result-sub">UID ${u.uid}${u.regDays ? ` · 注册 ${u.regDays} 天` : ""}${u.sourceLabel ? ` · ${esc(u.sourceLabel)}` : ""}</div>
                    </div>
                  </div>
                  <div class="nsc-user-result-btns">
                    <button type="button" class="nsc-btn sm" data-modal-action="search-user-open" data-uid="${u.uid}" data-name="${esc(u.username)}">主页</button>
                    <button type="button" class="nsc-btn primary sm" data-modal-action="search-user-dm" data-uid="${u.uid}" data-name="${esc(u.username)}">私信</button>
                  </div>
                </div>`;
              }).join("")}</div>`;
            }
          }
        }
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal" style="max-width:520px">
              <div class="nsc-modal-head">
                <span>搜索 & 命令面板</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-tpl-tabs" style="margin-bottom:10px;padding-bottom:6px">
                  <button type="button" class="nsc-tpl-tab ${mode === "post" ? "active" : ""}" data-modal-action="search-mode-tab" data-mode="post">搜索帖子</button>
                  <button type="button" class="nsc-tpl-tab ${mode === "user" ? "active" : ""}" data-modal-action="search-mode-tab" data-mode="user">搜索个人 / UID</button>
                </div>
                <input id="nsc-modal-search" class="nsc-input" type="search" value="${esc(val)}" placeholder="${mode === "user" ? "输入用户名或数字 UID（例如：81230 或 phaimon）..." : "输入关键词搜索帖子，或选择下方快捷命令..."}" autofocus>
                ${mode === "user" ? userResultsHTML : `<div class="nsc-cmd-list">
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="checkin"><span class="left">${I.checkCircle(14)} 立即签到（固定 +5 鸡腿）</span><span class="hint">Attendance</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="new-post"><span class="left">${I.plus(14)} 新建主题</span><span class="hint">Alt+N</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="my-profile"><span class="left">${I.user(14)} 打开我的个人主页</span><span class="hint">Space</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="center"><span class="left">${I.shield(14)} 过滤、拉黑与签到日志</span><span class="hint">Manage</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="theme"><span class="left">${I.moon(14)} 切换深色 / 浅色 / 跟随系统</span><span class="hint">Theme</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="original"><span class="left">${I.swap(14)} 切回原站 NodeSeek</span><span class="hint">Alt+O</span></button>
                </div>`}
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="submit-search">${mode === "user" ? "搜索用户" : "搜索帖子"}</button>
              </div>
            </div>
          </div>`;
        const inp = this.modalHost.querySelector("#nsc-modal-search");
        if (inp) {
          inp.focus();
          if (mode === "post") inp.select();
          inp.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              this.modalHost.querySelector('[data-modal-action="submit-search"]').click();
            }
          });
        }
        return;
      }

      if (m.type === "account-links") {
        const links = [
          { title: "个人资料 & 简介", desc: "编辑头像、昵称展示、个人 Readme 简介", path: "/setting#introduction" },
          { title: "个性签名 & 联系", desc: "设置回帖签名档、Telegram 等联系方式", path: "/setting#signature" },
          { title: "偏好与默认排序", desc: "新帖/新评默认排序、阅读与显示偏好", path: "/setting#preference" },
          { title: "账号安全 & 2FA", desc: "密码、邮箱、登录记录与二步验证", path: "/setting#security" },
          { title: "鸡腿账单明细", desc: "查看每日签到与鸡腿收支记录", path: "/credit" },
          { title: "原站消息设置", desc: "管理私信与通知推送偏好", path: "/notification#/setting" }
        ];
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal" style="max-width:520px">
              <div class="nsc-modal-head">
                <span>编辑资料 & 原站设置</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-field-hint" style="margin:0 0 10px">点击下方卡片会在新标签直达原站对应设置页（已自动放行原站界面，不会被工作台拦截）。</div>
                <div class="nsc-acct-link-grid">
                  ${links.map((lk) => `<a class="nsc-acct-link-card" href="${esc(ns.BASE_URL + lk.path)}" target="_blank" rel="noopener noreferrer">
                    <strong>${esc(lk.title)}</strong>
                    <span>${esc(lk.desc)}</span>
                  </a>`).join("")}
                </div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn primary" data-modal-action="close">完成</button>
              </div>
            </div>
          </div>`;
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
          const now = Date.now();
          const activeTempMutes = ns.extras
            ? ns.extras.pruneExpiredTempMutes(this.prefs.tempMuteKeywords, now)
            : Array.isArray(this.prefs.tempMuteKeywords) ? this.prefs.tempMuteKeywords.filter((x) => Number(x.expiresAt || 0) > now) : [];
          body = `
            <div class="nsc-field">
              <label>永久屏蔽关键词（逗号或换行分隔）</label>
              <textarea id="nsc-c-mute" class="nsc-textarea" style="min-height:72px" placeholder="例如：推广, 抽奖, 水贴">${esc(this.prefs.muteKeywords || "")}</textarea>
            </div>
            <div class="nsc-temp-mute-box">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                <span style="font-size:12.5px;font-weight:600">⏱ 定时屏蔽关键词（到期自动解除）</span>
                <div style="display:flex;gap:4px">
                  <button type="button" class="nsc-ff-chip" data-modal-action="center-tm-preset" data-amt="6" data-unit="hours">6小时</button>
                  <button type="button" class="nsc-ff-chip" data-modal-action="center-tm-preset" data-amt="1" data-unit="days">1天</button>
                  <button type="button" class="nsc-ff-chip" data-modal-action="center-tm-preset" data-amt="2" data-unit="days">2天</button>
                  <button type="button" class="nsc-ff-chip" data-modal-action="center-tm-preset" data-amt="7" data-unit="days">7天</button>
                </div>
              </div>
              <div class="nsc-temp-mute-add">
                <input id="nsc-tm-kw" class="nsc-input" style="flex:1;min-width:140px" placeholder="输入关键词（逗号分隔可批量添加）">
                <input id="nsc-tm-amt" type="number" min="1" max="365" value="2" class="nsc-input" style="width:62px;text-align:center">
                <select id="nsc-tm-unit" class="nsc-select" style="width:74px">
                  <option value="days" selected>天</option>
                  <option value="hours">小时</option>
                </select>
                <button type="button" class="nsc-btn primary sm" data-modal-action="center-add-tempmute">添加</button>
              </div>
              ${
                activeTempMutes.length
                  ? `<div class="nsc-temp-mute-list">${activeTempMutes
                      .map((tm) => {
                        const rem = ns.extras ? ns.extras.formatRemainingTime(tm.expiresAt, now) : "";
                        const expStr = new Date(tm.expiresAt).toLocaleString("zh-CN");
                        return `<div class="nsc-temp-mute-row" title="到期时间：${esc(expStr)}">
                          <span class="nsc-temp-mute-left">
                            <strong>${esc(tm.kw)}</strong>
                            <span class="nsc-temp-mute-rem">${esc(rem)}</span>
                          </span>
                          <button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 7px;font-size:11px;color:var(--danger)" data-modal-action="center-del-tempmute" data-kw="${esc(tm.kw)}">解除</button>
                        </div>`;
                      })
                      .join("")}</div>`
                  : `<div class="nsc-field-hint" style="margin:6px 0 0">暂无生效中的定时屏蔽词（例如只想屏蔽某个热瓜 2 天，到期自动恢复显示）。</div>`
              }
            </div>
            <div class="nsc-field" style="margin-top:10px">
              <label>屏蔽方式（永久与定时共用）</label>
              <select id="nsc-c-mutemode" class="nsc-select">
                <option value="fold" ${this.prefs.muteMode !== "hide" ? "selected" : ""}>折叠提示（可临时展开）</option>
                <option value="hide" ${this.prefs.muteMode === "hide" ? "selected" : ""}>彻底隐藏</option>
              </select>
            </div>
            <div class="nsc-field">
              <label>高亮关键词（逗号或换行分隔，琥珀色左边框）</label>
              <textarea id="nsc-c-hl" class="nsc-textarea" style="min-height:66px" placeholder="例如：dmit, 瓦工, 免费">${esc(this.prefs.highlightKeywords || "")}</textarea>
            </div>
            <div style="display:flex;justify-content:flex-end">
              <button type="button" class="nsc-btn primary" data-modal-action="center-save-kw">保存关键词规则</button>
            </div>
            <div class="nsc-aff-quick-card">
              <div>
                <div style="font-size:12.5px;font-weight:600">🛡 去 AFF 推广链接净化</div>
                <div class="nsc-field-hint" style="margin:2px 0 0">自动改写 aff / ref / aff.php / refcode / utm / clickid / m.do.co 等推广链接${ns.extras ? ` · 累计已净化 ${ns.extras.getAffCleanedTotal()} 处` : ""}</div>
              </div>
              <button type="button" class="nsc-btn sm ${this.prefs.cleanAff ? "primary" : ""}" data-modal-action="center-toggle-aff">${this.prefs.cleanAff ? "已开启" : "点击开启"}</button>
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
                  ${this.buildModalTplBarHTML("nsc-new-content", "new")}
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
                  ${this.buildModalTplBarHTML("nsc-edit-content", "edit")}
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
                <div style="border-top:1px solid var(--border);padding-top:10px;margin-top:4px">
                  <div style="font-size:12.5px;font-weight:600;margin-bottom:6px">扩展工具开关</div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">出 / 收鸡交易模板</div></div><input id="nsc-set-tpl" type="checkbox" ${this.prefs.enableTradeTemplates !== false ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">剩余价值 & 汇率计算器</div></div><input id="nsc-set-calc" type="checkbox" ${this.prefs.enableCalculator !== false ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">抽奖配置 & 开奖跟踪</div></div><input id="nsc-set-lucky" type="checkbox" ${this.prefs.enableLuckyTools !== false ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">呼叫管理（@admin 快捷菜单）</div></div><input id="nsc-set-admincall" type="checkbox" ${this.prefs.enableAdminCall !== false ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">交易状态一键切换（已出 / 已收）</div></div><input id="nsc-set-tradestatus" type="checkbox" ${this.prefs.enableTradeStatus !== false ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">我的回复标记 & 楼层直达</div></div><input id="nsc-set-replied" type="checkbox" ${this.prefs.enableRepliedBadge !== false ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">隐藏用户签名档</div><div class="nsc-field-hint" style="margin:2px 0 0">纯 CSS 即时切换，阅读更清爽</div></div><input id="nsc-set-hidesig" type="checkbox" ${this.prefs.hideSignatures ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">🛡 去 AFF 推广链接净化${ns.extras && ns.extras.getAffCleanedTotal() > 0 ? ` <span class="nsc-mono" style="color:var(--accent);font-size:11px">(${ns.extras.getAffCleanedTotal()})</span>` : ""}</div><div class="nsc-field-hint" style="margin:2px 0 0">改写常见 aff / ref / aff.php / refcode / utm / clickid / 推广短链，并附加已去AFF小标签</div></div><input id="nsc-set-cleanaff" type="checkbox" ${this.prefs.cleanAff ? "checked" : ""}></div>
                  <div class="nsc-field" style="margin:6px 0 2px">
                    <label style="font-size:11.5px;color:var(--fg-muted)">去 AFF 白名单域名（逗号分隔，留空表示全部净化）</label>
                    <input id="nsc-set-affwl" class="nsc-input" style="height:30px;font-size:12px" value="${esc(this.prefs.affWhitelist || "")}" placeholder="例如：example.com, friend.site">
                  </div>
                </div>
                <div style="border-top:1px solid var(--border);padding-top:10px;margin-top:4px">
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
                    <span style="font-size:12.5px;font-weight:600">左侧板块显隐与排序</span>
                    <button type="button" class="nsc-btn ghost sm" data-modal-action="cat-reset-order">恢复默认</button>
                  </div>
                  <div class="nsc-cat-mgr-list">
                    ${(ns.extras ? ns.extras.getOrderedCategories(m._catDraft || this.prefs, true) : ns.CATEGORIES.map((c) => Object.assign({}, c, { hidden: false }))).map((c, idx, arr) => `<div class="nsc-cat-mgr-row">
                      <span class="nsc-cat-mgr-left">
                        <input type="checkbox" data-modal-action="cat-toggle-hide" data-slug="${c.slug}" ${c.hidden ? "" : "checked"} ${c.slug === "all" ? "disabled" : ""} title="${c.slug === "all" ? "广场不可隐藏" : "显示/隐藏此板块"}">
                        <span style="color:${c.hidden ? "var(--fg-muted)" : "var(--fg)"}">${esc(c.name)}</span>
                      </span>
                      <span class="nsc-cat-mgr-btns">
                        <button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px" data-modal-action="cat-move-up" data-slug="${c.slug}" ${idx === 0 ? "disabled" : ""}>↑</button>
                        <button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px" data-modal-action="cat-move-down" data-slug="${c.slug}" ${idx === arr.length - 1 ? "disabled" : ""}>↓</button>
                      </span>
                    </div>`).join("")}
                  </div>
                </div>
                <div class="nsc-credit-box">
                  <div><strong>致谢与参考来源</strong></div>
                  <div>交易模板、价值计算器、交易状态切换、抽奖配置与跟踪、我的回复标记及呼叫管理功能参考并适配自开源项目 <a href="https://github.com/ruoqianfengshao/nodeseek-issue-template" target="_blank" rel="noopener noreferrer">ruoqianfengshao/nodeseek-issue-template</a>（作者 vico）。</div>
                  <div>部分交互与效率思路参考 <a href="https://greasyfork.org/zh-CN/scripts/567109-nodeseek-pro" target="_blank" rel="noopener noreferrer">Nodeseek Pro</a>、NodeSeek++、nodeseek-sou、NS Connect、Nodeseek Pro Max、NodeSeek 增强助手；图床粘贴上传接入 <a href="https://www.nodeimage.com" target="_blank" rel="noopener noreferrer">NodeImage</a>。</div>
                </div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="save-settings">保存设置</button>
              </div>
            </div>
          </div>`;
        return;
      }

      if (this.renderTradeToolModal(m)) return;
    }

    buildModalTplBarHTML(targetId, modeKind) {
      const btns = [];
      if (this.prefs.enableTradeTemplates !== false) {
        btns.push(`<button type="button" class="nsc-btn sm" data-modal-action="open-sell-tpl" data-target="${targetId}" data-mode-kind="${modeKind}">出🐔模板</button>`);
        btns.push(`<button type="button" class="nsc-btn sm" data-modal-action="open-buy-tpl" data-target="${targetId}" data-mode-kind="${modeKind}">收🐔模板</button>`);
      }
      if (this.prefs.enableLuckyTools !== false) {
        btns.push(`<button type="button" class="nsc-btn sm" data-modal-action="open-lucky-config" data-target="${targetId}" data-mode-kind="${modeKind}">🎁 抽奖</button>`);
      }
      if (this.prefs.enableCalculator !== false) {
        btns.push(`<button type="button" class="nsc-btn sm" data-modal-action="open-modal-calc" data-target="${targetId}">计算器</button>`);
      }
      if (this.prefs.enableAdminCall !== false) {
        btns.push(`<button type="button" class="nsc-btn ghost sm" data-modal-action="open-modal-admin-call" data-popover-trigger="admin-call" data-target="${targetId}">@管理</button>`);
      }
      return btns.length ? `<div class="nsc-tpl-bar">${btns.join("")}</div>` : "";
    }

    async handleMultiFetchFeed(count = 3) {
      if (this.state.feedMultiLoading || this.state.view !== "feed") return;
      this.state.feedMultiLoading = true;
      this.renderList(true);
      try {
        const res = await ns.api.fetchMultipleFeedPages(this.state.category, this.state.page + 1, count, this.prefs.sourceMode, this.prefs.feedTimeSort || "reply");
        const exist = new Set(this.state.items.map((i) => i.id));
        const added = (res.items || []).filter((i) => !exist.has(i.id));
        this.state.items = this.state.items.concat(added);
        this.state.page = Math.max(this.state.page, res.lastPage || this.state.page);
        this.state.hasMore = Boolean(res.hasMore);
        this.toast(`已追加 ${res.fetchedPages || count} 页，新增 ${added.length} 条`, "success");
      } catch (err) {
        this.toast(err.message || "多页拉取失败", "error");
      } finally {
        this.state.feedMultiLoading = false;
        this.renderList(false);
      }
    }

    async openDMWithUser(uid, name = "", forceRefresh = false) {
      const peerUID = Number(uid || 0);
      if (!peerUID) return;
      this.closePopover();
      const cached = (!forceRefresh && ns.api.getDMThread) ? ns.api.getDMThread(peerUID) : [];
      const latest = cached.length ? cached[cached.length - 1] : null;
      this.state.rightMode = "dm";
      this.state.activeDM = latest || {
        actor: name || `UID ${peerUID}`,
        peerUID,
        isSystem: false,
        contentHTML: "",
        excerpt: "",
        createdAt: ""
      };
      this.state.dmReplyDraft = "";
      this.state.dmLastError = "";
      this.state.dmLoadError = "";
      this.state.dmLoading = Boolean(ns.api.fetchDMThread);
      this.state.mobileDetail = true;
      this.renderDetail(false);
      // Focus DM reply box for instant typing
      setTimeout(() => {
        const ta = this.rootEl.querySelector("#nsc-dm-reply-input");
        if (ta) ta.focus();
      }, 40);
      // Always refresh real conversation history from GET /api/notification/message/with/<uid>
      if (ns.api.fetchDMThread) {
        const token = (this._dmFetchToken = (this._dmFetchToken || 0) + 1);
        try {
          const refreshed = await ns.api.fetchDMThread(peerUID, this.state.user.uid, name, this.state.user.username);
          if (this._dmFetchToken !== token) return;
          this.state.dmLoading = false;
          this.state.dmLoadError = "";
          if (this.state.rightMode === "dm" && this.state.activeDM && Number(this.state.activeDM.peerUID) === peerUID) {
            if (refreshed.length) {
              this.state.activeDM = Object.assign({}, this.state.activeDM, {
                actor: name || this.state.activeDM.actor || `UID ${peerUID}`,
                createdAt: refreshed[refreshed.length - 1].createdAt || this.state.activeDM.createdAt
              });
            }
            this.renderDetail(true);
            const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
            if (scroller) scroller.scrollTop = scroller.scrollHeight;
          }
        } catch (err) {
          if (this._dmFetchToken !== token) return;
          this.state.dmLoading = false;
          this.state.dmLoadError = (err && err.message) || "加载对话记录失败";
          if (this.state.rightMode === "dm" && this.state.activeDM && Number(this.state.activeDM.peerUID) === peerUID) {
            this.renderDetail(true);
          }
        }
      }
    }

    openDiscoverHub(tab = "hot") {
      this.closePopover();
      this.state.modal = { type: "discover-hub", tab, loading: true, data: null, error: "" };
      this.renderModal();
      this.loadDiscoverHubData(false);
    }

    async loadDiscoverHubData(force = false) {
      const m = this.state.modal;
      if (!m || m.type !== "discover-hub") return;
      m.loading = true;
      m.error = "";
      this.renderModal();
      try {
        const data = await ns.api.fetchDiscoverHub(force);
        if (this.state.modal && this.state.modal.type === "discover-hub") {
          this.state.modal.data = data;
        }
      } catch (err) {
        if (this.state.modal && this.state.modal.type === "discover-hub") {
          this.state.modal.error = err.message || "拉取热榜与速览失败";
        }
      } finally {
        if (this.state.modal && this.state.modal.type === "discover-hub") {
          this.state.modal.loading = false;
          this.renderModal();
        }
      }
    }

    async runModalUserSearch(rawQuery) {
      const m = this.state.modal;
      if (!m || m.type !== "search") return;
      const q = String(rawQuery || "").trim();
      const lq = q.toLowerCase();
      m.mode = "user";
      m.draft = q;
      m.userSearching = true;
      m.userError = "";
      m.userResults = [];
      this.renderModal();

      const byUid = new Map();
      const addCandidate = (uid, username, avatar = "", sourceLabel = "", extra = {}) => {
        const id = Number(uid || 0);
        const nm = String(username || "").trim();
        if (!id || !nm) return;
        if (!byUid.has(id)) {
          byUid.set(id, Object.assign({
            uid: id,
            username: nm,
            avatar: avatar || `${ns.BASE_URL}/avatar/${id}.png`,
            rank: null,
            sourceLabel
          }, extra));
        }
      };

      try {
        // Case 1: Pure numeric UID or "UID 12345"
        const uidMatch = q.match(/^(?:uid\s*)?(\d+)$/i);
        if (uidMatch) {
          const info = await ns.api.fetchUserInfo(Number(uidMatch[1]));
          if (info && info.uid) {
            addCandidate(info.uid, info.username, info.avatar, "UID 精确匹配", info);
          }
        } else {
          // Case 2: Match local caches (0ms) + /search?q=<name> author harvest
          for (const it of this.state.items || []) {
            if (it && it.authorUID && String(it.author || "").toLowerCase().includes(lq)) {
              addCandidate(it.authorUID, it.author, it.avatar, "当前列表");
            }
          }
          if (this.state.post) {
            if (this.state.post.authorUID && String(this.state.post.author || "").toLowerCase().includes(lq)) {
              addCandidate(this.state.post.authorUID, this.state.post.author, this.state.post.avatar, "当前帖");
            }
            for (const c of this.state.post.comments || []) {
              if (c && c.authorUID && String(c.author || "").toLowerCase().includes(lq)) {
                addCandidate(c.authorUID, c.author, c.avatar, "当前帖评论");
              }
            }
          }
          if (ns.api._userCache) {
            for (const entry of ns.api._userCache.values()) {
              const u = entry && entry.data;
              if (u && u.uid && String(u.username || "").toLowerCase().includes(lq)) {
                addCandidate(u.uid, u.username, u.avatar, "已浏览资料", u);
              }
            }
          }
          for (const f of this.prefs.friends || []) {
            if (f && f.uid && String(f.name || "").toLowerCase().includes(lq)) {
              addCandidate(f.uid, f.name, "", "特别关注");
            }
          }
          for (const b of this.prefs.blacklist || []) {
            if (b && b.uid && String(b.name || "").toLowerCase().includes(lq)) {
              addCandidate(b.uid, b.name, "", "拉黑列表");
            }
          }
          for (const h of getHistoryList()) {
            if (h && h.authorUID && String(h.author || "").toLowerCase().includes(lq)) {
              addCandidate(h.authorUID, h.author, h.avatar, "浏览历史");
            }
          }
          // Search forum posts by query to discover authors not in local cache
          try {
            const sres = await ns.api.search(q, 1);
            for (const it of (sres && sres.items) || []) {
              if (it && it.authorUID && String(it.author || "").toLowerCase().includes(lq)) {
                addCandidate(it.authorUID, it.author, it.avatar, "全站检索");
              }
            }
          } catch (_) {}
        }

        let results = Array.from(byUid.values());
        results.sort((a, b) => {
          const an = String(a.username || "").toLowerCase();
          const bn = String(b.username || "").toLowerCase();
          const as = an === lq ? 0 : an.startsWith(lq) ? 1 : 2;
          const bs = bn === lq ? 0 : bn.startsWith(lq) ? 1 : 2;
          return as - bs || a.uid - b.uid;
        });
        results = results.slice(0, 12);

        // Hydrate top 6 users missing rank/regDays
        const needInfo = results.filter((u) => u.rank === null || u.regDays === undefined).slice(0, 6);
        await Promise.allSettled(
          needInfo.map(async (u) => {
            const info = await ns.api.fetchUserInfo(u.uid);
            if (info) Object.assign(u, info);
          })
        );

        if (this.state.modal && this.state.modal.type === "search") {
          this.state.modal.userResults = results;
        }
      } catch (err) {
        if (this.state.modal && this.state.modal.type === "search") {
          this.state.modal.userError = err.message || "搜索用户失败";
        }
      } finally {
        if (this.state.modal && this.state.modal.type === "search") {
          this.state.modal.userSearching = false;
          this.renderModal();
        }
      }
    }

    async handleSendDMReply() {
      const dm = this.state.activeDM;
      if (!dm || !dm.peerUID || this.state.dmSending) return;
      const text = String(this.state.dmReplyDraft || "").trim();
      if (!text) {
        this.toast("请输入私信内容", "info");
        return;
      }
      this.state.dmSending = true;
      this.state.dmLastError = "";
      this.renderDetail(true);
      try {
        const res = await ns.api.sendDMMessage(dm.peerUID, text, true);
        if (res && res.ok === true) {
          this.state.dmReplyDraft = "";
          this.state.dmLastError = "";
          // Optimistically append bubble into local thread cache for 0ms feedback
          const peerID = Number(dm.peerUID);
          const curThread = ns.api.getDMThread ? ns.api.getDMThread(peerID).slice() : [];
          const dmInfo = ns.formatDMContent ? ns.formatDMContent(text) : { contentHTML: `<p>${esc(text)}</p>`, excerpt: text.slice(0, 120) };
          curThread.push({
            id: Date.now(),
            rawId: 0,
            kind: "message",
            actor: this.state.user.username || "我",
            actorUID: this.state.user.uid || 0,
            peerUID: peerID,
            isFromMe: true,
            isSystem: false,
            contentHTML: dmInfo.contentHTML,
            excerpt: dmInfo.excerpt,
            read: true,
            createdAt: ns.beijingNowText(),
            _ts: Date.now()
          });
          if (ns.api._dmThreads) ns.api._dmThreads.set(peerID, curThread);
          this.toast("私信已发送", "success");
          this.renderDetail(true);
          const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
          if (scroller) scroller.scrollTop = scroller.scrollHeight;
          // Sync real server conversation history in background
          if (ns.api.fetchDMThread) {
            ns.api.fetchDMThread(peerID, this.state.user.uid, dm.actor)
              .then(() => {
                if (this.state.rightMode === "dm" && this.state.activeDM && Number(this.state.activeDM.peerUID) === peerID) {
                  this.renderDetail(true);
                }
              })
              .catch(() => {});
          }
          if (this.state.view === "notifications" && this.state.notifTab === "message") {
            this.loadList(false);
          }
        } else {
          if (navigator.clipboard) {
            try { await navigator.clipboard.writeText(text); } catch (_) {}
          }
          this.state.dmLastError = `私信发送未成功（${(res && res.error) || "请稍后重试"}）。草稿已自动复制到剪贴板，不会跳离工作台。`;
          this.toast(this.state.dmLastError, "error");
        }
      } catch (err) {
        this.state.dmLastError = err.message || "发送私信失败";
        this.toast(this.state.dmLastError, "error");
      } finally {
        this.state.dmSending = false;
        this.renderDetail(true);
        const ta = this.rootEl.querySelector("#nsc-dm-reply-input");
        if (ta && !this.state.dmLastError) ta.focus();
      }
    }

    stepLightbox(delta) {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox" || !Array.isArray(m.images) || m.images.length < 2) return;
      m.index = (Number(m.index || 0) + delta + m.images.length) % m.images.length;
      m.src = m.images[m.index].src;
      m.zoom = 1;
      m.tx = 0;
      m.ty = 0;
      this.renderModal();
    }

    zoomLightbox(delta) {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox") return;
      const next = Math.max(0.5, Math.min(4, Number((Number(m.zoom || 1) + delta).toFixed(2))));
      m.zoom = next;
      if (next <= 1) { m.tx = 0; m.ty = 0; }
      this.updateLightboxTransform();
    }

    resetLightboxZoom() {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox") return;
      m.zoom = 1;
      m.tx = 0;
      m.ty = 0;
      this.updateLightboxTransform();
    }

    updateLightboxTransform() {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox") return;
      const img = this.modalHost.querySelector("#nsc-lb-img");
      const stage = this.modalHost.querySelector(".nsc-lightbox-stage");
      const label = this.modalHost.querySelector("#nsc-lb-zoom-val");
      const z = Number(m.zoom || 1);
      if (img) img.style.transform = `translate(${Number(m.tx || 0)}px, ${Number(m.ty || 0)}px) scale(${z})`;
      if (stage) stage.classList.toggle("is-zoomed", z > 1.01);
      if (label) label.textContent = `${Math.round(z * 100)}%`;
    }

    handleLightboxWheel(e) {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox") return;
      e.preventDefault();
      this.zoomLightbox(e.deltaY < 0 ? 0.2 : -0.2);
    }

    handleLightboxPointerDown(e) {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox") return;
      if (e.target.id !== "nsc-lb-img" || Number(m.zoom || 1) <= 1.01) return;
      e.preventDefault();
      const stage = this.modalHost.querySelector(".nsc-lightbox-stage");
      if (stage) stage.classList.add("is-dragging");
      const sx = e.clientX, sy = e.clientY;
      const bx = Number(m.tx || 0), by = Number(m.ty || 0);
      const onMove = (ev) => {
        m.tx = bx + (ev.clientX - sx);
        m.ty = by + (ev.clientY - sy);
        this.updateLightboxTransform();
      };
      const onUp = () => {
        if (stage) stage.classList.remove("is-dragging");
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    }

    handleLightboxDblClick(e) {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox" || e.target.id !== "nsc-lb-img") return;
      if (Number(m.zoom || 1) > 1.05) this.resetLightboxZoom();
      else { m.zoom = 2; this.updateLightboxTransform(); }
    }

    downloadLightboxImage() {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox") return;
      const imgs = Array.isArray(m.images) && m.images.length ? m.images : [{ src: m.src }];
      const cur = imgs[Math.max(0, Math.min(imgs.length - 1, Number(m.index || 0)))];
      if (!cur || !cur.src) return;
      const a = document.createElement("a");
      a.href = cur.src;
      const name = (cur.src.split("/").pop() || "image.png").split("?")[0] || "image.png";
      a.download = name;
      a.target = "_blank";
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
    }

    async handleSetTradeStatus(status, btn) {
      const p = this.state.post;
      const tt = ns.tradeTools;
      if (!p || !tt || !status) return;
      if (!String(p.opMarkdown || "").trim()) {
        this.toast("未能读取原帖 Markdown 正文，为避免清空内容已取消修改，请刷新帖子或去原站改标题", "error");
        return;
      }
      const nextTitle = tt.applyTradeStatusTitle(p.title, status);
      if (btn) btn.disabled = true;
      try {
        await ns.api.editDiscussion({
          postId: p.id,
          title: nextTitle,
          content: p.opMarkdown || "",
          rank: Number(p.rank || 0)
        });
        this.toast(`已标记为【${status}】`, "success");
        await this.loadPost(p.id, this.state.postPage || 1, false);
        this.loadList(true);
      } catch (err) {
        if (btn) btn.disabled = false;
        this.toast(err.message || "更新状态失败", "error");
      }
    }

    openCalculatorModal(targetId = "", parentModal = null) {
      this.closePopover();
      const tt = ns.tradeTools;
      if (!tt) return;
      if (!parentModal && this.state.floatCalc && this.state.floatCalc.open && !targetId) {
        this.state.floatCalc.open = false;
        this.renderFloatCalc();
        this.renderDetail(true);
        return;
      }
      const p = this.state.rightMode === "post" ? this.state.post : null;
      const parsed = p ? tt.parseTradeParamsFromPost(p) : { amount: "", currency: "USD 美元", cycle: "月付", expiryDate: "", askingPrice: "", matchedCount: 0 };
      const prev = this.state.floatCalc;
      const defX = Math.max(12, (window.innerWidth || 1280) - 384);
      const defY = 62;
      this.state.floatCalc = {
        open: true,
        x: prev && Number.isFinite(prev.x) ? Math.min(Math.max(10, prev.x), Math.max(10, (window.innerWidth || 1280) - 374)) : defX,
        y: prev && Number.isFinite(prev.y) ? Math.min(Math.max(10, prev.y), Math.max(10, (window.innerHeight || 800) - 180)) : defY,
        targetId: targetId || "nsc-reply-input",
        calc: {
          amount: parsed.amount || "",
          currency: parsed.currency || "USD 美元",
          cycle: parsed.cycle || "月付",
          expiryDate: parsed.expiryDate || "",
          tradeDate: tt.todayISO(),
          askingPrice: parsed.askingPrice || "",
          fxAmount: parsed.amount || "100",
          fxFrom: parsed.currency || "USD 美元"
        },
        matchedCount: parsed.matchedCount || 0,
        sourcePostId: p ? Number(p.id) : 0,
        rates: prev && prev.rates ? prev.rates : null,
        rateStatus: prev && prev.rates ? "已缓存实时汇率" : "正在加载实时汇率..."
      };
      this.renderFloatCalc();
      if (!this.state.floatCalc.rates) {
        tt.fetchExchangeRates("CNY")
          .then((rates) => {
            if (this.state.floatCalc && this.state.floatCalc.open) {
              this.state.floatCalc.rates = rates;
              this.state.floatCalc.rateStatus = "实时汇率已就绪";
              this.updateFloatCalcResult();
            }
          })
          .catch(() => {
            if (this.state.floatCalc && this.state.floatCalc.open) {
              this.state.floatCalc.rateStatus = "汇率暂不可达（仅算原币种）";
              this.updateFloatCalcResult();
            }
          });
      }
    }

    renderFloatCalc() {
      const fc = this.state.floatCalc;
      const tt = ns.tradeTools;
      if (!this.calcHost) return;
      if (!fc || !fc.open || !tt) {
        this.calcHost.innerHTML = "";
        return;
      }
      const c = fc.calc;
      const hint = fc.matchedCount > 0 ? `<span class="nsc-float-calc-badge">已读 ${fc.matchedCount} 项</span>` : "";
      this.calcHost.innerHTML = `
        <div class="nsc-float-calc" style="left:${Math.round(fc.x)}px;top:${Math.round(fc.y)}px">
          <div class="nsc-float-calc-head" data-fc-drag="1">
            <div class="nsc-float-calc-title">
              <span>价值计算器</span>
              ${hint}
            </div>
            <div style="display:flex;align-items:center;gap:3px">
              ${this.state.rightMode === "post" && this.state.post ? `<button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px;font-size:11px" data-fc-action="reread" title="重新从当前帖读取参数">重读</button>` : ""}
              <button type="button" class="nsc-btn ghost icon-only" style="width:24px;height:24px" data-fc-action="close" title="关闭">${I.close(13)}</button>
            </div>
          </div>
          <div class="nsc-float-calc-body nsc-scroll">
            <div class="nsc-float-calc-grid">
              <div class="nsc-field"><label>续费金额</label><input id="nsc-fc-amount" type="number" step="0.01" class="nsc-input" value="${esc(c.amount)}" placeholder="如 49.9"></div>
              <div class="nsc-field"><label>币种（32 种）</label><select id="nsc-fc-currency" class="nsc-select">${Object.keys(tt.CALC_CURRENCIES).map((k) => `<option ${c.currency === k ? "selected" : ""}>${k}</option>`).join("")}</select></div>
              <div class="nsc-field"><label>续费周期</label><select id="nsc-fc-cycle" class="nsc-select">${tt.OPTIONS.renewalCycle.map((k) => `<option ${c.cycle === k ? "selected" : ""}>${k}</option>`).join("")}</select></div>
              <div class="nsc-field"><label>到期日期</label><input id="nsc-fc-expiryDate" type="date" class="nsc-input" value="${esc(c.expiryDate)}"></div>
              <div class="nsc-field"><label>交易日</label><input id="nsc-fc-tradeDate" type="date" class="nsc-input" value="${esc(c.tradeDate)}"></div>
              <div class="nsc-field"><label>帖内报价（¥）</label><input id="nsc-fc-askingPrice" type="number" step="0.01" class="nsc-input" value="${esc(c.askingPrice)}" placeholder="对比溢价"></div>
            </div>
            <div class="nsc-float-calc-res" id="nsc-fc-res"></div>
            <div style="border-top:1px solid var(--border);padding-top:7px">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px">
                <span style="font-size:11px;font-weight:600;color:var(--fg-secondary)">汇率换算</span>
                <span id="nsc-fc-rstatus" style="font-size:10px;color:var(--fg-muted)">${esc(fc.rateStatus || "")}</span>
              </div>
              <div class="nsc-float-calc-grid" style="margin-bottom:5px">
                <input id="nsc-fc-fxAmount" type="number" step="0.01" class="nsc-input" style="height:28px;font-size:12px" value="${esc(c.fxAmount)}" placeholder="换算金额">
                <select id="nsc-fc-fxFrom" class="nsc-select" style="height:28px;font-size:12px">${Object.keys(tt.CALC_CURRENCIES).map((k) => `<option ${c.fxFrom === k ? "selected" : ""}>${k}</option>`).join("")}</select>
              </div>
              <div class="nsc-float-calc-fx" id="nsc-fc-fx"></div>
            </div>
            <div class="nsc-float-calc-foot">
              <span style="font-size:10.5px;color:var(--fg-muted)">按住顶栏可拖动</span>
              <div style="display:flex;gap:5px">
                <button type="button" class="nsc-btn sm" data-fc-action="copy">复制</button>
                <button type="button" class="nsc-btn primary sm" data-fc-action="insert">插入正文</button>
              </div>
            </div>
          </div>
        </div>
      `;
      this.updateFloatCalcResult();
    }

    updateFloatCalcResult() {
      const fc = this.state.floatCalc;
      const tt = ns.tradeTools;
      if (!fc || !fc.open || !tt || !this.calcHost) return;
      const resBox = this.calcHost.querySelector("#nsc-fc-res");
      const fxBox = this.calcHost.querySelector("#nsc-fc-fx");
      const rsBox = this.calcHost.querySelector("#nsc-fc-rstatus");
      if (rsBox) rsBox.textContent = fc.rateStatus || "";
      const c = fc.calc;
      const res = tt.calcRemainingValue({ renewalAmount: c.amount, renewalCycle: c.cycle, expiryDate: c.expiryDate, tradeDate: c.tradeDate });
      const code = tt.currencyCode(c.currency);
      const cny = res && fc.rates ? tt.convertCurrency(res.value, code, "CNY", fc.rates) : null;
      const ask = Number(c.askingPrice || 0);
      let diffHtml = "";
      if (ask > 0 && res) {
        const baseCny = code === "CNY" ? res.value : cny;
        if (baseCny !== null) {
          const diff = ask - baseCny;
          const cls = diff > 0.5 ? "is-prem" : diff < -0.5 ? "is-disc" : "";
          const label = diff > 0.5 ? `溢价 ≈ +¥${tt.fmtMoney(diff)}` : diff < -0.5 ? `折价 ≈ -¥${tt.fmtMoney(Math.abs(diff))}` : "基本平价";
          diffHtml = `<div class="nsc-float-calc-diff ${cls}">报价 ¥${tt.fmtMoney(ask)} · ${label}</div>`;
        }
      }
      if (resBox) {
        resBox.innerHTML = res
          ? `<div class="nsc-float-calc-val">${code} ${tt.fmtMoney(res.value)}${cny !== null && code !== "CNY" ? ` ≈ ¥${tt.fmtMoney(cny)}` : ""}</div>
             <div class="nsc-float-calc-sub">剩 ${res.daysLeft} 天 · ${res.cyclesLeft.toFixed(2)} 个周期</div>${diffHtml}`
          : `<div class="nsc-float-calc-sub">填写续费金额和到期日期后自动计算</div>`;
      }
      if (fxBox) {
        const fxAmt = Number(c.fxAmount || 0);
        const targets = ["CNY 人民币", "USD 美元", "EUR 欧元", "HKD 港元", "JPY 日元", "GBP 英镑"];
        fxBox.innerHTML = targets
          .map((lbl) => {
            const tc = tt.currencyCode(lbl);
            const v = fc.rates ? tt.convertCurrency(fxAmt, c.fxFrom, tc, fc.rates) : null;
            return `<div class="nsc-calc-rate-card"><small>${tc}</small>${v !== null ? tt.fmtMoney(v) : "--"}</div>`;
          })
          .join("");
      }
    }

    handleFloatCalcInput(e) {
      const fc = this.state.floatCalc;
      if (!fc || !e.target) return;
      const map = {
        "nsc-fc-amount": "amount",
        "nsc-fc-currency": "currency",
        "nsc-fc-cycle": "cycle",
        "nsc-fc-expiryDate": "expiryDate",
        "nsc-fc-tradeDate": "tradeDate",
        "nsc-fc-askingPrice": "askingPrice",
        "nsc-fc-fxAmount": "fxAmount",
        "nsc-fc-fxFrom": "fxFrom"
      };
      const k = map[e.target.id];
      if (!k) return;
      fc.calc[k] = e.target.value;
      this.updateFloatCalcResult();
    }

    handleFloatCalcClick(e) {
      const btn = e.target.closest("[data-fc-action]");
      if (!btn) return;
      const act = btn.dataset.fcAction;
      const fc = this.state.floatCalc;
      const tt = ns.tradeTools;
      if (!fc || !tt) return;
      if (act === "close") {
        fc.open = false;
        this.renderFloatCalc();
        return;
      }
      if (act === "reread") {
        const p = this.state.rightMode === "post" ? this.state.post : null;
        if (!p) { this.toast("请先打开一个帖子", "info"); return; }
        const parsed = tt.parseTradeParamsFromPost(p);
        fc.calc = Object.assign({}, fc.calc, {
          amount: parsed.amount || "",
          currency: parsed.currency || fc.calc.currency,
          cycle: parsed.cycle || fc.calc.cycle,
          expiryDate: parsed.expiryDate || "",
          askingPrice: parsed.askingPrice || "",
          fxAmount: parsed.amount || fc.calc.fxAmount,
          fxFrom: parsed.currency || fc.calc.fxFrom
        });
        fc.matchedCount = parsed.matchedCount;
        fc.sourcePostId = Number(p.id);
        this.renderFloatCalc();
        this.toast(parsed.matchedCount > 0 ? `已从当前帖读取 ${parsed.matchedCount} 项参数` : "未识别到续费或到期参数，可手动输入", parsed.matchedCount > 0 ? "success" : "info");
        return;
      }
      const c = fc.calc;
      const res = tt.calcRemainingValue({ renewalAmount: c.amount, renewalCycle: c.cycle, expiryDate: c.expiryDate, tradeDate: c.tradeDate });
      const code = tt.currencyCode(c.currency);
      const cny = res && fc.rates ? tt.convertCurrency(res.value, code, "CNY", fc.rates) : null;
      const summary = res
        ? `剩余价值计算：${code} ${tt.fmtMoney(c.amount)}/${c.cycle}，到期 ${c.expiryDate}，剩 ${res.daysLeft} 天（${res.cyclesLeft.toFixed(2)} 周期），剩余价值约 ${code} ${tt.fmtMoney(res.value)}${cny !== null && code !== "CNY" ? `（≈ ¥${tt.fmtMoney(cny)}）` : ""}`
        : "";
      if (!summary) { this.toast("请先填写续费金额和到期日期", "error"); return; }
      if (act === "copy") {
        navigator.clipboard.writeText(summary).then(() => this.toast("已复制计算结果", "success")).catch(() => {});
        return;
      }
      if (act === "insert") {
        const target = fc.targetId || "nsc-reply-input";
        const ta = this.modalHost.querySelector(`#${target}`) || this.shadow.getElementById(target);
        if (ta) {
          this.insertAtTextarea(ta, summary);
          this.toast("已插入计算结果", "success");
        } else if (this.state.rightMode === "post") {
          this.state.composerExpanded = true;
          this.renderComposerState();
          const fresh = this.shadow.getElementById("nsc-reply-input");
          if (fresh) { this.insertAtTextarea(fresh, summary); this.toast("已插入回复框", "success"); }
        } else {
          navigator.clipboard.writeText(summary).then(() => this.toast("无活动输入框，已复制到剪贴板", "info")).catch(() => {});
        }
      }
    }

    handleFloatCalcDragStart(e) {
      const head = e.target.closest("[data-fc-drag]");
      if (!head || e.target.closest("button")) return;
      const win = this.calcHost.querySelector(".nsc-float-calc");
      const fc = this.state.floatCalc;
      if (!win || !fc) return;
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = fc.x;
      const origY = fc.y;
      const onMove = (mv) => {
        const maxX = Math.max(8, (window.innerWidth || 1280) - win.offsetWidth - 8);
        const maxY = Math.max(8, (window.innerHeight || 800) - 48);
        fc.x = Math.min(maxX, Math.max(8, origX + (mv.clientX - startX)));
        fc.y = Math.min(maxY, Math.max(8, origY + (mv.clientY - startY)));
        win.style.left = `${Math.round(fc.x)}px`;
        win.style.top = `${Math.round(fc.y)}px`;
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    }

    openLuckyTrackerModal(tab = "host") {
      this.closePopover();
      this.state.modal = { type: "lucky-tracker", tab };
      this.renderModal();
    }

    openLuckyAnnounceModal() {
      const p = this.state.post;
      const tt = ns.tradeTools;
      if (!p || !tt) return;
      const draw = tt.parseLuckyLinkFromText(p.opMarkdown || p.contentHTML || "");
      if (!draw) {
        this.toast("未在主楼中找到官方抽奖链接", "error");
        return;
      }
      this.state.modal = {
        type: "lucky-announce",
        post: p,
        draw,
        luckyUrl: tt.buildLuckyLink(draw, p.id),
        winnersText: ""
      };
      this.renderModal();
    }

    handleTradeModalAction(act, btn) {
      const tt = ns.tradeTools;
      if (!tt) return false;
      const m = this.state.modal;

      if (act === "open-modal-admin-call") {
        this.openPopover({
          type: "admin-call",
          targetId: btn.dataset.target || "nsc-new-content",
          anchorRect: btn.getBoundingClientRect()
        });
        return true;
      }

      if (act === "open-modal-calc") {
        this.syncModalDraftFields();
        this.openCalculatorModal(btn.dataset.target || "nsc-new-content", m);
        return true;
      }

      if (act === "open-sell-tpl") {
        this.syncModalDraftFields();
        const savedDraft = tt.readLS(tt.STORAGE_KEYS.sellDraft, null);
        const savedTG = tt.readLS(tt.STORAGE_KEYS.tgContact, "");
        let machines = (savedDraft && Array.isArray(savedDraft.machines) && savedDraft.machines.length)
          ? savedDraft.machines
          : [tt.emptyMachine()];
        let tgContact = (savedDraft && savedDraft.tgContact) || savedTG || "";
        let postRemarks = (savedDraft && savedDraft.postRemarks) || "";
        // Auto-restore from existing markdown when editing an existing sell post
        if (m && m.type === "edit") {
          const parsed = tt.parseSellMarkdownToForm(m.editContent !== undefined ? m.editContent : (m.post && m.post.opMarkdown) || "");
          if (parsed) {
            machines = parsed.machines;
            if (parsed.tgContact) tgContact = parsed.tgContact;
            if (parsed.postRemarks) postRemarks = parsed.postRemarks;
          }
        }
        this.state.modal = {
          type: "sell-tpl",
          targetId: btn.dataset.target || "nsc-new-content",
          parentModal: m,
          machines,
          activeIdx: 0,
          format: (savedDraft && savedDraft.format) || "text",
          tgContact,
          postRemarks,
          titleFields: (savedDraft && savedDraft.titleFields) || tt.DEFAULT_SELL_TITLE_FIELDS.slice(),
          cardTheme: "emerald",
          cardDataUrl: "",
          rates: null
        };
        this.renderModal();
        tt.fetchExchangeRates("CNY").then((r) => {
          if (this.state.modal && this.state.modal.type === "sell-tpl") {
            this.state.modal.rates = r;
            this.renderModal();
          }
        }).catch(() => {});
        return true;
      }

      if (act === "open-buy-tpl") {
        this.syncModalDraftFields();
        const savedTG = tt.readLS(tt.STORAGE_KEYS.tgContact, "");
        const savedBuy = tt.readLS(tt.STORAGE_KEYS.buyDraft, null);
        this.state.modal = {
          type: "buy-tpl",
          targetId: btn.dataset.target || "nsc-new-content",
          parentModal: m,
          form: Object.assign({
            vendor: "", model: "", cpu: "", memory: "", disk: "", bandwidth: "", traffic: "",
            renewalAmount: "", renewalCycle: "年付", currency: "USD 美元",
            priceMode: "remainingValue", priceValue: "",
            tags: [], remarks: "", tgContact: savedTG || "",
            titleFields: tt.DEFAULT_BUY_TITLE_FIELDS.slice()
          }, savedBuy || {})
        };
        this.renderModal();
        return true;
      }

      if (act === "open-lucky-config") {
        this.syncModalDraftFields();
        this.state.modal = {
          type: "lucky-config",
          targetId: btn.dataset.target || "nsc-new-content",
          parentModal: m,
          cfg: {
            heading: tt.LUCKY_DEFAULT_HEADING,
            timeInput: tt.luckyDefaultTimeInput(),
            count: 1,
            start: 1,
            dedupe: true,
            reply: "any",
            replyText: "",
            requireLike: false,
            fallback: true,
            position: "end",
            show: { participation: true, time: true, count: true }
          }
        };
        this.renderModal();
        return true;
      }

      if (act === "tpl-back") {
        if (m && m.parentModal) {
          this.state.modal = m.parentModal;
          this.renderModal();
        } else {
          this.state.modal = null;
          this.renderModal();
        }
        return true;
      }

      // Sell template actions
      if (m && m.type === "sell-tpl") {
        if (act === "sell-sync") { this.syncSellTplFromDOM(); return true; }
        if (act === "sell-tab") { this.syncSellTplFromDOM(); m.activeIdx = Number(btn.dataset.idx || 0); m.cardDataUrl = ""; this.renderModal(); return true; }
        if (act === "sell-add-machine") { this.syncSellTplFromDOM(); m.machines.push(tt.emptyMachine()); m.activeIdx = m.machines.length - 1; m.cardDataUrl = ""; this.renderModal(); return true; }
        if (act === "sell-del-machine") {
          this.syncSellTplFromDOM();
          if (m.machines.length > 1) { m.machines.splice(m.activeIdx, 1); m.activeIdx = Math.max(0, m.activeIdx - 1); m.cardDataUrl = ""; this.renderModal(); }
          return true;
        }
        if (act === "sell-format") { this.syncSellTplFromDOM(); m.format = btn.dataset.fmt || "text"; this.renderModal(); return true; }
        if (act === "sell-toggle-tag") {
          this.syncSellTplFromDOM();
          const tag = btn.dataset.tag || "";
          const cur = m.machines[m.activeIdx];
          if (cur && tag) {
            cur.transferTags = Array.isArray(cur.transferTags) ? cur.transferTags.slice() : [];
            const idx = cur.transferTags.indexOf(tag);
            if (idx >= 0) cur.transferTags.splice(idx, 1);
            else {
              const grp = tt.SELL_TAG_GROUPS[tag];
              if (grp) cur.transferTags = cur.transferTags.filter((t) => tt.SELL_TAG_GROUPS[t] !== grp);
              cur.transferTags.push(tag);
            }
          }
          this.renderModal();
          return true;
        }
        if (act === "sell-gen-card") {
          this.syncSellTplFromDOM();
          const cur = m.machines[m.activeIdx];
          const calc = tt.calcRemainingValue(cur);
          if (!calc) { this.toast("请先填写续费金额、周期和到期日期", "error"); return true; }
          const cny = m.rates ? tt.convertCurrency(calc.value, tt.currencyCode(cur.currency), "CNY", m.rates) : null;
          tt.renderValueCardDataURL(cur, calc, m.cardTheme || "emerald", cny)
            .then((url) => { m.cardDataUrl = url; this.renderModal(); this.toast("已生成剩余价值卡片", "success"); })
            .catch(() => this.toast("生成卡片失败", "error"));
          return true;
        }
        if (act === "sell-theme") { this.syncSellTplFromDOM(); m.cardTheme = btn.dataset.theme || "emerald"; this.renderModal(); return true; }
        if (act === "sell-download-card" && m.cardDataUrl) {
          const a = document.createElement("a");
          a.href = m.cardDataUrl;
          a.download = `vps-value-${Date.now()}.png`;
          a.click();
          return true;
        }
        if (act === "sell-apply") {
          this.syncSellTplFromDOM();
          if (m.tgContact) tt.writeLS(tt.STORAGE_KEYS.tgContact, m.tgContact);
          tt.writeLS(tt.STORAGE_KEYS.sellDraft, {
            machines: m.machines, format: m.format, tgContact: m.tgContact, postRemarks: m.postRemarks, titleFields: m.titleFields
          });
          const title = tt.buildSellTitle(m.machines, { titleFields: m.titleFields });
          const applyWithCard = (cardMarkdown) => {
            const md = tt.buildSellMarkdown(m.machines, { format: m.format, tgContact: m.tgContact, postRemarks: m.postRemarks, cardMarkdown }, m.rates);
            const parent = m.parentModal;
            if (parent && parent.type === "new") {
              parent.title = title;
              parent.content = md;
              parent.category = "trade";
              this.state.modal = parent;
              this.renderModal();
              this.toast("已填入出🐔模板", "success");
            } else if (parent && parent.type === "edit") {
              parent.editTitle = title;
              parent.editContent = md;
              this.state.modal = parent;
              this.renderModal();
              this.toast("已回填出🐔模板", "success");
            } else {
              this.state.modal = null;
              this.renderModal();
            }
          };
          if (m.cardDataUrl && btn.dataset.uploadCard === "1") {
            fetch(m.cardDataUrl).then((r) => r.blob()).then((b) => this.uploadImageFile(new File([b], "value-card.png", { type: "image/png" })))
              .then((imgMd) => applyWithCard(imgMd || ""))
              .catch(() => { this.toast("卡片上传失败，已先填入文字内容", "error"); applyWithCard(""); });
          } else {
            applyWithCard("");
          }
          return true;
        }
      }

      // Buy template actions
      if (m && m.type === "buy-tpl") {
        if (act === "buy-toggle-tag") {
          this.syncBuyTplFromDOM();
          const tag = btn.dataset.tag || "";
          const f = m.form;
          f.tags = Array.isArray(f.tags) ? f.tags.slice() : [];
          const idx = f.tags.indexOf(tag);
          if (idx >= 0) f.tags.splice(idx, 1);
          else {
            const grp = tt.BUY_TAG_GROUPS[tag];
            if (grp) f.tags = f.tags.filter((t) => tt.BUY_TAG_GROUPS[t] !== grp);
            f.tags.push(tag);
          }
          this.renderModal();
          return true;
        }
        if (act === "buy-toggle-tfield") {
          this.syncBuyTplFromDOM();
          const key = btn.dataset.field || "";
          const f = m.form;
          f.titleFields = Array.isArray(f.titleFields) ? f.titleFields.slice() : tt.DEFAULT_BUY_TITLE_FIELDS.slice();
          const idx = f.titleFields.indexOf(key);
          if (idx >= 0) f.titleFields.splice(idx, 1);
          else f.titleFields.push(key);
          this.renderModal();
          return true;
        }
        if (act === "buy-apply") {
          this.syncBuyTplFromDOM();
          if (m.form.tgContact) tt.writeLS(tt.STORAGE_KEYS.tgContact, m.form.tgContact);
          tt.writeLS(tt.STORAGE_KEYS.buyDraft, m.form);
          const title = tt.buildBuyTitle(m.form);
          const md = tt.buildBuyMarkdown(m.form);
          const parent = m.parentModal;
          if (parent && parent.type === "new") {
            parent.title = title; parent.content = md; parent.category = "trade";
            this.state.modal = parent; this.renderModal(); this.toast("已填入收🐔模板", "success");
          } else if (parent && parent.type === "edit") {
            parent.editTitle = title; parent.editContent = md;
            this.state.modal = parent; this.renderModal(); this.toast("已回填收🐔模板", "success");
          } else {
            this.state.modal = null; this.renderModal();
          }
          return true;
        }
      }

      // Calculator actions
      if (m && m.type === "calculator") {
        if (act === "calc-refresh") {
          this.syncCalcFromDOM();
          const res = tt.calcRemainingValue({
            renewalAmount: m.calc.amount, renewalCycle: m.calc.cycle, expiryDate: m.calc.expiryDate, tradeDate: m.calc.tradeDate
          });
          m.lastResult = res;
          this.renderModal();
          return true;
        }
        if (act === "calc-copy" || act === "calc-insert") {
          this.syncCalcFromDOM();
          const res = tt.calcRemainingValue({
            renewalAmount: m.calc.amount, renewalCycle: m.calc.cycle, expiryDate: m.calc.expiryDate, tradeDate: m.calc.tradeDate
          });
          const code = tt.currencyCode(m.calc.currency);
          const cny = res && m.rates ? tt.convertCurrency(res.value, code, "CNY", m.rates) : null;
          const summary = res
            ? `剩余价值计算：${code} ${tt.fmtMoney(m.calc.amount)}/${m.calc.cycle}，到期 ${m.calc.expiryDate}，剩 ${res.daysLeft} 天（${res.cyclesLeft.toFixed(2)} 周期），剩余价值约 ${code} ${tt.fmtMoney(res.value)}${cny !== null && code !== "CNY" ? `（≈ ¥${tt.fmtMoney(cny)}）` : ""}`
            : "";
          if (!summary) { this.toast("请先填写续费金额和到期日期", "error"); return true; }
          if (act === "calc-copy") {
            navigator.clipboard.writeText(summary).then(() => this.toast("已复制计算结果", "success")).catch(() => {});
          } else if (m.parentModal && (m.parentModal.type === "new" || m.parentModal.type === "edit")) {
            if (m.parentModal.type === "new") m.parentModal.content = `${m.parentModal.content || ""}\n\n${summary}`.trim();
            else m.parentModal.editContent = `${m.parentModal.editContent || ""}\n\n${summary}`.trim();
            this.state.modal = m.parentModal; this.renderModal(); this.toast("已插入计算结果", "success");
          } else {
            this.state.modal = null; this.renderModal();
            const ta = this.shadow.getElementById(m.targetId || "nsc-reply-input");
            if (ta) { this.state.composerExpanded = true; this.renderComposerState(); const fresh = this.shadow.getElementById("nsc-reply-input"); if (fresh) this.insertAtTextarea(fresh, summary); }
            else navigator.clipboard.writeText(summary).catch(() => {});
            this.toast("已插入计算结果", "success");
          }
          return true;
        }
      }

      // Lucky config actions
      if (m && m.type === "lucky-config") {
        if (act === "lucky-refresh") { this.syncLuckyFromDOM(); this.renderModal(); return true; }
        if (act === "lucky-apply") {
          this.syncLuckyFromDOM();
          const ts = tt.luckyTimestampFromInput(m.cfg.timeInput);
          if (!ts || ts <= Date.now()) {
            this.toast("请选择一个晚于当前时间的开奖时间", "error");
            return true;
          }
          const cfgNorm = Object.assign({}, m.cfg, { time: ts });
          const pid = m.parentModal && m.parentModal.type === "edit" && m.parentModal.post ? m.parentModal.post.id : tt.LUCKY_PLACEHOLDER;
          const block = tt.buildLuckyMarkdown(cfgNorm, pid);
          const parent = m.parentModal;
          if (parent && (parent.type === "new" || parent.type === "edit")) {
            const key = parent.type === "new" ? "content" : "editContent";
            const old = String(parent[key] || "").trim();
            parent[key] = cfgNorm.position === "start" ? `${block}\n\n${old}`.trim() : `${old}\n\n${block}`.trim();
            if (parent.type === "edit" && parent.post && parent.post.id) {
              tt.upsertLuckyRecord({ postId: parent.post.id, title: parent.editTitle || parent.post.title, role: "host", time: ts, count: cfgNorm.count, start: cfgNorm.start, dedupe: cfgNorm.dedupe });
            }
            this.state.modal = parent;
            this.renderModal();
            this.toast(pid === tt.LUCKY_PLACEHOLDER ? "已插入抽奖模板（发帖后自动补全链接）" : "已插入抽奖模板", "success");
          }
          return true;
        }
      }

      // Lucky tracker actions
      if (m && m.type === "lucky-tracker") {
        if (act === "lucky-tab") { m.tab = btn.dataset.tab || "host"; m.filter = "all"; m.editingNoteKey = ""; m.confirmDelKey = ""; this.renderModal(); return true; }
        if (act === "lucky-filter") { m.filter = btn.dataset.filter || "all"; m.editingNoteKey = ""; m.confirmDelKey = ""; this.renderModal(); return true; }
        if (act === "lucky-open-hub") { this.openDiscoverHub("lucky"); return true; }
        if (act === "lucky-set-result") {
          const pid = Number(btn.dataset.postId || 0);
          const role = btn.dataset.role === "host" ? "host" : "participant";
          const resVal = btn.dataset.result || "";
          if (pid) {
            if (role === "host") {
              tt.setLuckyResult(pid, role, { announced: resVal === "announced", viewed: true });
              this.toast(resVal === "announced" ? "已标记为已公布" : "已恢复为待公布", "success");
            } else {
              tt.setLuckyResult(pid, role, { result: resVal, viewed: true });
              this.toast(resVal === "won" ? "恭喜！已记录中奖 🎉" : resVal === "lost" ? "已标记未中奖，下次好运" : "已清除结果标记", "success");
            }
            this.renderModal();
            this.renderSidebar();
          }
          return true;
        }
        if (act === "lucky-edit-note") {
          const pid = Number(btn.dataset.postId || 0);
          const role = btn.dataset.role === "host" ? "host" : "participant";
          const key = `${pid}:${role}`;
          m.editingNoteKey = m.editingNoteKey === key ? "" : key;
          m.confirmDelKey = "";
          this.renderModal();
          setTimeout(() => {
            const inp = this.modalHost.querySelector("#nsc-lk-note-inp");
            if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
          }, 0);
          return true;
        }
        if (act === "lucky-save-note") {
          const pid = Number(btn.dataset.postId || 0);
          const role = btn.dataset.role === "host" ? "host" : "participant";
          const inp = this.modalHost.querySelector("#nsc-lk-note-inp");
          const val = inp ? String(inp.value || "").trim().slice(0, 60) : "";
          tt.setLuckyResult(pid, role, { note: val });
          m.editingNoteKey = "";
          this.toast(val ? "已保存备注" : "已清除备注", "success");
          this.renderModal();
          return true;
        }
        if (act === "lucky-cancel-note") {
          m.editingNoteKey = "";
          this.renderModal();
          return true;
        }
        if (act === "lucky-sync-post") {
          const pid = Number(btn.dataset.postId || 0);
          const role = btn.dataset.role === "host" ? "host" : "participant";
          if (pid) {
            btn.disabled = true;
            btn.textContent = "同步中…";
            ns.api.fetchPost(pid, 1, true).then((post) => {
              const draw = tt.parseLuckyLinkFromText(post.opMarkdown || post.contentHTML || "");
              const patch = { title: post.title || `抽奖帖 #${pid}` };
              if (draw) {
                Object.assign(patch, {
                  rawUrl: draw.rawUrl || "",
                  time: draw.time || 0,
                  count: draw.count || 1,
                  start: draw.start || 1,
                  dedupe: draw.dedupe !== false
                });
              }
              tt.upsertLuckyRecord(Object.assign({ postId: pid, role }, patch), { manual: true });
              this.toast(draw ? "已同步帖子标题与开奖信息" : "已更新标题（未在主楼检测到 /lucky 链接）", draw ? "success" : "info");
              if (this.state.modal && this.state.modal.type === "lucky-tracker") this.renderModal();
              this.renderSidebar();
            }).catch((err) => {
              this.toast(`同步失败：${(err && err.message) || err}`, "error");
              if (this.state.modal && this.state.modal.type === "lucky-tracker") this.renderModal();
            });
          }
          return true;
        }
        if (act === "lucky-clear-finished") {
          const role = m.tab === "host" ? "host" : "participant";
          const removed = tt.clearFinishedLucky(role);
          this.toast(removed > 0 ? `已清理 ${removed} 条已结束记录` : "当前没有可清理的已结束记录", "info");
          this.renderModal();
          this.renderSidebar();
          return true;
        }
        if (act === "lucky-import-current") {
          const p = this.state.rightMode === "post" ? this.state.post : null;
          const draw = p ? tt.parseLuckyLinkFromText(p.opMarkdown || p.contentHTML || "") : null;
          if (!p || !draw) { this.toast("当前帖未检测到 /lucky 开奖链接", "error"); return true; }
          const isAuthor = this.state.user.signedIn && ((this.state.user.uid > 0 && this.state.user.uid === p.authorUID) || (this.state.user.username && this.state.user.username === p.author));
          tt.upsertLuckyRecord({
            postId: p.id, title: p.title, role: isAuthor ? "host" : (m.tab || "participant"),
            rawUrl: draw.rawUrl || "",
            time: draw.time, count: draw.count, start: draw.start, dedupe: draw.dedupe
          }, { manual: true });
          this.toast("已导入当前抽奖帖", "success");
          this.renderModal();
          this.renderSidebar();
          return true;
        }
        if (act === "lucky-import-manual") {
          const inp = this.modalHost.querySelector("#nsc-lk-import-inp");
          const parsed = tt.parseLuckyImportInput((inp && inp.value) || "");
          if (!parsed || !parsed.postId) { this.toast("请粘贴有效的 /lucky?... 链接或帖子 ID", "error"); return true; }
          const role = m.tab === "host" ? "host" : "participant";
          tt.upsertLuckyRecord({
            postId: parsed.postId,
            title: `抽奖帖 #${parsed.postId}`,
            role,
            rawUrl: parsed.rawUrl || "",
            time: parsed.time,
            count: parsed.count,
            start: parsed.start,
            dedupe: parsed.dedupe
          }, { manual: true });
          this.toast(`已加入跟踪：#${parsed.postId}，正在同步标题与开奖时间…`, "success");
          this.renderModal();
          this.renderSidebar();
          // Hydrate real title & /lucky params asynchronously
          ns.api.fetchPost(parsed.postId, 1).then((post) => {
            if (!post) return;
            const draw = tt.parseLuckyLinkFromText(post.opMarkdown || post.contentHTML || "");
            const isAuthor = this.state.user.signedIn && ((this.state.user.uid > 0 && this.state.user.uid === post.authorUID) || (this.state.user.username && this.state.user.username === post.author));
            const nextRole = isAuthor ? "host" : role;
            if (nextRole !== role) tt.removeLuckyRecord(parsed.postId, role);
            tt.upsertLuckyRecord({
              postId: parsed.postId,
              title: post.title || `抽奖帖 #${parsed.postId}`,
              role: nextRole,
              rawUrl: (draw && draw.rawUrl) || parsed.rawUrl || "",
              time: (draw && draw.time) || parsed.time || 0,
              count: (draw && draw.count) || parsed.count || 1,
              start: (draw && draw.start) || parsed.start || 1,
              dedupe: draw ? draw.dedupe : parsed.dedupe
            }, { manual: true });
            if (this.state.modal && this.state.modal.type === "lucky-tracker") this.renderModal();
            this.renderSidebar();
          }).catch(() => {});
          return true;
        }
        if (act === "lucky-open-post") {
          const pid = Number(btn.dataset.postId || 0);
          if (pid) { tt.markLuckyViewed(pid); this.state.modal = null; this.renderModal(); this.renderSidebar(); this.openPost(pid, 1); }
          return true;
        }
        if (act === "lucky-del") {
          const pid = Number(btn.dataset.postId || 0);
          const role = btn.dataset.role === "host" ? "host" : "participant";
          const key = `${pid}:${role}`;
          const rec = tt.getLuckyRecords().find((r) => Number(r.postId) === pid && (r.role === "host" ? "host" : "participant") === role);
          const isDueUnannounced = rec && rec.role === "host" && rec.time > 0 && Date.now() >= rec.time && !rec.announced;
          if (isDueUnannounced && m.confirmDelKey !== key) {
            m.confirmDelKey = key;
            this.toast("再次点击「确认删除」将从列表移除（不删原帖）", "info");
            this.renderModal();
            clearTimeout(this._luckyDelTimer);
            this._luckyDelTimer = setTimeout(() => {
              if (this.state.modal && this.state.modal.type === "lucky-tracker" && this.state.modal.confirmDelKey === key) {
                this.state.modal.confirmDelKey = "";
                this.renderModal();
              }
            }, 4000);
            return true;
          }
          m.confirmDelKey = "";
          tt.removeLuckyRecord(pid, role);
          this.toast("已从抽奖跟踪列表移除（不再自动加回）", "info");
          this.renderModal();
          this.renderSidebar();
          return true;
        }
      }

      // Lucky announce action
      if (m && m.type === "lucky-announce") {
        if (act === "lucky-submit-announce") {
          const ta = this.modalHost.querySelector("#nsc-lucky-winners");
          const rawLines = ((ta && ta.value) || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
          if (!rawLines.length) { this.toast("请至少填写一位中奖者", "error"); return true; }
          const winners = rawLines.map((line) => {
            const fm = line.match(/#?(\d+)/);
            const nm = line.replace(/^@/, "").replace(/\s*#?\d+.*$/, "").trim();
            return { name: nm || line.replace(/^@/, ""), floor: fm ? Number(fm[1]) : 0 };
          });
          if (!String(m.post.opMarkdown || "").trim()) {
            this.toast("未能读取原帖 Markdown 正文，为避免清空内容已取消修改，请刷新帖子或去原站公布", "error");
            return true;
          }
          const ann = tt.buildLuckyAnnounce(m.post.title, m.post.opMarkdown, winners, m.post.id);
          btn.disabled = true;
          ns.api.editDiscussion({ postId: m.post.id, title: ann.title, content: ann.content, rank: Number(m.post.rank || 0) })
            .then(() => {
              tt.upsertLuckyRecord({ postId: m.post.id, role: "host", announced: true, viewed: true });
              this.toast("已公布中奖名单并更新标题【已开奖】", "success");
              this.state.modal = null;
              this.renderModal();
              this.renderSidebar();
              this.loadPost(m.post.id, 1, false);
            })
            .catch((err) => { btn.disabled = false; this.toast(err.message || "公布失败", "error"); });
          return true;
        }
      }

      return false;
    }

    syncSellTplFromDOM() {
      const m = this.state.modal;
      if (!m || m.type !== "sell-tpl") return;
      const cur = m.machines[m.activeIdx];
      if (!cur) return;
      const q = (id) => { const el = this.modalHost.querySelector(`#${id}`); return el ? el.value.trim() : undefined; };
      ["vendor", "model", "cpu", "memory", "disk", "bandwidth", "traffic", "remainingTraffic", "renewalCycle", "renewalAmount", "currency", "expiryDate", "tradeDate", "nqUrl", "tqUrl", "askingPrice", "askingPremium", "remarks"].forEach((k) => {
        const v = q(`nsc-st-${k}`);
        if (v !== undefined) cur[k] = v;
      });
      const tg = q("nsc-st-tgContact"); if (tg !== undefined) m.tgContact = tg;
      const pr = q("nsc-st-postRemarks"); if (pr !== undefined) m.postRemarks = pr;
    }

    syncBuyTplFromDOM() {
      const m = this.state.modal;
      if (!m || m.type !== "buy-tpl") return;
      const q = (id) => { const el = this.modalHost.querySelector(`#${id}`); return el ? el.value.trim() : undefined; };
      ["vendor", "model", "cpu", "memory", "disk", "bandwidth", "traffic", "renewalAmount", "renewalCycle", "currency", "priceMode", "priceValue", "remarks", "tgContact"].forEach((k) => {
        const v = q(`nsc-bt-${k}`);
        if (v !== undefined) m.form[k] = v;
      });
    }

    syncCalcFromDOM() {
      const m = this.state.modal;
      if (!m || m.type !== "calculator") return;
      const q = (id) => { const el = this.modalHost.querySelector(`#${id}`); return el ? el.value.trim() : undefined; };
      ["amount", "currency", "cycle", "expiryDate", "tradeDate", "fxAmount", "fxFrom"].forEach((k) => {
        const v = q(`nsc-calc-${k}`);
        if (v !== undefined) m.calc[k] = v;
      });
    }

    syncLuckyFromDOM() {
      const m = this.state.modal;
      if (!m || m.type !== "lucky-config") return;
      const q = (id) => this.modalHost.querySelector(`#${id}`);
      const c = m.cfg;
      if (q("nsc-lk-heading")) c.heading = q("nsc-lk-heading").value;
      if (q("nsc-lk-time")) c.timeInput = q("nsc-lk-time").value;
      if (q("nsc-lk-count")) c.count = Math.max(1, Number(q("nsc-lk-count").value) || 1);
      if (q("nsc-lk-start")) c.start = Math.max(0, Number(q("nsc-lk-start").value) || 0);
      if (q("nsc-lk-dedupe")) c.dedupe = q("nsc-lk-dedupe").checked;
      if (q("nsc-lk-reply")) c.reply = q("nsc-lk-reply").value;
      if (q("nsc-lk-replyText")) c.replyText = q("nsc-lk-replyText").value.trim();
      if (q("nsc-lk-like")) c.requireLike = q("nsc-lk-like").checked;
      if (q("nsc-lk-fallback")) c.fallback = q("nsc-lk-fallback").checked;
      if (q("nsc-lk-position")) c.position = q("nsc-lk-position").value;
      c.show = c.show || {};
      if (q("nsc-lk-sp")) c.show.participation = q("nsc-lk-sp").checked;
      if (q("nsc-lk-st")) c.show.time = q("nsc-lk-st").checked;
      if (q("nsc-lk-sc")) c.show.count = q("nsc-lk-sc").checked;
    }

    renderTradeToolModal(m) {
      const tt = ns.tradeTools;
      if (!tt) return false;
      const dl = (id, arr) => `<datalist id="${id}">${arr.map((v) => `<option value="${esc(v)}">`).join("")}</datalist>`;

      if (m.type === "sell-tpl") {
        const cur = m.machines[m.activeIdx] || tt.emptyMachine();
        const calc = tt.calcRemainingValue(cur);
        const code = tt.currencyCode(cur.currency);
        const cnyVal = calc && m.rates ? tt.convertCurrency(calc.value, code, "CNY", m.rates) : null;
        const tabs = m.machines.map((mc, i) => `<button type="button" class="nsc-tpl-tab ${i === m.activeIdx ? "active" : ""}" data-modal-action="sell-tab" data-idx="${i}">#${i + 1} ${esc(mc.model || mc.vendor || "未命名")}</button>`).join("");
        const tagChips = tt.SELL_PRESET_TAGS.map((tg) => `<button type="button" class="nsc-tag-chip ${(cur.transferTags || []).includes(tg) ? "active" : ""}" data-modal-action="sell-toggle-tag" data-tag="${esc(tg)}">${esc(tg)}</button>`).join("");
        const themeBtns = Object.entries(tt.VALUE_CARD_THEMES).map(([k, v]) => `<button type="button" class="nsc-tag-chip ${(m.cardTheme || "emerald") === k ? "active" : ""}" data-modal-action="sell-theme" data-theme="${k}">${v.label}</button>`).join("");
        const previewTitle = tt.buildSellTitle(m.machines, { titleFields: m.titleFields });
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal wide" style="max-width:780px">
              <div class="nsc-modal-head">
                <span>出🐔模板（参考 NodeSeek Issue Templates）</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="tpl-back">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body nsc-scroll" style="max-height:72vh">
                <div class="nsc-tpl-tabs">
                  ${tabs}
                  <button type="button" class="nsc-btn sm" data-modal-action="sell-add-machine">+ 添加机器</button>
                  ${m.machines.length > 1 ? `<button type="button" class="nsc-btn ghost sm" data-modal-action="sell-del-machine">删除当前</button>` : ""}
                  <div style="margin-left:auto;display:flex;gap:4px">
                    <button type="button" class="nsc-btn sm ${m.format === "text" ? "active" : ""}" data-modal-action="sell-format" data-fmt="text">文本</button>
                    <button type="button" class="nsc-btn sm ${m.format === "table" ? "active" : ""}" data-modal-action="sell-format" data-fmt="table">表格</button>
                  </div>
                </div>
                ${dl("dl-vendors", tt.OPTIONS.vendors)}${dl("dl-cpu", tt.OPTIONS.cpu)}${dl("dl-mem", tt.OPTIONS.memory)}${dl("dl-disk", tt.OPTIONS.disk)}${dl("dl-bw", tt.OPTIONS.bandwidth)}${dl("dl-tr", tt.OPTIONS.traffic)}
                <div class="nsc-tpl-grid">
                  <div class="nsc-field"><label>厂商</label><input id="nsc-st-vendor" list="dl-vendors" class="nsc-input" value="${esc(cur.vendor)}" placeholder="DMIT / 搬瓦工..."></div>
                  <div class="nsc-field"><label>型号</label><input id="nsc-st-model" class="nsc-input" value="${esc(cur.model)}" placeholder="如 LAX.Pro"></div>
                  <div class="nsc-field"><label>CPU</label><input id="nsc-st-cpu" list="dl-cpu" class="nsc-input" value="${esc(cur.cpu)}" placeholder="1C"></div>
                  <div class="nsc-field"><label>内存</label><input id="nsc-st-memory" list="dl-mem" class="nsc-input" value="${esc(cur.memory)}" placeholder="1G"></div>
                  <div class="nsc-field"><label>硬盘</label><input id="nsc-st-disk" list="dl-disk" class="nsc-input" value="${esc(cur.disk)}" placeholder="20G"></div>
                  <div class="nsc-field"><label>带宽</label><input id="nsc-st-bandwidth" list="dl-bw" class="nsc-input" value="${esc(cur.bandwidth)}" placeholder="1G"></div>
                  <div class="nsc-field"><label>总流量</label><input id="nsc-st-traffic" list="dl-tr" class="nsc-input" value="${esc(cur.traffic)}" placeholder="1T"></div>
                  <div class="nsc-field"><label>剩余流量（可选）</label><input id="nsc-st-remainingTraffic" class="nsc-input" value="${esc(cur.remainingTraffic)}" placeholder="800G"></div>
                </div>
                <div class="nsc-tpl-grid">
                  <div class="nsc-field"><label>续费周期</label><select id="nsc-st-renewalCycle" class="nsc-select">${tt.OPTIONS.renewalCycle.map((c) => `<option ${cur.renewalCycle === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>续费金额</label><input id="nsc-st-renewalAmount" type="number" step="0.01" class="nsc-input" value="${esc(cur.renewalAmount)}" placeholder="0.00"></div>
                  <div class="nsc-field"><label>币种</label><select id="nsc-st-currency" class="nsc-select">${Object.keys(tt.SELL_CURRENCIES).map((c) => `<option ${cur.currency === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>到期日期</label><input id="nsc-st-expiryDate" type="date" class="nsc-input" value="${esc(cur.expiryDate)}"></div>
                  <div class="nsc-field"><label>交易日</label><input id="nsc-st-tradeDate" type="date" class="nsc-input" value="${esc(cur.tradeDate || tt.todayISO())}"></div>
                  <div class="nsc-field"><label>预出总价（¥）</label><input id="nsc-st-askingPrice" type="number" step="0.01" class="nsc-input" value="${esc(cur.askingPrice)}" placeholder="一口价"></div>
                  <div class="nsc-field"><label>或溢价（¥）</label><input id="nsc-st-askingPremium" type="number" step="0.01" class="nsc-input" value="${esc(cur.askingPremium)}" placeholder="溢价"></div>
                  <div class="nsc-field"><label>TG 联系（自动记忆）</label><input id="nsc-st-tgContact" class="nsc-input" value="${esc(m.tgContact)}" placeholder="@username"></div>
                </div>
                <div class="nsc-rv-banner">
                  <div>
                    <div style="font-size:11px;color:var(--fg-muted)">剩余价值预览（点击「生成卡片」可刷新计算）</div>
                    <div class="nsc-rv-val">${calc ? `${code} ${tt.fmtMoney(calc.value)}${cnyVal !== null && code !== "CNY" ? ` ≈ ¥${tt.fmtMoney(cnyVal)}` : ""}` : "填写续费与到期日自动计算"}</div>
                    ${calc ? `<div style="font-size:11px;color:var(--fg-muted)">剩 ${calc.daysLeft} 天 / ${calc.cyclesLeft.toFixed(2)} 周期</div>` : ""}
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    ${themeBtns}
                    <button type="button" class="nsc-btn sm" data-modal-action="sell-gen-card">生成价值卡片</button>
                    ${m.cardDataUrl ? `<button type="button" class="nsc-btn sm" data-modal-action="sell-download-card">下载 PNG</button>` : ""}
                  </div>
                </div>
                ${m.cardDataUrl ? `<img class="nsc-card-preview-img" src="${m.cardDataUrl}" alt="剩余价值卡片预览">` : ""}
                <div class="nsc-tpl-grid cols-2">
                  <div class="nsc-field"><label>NQ 地址（可选）</label><input id="nsc-st-nqUrl" type="url" class="nsc-input" value="${esc(cur.nqUrl)}" placeholder="https://..."></div>
                  <div class="nsc-field"><label>TQ 地址（可选）</label><input id="nsc-st-tqUrl" type="url" class="nsc-input" value="${esc(cur.tqUrl)}" placeholder="https://..."></div>
                </div>
                <div class="nsc-field"><label>交易标签</label><div class="nsc-tag-chips">${tagChips}</div></div>
                <div class="nsc-tpl-grid cols-2" style="margin-top:8px">
                  <div class="nsc-field"><label>单机备注</label><input id="nsc-st-remarks" class="nsc-input" value="${esc(cur.remarks)}" placeholder="如：IP 纯净"></div>
                  <div class="nsc-field"><label>整贴备注</label><input id="nsc-st-postRemarks" class="nsc-input" value="${esc(m.postRemarks)}" placeholder="适用于整帖说明"></div>
                </div>
                <div class="nsc-field-hint">标题预览：${esc(previewTitle)}</div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="tpl-back">返回编辑</button>
                ${m.cardDataUrl ? `<button type="button" class="nsc-btn" data-modal-action="sell-apply" data-upload-card="1">上传卡片并填入</button>` : ""}
                <button type="button" class="nsc-btn primary" data-modal-action="sell-apply">填入编辑器</button>
              </div>
            </div>
          </div>`;
        return true;
      }

      if (m.type === "buy-tpl") {
        const f = m.form;
        const tagChips = tt.BUY_PRESET_TAGS.map((tg) => `<button type="button" class="nsc-tag-chip ${(f.tags || []).includes(tg) ? "active" : ""}" data-modal-action="buy-toggle-tag" data-tag="${esc(tg)}">${esc(tg)}</button>`).join("");
        const tfieldChips = tt.BUY_TITLE_FIELD_OPTIONS.map(([k, lbl]) => `<button type="button" class="nsc-title-field-chip ${(f.titleFields || []).includes(k) ? "active" : ""}" data-modal-action="buy-toggle-tfield" data-field="${k}">${lbl}</button>`).join("");
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal wide" style="max-width:680px">
              <div class="nsc-modal-head">
                <span>收🐔模板</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="tpl-back">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body nsc-scroll" style="max-height:72vh">
                <div class="nsc-tpl-grid">
                  <div class="nsc-field"><label>厂商</label><input id="nsc-bt-vendor" class="nsc-input" value="${esc(f.vendor)}" placeholder="搬瓦工 / DMIT..."></div>
                  <div class="nsc-field"><label>型号</label><input id="nsc-bt-model" class="nsc-input" value="${esc(f.model)}" placeholder="如 Megabox"></div>
                  <div class="nsc-field"><label>CPU</label><input id="nsc-bt-cpu" class="nsc-input" value="${esc(f.cpu)}" placeholder="1C"></div>
                  <div class="nsc-field"><label>内存</label><input id="nsc-bt-memory" class="nsc-input" value="${esc(f.memory)}" placeholder="1G"></div>
                  <div class="nsc-field"><label>硬盘</label><input id="nsc-bt-disk" class="nsc-input" value="${esc(f.disk)}" placeholder="20G"></div>
                  <div class="nsc-field"><label>带宽</label><input id="nsc-bt-bandwidth" class="nsc-input" value="${esc(f.bandwidth)}" placeholder="1G"></div>
                  <div class="nsc-field"><label>流量</label><input id="nsc-bt-traffic" class="nsc-input" value="${esc(f.traffic)}" placeholder="1T"></div>
                  <div class="nsc-field"><label>TG 联系</label><input id="nsc-bt-tgContact" class="nsc-input" value="${esc(f.tgContact)}" placeholder="@username"></div>
                </div>
                <div class="nsc-tpl-grid">
                  <div class="nsc-field"><label>参考续费</label><input id="nsc-bt-renewalAmount" type="number" step="0.01" class="nsc-input" value="${esc(f.renewalAmount)}" placeholder="可选"></div>
                  <div class="nsc-field"><label>周期</label><select id="nsc-bt-renewalCycle" class="nsc-select">${tt.OPTIONS.renewalCycle.map((c) => `<option ${f.renewalCycle === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>币种</label><select id="nsc-bt-currency" class="nsc-select">${Object.keys(tt.SELL_CURRENCIES).map((c) => `<option ${f.currency === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>收购方式</label><select id="nsc-bt-priceMode" class="nsc-select">${tt.BUY_PRICE_MODES.map(([v, l]) => `<option value="${v}" ${f.priceMode === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
                </div>
                <div class="nsc-tpl-grid cols-2">
                  <div class="nsc-field"><label>金额 / 折数（按方式选填）</label><input id="nsc-bt-priceValue" type="number" step="0.1" class="nsc-input" value="${esc(f.priceValue)}" placeholder="如 8.5 折或 50 元"></div>
                  <div class="nsc-field"><label>备注</label><input id="nsc-bt-remarks" class="nsc-input" value="${esc(f.remarks)}" placeholder="其他说明"></div>
                </div>
                <div class="nsc-field"><label>交易要求</label><div class="nsc-tag-chips">${tagChips}</div></div>
                <div class="nsc-field" style="margin-top:8px"><label>标题包含字段</label><div class="nsc-title-field-chips">${tfieldChips}</div></div>
                <div class="nsc-field-hint">标题预览：${esc(tt.buildBuyTitle(f))}</div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="tpl-back">返回编辑</button>
                <button type="button" class="nsc-btn primary" data-modal-action="buy-apply">填入编辑器</button>
              </div>
            </div>
          </div>`;
        return true;
      }

      if (m.type === "calculator") {
        const c = m.calc;
        const res = tt.calcRemainingValue({ renewalAmount: c.amount, renewalCycle: c.cycle, expiryDate: c.expiryDate, tradeDate: c.tradeDate });
        const code = tt.currencyCode(c.currency);
        const cny = res && m.rates ? tt.convertCurrency(res.value, code, "CNY", m.rates) : null;
        const fxAmt = Number(c.fxAmount || 0);
        const fxTargets = ["CNY 人民币", "USD 美元", "EUR 欧元", "HKD 港元", "JPY 日元", "GBP 英镑", "SGD 新加坡元", "TWD 新台币", "CAD 加拿大元", "AUD 澳元", "KRW 韩元", "MYR 马来西亚林吉特"];
        const fxCards = fxTargets.map((lbl) => {
          const tc = tt.currencyCode(lbl);
          const v = m.rates ? tt.convertCurrency(fxAmt, c.fxFrom, tc, m.rates) : null;
          return `<div class="nsc-calc-rate-card"><small>${esc(lbl)}</small>${v !== null ? tt.fmtMoney(v) : "--"}</div>`;
        }).join("");
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal wide" style="max-width:640px">
              <div class="nsc-modal-head">
                <span>剩余价值 & 32 币种实时汇率计算器</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="tpl-back">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body nsc-scroll" style="max-height:74vh">
                <div class="nsc-tpl-grid">
                  <div class="nsc-field"><label>续费金额</label><input id="nsc-calc-amount" type="number" step="0.01" class="nsc-input" value="${esc(c.amount)}"></div>
                  <div class="nsc-field"><label>币种（32 种）</label><select id="nsc-calc-currency" class="nsc-select">${Object.keys(tt.CALC_CURRENCIES).map((k) => `<option ${c.currency === k ? "selected" : ""}>${k}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>续费周期</label><select id="nsc-calc-cycle" class="nsc-select">${tt.OPTIONS.renewalCycle.map((k) => `<option ${c.cycle === k ? "selected" : ""}>${k}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>到期日期</label><input id="nsc-calc-expiryDate" type="date" class="nsc-input" value="${esc(c.expiryDate)}"></div>
                  <div class="nsc-field"><label>交易日期</label><input id="nsc-calc-tradeDate" type="date" class="nsc-input" value="${esc(c.tradeDate)}"></div>
                  <div class="nsc-field" style="display:flex;align-items:flex-end"><button type="button" class="nsc-btn primary" style="width:100%" data-modal-action="calc-refresh">立即计算</button></div>
                </div>
                <div class="nsc-rv-banner">
                  <div>
                    <div class="nsc-rv-val">${res ? `${code} ${tt.fmtMoney(res.value)}${cny !== null && code !== "CNY" ? ` ≈ ¥${tt.fmtMoney(cny)}` : ""}` : "请输入到期日期后点击计算"}</div>
                    <div style="font-size:11px;color:var(--fg-muted)">${res ? `剩余 ${res.daysLeft} 天 · ${res.cyclesLeft.toFixed(2)} 个周期` : esc(m.rateStatus || "")}</div>
                  </div>
                  <div style="display:flex;gap:6px">
                    <button type="button" class="nsc-btn sm" data-modal-action="calc-copy">复制结果</button>
                    <button type="button" class="nsc-btn primary sm" data-modal-action="calc-insert">插入正文</button>
                  </div>
                </div>
                <div style="border-top:1px solid var(--border);padding-top:10px;margin-top:6px">
                  <div style="font-size:12px;font-weight:600;margin-bottom:6px">快捷汇率换算（${esc(m.rateStatus || "")}）</div>
                  <div class="nsc-tpl-grid cols-2">
                    <input id="nsc-calc-fxAmount" type="number" step="0.01" class="nsc-input" value="${esc(c.fxAmount)}" placeholder="输入金额">
                    <select id="nsc-calc-fxFrom" class="nsc-select">${Object.keys(tt.CALC_CURRENCIES).map((k) => `<option ${c.fxFrom === k ? "selected" : ""}>${k}</option>`).join("")}</select>
                  </div>
                  <div class="nsc-calc-rate-grid">${fxCards}</div>
                </div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="tpl-back">关闭</button>
              </div>
            </div>
          </div>`;
        return true;
      }

      if (m.type === "lucky-config") {
        const c = m.cfg;
        const ts = tt.luckyTimestampFromInput(c.timeInput);
        const remainMs = ts - Date.now();
        const remainText = remainMs > 0 ? `约 ${Math.floor(remainMs / 3600000)} 小时 ${Math.floor((remainMs % 3600000) / 60000)} 分后开奖` : "请选择未来时间";
        const preview = tt.buildLuckyMarkdown(Object.assign({}, c, { time: ts || Date.now() + 86400000 }), tt.LUCKY_PLACEHOLDER);
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal wide" style="max-width:600px">
              <div class="nsc-modal-head">
                <span>🎁 抽奖配置（官方开奖程序）</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="tpl-back">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body nsc-scroll" style="max-height:74vh">
                <div class="nsc-tpl-grid cols-2">
                  <div class="nsc-field"><label>区块标题（留空不写）</label><input id="nsc-lk-heading" class="nsc-input" value="${esc(c.heading)}"></div>
                  <div class="nsc-field"><label>开奖时间（${remainText}）</label><input id="nsc-lk-time" type="datetime-local" class="nsc-input" value="${esc(c.timeInput)}"></div>
                  <div class="nsc-field"><label>中奖人数</label><input id="nsc-lk-count" type="number" min="1" class="nsc-input" value="${esc(c.count)}"></div>
                  <div class="nsc-field"><label>起始楼层</label><input id="nsc-lk-start" type="number" min="0" class="nsc-input" value="${esc(c.start)}"></div>
                  <div class="nsc-field"><label>参与回复规则</label><select id="nsc-lk-reply" class="nsc-select">${tt.LUCKY_REPLY_OPTIONS.map(([v, l]) => `<option value="${v}" ${c.reply === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>关键词 / 固定文案</label><input id="nsc-lk-replyText" class="nsc-input" value="${esc(c.replyText)}" placeholder="包含/固定回复时填写"></div>
                  <div class="nsc-field"><label>插入位置</label><select id="nsc-lk-position" class="nsc-select"><option value="end" ${c.position === "end" ? "selected" : ""}>正文末尾</option><option value="start" ${c.position === "start" ? "selected" : ""}>正文开头</option></select></div>
                  <div class="nsc-field" style="display:flex;align-items:flex-end"><button type="button" class="nsc-btn" style="width:100%" data-modal-action="lucky-refresh">刷新预览</button></div>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:14px;font-size:12px;margin:8px 0">
                  <label style="display:flex;align-items:center;gap:5px"><input id="nsc-lk-dedupe" type="checkbox" ${c.dedupe ? "checked" : ""}> 楼层去重</label>
                  <label style="display:flex;align-items:center;gap:5px"><input id="nsc-lk-like" type="checkbox" ${c.requireLike ? "checked" : ""}> 要求点赞</label>
                  <label style="display:flex;align-items:center;gap:5px"><input id="nsc-lk-fallback" type="checkbox" ${c.fallback ? "checked" : ""}> 不满足顺延</label>
                  <label style="display:flex;align-items:center;gap:5px"><input id="nsc-lk-sp" type="checkbox" ${c.show.participation ? "checked" : ""}> 展示参与方式</label>
                  <label style="display:flex;align-items:center;gap:5px"><input id="nsc-lk-st" type="checkbox" ${c.show.time ? "checked" : ""}> 展示时间</label>
                  <label style="display:flex;align-items:center;gap:5px"><input id="nsc-lk-sc" type="checkbox" ${c.show.count ? "checked" : ""}> 展示人数</label>
                </div>
                <div class="nsc-field"><label>将插入正文的 Markdown 预览（发布后自动替换 __POST_ID__）</label><pre class="nsc-textarea" style="min-height:110px;white-space:pre-wrap;font-size:12px">${esc(preview)}</pre></div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="tpl-back">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="lucky-apply">插入抽奖模板</button>
              </div>
            </div>
          </div>`;
        return true;
      }

      if (m.type === "lucky-tracker") {
        const tab = m.tab || "host";
        const filter = m.filter || "all";
        const now = Date.now();
        const all = tt.getLuckyRecords();
        const stats = tt.getLuckyStats(all, now);
        const roleRows = all.filter((r) => (tab === "host" ? r.role === "host" : r.role !== "host"));
        const rows = roleRows.filter((r) => {
          if (filter === "all") return true;
          const due = r.time > 0 && now >= r.time;
          if (filter === "upcoming") return !due && !r.announced && !r.result;
          if (filter === "pending") return due && (r.role === "host" ? !r.announced : !r.result);
          if (filter === "won") return r.result === "won";
          if (filter === "lost") return r.result === "lost";
          if (filter === "announced") return Boolean(r.announced);
          return true;
        });
        const curPost = this.state.rightMode === "post" ? this.state.post : null;
        const curHasLucky = Boolean(curPost && tt.parseLuckyLinkFromText(curPost.opMarkdown || curPost.contentHTML || ""));
        const filterChips = tab === "host"
          ? [
              ["all", "全部"],
              ["upcoming", "未开奖"],
              ["pending", "待公布"],
              ["announced", "已公布"]
            ]
          : [
              ["all", "全部"],
              ["upcoming", "未开奖"],
              ["pending", "待查看"],
              ["won", "已中奖"],
              ["lost", "未中奖"]
            ];
        const listHTML = rows.length
          ? rows.map((r) => {
              const due = r.time > 0 && now >= r.time;
              let status = "未开奖";
              let cardCls = "";
              if (r.role === "host") {
                status = r.announced ? "已公布" : due ? "待公布" : "未开奖";
                if (due && !r.announced) cardCls = "is-due";
              } else {
                if (r.result === "won") { status = "🎉 已中奖"; cardCls = "is-won"; }
                else if (r.result === "lost") { status = "未中奖"; cardCls = "is-lost"; }
                else if (due) { status = "已开奖"; cardCls = "is-due"; }
              }
              const countdown = tt.formatLuckyCountdown(r.time, now);
              const roleNorm = r.role === "host" ? "host" : "participant";
              const rowKey = `${r.postId}:${roleNorm}`;
              const url = tt.buildLuckyLink(r, r.postId, false);
              const isEditingNote = m.editingNoteKey === rowKey;
              const isConfirmDel = m.confirmDelKey === rowKey;
              const needsSync = !r.time || /^抽奖帖 #\d+$/.test(String(r.title || ""));
              const resultBtns = roleNorm === "host"
                ? `<button type="button" class="nsc-btn ${r.announced ? "is-won" : "ghost"} sm" style="height:22px;padding:0 6px;font-size:11px" data-modal-action="lucky-set-result" data-post-id="${r.postId}" data-role="${roleNorm}" data-result="${r.announced ? "pending" : "announced"}">${r.announced ? "已公布" : "标已公布"}</button>`
                : `<button type="button" class="nsc-btn ${r.result === "won" ? "is-won" : "ghost"} sm" style="height:22px;padding:0 6px;font-size:11px" data-modal-action="lucky-set-result" data-post-id="${r.postId}" data-role="${roleNorm}" data-result="${r.result === "won" ? "" : "won"}">中奖</button>
                   <button type="button" class="nsc-btn ${r.result === "lost" ? "is-lost" : "ghost"} sm" style="height:22px;padding:0 6px;font-size:11px" data-modal-action="lucky-set-result" data-post-id="${r.postId}" data-role="${roleNorm}" data-result="${r.result === "lost" ? "" : "lost"}">未中</button>`;
              const noteEditorHTML = isEditingNote
                ? `<div class="nsc-lucky-note-edit">
                    <input id="nsc-lk-note-inp" class="nsc-input" maxlength="60" value="${esc(r.note || "")}" placeholder="填写奖品或备注（留空清除）">
                    <button type="button" class="nsc-btn primary sm" style="height:26px;padding:0 9px;font-size:11px" data-modal-action="lucky-save-note" data-post-id="${r.postId}" data-role="${roleNorm}">保存</button>
                    <button type="button" class="nsc-btn sm" style="height:26px;padding:0 8px;font-size:11px" data-modal-action="lucky-cancel-note">取消</button>
                  </div>`
                : "";
              const luckyLinkHTML = url
                ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="nsc-btn ghost sm" style="height:22px;padding:0 6px;font-size:11px" title="打开原站开奖结果页（已自动放行原站）">开奖页</a>`
                : `<button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px;font-size:11px" data-modal-action="lucky-sync-post" data-post-id="${r.postId}" data-role="${roleNorm}" title="从原帖重新解析开奖链接与时间">解析开奖</button>`;
              return `<div class="nsc-lucky-card ${cardCls}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                  <button type="button" class="nsc-list-author-btn" style="font-size:13px;font-weight:600;text-align:left;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" data-modal-action="lucky-open-post" data-post-id="${r.postId}">${esc(r.title || `抽奖帖 #${r.postId}`)}</button>
                  <span class="nsc-replied-pill" style="flex-shrink:0">${status}</span>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:11.5px;color:var(--fg-muted)">
                  <span>#${r.postId} · ${r.count} 名 · ${esc(countdown)}${r.note ? ` · <span class="nsc-lucky-note">${esc(r.note)}</span>` : ""}</span>
                  <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap">
                    ${resultBtns}
                    <button type="button" class="nsc-btn ${isEditingNote ? "active" : "ghost"} sm" style="height:22px;padding:0 6px;font-size:11px" data-modal-action="lucky-edit-note" data-post-id="${r.postId}" data-role="${roleNorm}" title="记录奖品或备注">备注</button>
                    ${needsSync && url ? `<button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px;font-size:11px" data-modal-action="lucky-sync-post" data-post-id="${r.postId}" data-role="${roleNorm}">同步</button>` : ""}
                    ${luckyLinkHTML}
                    <button type="button" class="nsc-btn ${isConfirmDel ? "danger is-confirm-del" : "ghost"} sm" style="height:22px;padding:0 6px;font-size:11px;color:${isConfirmDel ? "" : "var(--danger)"}" data-modal-action="lucky-del" data-post-id="${r.postId}" data-role="${roleNorm}" title="从跟踪列表删除（不会删除原帖）">${isConfirmDel ? "确认?" : "删除"}</button>
                  </div>
                </div>
                ${noteEditorHTML}
              </div>`;
            }).join("")
          : `<div class="nsc-empty" style="height:110px"><p style="margin:0;font-size:12.5px">${filter !== "all" ? "当前筛选下暂无记录" : tab === "host" ? "暂无我发起的抽奖记录" : "暂无参与的抽奖记录"}</p></div>`;
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal" style="max-width:600px">
              <div class="nsc-modal-head">
                <span>🎁 抽奖统计与跟踪</span>
                <div style="display:flex;align-items:center;gap:6px">
                  <button type="button" class="nsc-btn sm" data-modal-action="lucky-open-hub">最新抽奖速览</button>
                  <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
                </div>
              </div>
              <div class="nsc-center-tabs">
                <button type="button" class="nsc-center-tab ${tab === "host" ? "active" : ""}" data-modal-action="lucky-tab" data-tab="host">我发起的 (${stats.hostTotal})</button>
                <button type="button" class="nsc-center-tab ${tab === "participant" ? "active" : ""}" data-modal-action="lucky-tab" data-tab="participant">我参与的 (${stats.partTotal})</button>
              </div>
              <div class="nsc-modal-body nsc-scroll" style="max-height:66vh">
                <div class="nsc-lucky-stats">
                  <div class="nsc-lucky-stat"><div class="val">${stats.total}</div><div class="lbl">总记录</div></div>
                  <div class="nsc-lucky-stat"><div class="val">${stats.upcoming}</div><div class="lbl">未开奖</div></div>
                  <div class="nsc-lucky-stat"><div class="val ${stats.pendingAction > 0 ? "amber" : ""}">${stats.pendingAction}</div><div class="lbl">待处理</div></div>
                  <div class="nsc-lucky-stat"><div class="val ${stats.won > 0 ? "accent" : ""}">${stats.won}${stats.winRate !== null ? ` (${stats.winRate}%)` : ""}</div><div class="lbl">已中奖${stats.winRate !== null ? "·胜率" : ""}</div></div>
                </div>
                <div class="nsc-lucky-import-row">
                  <input id="nsc-lk-import-inp" class="nsc-input" placeholder="粘贴 /lucky?post=... 开奖链接或帖子 ID">
                  <button type="button" class="nsc-btn sm" data-modal-action="lucky-import-manual">添加跟踪</button>
                  ${curHasLucky ? `<button type="button" class="nsc-btn primary sm" data-modal-action="lucky-import-current">导入当前帖</button>` : ""}
                </div>
                <div class="nsc-lucky-filters">
                  ${filterChips.map(([k, lbl]) => `<button type="button" class="nsc-ff-chip ${filter === k ? "active" : ""}" data-modal-action="lucky-filter" data-filter="${k}">${lbl}</button>`).join("")}
                  ${roleRows.length ? `<button type="button" class="nsc-ff-chip" data-modal-action="lucky-clear-finished" style="margin-left:auto" title="清理已结束或已标记结果的记录，保留未开奖">清理已结束</button>` : ""}
                </div>
                ${listHTML}
                <div class="nsc-lucky-help" style="margin-top:10px;margin-bottom:0">
                  <strong>小贴士：</strong>发帖时用「🎁 抽奖」生成的帖子与回复过的 <code>/lucky?...</code> 抽奖帖会自动加入统计；开奖后可点「中奖 / 未中」记录结果以自动计算中奖率，也可以点「备注」记下奖品。
                </div>
              </div>
            </div>
          </div>`;
        return true;
      }

      if (m.type === "lucky-announce") {
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal" style="max-width:540px">
              <div class="nsc-modal-head">
                <span>🎁 公布中奖名单 · #${m.post.id}</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-field-hint" style="margin:0 0 8px">
                  请先打开 <a href="${esc(m.luckyUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);text-decoration:underline">NodeSeek 官方开奖页</a> 查看并核对中奖人，粘贴到下方（每行一位，如 <code>张三 #12</code> 或 <code>@张三</code>）。
                </div>
                <textarea id="nsc-lucky-winners" class="nsc-textarea" style="min-height:140px" placeholder="例如：\n张三 #12\n李四 #25"></textarea>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="lucky-submit-announce">改标题并追加名单</button>
              </div>
            </div>
          </div>`;
        return true;
      }

      return false;
    }
  }

  ns.CodexApp = CodexApp;
})();


/* --- content/content.js --- */
/* Content script entry: safety bypass, Shadow DOM isolation, takeover toggle */
(() => {
  const ns = __nsc_scope;
  const ROOT_ID = "ns-codex-workbench-host";

  // Avoid interfering with Cloudflare challenges, sign-in, registration, 2FA, or native settings/utility pages
  function isBypassPage() {
    const path = location.pathname.toLowerCase();
    const hash = (location.hash || "").toLowerCase();
    try {
      const qs = new URLSearchParams(location.search || "");
      if (qs.get("nsc_native") === "1") return true;
    } catch (_) {}
    if (
      path.startsWith("/signin") ||
      path.startsWith("/register") ||
      path.startsWith("/forgot") ||
      path.startsWith("/verify") ||
      path.startsWith("/2fa") ||
      path.startsWith("/captcha") ||
      path.startsWith("/jump") ||
      path.startsWith("/setting") ||
      path.startsWith("/credit") ||
      path.startsWith("/lucky") ||
      path.startsWith("/vote") ||
      path.startsWith("/poll") ||
      path.startsWith("/report") ||
      path.startsWith("/feedback") ||
      path.startsWith("/new-discussion") ||
      path.startsWith("/award") ||
      path.startsWith("/progress") ||
      path.startsWith("/rules") ||
      path.startsWith("/faq") ||
      path.startsWith("/terms") ||
      path.startsWith("/privacy") ||
      path.startsWith("/about") ||
      path.startsWith("/reset-password")
    ) {
      return true;
    }
    if (path.startsWith("/notification") && /^#\/?setting\b/.test(hash)) {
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

  // Start reading prefs immediately at document-start in parallel with page parsing
  const initialPrefsPromise = isBypassPage() ? null : ns.getPrefs().catch(() => null);

  async function boot() {
    if (isBypassPage()) {
      unmountApp();
      return;
    }
    const prefs = (initialPrefsPromise ? await initialPrefsPromise : null) || (await ns.getPrefs());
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

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("hashchange", () => {
      if (isBypassPage()) {
        if (app) unmountApp();
        setNativeSuspended(false);
      } else if (!app) {
        boot();
      }
    });
  }

  // If we have a sync boot hint saying enabled, mount early as soon as DOM is interactive (avoiding wait for slow resources)
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();

})();
