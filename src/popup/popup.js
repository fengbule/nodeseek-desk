/* Popup controller */
(async () => {
  const ns = globalThis.NSCodex;
  const toggleEl = document.getElementById("toggle-enabled");
  const themeEl = document.getElementById("select-theme");
  const sourceEl = document.getElementById("select-source");
  const dotEl = document.getElementById("status-dot");
  const openBtn = document.getElementById("open-ns");

  function syncUI(prefs) {
    document.body.dataset.theme = ns.resolveTheme(prefs.theme);
    toggleEl.checked = Boolean(prefs.enabled);
    themeEl.value = prefs.theme || "dark";
    sourceEl.value = prefs.sourceMode || "auto";
    dotEl.classList.toggle("off", !prefs.enabled);
  }

  async function applyPatch(patch) {
    const prefs = await ns.savePrefs(patch);
    syncUI(prefs);
    await ns.sendMessage({ type: "NSC_BROADCAST_PREFS", prefs }).catch(() => {});
  }

  const initial = await ns.getPrefs();
  syncUI(initial);

  toggleEl.addEventListener("change", () => applyPatch({ enabled: toggleEl.checked }));
  themeEl.addEventListener("change", () => applyPatch({ theme: themeEl.value }));
  sourceEl.addEventListener("change", () => applyPatch({ sourceMode: sourceEl.value }));
  openBtn.addEventListener("click", () => {
    ns.tabsCreate({ url: ns.BASE_URL + "/" }).catch(() => {});
    window.close();
  });
})();
