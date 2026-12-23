/*
 * NodeSeek Desk — Trade Templates, Value Calculator, Lucky Draw, Trade Status,
 * My Replies Tracker & Admin Call Module.
 *
 * Adapted from & inspired by:
 *   NodeSeek Issue Templates (by vico)
 *   https://github.com/ruoqianfengshao/nodeseek-issue-template
 */
(() => {
  const ns = (globalThis.NSCodex = globalThis.NSCodex || {});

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
