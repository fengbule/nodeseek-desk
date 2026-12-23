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
