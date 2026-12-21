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
    htmlToPlainText
  };
})();
