/* Content script entry: safety bypass, Shadow DOM isolation, takeover toggle */
(() => {
  const ns = globalThis.NSCodex;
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
