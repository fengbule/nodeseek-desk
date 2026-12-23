/* Cross-browser WebExtension API shim (Chrome / Edge / Firefox) */
(() => {
  const ns = (globalThis.NSCodex = globalThis.NSCodex || {});
  const api = typeof globalThis.browser !== "undefined" ? globalThis.browser : globalThis.chrome;
  const isPromiseApi = typeof globalThis.browser !== "undefined";

  ns.ext = api;

  function callApi(fn, ctx, ...args) {
    if (isPromiseApi) {
      return Promise.resolve().then(() => fn.apply(ctx, args));
    }
    return new Promise((resolve, reject) => {
      try {
        fn.call(ctx, ...args, (result) => {
          const err = api.runtime && api.runtime.lastError;
          if (err) {
            reject(new Error(err.message || String(err)));
            return;
          }
          resolve(result);
        });
      } catch (e) {
        reject(e);
      }
    });
  }

  ns.storageGet = (keys) => callApi(api.storage.local.get, api.storage.local, keys);
  ns.storageSet = (obj) => callApi(api.storage.local.set, api.storage.local, obj);
  ns.sendMessage = (message) => callApi(api.runtime.sendMessage, api.runtime, message);
  ns.tabsQuery = (queryInfo) => callApi(api.tabs.query, api.tabs, queryInfo);
  ns.tabsSendMessage = (tabId, message) => callApi(api.tabs.sendMessage, api.tabs, tabId, message);
  ns.tabsCreate = (createProps) => callApi(api.tabs.create, api.tabs, createProps);
})();


/* Shared constants & helpers for NodeSeek Desk */
(() => {
  const ns = (globalThis.NSCodex = globalThis.NSCodex || {});

  ns.BASE_URL = "https://www.nodeseek.com";
  ns.APP_VERSION = "2.10.4";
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


/* Local storage helpers */
(() => {
  const ns = (globalThis.NSCodex = globalThis.NSCodex || {});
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


/* Background service worker / script (Chrome MV3 & Firefox MV3 compatible) */
(() => {
  const ns = globalThis.NSCodex;
  const ext = ns.ext;
  const ALARM_NAME = "nsc-rss-watch";
  const CHECKIN_ALARM_NAME = "nsc-auto-checkin";

  async function runBackgroundCheckin() {
    try {
      const prefs = await ns.getPrefs();
      if (!prefs.autoCheckin) return;
      const today = ns.beijingToday();
      if (prefs.lastCheckinDate === today) return;
      const random = prefs.autoCheckinMode === "random";
      const resp = await fetch(`${ns.BASE_URL}/api/attendance?random=${random ? "true" : "false"}`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/plain, */*",
          "X-Requested-With": "XMLHttpRequest"
        },
        body: "{}"
      });
      if (!resp.ok) return;
      const json = await resp.json().catch(() => null);
      if (!json) return;
      const msg = String(json.message || (json.success ? "签到成功" : "今日已签到"));
      const gain = Number(json.gain || 0);
      const current = Number(json.current || 0);
      const ok = Boolean(json.success) || /已经|已签|repeat|already/i.test(msg);
      const logs = Array.isArray(prefs.checkinLogs) ? prefs.checkinLogs.slice() : [];
      logs.unshift({
        date: today,
        time: ns.beijingNowText(),
        gain,
        current,
        mode: random ? "random" : "fixed",
        ok: Boolean(json.success),
        msg
      });
      if (ok) {
        await ns.savePrefs({ lastCheckinDate: today, checkinLogs: logs.slice(0, 15) });
      } else {
        await ns.savePrefs({ checkinLogs: logs.slice(0, 15) });
      }
      if (json.success && ext.notifications && ext.notifications.create) {
        ext.notifications.create(`nsc-checkin-${today}`, {
          type: "basic",
          iconUrl: ext.runtime.getURL("icons/icon48.png"),
          title: `NodeSeek 自动签到成功 (${random ? "随机" : "固定+5"})`,
          message: gain ? `+${gain} 鸡腿${current ? ` · 当前共 ${current} 鸡腿` : ""}` : msg
        });
      }
    } catch (_) {
      // Quietly retry on next alarm tick
    }
  }

  async function fetchRSSRaw() {
    const resp = await fetch(ns.RSS_URL, {
      method: "GET",
      cache: "no-store",
      credentials: "omit"
    });
    if (!resp.ok) {
      throw new Error(`RSS 请求失败 (HTTP ${resp.status})`);
    }
    return await resp.text();
  }

  function parseRSSItemsSimple(xml) {
    const items = [];
    const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
    for (const block of itemMatches) {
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
      items.push({ id, title, link, category: readTag("category") });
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
      if (terms.length && terms.every((t) => lower.includes(t))) {
        return rule;
      }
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

      // Seed silently on first run to avoid notification flood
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
        if (matched && ext.notifications && ext.notifications.create) {
          ext.notifications.create(`nsc-post-${it.id}`, {
            type: "basic",
            iconUrl: ext.runtime.getURL("icons/icon48.png"),
            title: `NodeSeek 命中关键词：${matched}`,
            message: it.title
          });
        }
      }
      if (changed) {
        await ns.saveSeenWatchIds(Array.from(seenSet));
      }
    } catch (_) {
      // Quietly ignore transient network errors
    }
  }

  async function syncAlarm() {
    try {
      if (!ext.alarms) return;
      const prefs = await ns.getPrefs();
      await ext.alarms.clear(ALARM_NAME);
      if (prefs.watchEnabled && String(prefs.watchKeywords || "").trim()) {
        ext.alarms.create(ALARM_NAME, { periodInMinutes: 2 });
      }
      await ext.alarms.clear(CHECKIN_ALARM_NAME);
      if (prefs.autoCheckin) {
        ext.alarms.create(CHECKIN_ALARM_NAME, { periodInMinutes: 30, delayInMinutes: 1 });
      }
    } catch (_) {
      // Ignore if alarms unavailable
    }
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
    const resp = await fetch(url, {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json, text/plain, */*" }
    });
    if (resp.status === 401 || resp.status === 403) {
      throw new Error("未检测到 NodeImage 登录态，请先登录 nodeimage.com");
    }
    const text = await resp.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error(`获取 NodeImage API Key 失败 (HTTP ${resp.status})`);
    }
    if (!resp.ok || (json && json.success === false)) {
      throw new Error((json && (json.message || json.error)) || `获取 NodeImage API Key 失败 (HTTP ${resp.status})`);
    }
    const apiKey = extractNodeImageKey(json);
    if (!apiKey) throw new Error("未从 NodeImage 返回中获取到 API Key，请确认已登录 nodeimage.com");
    return apiKey;
  }

  function parseNodeImageUploadResult(json, ok, status, filename) {
    if (!ok || (json && json.success === false)) {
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
      const form = new FormData();
      form.append("image", blob, filename);
      return form;
    };

    const attempt = async (key, useCookies) => {
      const headers = key ? { "X-API-Key": key } : {};
      const resp = await fetch(ns.NODEIMAGE_UPLOAD_URL, {
        method: "POST",
        credentials: useCookies ? "include" : "omit",
        headers,
        body: buildForm()
      });
      const text = await resp.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch (_) {
        throw new Error(`NodeImage 返回异常 (HTTP ${resp.status})`);
      }
      return { resp, json };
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
      if ((out.resp.status === 401 || out.resp.status === 403) && !autoFetchedKey) {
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

    const parsed = parseNodeImageUploadResult(out.json, out.resp.ok, out.resp.status, filename);
    if (autoFetchedKey) parsed.apiKey = autoFetchedKey;
    return parsed;
  }

  if (ext.notifications && ext.notifications.onClicked) {
    ext.notifications.onClicked.addListener((notifId) => {
      const m = String(notifId || "").match(/^nsc-post-(\d+)$/);
      if (m) {
        ns.tabsCreate({ url: `${ns.BASE_URL}/post-${m[1]}-1` }).catch(() => {});
        ext.notifications.clear(notifId);
      }
    });
  }

  if (ext.alarms && ext.alarms.onAlarm) {
    ext.alarms.onAlarm.addListener((alarm) => {
      if (!alarm) return;
      if (alarm.name === ALARM_NAME) runWatchTick();
      else if (alarm.name === CHECKIN_ALARM_NAME) runBackgroundCheckin();
    });
  }

  if (ext.runtime && ext.runtime.onInstalled) {
    ext.runtime.onInstalled.addListener(() => {
      syncAlarm();
      runBackgroundCheckin();
    });
  }
  if (ext.runtime && ext.runtime.onStartup) {
    ext.runtime.onStartup.addListener(() => {
      syncAlarm();
      runBackgroundCheckin();
    });
  }

  ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;

    if (msg.type === "NSC_FETCH_RSS") {
      fetchRSSRaw()
        .then((xml) => sendResponse({ ok: true, xml }))
        .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
      return true;
    }

    if (msg.type === "NSC_UPLOAD_IMAGE") {
      uploadToNodeImage(msg.payload || {})
        .then((data) => sendResponse({ ok: true, data }))
        .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
      return true;
    }

    if (msg.type === "NSC_FETCH_NODEIMAGE_KEY") {
      fetchNodeImageKey()
        .then((apiKey) => sendResponse({ ok: true, apiKey }))
        .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
      return true;
    }

    if (msg.type === "NSC_SYNC_ALARM") {
      syncAlarm()
        .then(() => sendResponse({ ok: true }))
        .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
      return true;
    }

    if (msg.type === "NSC_BROADCAST_PREFS") {
      ns.tabsQuery({ url: ["https://www.nodeseek.com/*"] })
        .then((tabs) => {
          for (const t of tabs || []) {
            if (t.id) {
              ns.tabsSendMessage(t.id, { type: "NSC_PREFS_UPDATED", prefs: msg.prefs }).catch(() => {});
            }
          }
          return syncAlarm();
        })
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: true }));
      return true;
    }

    return false;
  });

  syncAlarm();
})();
