/* Tampermonkey / Violentmonkey compatibility shim implementing NSCodex API */
(() => {
  const ns = (globalThis.NSCodex = globalThis.NSCodex || {});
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
