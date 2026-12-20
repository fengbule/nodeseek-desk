/* Universal Emoji, Official NodeSeek Stickers, Kaomoji & Custom Sticker Packs */
(() => {
  const ns = (globalThis.NSCodex = globalThis.NSCodex || {});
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
