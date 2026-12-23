/* Shared constants & helpers for NodeSeek Desk */
(() => {
  const ns = (globalThis.NSCodex = globalThis.NSCodex || {});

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
