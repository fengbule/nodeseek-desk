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
  const ns = (globalThis.NSCodex = globalThis.NSCodex || {});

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
