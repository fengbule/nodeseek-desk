/* NodeSeek Desk — Three-Column Interactive App Controller */
(() => {
  const ns = (globalThis.NSCodex = globalThis.NSCodex || {});
  const I = ns.icons;
  const esc = ns.escapeHTML;

  const VISITED_KEY = "nsx_visited_posts";
  const HISTORY_KEY = "nsx_browsing_history";
  const QUICK_REPLY_KEY = "nodeseek_quick_reply";

  function readJSONLocal(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJSONLocal(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  let _visitedSetCache = null;
  let _visitedArrCache = null;

  function getVisitedSet() {
    if (_visitedSetCache !== null) return _visitedSetCache;
    const arr = readJSONLocal(VISITED_KEY, []);
    _visitedArrCache = Array.isArray(arr) ? arr : [];
    _visitedSetCache = new Set(_visitedArrCache.map(String));
    return _visitedSetCache;
  }

  function markVisited(postId) {
    if (!postId) return;
    const key = `post:${postId}`;
    const set = getVisitedSet();
    if (!Array.isArray(_visitedArrCache)) _visitedArrCache = [];
    const list = _visitedArrCache.filter((x) => x !== key && x !== String(postId));
    list.push(key);
    if (list.length > 4000) list.splice(0, list.length - 4000);
    _visitedArrCache = list;
    if (set.size > 4050) {
      _visitedSetCache = new Set(list.map(String));
    } else {
      set.add(key);
    }
    writeJSONLocal(VISITED_KEY, list);
  }

  function invalidateVisitedCache() {
    _visitedSetCache = null;
    _visitedArrCache = null;
  }

  function addHistory(post) {
    if (!post || !post.id) return;
    const arr = readJSONLocal(HISTORY_KEY, []);
    const list = Array.isArray(arr) ? arr.filter((x) => Number(x.postId) !== Number(post.id)) : [];
    list.push({
      postId: post.id,
      title: post.title || `主题 #${post.id}`,
      time: new Date().toISOString(),
      uid: post.authorUID || 0,
      author: post.author || ""
    });
    writeJSONLocal(HISTORY_KEY, list.slice(-200));
  }

  function getHistoryList() {
    const arr = readJSONLocal(HISTORY_KEY, []);
    if (!Array.isArray(arr)) return [];
    return arr
      .slice()
      .sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0))
      .map((it) => ({
        id: Number(it.postId),
        title: String(it.title || `主题 #${it.postId}`),
        category: "all",
        categoryName: "历史",
        author: String(it.author || "坛友"),
        authorUID: Number(it.uid || 0),
        avatar: it.uid ? `${ns.BASE_URL}/avatar/${it.uid}.png` : "",
        views: 0,
        replies: 0,
        timeText: it.time ? String(it.time).slice(5, 16).replace("T", " ") : "",
        timeTitle: String(it.time || ""),
        reqRank: 0,
        isPinned: false,
        source: "local"
      }))
      .filter((i) => i.id > 0);
  }

  function getQuickReplies() {
    const obj = readJSONLocal(QUICK_REPLY_KEY, {});
    const out = [];
    if (obj && typeof obj === "object") {
      for (const [group, items] of Object.entries(obj)) {
        const arr = Array.isArray(items) ? items : [];
        arr.forEach((it, idx) => {
          const text = typeof it === "string" ? it : String((it && (it.content || it.text)) || "");
          const title = typeof it === "object" && it && it.title ? String(it.title) : text.slice(0, 24);
          if (text.trim()) out.push({ group, idx, title: title.trim(), text: text.trim() });
        });
      }
    }
    if (!out.length) {
      return [
        { group: "默认", idx: -1, title: "帮顶 / 好帖", text: "帮顶，感谢分享！", builtin: true },
        { group: "默认", idx: -2, title: "已阅 / 收藏", text: "收藏了，晚点细看。", builtin: true },
        { group: "默认", idx: -3, title: "BD / 祝早出", text: "BD，祝早出！", builtin: true }
      ];
    }
    return out;
  }

  function addQuickReply(text) {
    const val = String(text || "").trim();
    if (!val) return;
    const obj = readJSONLocal(QUICK_REPLY_KEY, {});
    const next = obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
    if (!Array.isArray(next["默认"])) next["默认"] = [];
    next["默认"].push({ title: val.replace(/\s+/g, " ").slice(0, 24), content: val });
    writeJSONLocal(QUICK_REPLY_KEY, next);
  }

  function removeQuickReply(group, idx) {
    const obj = readJSONLocal(QUICK_REPLY_KEY, {});
    if (!obj || !Array.isArray(obj[group])) return;
    obj[group].splice(Number(idx), 1);
    writeJSONLocal(QUICK_REPLY_KEY, obj);
  }

  function lvBadgeClass(rank) {
    if (rank >= 6) return "nsc-lv-badge lv-max";
    if (rank >= 4) return "nsc-lv-badge lv-high";
    return "nsc-lv-badge";
  }

  function renderLvBadge(rank, uid = 0) {
    const r = Number(rank);
    if (rank === null || rank === undefined || !Number.isFinite(r)) {
      return uid ? `<span class="nsc-lv-badge" data-uid-lv="${uid}" style="display:none"></span>` : "";
    }
    return `<span class="${lvBadgeClass(r)}" ${uid ? `data-uid-lv="${uid}"` : ""}>Lv${r}</span>`;
  }

  function initialLetter(name) {
    const s = String(name || "?").trim();
    return s ? s[0].toUpperCase() : "?";
  }

  function parseKeywords(raw) {
    return String(raw || "")
      .split(/[,，\n]/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }

  function parseRoute(pathname, search) {
    const path = pathname || "/";
    const params = new URLSearchParams(search || "");
    let m;
    if ((m = path.match(/^\/space\/(\d+)/))) {
      return { view: "feed", category: "all", page: 1, profileUid: Number(m[1]), postId: 0, postPage: 1 };
    }
    if ((m = path.match(/^\/post-(\d+)(?:-(\d+))?/))) {
      return { view: "feed", category: "all", page: 1, postId: Number(m[1]), postPage: Number(m[2] || 1) };
    }
    if ((m = path.match(/^\/categories\/([a-zA-Z0-9_-]+)(?:\/page-(\d+))?/))) {
      return { view: "feed", category: ns.normalizeCategory(m[1]), page: Number(m[2] || 1), postId: 0, postPage: 1 };
    }
    if ((m = path.match(/^\/page-(\d+)/))) {
      return { view: "feed", category: "all", page: Number(m[1]), postId: 0, postPage: 1 };
    }
    if (path.startsWith("/search")) {
      return { view: "search", category: "all", page: Number(params.get("page") || 1), query: params.get("q") || "", postId: 0, postPage: 1 };
    }
    if (path.startsWith("/notification")) {
      return { view: "notifications", notifTab: "reply", category: "all", page: 1, postId: 0, postPage: 1 };
    }
    return { view: "feed", category: "all", page: 1, postId: 0, postPage: 1 };
  }

  function fmtCount(n) {
    const v = Number(n || 0);
    if (v >= 10000) return `${(v / 10000).toFixed(1).replace(/\.0$/, "")}w`;
    if (v >= 1000) return `${(v / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    return String(v);
  }

  function buildFeedPath(category, page) {
    if (category === "all") return page <= 1 ? "/" : `/page-${page}`;
    return page <= 1 ? `/categories/${category}` : `/categories/${category}/page-${page}`;
  }

  class CodexApp {
    constructor(shadowRoot, prefs, onSwitchOriginal, hostEl) {
      this.shadow = shadowRoot;
      this.hostEl = hostEl;
      this.prefs = prefs;
      this.onSwitchOriginal = onSwitchOriginal;
      this._revealedIds = new Set();
      this._revealedFloors = new Set();

      this.state = {
        view: "feed", // "feed" | "search" | "collections" | "notifications" | "history"
        category: "all",
        page: 1,
        query: "",
        notifTab: "reply",
        items: [],
        hasMore: false,
        listLoading: false,
        listLoadingMore: false,
        listSource: "web",
        listNotice: "",

        rightMode: "empty", // "empty" | "post" | "profile"
        postId: 0,
        postPage: 1,
        postMaxLoadedPage: 1,
        post: null,
        postLoading: false,
        postLoadingMore: false,
        postError: "",

        profile: null, // { uid, username, info, tab: "discussions"|"comments"|"collections", page, items, hasMore, loading, error }
        mobileDetail: false,

        user: { signedIn: false, uid: 0, username: "", avatar: "", rank: null, coin: 0, nPost: 0, nComment: 0, regDays: 0, joinedDate: "" },
        unread: { reply: 0, at: 0, message: 0, total: 0 },

        replyText: "",
        replyPreview: false,
        replyQuote: null,
        replySending: false,
        composerExpanded: false,
        navCollapse: { workspace: false, personal: false },

        colQuery: "",
        colMode: "title", // "title" | "body"
        colSearching: false,
        colProgress: "",
        colAllLoaded: false,
        colSnippets: {},

        histQuery: "",
        histMode: "title", // "title" | "body"
        histTab: "all", // "all" | "closed"
        histSearching: false,
        histProgress: "",
        histSnippets: {},

        feedFilterOpen: false,
        feedSort: "default", // "default" | "views" | "replies"
        feedMaxRank: 0,
        feedDays: 0,
        feedMultiLoading: false,

        dmReplyDraft: "",
        dmSending: false,
        dmLastError: "",
        dmLoading: false,
        dmLoadError: "",

        floatCalc: null, // { open, x, y, targetId, calc, rates, rateStatus, matchedCount, sourcePostId }

        popover: null,
        modal: null // null | { type: "search" | "new" | "edit" | "settings" | "center" | "lightbox" | "note" | "discover-hub", ... }
      };

      this.rootEl = document.createElement("div");
      this.rootEl.className = "nsc-app";
      this.rootEl.dataset.density = prefs.fontSize || "normal";
      this.rootEl.dataset.hideSig = prefs.hideSignatures ? "1" : "0";
      if (prefs.sidebarCollapsed) this.rootEl.classList.add("sidebar-collapsed");
      this.syncListLayout();

      this.popoverHost = document.createElement("div");
      this.popoverHost.className = "nsc-popover-host";

      this.modalHost = document.createElement("div");

      this.calcHost = document.createElement("div");
      this.calcHost.className = "nsc-float-calc-host";

      this.toastHost = document.createElement("div");
      this.toastHost.className = "nsc-toast-host";

      this.syncTheme(prefs.theme);

      this.shadow.appendChild(this.rootEl);
      this.shadow.appendChild(this.popoverHost);
      this.shadow.appendChild(this.modalHost);
      this.shadow.appendChild(this.calcHost);
      this.shadow.appendChild(this.toastHost);

      this._onKeyDown = this.handleKeyDown.bind(this);
      this._onPopState = this.handlePopState.bind(this);
      this._onRootClick = this.handleClick.bind(this);
      this._onRootInput = this.handleInput.bind(this);
      this._onRootPaste = this.handlePaste.bind(this);
      this._onRootPointerDown = this.handlePointerDown.bind(this);
      this._onRootDblClick = this.handleDblClick.bind(this);
      this._onRootPointerOver = this.handlePointerOver.bind(this);
      this._onRootPointerOut = this.handlePointerOut.bind(this);
      this._onRootFocusIn = this.handleFocusIn.bind(this);
      this._onRootFocusOut = this.handleFocusOut.bind(this);
      this._onRootDragOver = this.handleDragOver.bind(this);
      this._onRootDragLeave = this.handleDragLeave.bind(this);
      this._onRootDrop = this.handleDrop.bind(this);
      this._onModalClick = this.handleModalClick.bind(this);
      this._onModalInput = this.handleModalInput.bind(this);
      this._onModalPaste = this.handleModalPaste.bind(this);
      this._onModalDrop = this.handleModalDrop.bind(this);
      this._onModalDragOver = this.handleModalDragOver.bind(this);
      this._onPopoverClick = this.handlePopoverClick.bind(this);
      this._onDocClick = this.handleOutsideClick.bind(this);
      this._onImgError = (e) => {
        const img = e.target;
        if (!img || img.tagName !== "IMG") return;
        if (img.dataset.nscRefRetried === "1") return;
        const src = img.getAttribute("src") || "";
        if (!src || src.startsWith("data:") || src.startsWith("blob:")) return;
        img.dataset.nscRefRetried = "1";
        const cur = (img.getAttribute("referrerpolicy") || "origin").toLowerCase();
        img.setAttribute("referrerpolicy", cur === "no-referrer" ? "origin" : "no-referrer");
        const orig = src;
        img.src = "";
        img.src = orig;
      };

      window.addEventListener("keydown", this._onKeyDown);
      window.addEventListener("popstate", this._onPopState);
      this.rootEl.addEventListener("click", this._onRootClick);
      this.rootEl.addEventListener("input", this._onRootInput);
      this.rootEl.addEventListener("paste", this._onRootPaste);
      this.rootEl.addEventListener("pointerdown", this._onRootPointerDown);
      this.rootEl.addEventListener("dblclick", this._onRootDblClick);
      this.rootEl.addEventListener("pointerover", this._onRootPointerOver);
      this.rootEl.addEventListener("pointerout", this._onRootPointerOut);
      this.rootEl.addEventListener("focusin", this._onRootFocusIn);
      this.rootEl.addEventListener("focusout", this._onRootFocusOut);
      this.rootEl.addEventListener("dragover", this._onRootDragOver);
      this.rootEl.addEventListener("dragleave", this._onRootDragLeave);
      this.rootEl.addEventListener("drop", this._onRootDrop);
      this.modalHost.addEventListener("click", this._onModalClick);
      this.modalHost.addEventListener("input", this._onModalInput);
      this.modalHost.addEventListener("paste", this._onModalPaste);
      this.modalHost.addEventListener("drop", this._onModalDrop);
      this.modalHost.addEventListener("dragover", this._onModalDragOver);
      this.modalHost.addEventListener("wheel", (e) => this.handleLightboxWheel(e), { passive: false });
      this.modalHost.addEventListener("pointerdown", (e) => this.handleLightboxPointerDown(e));
      this.modalHost.addEventListener("dblclick", (e) => this.handleLightboxDblClick(e));
      this.rootEl.addEventListener("change", (e) => this.handleRootChange(e));
      this.popoverHost.addEventListener("click", this._onPopoverClick);
      this.calcHost.addEventListener("click", (e) => this.handleFloatCalcClick(e));
      this.calcHost.addEventListener("input", (e) => this.handleFloatCalcInput(e));
      this.calcHost.addEventListener("change", (e) => this.handleFloatCalcInput(e));
      this.calcHost.addEventListener("pointerdown", (e) => this.handleFloatCalcDragStart(e));
      this.shadow.addEventListener("error", this._onImgError, true);
      this.shadow.addEventListener("click", this._onDocClick);

      this._mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
      this._onMqChange = () => {
        if (this.prefs.theme === "system") this.syncTheme("system");
      };
      if (this._mq && this._mq.addEventListener) this._mq.addEventListener("change", this._onMqChange);

      this.init();
    }

    syncTheme(themePref) {
      const resolved = ns.resolveTheme(themePref);
      if (this.hostEl) this.hostEl.dataset.theme = resolved;
      const isLight = resolved === "light";
      [this.rootEl, this.popoverHost, this.modalHost, this.toastHost].forEach((el) => {
        if (el) el.classList.toggle("nsc-theme-light", isLight);
      });
      this.syncPalette(this.prefs.palette, resolved);
    }

    syncPalette(palettePref, resolvedTheme) {
      const resolved = resolvedTheme || ns.resolveTheme(this.prefs.theme);
      const pal = palettePref || this.prefs.palette || "charcoal";
      if (this.hostEl) this.hostEl.dataset.palette = pal;
      const isObsidian = resolved === "dark" && pal === "obsidian";
      const isMist = resolved === "light" && pal === "mist";
      [this.rootEl, this.popoverHost, this.modalHost, this.toastHost].forEach((el) => {
        if (!el) return;
        el.classList.toggle("nsc-palette-obsidian", isObsidian);
        el.classList.toggle("nsc-palette-mist", isMist);
      });
    }

    syncListLayout() {
      const w = Math.max(240, Math.min(500, Number(this.prefs.listWidth) || 320));
      this.rootEl.style.setProperty("--list-w", `${w}px`);
      this.rootEl.classList.toggle("list-collapsed", Boolean(this.prefs.listCollapsed));
    }

    destroy() {
      window.removeEventListener("keydown", this._onKeyDown);
      window.removeEventListener("popstate", this._onPopState);
      this.shadow.removeEventListener("click", this._onDocClick);
      if (this._mq && this._mq.removeEventListener) this._mq.removeEventListener("change", this._onMqChange);
      if (this._prefetchTimer) clearTimeout(this._prefetchTimer);
      if (this._composerCollapseTimer) clearTimeout(this._composerCollapseTimer);
      this.rootEl.remove();
      this.popoverHost.remove();
      this.modalHost.remove();
      this.toastHost.remove();
      if (this._unreadTimer) clearInterval(this._unreadTimer);
    }

    applyPrefs(nextPrefs) {
      this.prefs = nextPrefs;
      this.syncTheme(nextPrefs.theme);
      this.rootEl.dataset.density = nextPrefs.fontSize || "normal";
      this.rootEl.dataset.hideSig = nextPrefs.hideSignatures ? "1" : "0";
      this.rootEl.classList.toggle("sidebar-collapsed", Boolean(nextPrefs.sidebarCollapsed));
      this.syncListLayout();
      this.render();
    }

    isBlacklisted(uid, name) {
      const list = Array.isArray(this.prefs.blacklist) ? this.prefs.blacklist : [];
      const u = Number(uid || 0);
      const n = String(name || "").trim().toLowerCase();
      return list.some((b) => (u > 0 && Number(b.uid) === u) || (n && String(b.name || "").trim().toLowerCase() === n));
    }

    getFriend(uid, name) {
      const list = Array.isArray(this.prefs.friends) ? this.prefs.friends : [];
      const u = Number(uid || 0);
      const n = String(name || "").trim().toLowerCase();
      return list.find((f) => (u > 0 && Number(f.uid) === u) || (n && String(f.name || "").trim().toLowerCase() === n)) || null;
    }

    matchMuteKeyword(item) {
      const hay = `${item.title || ""} ${item.author || ""}`.toLowerCase();
      if (Array.isArray(this.prefs.tempMuteKeywords) && this.prefs.tempMuteKeywords.length && ns.extras && ns.extras.matchTempMute) {
        const hitTemp = ns.extras.matchTempMute(item, this.prefs.tempMuteKeywords);
        if (hitTemp) {
          return `${hitTemp.kw} · ${ns.extras.formatRemainingTime(hitTemp.expiresAt)}`;
        }
      }
      const rawMute = this.prefs.muteKeywords || "";
      if (this._muteKwRaw !== rawMute) {
        this._muteKwRaw = rawMute;
        this._muteKwArr = parseKeywords(rawMute);
      }
      const mutes = this._muteKwArr || [];
      if (!mutes.length) return "";
      return mutes.find((kw) => hay.includes(kw)) || "";
    }

    isHighlighted(item) {
      const rawHL = this.prefs.highlightKeywords || "";
      if (this._hlKwRaw !== rawHL) {
        this._hlKwRaw = rawHL;
        this._hlKwArr = parseKeywords(rawHL);
      }
      const kws = this._hlKwArr || [];
      if (!kws.length) return false;
      const title = String(item.title || "").toLowerCase();
      return kws.some((kw) => title.includes(kw));
    }

    async init() {
      // Paint cached user identity on frame 1 so sidebar never flashes logged-out
      if (ns.readUserHint) {
        const cachedU = ns.readUserHint();
        if (cachedU) this.state.user = Object.assign({}, this.state.user, cachedU);
      }
      try {
        const u = ns.api.extractUserFromDoc(document);
        if (u && u.signedIn) {
          this.state.user = Object.assign({}, this.state.user, u);
          if (ns.saveUserHint) ns.saveUserHint(this.state.user);
          if (u.unViewedCount) {
            const c = u.unViewedCount;
            const r = Number(c.reply || 0), a = Number(c.atMe || 0), m = Number(c.message || 0);
            this.state.unread = { reply: r, at: a, message: m, total: Math.max(Number(c.all || 0), r + a + m) };
          }
        }
      } catch (_) {}

      const route = parseRoute(location.pathname, location.search);
      this.state.view = route.view;
      this.state.category = route.category;
      this.state.page = route.page;
      this.state.query = route.query || "";
      this.state.notifTab = route.notifTab || "reply";

      if (route.profileUid) {
        this.state.rightMode = "profile";
        this.state.mobileDetail = true;
      } else if (route.postId) {
        this.state.rightMode = "post";
        this.state.postId = route.postId;
        this.state.postPage = route.postPage || 1;
        this.state.mobileDetail = true;
      }

      let usedSSRFeed = false;
      let usedSSRPost = false;
      const canTrySSR = typeof document !== "undefined" && this.prefs.sourceMode !== "rss";

      if (canTrySSR && this.state.view === "feed") {
        const wantPostSort = (this.prefs.feedTimeSort || "reply") === "post";
        const urlHasPostSort = typeof location !== "undefined" && /[?&]sortBy=postTime\b/i.test(location.search || "");
        const hasSSRList = Boolean(
          document.querySelector && document.querySelector("ul.post-list:not(.topic-carousel-panel) > li, .post-list-item")
        );
        if (hasSSRList && (!wantPostSort || urlHasPostSort) && ns.api.parseFeedDocument) {
          try {
            const parsed = ns.api.parseFeedDocument(document, this.state.category);
            if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
              if (wantPostSort && parsed.items.length > 1) {
                const pinned = parsed.items.filter((it) => it.isPinned);
                const normal = parsed.items.filter((it) => !it.isPinned).sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
                parsed.items = pinned.concat(normal);
              }
              this.state.items = parsed.items;
              this.state.hasMore = Boolean(parsed.hasMore);
              this.state.listSource = "web";
              this.state.listLoading = false;
              this.state.listNotice = "";
              if (parsed.user && parsed.user.signedIn && !this.state.user.signedIn) {
                this.state.user = Object.assign({}, this.state.user, parsed.user);
                if (ns.saveUserHint) ns.saveUserHint(this.state.user);
              }
              if (ns.api.seedFeedCache) {
                ns.api.seedFeedCache(this.state.category, this.state.page, this.prefs.sourceMode, this.prefs.feedTimeSort || "reply", parsed);
              }
              usedSSRFeed = true;
            }
          } catch (_) {}
        }
      }

      if (canTrySSR && route.postId && ns.api.parsePostDocument) {
        const hasSSRPost = Boolean(
          document.querySelector && document.querySelector("h1.post-title, .nsk-post h1, article.post-content, .post-content")
        );
        if (hasSSRPost) {
          try {
            const parsedPost = ns.api.parsePostDocument(document, route.postId, route.postPage || 1);
            if (parsedPost && (parsedPost.contentHTML || (parsedPost.comments && parsedPost.comments.length > 0))) {
              if (parsedPost.user && parsedPost.user.signedIn && !this.state.user.signedIn) {
                this.state.user = Object.assign({}, this.state.user, parsedPost.user);
              }
              this.state.post = parsedPost;
              this.state.postMaxLoadedPage = parsedPost.page || route.postPage || 1;
              this.state.postLoading = false;
              this.state.postError = "";
              markVisited(route.postId);
              addHistory(parsedPost);
              if (ns.api.seedPostCache) ns.api.seedPostCache(parsedPost, route.postPage || 1);
              usedSSRPost = true;
            }
          } catch (_) {}
        }
      }

      this.render();

      const tasks = [];
      if (!usedSSRFeed) tasks.push(this.loadList(false));
      if (route.profileUid) {
        tasks.push(this.openProfile(route.profileUid, `UID ${route.profileUid}`, "discussions", false));
      } else if (route.postId && !usedSSRPost) {
        tasks.push(this.loadPost(route.postId, route.postPage || 1, false));
      } else if (usedSSRPost) {
        this.hydrateLevelsForCurrentPost();
        const ssrPostId = route.postId;
        ns.getDraft(`reply:${ssrPostId}`).then((draft) => {
          if (draft && Number(this.state.postId) === Number(ssrPostId) && !this.state.replyText) {
            this.state.replyText = draft;
            const ta = this.rootEl.querySelector("#nsc-reply-input");
            if (ta && !ta.value) ta.value = draft;
          }
        }).catch(() => {});
      }
      tasks.push(this.refreshUnread());
      tasks.push(this.refreshSelfProfile());
      await Promise.allSettled(tasks);

      // Silent daily auto check-in (default fixed +5 🍗)
      this.maybeAutoCheckin();

      this._unreadTimer = setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) return;
        this.refreshUnread();
        this.maybeAutoCheckin();
      }, 90000);
    }

    async refreshSelfProfile() {
      if (!this.state.user.signedIn || !this.state.user.uid) return;
      const info = await ns.api.fetchUserInfo(this.state.user.uid);
      if (info) {
        this.state.user = Object.assign({}, this.state.user, info, { signedIn: true });
        if (ns.saveUserHint) ns.saveUserHint(this.state.user);
        this.renderSidebar();
      }
    }

    async maybeAutoCheckin() {
      if (!this.state.user.signedIn || !this.prefs.autoCheckin) return;
      const today = ns.beijingToday();
      if (this.prefs.lastCheckinDate === today) return;
      const random = this.prefs.autoCheckinMode === "random";
      await this.handleCheckIn(random, false);
    }

    async setCheckinMode(mode) {
      const nextMode = mode === "random" ? "random" : "fixed";
      if ((this.prefs.autoCheckinMode || "fixed") === nextMode) return;
      this.prefs = await ns.savePrefs({ autoCheckinMode: nextMode });
      ns.sendMessage({ type: "NSC_SYNC_ALARM" }).catch(() => {});
      this.renderSidebar();
      if (this.state.popover && this.state.popover.type === "self") this.renderPopover();
      if (this.state.modal && this.state.modal.type === "center" && this.state.modal.tab === "checkin") this.renderModal();
      this.toast(`签到模式已设为：${nextMode === "random" ? "随机鸡腿" : "固定 +5 鸡腿"}`, "success");
    }

    async handleCheckIn(random = false, manual = true) {
      if (!this.state.user.signedIn) {
        if (manual) this.toast("请先切回原站登录 NodeSeek 账号", "error");
        return;
      }
      const today = ns.beijingToday();
      try {
        const res = await ns.api.checkIn(random);
        const msg = String(res.message || (res.success ? "签到成功" : "今日已完成签到"));
        const gain = Number(res.gain || 0);
        const current = Number(res.current || 0);
        const already = /已经|已签|repeat|already/i.test(msg);
        const logs = Array.isArray(this.prefs.checkinLogs) ? this.prefs.checkinLogs.slice() : [];
        logs.unshift({
          date: today,
          time: ns.beijingNowText(),
          gain,
          current,
          mode: random ? "random" : "fixed",
          ok: Boolean(res.success),
          msg
        });
        const patch = { checkinLogs: logs.slice(0, 15) };
        if (res.success || already) patch.lastCheckinDate = today;
        this.prefs = await ns.savePrefs(patch);

        if (res.success) {
          if (current) this.state.user.coin = current;
          else if (gain) this.state.user.coin = Number(this.state.user.coin || 0) + gain;
          this.toast(`${manual ? "签到成功" : "今日已自动签到"}${gain ? ` +${gain} 鸡腿` : ""}`, "success");
        } else if (manual) {
          this.toast(msg, "info");
        }
        if (res.success || already) {
          this.renderSidebar();
          if (this.state.popover && this.state.popover.type === "self") this.renderPopover();
          if (this.state.modal && this.state.modal.type === "center" && this.state.modal.tab === "checkin") this.renderModal();
        }
      } catch (err) {
        if (manual) this.toast(err.message || "签到失败", "error");
      }
    }

    handlePopState() {
      this.closePopover();
      const route = parseRoute(location.pathname, location.search);
      this.state.view = route.view;
      this.state.category = route.category;
      this.state.page = route.page;
      this.state.query = route.query || "";
      this.loadList(false);
      if (route.profileUid) {
        this.openProfile(route.profileUid, `UID ${route.profileUid}`, "discussions", false);
      } else if (route.postId) {
        this.state.rightMode = "post";
        this.loadPost(route.postId, route.postPage || 1, false);
      } else {
        this.state.rightMode = "empty";
        this.state.post = null;
        this.state.mobileDetail = false;
        this.render();
      }
    }

    pushURL(path) {
      try {
        if (location.pathname + location.search !== path) {
          history.pushState({ nsc: true }, "", path);
        }
      } catch (_) {}
    }

    toast(message, kind = "info", sticky = false) {
      const el = document.createElement("div");
      el.className = `nsc-toast ${kind}`;
      el.textContent = message;
      this.toastHost.appendChild(el);
      if (!sticky) {
        setTimeout(() => {
          el.style.opacity = "0";
          el.style.transition = "opacity 0.2s ease";
          setTimeout(() => el.remove(), 220);
        }, 2800);
      }
      return el;
    }

    async refreshUnread() {
      if (!this.state.user.signedIn) return;
      const counts = await ns.api.fetchUnreadCount();
      this.state.unread = counts;
      this.renderSidebar();
    }

    async loadList(append = false, bypassCache = false) {
      if (append) {
        if (this.state.listLoadingMore || !this.state.hasMore || this.state.listLoading) return;
        this.state.listLoadingMore = true;
        this.renderLoadMore();
      } else {
        this.state.listLoading = true;
        this.state.listNotice = "";
        this.renderList(false);
      }

      const listToken = (this._listReqToken = (this._listReqToken || 0) + 1);
      const targetPage = append ? this.state.page + 1 : this.state.page;
      let appendedItems = [];
      let appendFailed = false;

      try {
        let res;
        if (this.state.view === "history") {
          this.state.items =
            this.state.histTab === "closed" && ns.extras
              ? ns.extras.getRecentlyClosed()
              : getHistoryList();
          this.state.hasMore = false;
          this.state.listSource = "local";
          this.state.listLoading = false;
          this.state.listLoadingMore = false;
          this.renderList(false);
          return;
        } else if (this.state.view === "search") {
          res = await ns.api.search(this.state.query, targetPage);
        } else if (this.state.view === "collections") {
          res = await ns.api.fetchCollections(targetPage);
        } else if (this.state.view === "notifications") {
          const notifItems = await ns.api.fetchNotifications(this.state.notifTab, this.state.user.uid);
          if (this._listReqToken !== listToken) return;
          this.state.items = notifItems;
          this.state.hasMore = false;
          this.state.listSource = "web";
          this.state.listLoading = false;
          this.state.listLoadingMore = false;
          this.renderList(false);
          this.refreshUnread();
          return;
        } else {
          res = await ns.api.fetchFeed(this.state.category, targetPage, this.prefs.sourceMode, this.prefs.feedTimeSort || "reply", bypassCache);
        }
        if (this._listReqToken !== listToken) return;

        if (res.user && res.user.signedIn && !this.state.user.signedIn) {
          this.state.user = Object.assign({}, this.state.user, res.user);
          this.renderSidebar();
          this.refreshSelfProfile();
          this.maybeAutoCheckin();
        }

        const fresh = res.items || [];
        if (append) {
          const exist = new Set(this.state.items.map((i) => i.id));
          const merged = fresh.filter((i) => !exist.has(i.id));
          appendedItems = merged;
          this.state.items = this.state.items.concat(merged);
          this.state.page = targetPage;
          this.state.hasMore = Boolean(res.hasMore && merged.length > 0);
        } else {
          this.state.items = fresh;
          this.state.hasMore = Boolean(res.hasMore);
        }
        this.state.listSource = res.source || "web";
        this.state.listNotice = res.fallbackNotice || "";
      } catch (err) {
        if (!append) {
          this.state.items = [];
          this.state.hasMore = false;
          this.state.listNotice = err.message || "加载失败";
        } else {
          appendFailed = true;
          this.toast(err.message || "加载下一页失败", "error");
        }
      } finally {
        if (this._listReqToken !== listToken) return;
        this.state.listLoading = false;
        this.state.listLoadingMore = false;
        if (append && this.state.view !== "notifications" && this.state.view !== "history") {
          if (!appendFailed && appendedItems.length > 0) this.appendListItems(appendedItems);
          this.renderLoadMore();
          this.updateListPager();
        } else {
          this.renderList(append);
        }
      }
    }

    async openProfile(uid, username = "", tab = "discussions", pushHistory = true) {
      const id = Number(uid);
      if (!id) return;
      this.closePopover();
      this.state.rightMode = "profile";
      this.state.mobileDetail = true;
      this.state.profile = {
        uid: id,
        username: username || `UID ${id}`,
        info: null,
        tab,
        page: 1,
        items: [],
        hasMore: false,
        loading: true,
        error: ""
      };
      if (pushHistory) this.pushURL(`/space/${id}`);
      this.rootEl.classList.toggle("mobile-detail", this.state.mobileDetail);
      this.renderDetail(false);

      const [infoRes] = await Promise.allSettled([
        ns.api.fetchUserInfo(id),
        this.loadProfileTab(tab, 1)
      ]);
      if (infoRes.status === "fulfilled" && infoRes.value && this.state.profile && this.state.profile.uid === id) {
        this.state.profile.info = infoRes.value;
        this.state.profile.username = infoRes.value.username || this.state.profile.username;
        this.renderDetail(true);
      }
    }

    async loadProfileTab(tab = "discussions", page = 1) {
      if (!this.state.profile) return;
      const uid = this.state.profile.uid;
      this.state.profile.tab = tab;
      this.state.profile.page = page;
      this.state.profile.error = "";
      if (tab === "readme") {
        this.state.profile.loading = false;
        this.state.profile.hasMore = false;
        this.renderDetail(false);
        return;
      }
      this.state.profile.loading = true;
      this.renderDetail(false);
      try {
        let res;
        if (tab === "comments") {
          res = await ns.api.fetchUserComments(uid, page);
        } else if (tab === "collections") {
          res = await ns.api.fetchCollections(page);
        } else {
          res = await ns.api.fetchUserDiscussions(uid, page);
        }
        if (this.state.profile && this.state.profile.uid === uid && this.state.profile.tab === tab) {
          this.state.profile.items = res.items || [];
          this.state.profile.hasMore = Boolean(res.hasMore);
        }
      } catch (err) {
        if (this.state.profile && this.state.profile.uid === uid) {
          this.state.profile.items = [];
          this.state.profile.error = err.message || "加载失败";
        }
      } finally {
        if (this.state.profile && this.state.profile.uid === uid) {
          this.state.profile.loading = false;
          this.renderDetail(false);
        }
      }
    }

    async loadPost(postId, page = 1, appendComments = false) {
      this.state.rightMode = "post";
      if (appendComments) {
        if (!this.state.post || this.state.postLoadingMore || this.state.postMaxLoadedPage >= this.state.post.totalPages) return;
        this.state.postLoadingMore = true;
        this.renderPostLoadMore();
        const nextPage = this.state.postMaxLoadedPage + 1;
        try {
          const next = await ns.api.fetchPost(postId, nextPage);
          const existFloors = new Set(this.state.post.comments.map((c) => c.floor));
          const opUidRef = Number(this.state.post.authorUID || 0);
          const opNameRef = String(this.state.post.author || "").trim();
          const added = (next.comments || [])
            .filter((c) => !existFloors.has(c.floor))
            .map((c) => {
              if (!c.isOP && ((opUidRef > 0 && Number(c.authorUID) === opUidRef) || (opNameRef && opNameRef !== "坛友" && c.author === opNameRef))) {
                return Object.assign({}, c, { isOP: true });
              }
              return c;
            });
          this.state.post.comments = this.state.post.comments.concat(added);
          this.state.post.totalPages = Math.max(this.state.post.totalPages, next.totalPages || nextPage);
          this.state.postMaxLoadedPage = nextPage;
          this.state.postPage = nextPage;
          this.renderDetail(true);
        } catch (err) {
          this.toast(err.message || "加载更多评论失败", "error");
        } finally {
          this.state.postLoadingMore = false;
          this.renderPostLoadMore();
        }
        return;
      }

      if (Number(postId) !== Number(this.state.postId)) {
        if (this.state.post && this.state.post.id && ns.extras) {
          ns.extras.recordRecentlyClosed(this.state.post, this.state.postPage || 1);
        }
        this.state.postFilter = "";
        this.state.postFilterOpen = false;
      }
      this.state.postId = Number(postId);
      this.state.postPage = Number(page) || 1;
      this.state.postMaxLoadedPage = this.state.postPage;
      this.state.postLoading = true;
      this.state.postError = "";
      this.state.mobileDetail = true;
      markVisited(postId);
      this.renderList(true);
      this.renderDetail(false);

      const reqToken = (this._postReqToken = (this._postReqToken || 0) + 1);
      const draftPromise = ns.getDraft(`reply:${postId}`).catch(() => "");
      const postPromise = ns.api.fetchPost(postId, page);
      this.state.replyText = "";

      draftPromise.then((draft) => {
        if (this._postReqToken !== reqToken || Number(this.state.postId) !== Number(postId)) return;
        if (draft && !this.state.replyText) {
          this.state.replyText = draft;
          const ta = this.rootEl.querySelector("#nsc-reply-input");
          if (ta && !ta.value) ta.value = draft;
        }
      });

      try {
        const post = await postPromise;
        if (this._postReqToken !== reqToken) return;
        if (post.user && post.user.signedIn && !this.state.user.signedIn) {
          this.state.user = Object.assign({}, this.state.user, post.user);
          this.renderSidebar();
          this.refreshSelfProfile();
        }
        this.state.post = post;
        this.state.postMaxLoadedPage = post.page || page;
        addHistory(post);
      } catch (err) {
        if (this._postReqToken !== reqToken) return;
        this.state.post = null;
        this.state.postError = err.message || "加载帖子失败";
      } finally {
        if (this._postReqToken !== reqToken) return;
        this.state.postLoading = false;
        this.renderDetail(false);
        this.hydrateLevelsForCurrentPost();
        if (this.state.targetFloor > 0) {
          const fl = this.state.targetFloor;
          this.state.targetFloor = 0;
          setTimeout(() => {
            const floorEl = this.rootEl.querySelector(`#nsc-floor-${fl}`);
            if (floorEl) {
              floorEl.scrollIntoView({ behavior: "smooth", block: "center" });
              floorEl.classList.remove("floor-pulse");
              void floorEl.offsetWidth;
              floorEl.classList.add("floor-pulse");
            }
          }, 80);
        }
      }
    }

    async markNotifRead(kind, rawId = 0, markAll = false) {
      let decremented = 0;
      let otherUnreadLeft = 0;
      if (this.state.view === "notifications" && this.state.notifTab === kind) {
        for (const it of this.state.items) {
          if (!it.read && (markAll || (rawId > 0 && Number(it.rawId) === Number(rawId)))) {
            it.read = true;
            decremented += 1;
          } else if (!it.read) {
            otherUnreadLeft += 1;
          }
        }
      }
      if (markAll) {
        this.state.unread[kind] = 0;
      } else if (decremented > 0) {
        this.state.unread[kind] = Math.max(0, Number(this.state.unread[kind] || 0) - decremented);
      }
      this.state.unread.total =
        Number(this.state.unread.reply || 0) +
        Number(this.state.unread.at || 0) +
        Number(this.state.unread.message || 0);
      this.renderSidebar();
      if (this.state.view === "notifications") this.renderList(true);

      try {
        const res = await ns.api.markNotificationsRead(kind, rawId > 0 ? [rawId] : [], markAll === true);
        // Only escalate to ?all=true when the user explicitly clicked "全部已读"
        if (markAll === true && res && res.success === false) {
          await ns.api.markNotificationsRead(kind, [], true);
        }
      } catch (_) {
        if (markAll === true) {
          try {
            await ns.api.markNotificationsRead(kind, [], true);
          } catch (__) {}
        }
      }
      await this.refreshUnread();
    }

    async hydrateLevelsForCurrentPost() {
      if (!this.state.post) return;
      const pid = Number(this.state.post.id || 0);
      const token = (this._lvHydrateToken = (this._lvHydrateToken || 0) + 1);
      const uids = new Set();
      if (this.state.post.authorUID) uids.add(this.state.post.authorUID);
      for (const c of this.state.post.comments || []) {
        if (c.authorUID) uids.add(c.authorUID);
      }
      const applyBadge = (uid, rank) => {
        this.shadow.querySelectorAll(`[data-uid-lv="${uid}"]`).forEach((el) => {
          el.textContent = `Lv${rank}`;
          el.className = lvBadgeClass(rank);
          el.style.display = "inline-flex";
        });
      };
      // Pass 1: apply cached user ranks instantaneously (0 network cost)
      const toFetch = [];
      for (const uid of uids) {
        const hit = ns.api._userCache && ns.api._userCache.get(Number(uid));
        if (hit && Date.now() - hit.at < 300000 && hit.data) {
          applyBadge(uid, hit.data.rank);
        } else {
          toFetch.push(uid);
        }
      }
      // Pass 2: cap uncached lookups to 8 per post & abort if user switched posts
      const limited = toFetch.slice(0, 8);
      if (!limited.length) return;
      await Promise.allSettled(
        limited.map(async (uid) => {
          if (this._lvHydrateToken !== token || !this.state.post || Number(this.state.post.id) !== pid) return;
          const info = await ns.api.fetchUserInfo(uid);
          if (!info || this._lvHydrateToken !== token || !this.state.post || Number(this.state.post.id) !== pid) return;
          applyBadge(uid, info.rank);
        })
      );
    }

    async openPost(postId, page = 1, floor = 0) {
      this.closePopover();
      this.state.replyQuote = null;
      this.state.replyPreview = false;
      const fl = Number(floor) || 0;
      if (fl > 0) this.state.targetFloor = fl;
      this.pushURL(`/post-${postId}-${page}${fl > 0 ? `#${fl}` : ""}`);
      await this.loadPost(postId, page, false);
    }

    async switchCategory(slug) {
      this.closePopover();
      this.state.view = "feed";
      this.state.category = ns.normalizeCategory(slug);
      this.state.page = 1;
      this.state.mobileDetail = false;
      this.pushURL(buildFeedPath(this.state.category, 1));
      this.renderSidebar();
      await this.loadList(false);
    }

    async toggleBlacklist(uid, name) {
      const id = Number(uid || 0);
      const nm = String(name || "").trim();
      if (!id && !nm) return;
      const list = Array.isArray(this.prefs.blacklist) ? this.prefs.blacklist.slice() : [];
      const idx = list.findIndex((b) => (id > 0 && Number(b.uid) === id) || (nm && String(b.name || "").toLowerCase() === nm.toLowerCase()));
      if (idx >= 0) {
        list.splice(idx, 1);
        this.prefs = await ns.savePrefs({ blacklist: list });
        this.toast(`已取消拉黑：${nm || `UID ${id}`}`, "info");
      } else {
        list.unshift({ uid: id, name: nm || `UID ${id}`, time: ns.beijingNowText() });
        this.prefs = await ns.savePrefs({ blacklist: list });
        this.toast(`已拉黑用户：${nm || `UID ${id}`}`, "success");
      }
      this.renderList(true);
      if (this.state.rightMode === "post" || this.state.rightMode === "profile") this.renderDetail(true);
      if (this.state.popover) this.renderPopover();
      if (this.state.modal && this.state.modal.type === "center") this.renderModal();
    }

    async saveFriendNote(uid, name, note) {
      const id = Number(uid || 0);
      const nm = String(name || "").trim();
      const list = Array.isArray(this.prefs.friends) ? this.prefs.friends.slice() : [];
      const idx = list.findIndex((f) => (id > 0 && Number(f.uid) === id) || (nm && String(f.name || "").toLowerCase() === nm.toLowerCase()));
      const entry = { uid: id, name: nm || `UID ${id}`, note: String(note || "").trim() || "关注", time: ns.beijingNowText() };
      if (idx >= 0) list[idx] = entry;
      else list.unshift(entry);
      this.prefs = await ns.savePrefs({ friends: list });
      this.toast(`已标记关注：${entry.name}`, "success");
      this.renderList(true);
      if (this.state.rightMode !== "empty") this.renderDetail(true);
      if (this.state.popover) this.renderPopover();
      if (this.state.modal && this.state.modal.type === "center") this.renderModal();
    }

    async removeFriend(uid, name) {
      const id = Number(uid || 0);
      const nm = String(name || "").trim().toLowerCase();
      const list = (Array.isArray(this.prefs.friends) ? this.prefs.friends : []).filter(
        (f) => !((id > 0 && Number(f.uid) === id) || (nm && String(f.name || "").toLowerCase() === nm))
      );
      this.prefs = await ns.savePrefs({ friends: list });
      this.toast("已取消关注标记", "info");
      this.renderList(true);
      if (this.state.rightMode !== "empty") this.renderDetail(true);
      if (this.state.popover) this.renderPopover();
      if (this.state.modal && this.state.modal.type === "center") this.renderModal();
    }

    openFilterCenter(tab = "keywords") {
      this.closePopover();
      this.state.modal = { type: "center", tab };
      this.renderModal();
    }

    openSettingsModal() {
      this.closePopover();
      this.state.modal = { type: "settings" };
      this.renderModal();
    }

    exportBackup() {
      const payload = {
        format: "nodeseek-desk-backup",
        version: ns.APP_VERSION || "2.4.0",
        exportedAt: new Date().toISOString(),
        prefs: this.prefs,
        localStorage: {
          nsx_visited_posts: readJSONLocal(VISITED_KEY, []),
          nsx_browsing_history: readJSONLocal(HISTORY_KEY, []),
          nodeseek_quick_reply: readJSONLocal(QUICK_REPLY_KEY, {}),
          nsc_custom_stickers_v1: readJSONLocal("nsc_custom_stickers_v1", [])
        }
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `nodeseek-desk-backup-${ns.beijingToday()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.toast("配置已导出为 JSON 备份", "success");
    }

    importBackup() {
      const fi = document.createElement("input");
      fi.type = "file";
      fi.accept = "application/json,.json";
      fi.onchange = () => {
        const file = fi.files && fi.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const parsed = JSON.parse(String(reader.result || ""));
            if (!parsed || typeof parsed !== "object" || !parsed.prefs) {
              throw new Error("备份文件格式不正确");
            }
            const next = await ns.savePrefs(parsed.prefs);
            const ls = parsed.localStorage || {};
            if (ls.nsx_visited_posts) {
              writeJSONLocal(VISITED_KEY, ls.nsx_visited_posts);
              invalidateVisitedCache();
            }
            if (ls.nsx_browsing_history) writeJSONLocal(HISTORY_KEY, ls.nsx_browsing_history);
            if (ls.nodeseek_quick_reply) writeJSONLocal(QUICK_REPLY_KEY, ls.nodeseek_quick_reply);
            if (ls.nsc_custom_stickers_v1) writeJSONLocal("nsc_custom_stickers_v1", ls.nsc_custom_stickers_v1);
            this.applyPrefs(next);
            this.toast("配置已成功还原", "success");
          } catch (err) {
            this.toast(err.message || "还原失败", "error");
          }
        };
        reader.readAsText(file, "utf-8");
      };
      fi.click();
    }

    async loadAllCollections() {
      if (this.state.colSearching) return;
      this.state.colSearching = true;
      this.state.colProgress = "正在拉取全部收藏页...";
      this.renderList(true);
      const all = [];
      const seen = new Set();
      let page = 1;
      try {
        while (page <= 30) {
          this.state.colProgress = `正在拉取收藏第 ${page} 页（已获 ${all.length} 条）...`;
          this.updateColProgressText();
          const res = await ns.api.fetchCollections(page);
          for (const it of res.items || []) {
            if (!seen.has(it.id)) {
              seen.add(it.id);
              all.push(it);
            }
          }
          if (!res.hasMore || !(res.items || []).length) break;
          page += 1;
        }
        this.state.items = all;
        this.state.hasMore = false;
        this.state.colAllLoaded = true;
        this.state.colProgress = `已拉取全部 ${all.length} 条收藏`;
        this.toast(`已拉取全部 ${all.length} 条收藏`, "success");
      } catch (err) {
        this.toast(err.message || "拉取全部收藏失败", "error");
      } finally {
        this.state.colSearching = false;
        this.renderList(false);
      }
    }

    updateColProgressText() {
      const el = this.rootEl.querySelector("#nsc-col-progress");
      if (el) el.textContent = this.state.colProgress || "";
    }

    async runCollectionBodySearch() {
      const q = String(this.state.colQuery || "").trim();
      if (!q) {
        this.state.colSnippets = {};
        this.renderList(false);
        return;
      }
      if (!this.state.colAllLoaded && this.state.hasMore) {
        await this.loadAllCollections();
      }
      const lq = q.toLowerCase();
      const cacheKey = "nsc_col_body_cache_v1";
      const cache = readJSONLocal(cacheKey, {}) || {};
      const items = this.state.items.slice();
      const snippets = {};
      this.state.colSearching = true;
      let done = 0;
      const total = items.length;
      const token = (this._colSearchToken = (this._colSearchToken || 0) + 1);

      const updateProgress = () => {
        this.state.colProgress = `正文检索 ${done} / ${total}...`;
        this.updateColProgressText();
      };
      updateProgress();

      const worker = async (queue) => {
        while (queue.length && this._colSearchToken === token) {
          const it = queue.shift();
          let bodyText = typeof cache[it.id] === "string" ? cache[it.id] : null;
          if (bodyText === null && !it.title.toLowerCase().includes(lq)) {
            try {
              const post = await ns.api.fetchPost(it.id, 1);
              const parsed = new DOMParser().parseFromString(`<div>${post.contentHTML || ""}</div>`, "text/html");
              const opText = ((parsed.body.firstChild && parsed.body.firstChild.textContent) || "").replace(/\s+/g, " ").trim();
              const commentText = (post.comments || [])
                .slice(0, 10)
                .map((c) => {
                  const cd = new DOMParser().parseFromString(`<div>${c.contentHTML || ""}</div>`, "text/html");
                  return ((cd.body.firstChild && cd.body.firstChild.textContent) || "").replace(/\s+/g, " ").trim();
                })
                .join(" ");
              bodyText = `${opText} ${commentText}`.slice(0, 6000);
              cache[it.id] = bodyText;
            } catch (_) {
              bodyText = "";
            }
          }
          if (bodyText) {
            const idx = bodyText.toLowerCase().indexOf(lq);
            if (idx >= 0) {
              const start = Math.max(0, idx - 26);
              const end = Math.min(bodyText.length, idx + q.length + 54);
              snippets[it.id] = (start > 0 ? "..." : "") + bodyText.slice(start, end) + (end < bodyText.length ? "..." : "");
            }
          }
          done += 1;
          updateProgress();
        }
      };

      const queue = items.slice();
      await Promise.all([worker(queue), worker(queue), worker(queue)]);
      if (this._colSearchToken !== token) return;

      // Keep cache compact (max 150 posts)
      const keys = Object.keys(cache);
      if (keys.length > 150) {
        for (const k of keys.slice(0, keys.length - 150)) delete cache[k];
      }
      writeJSONLocal(cacheKey, cache);

      this.state.colSnippets = snippets;
      this.state.colSearching = false;
      const matchedCount = items.filter((it) => it.title.toLowerCase().includes(lq) || snippets[it.id]).length;
      this.state.colProgress = `正文检索完成：匹配 ${matchedCount} / ${total} 条`;
      this.renderList(false);
    }

    renderHistListBodyOnly() {
      const listEl = this.rootEl.querySelector(".nsc-thread-list");
      if (!listEl) return;
      const visited = getVisitedSet();
      const myRank = this.state.user.signedIn && this.state.user.rank !== null ? Number(this.state.user.rank) : 99;
      const q = String(this.state.histQuery || "").trim();
      const lq = q.toLowerCase();
      const visible = lq
        ? this.state.items.filter((it) => {
            if (String(it.title || "").toLowerCase().includes(lq)) return true;
            if (this.state.histMode === "body" && this.state.histSnippets && this.state.histSnippets[it.id]) return true;
            return false;
          })
        : this.state.items;
      listEl.innerHTML = visible.length
        ? visible.map((it) => this.buildThreadItemHTML(it, visited, myRank, q, this.state.histSnippets)).join("")
        : `<div class="nsc-empty" style="height:220px"><p style="margin:0">${lq ? "没有匹配的历史记录" : "暂无内容"}</p></div>`;
    }

    async runHistoryBodySearch() {
      const q = String(this.state.histQuery || "").trim();
      if (!q) {
        this.state.histSnippets = {};
        this.renderList(false);
        return;
      }
      const lq = q.toLowerCase();
      const cacheKey = "nsc_col_body_cache_v1";
      const cache = readJSONLocal(cacheKey, {}) || {};
      const items = this.state.items.slice();
      const snippets = {};
      this.state.histSearching = true;
      let done = 0;
      const total = items.length;
      const token = (this._histSearchToken = (this._histSearchToken || 0) + 1);
      const updateProgress = () => {
        this.state.histProgress = `正文检索 ${done} / ${total}...`;
        const el = this.rootEl.querySelector("#nsc-hist-progress");
        if (el) el.textContent = this.state.histProgress;
      };
      updateProgress();

      const worker = async (queue) => {
        while (queue.length && this._histSearchToken === token) {
          const it = queue.shift();
          let bodyText = typeof cache[it.id] === "string" ? cache[it.id] : null;
          if (bodyText === null && !String(it.title || "").toLowerCase().includes(lq)) {
            try {
              const post = await ns.api.fetchPost(it.id, 1);
              const parsed = new DOMParser().parseFromString(`<div>${post.contentHTML || ""}</div>`, "text/html");
              const opText = ((parsed.body.firstChild && parsed.body.firstChild.textContent) || "").replace(/\s+/g, " ").trim();
              const commentText = (post.comments || [])
                .slice(0, 10)
                .map((c) => {
                  const cd = new DOMParser().parseFromString(`<div>${c.contentHTML || ""}</div>`, "text/html");
                  return ((cd.body.firstChild && cd.body.firstChild.textContent) || "").replace(/\s+/g, " ").trim();
                })
                .join(" ");
              bodyText = `${opText} ${commentText}`.slice(0, 6000);
              cache[it.id] = bodyText;
            } catch (_) {
              bodyText = "";
            }
          }
          if (bodyText) {
            const idx = bodyText.toLowerCase().indexOf(lq);
            if (idx >= 0) {
              const start = Math.max(0, idx - 26);
              const end = Math.min(bodyText.length, idx + q.length + 54);
              snippets[it.id] = (start > 0 ? "..." : "") + bodyText.slice(start, end) + (end < bodyText.length ? "..." : "");
            }
          }
          done += 1;
          updateProgress();
        }
      };

      const queue = items.slice();
      await Promise.all([worker(queue), worker(queue), worker(queue)]);
      if (this._histSearchToken !== token) return;

      const keys = Object.keys(cache);
      if (keys.length > 200) {
        for (const k of keys.slice(0, keys.length - 200)) delete cache[k];
      }
      writeJSONLocal(cacheKey, cache);

      this.state.histSnippets = snippets;
      this.state.histSearching = false;
      const matchedCount = items.filter((it) => String(it.title || "").toLowerCase().includes(lq) || snippets[it.id]).length;
      this.state.histProgress = `正文检索完成：匹配 ${matchedCount} / ${total} 条`;
      this.renderList(false);
    }

    highlightText(text, query) {
      const safe = esc(text);
      const q = String(query || "").trim();
      if (!q) return safe;
      const escapedQ = esc(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return safe.replace(new RegExp(`(${escapedQ})`, "gi"), '<mark class="nsc-match-mark">$1</mark>');
    }

    async handleToggleTheme() {
      const order = ["dark", "light", "system"];
      const nextTheme = order[(order.indexOf(this.prefs.theme) + 1) % order.length];
      let nextPalette = this.prefs.palette || "charcoal";
      if (nextTheme === "dark" && (nextPalette === "paper" || nextPalette === "mist")) nextPalette = "charcoal";
      else if (nextTheme === "light" && (nextPalette === "charcoal" || nextPalette === "obsidian")) nextPalette = "paper";
      this.prefs = await ns.savePrefs({ theme: nextTheme, palette: nextPalette });
      this.syncTheme(nextTheme);
      this.renderSidebar();
      const label = nextTheme === "system" ? "跟随系统" : nextTheme === "light" ? "浅色" : "深色";
      this.toast(`主题已切换：${label}`, "info");
    }

    async handleToggleSidebar() {
      const next = !this.prefs.sidebarCollapsed;
      this.prefs = await ns.savePrefs({ sidebarCollapsed: next });
      this.rootEl.classList.toggle("sidebar-collapsed", next);
      this.renderDetail(true);
    }

    async handleToggleListCol() {
      const next = !this.prefs.listCollapsed;
      this.prefs = await ns.savePrefs({ listCollapsed: next });
      this.syncListLayout();
      this.renderDetail(true);
    }

    handlePointerDown(e) {
      const handle = e.target.closest(".nsc-resize-handle");
      if (!handle) {
        // Start prefetching immediately on press-down (~80-120ms head start before click, zero sweep noise)
        if (ns.api && ns.api.prefetchPost) {
          const item = e.target.closest(".nsc-thread-item[data-id]");
          if (item && item.dataset.notifKind !== "message") {
            const id = Number(item.dataset.id || 0);
            if (id) {
              this._lastPrefetchId = id;
              ns.api.prefetchPost(id, Number(item.dataset.page || 1));
            }
          }
        }
        return;
      }
      e.preventDefault();
      const startX = e.clientX;
      const startW = Math.max(240, Math.min(500, Number(this.prefs.listWidth) || 320));
      let curW = startW;
      this.rootEl.classList.add("is-resizing");
      const onMove = (ev) => {
        curW = Math.max(240, Math.min(500, Math.round(startW + (ev.clientX - startX))));
        this.rootEl.style.setProperty("--list-w", `${curW}px`);
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        this.rootEl.classList.remove("is-resizing");
        if (curW !== startW) {
          ns.savePrefs({ listWidth: curW }).then((p) => {
            this.prefs = p;
          });
        }
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    }

    handleDblClick(e) {
      if (e.target.closest(".nsc-resize-handle")) {
        ns.savePrefs({ listWidth: 320 }).then((p) => {
          this.prefs = p;
          this.syncListLayout();
          this.toast("列表宽度已重置为 320px", "info");
        });
      }
    }

    handlePointerOver(e) {
      if (!ns.api) return;
      const navBtn = e.target.closest(".nsc-nav-item[data-cat]");
      if (navBtn && ns.api.prefetchFeed) {
        const cat = navBtn.dataset.cat;
        if (cat && cat !== this._lastPrefetchCat) {
          if (this._catPrefetchTimer) clearTimeout(this._catPrefetchTimer);
          this._catPrefetchTimer = setTimeout(() => {
            this._lastPrefetchCat = cat;
            ns.api.prefetchFeed(cat, 1, this.prefs.sourceMode, this.prefs.feedTimeSort || "reply");
          }, 80);
        }
        return;
      }
      if (!ns.api.prefetchPost) return;
      const item = e.target.closest(".nsc-thread-item[data-id]");
      if (!item || item.dataset.notifKind === "message") return;
      const id = Number(item.dataset.id || 0);
      if (!id || id === this._lastPrefetchId) return;
      if (this._prefetchTimer) clearTimeout(this._prefetchTimer);
      this._prefetchTimer = setTimeout(() => {
        this._lastPrefetchId = id;
        ns.api.prefetchPost(id, Number(item.dataset.page || 1));
      }, 65);
    }

    handlePointerOut(e) {
      const navBtn = e.target.closest(".nsc-nav-item[data-cat]");
      if (navBtn) {
        const rel = e.relatedTarget;
        if (!rel || !navBtn.contains(rel)) {
          if (this._catPrefetchTimer) {
            clearTimeout(this._catPrefetchTimer);
            this._catPrefetchTimer = null;
          }
          this._lastPrefetchCat = "";
        }
        return;
      }
      const item = e.target.closest(".nsc-thread-item[data-id]");
      if (!item) return;
      const rel = e.relatedTarget;
      if (rel && item.contains(rel)) return;
      if (this._prefetchTimer) {
        clearTimeout(this._prefetchTimer);
        this._prefetchTimer = null;
      }
      this._lastPrefetchId = 0;
    }

    isComposerShouldStayOpen() {
      return Boolean(
        this.state.replyText.trim() ||
          this.state.replyQuote ||
          this.state.replyPreview ||
          this.state.replySending ||
          (this.state.popover && (this.state.popover.type === "sticker-picker" || this.state.popover.type === "quick-reply"))
      );
    }

    handleFocusIn(e) {
      if (e.target && e.target.closest("#nsc-composer-box")) {
        if (this._composerCollapseTimer) {
          clearTimeout(this._composerCollapseTimer);
          this._composerCollapseTimer = null;
        }
        if (!this.state.composerExpanded) {
          this.state.composerExpanded = true;
          this.renderComposerState();
          const ta = this.rootEl.querySelector("#nsc-reply-input");
          if (ta) {
            ta.focus();
            const len = ta.value.length;
            ta.setSelectionRange(len, len);
          }
        }
      }
    }

    handleFocusOut(e) {
      if (!e.target || !e.target.closest("#nsc-composer-box")) return;
      if (this._composerCollapseTimer) clearTimeout(this._composerCollapseTimer);
      this._composerCollapseTimer = setTimeout(() => {
        const active = this.shadow.activeElement;
        if (active && active.closest && active.closest("#nsc-composer-box")) return;
        if (this.isComposerShouldStayOpen()) return;
        if (this.state.composerExpanded) {
          this.state.composerExpanded = false;
          this.renderComposerState();
        }
      }, 180);
    }

    handleDragOver(e) {
      const box = e.target.closest("#nsc-composer-box");
      if (!box) return;
      const types = (e.dataTransfer && e.dataTransfer.types) || [];
      if (Array.from(types).includes("Files")) {
        e.preventDefault();
        box.classList.add("is-dragover");
        if (!this.state.composerExpanded) {
          this.state.composerExpanded = true;
          this.renderComposerState();
        }
      }
    }

    handleDragLeave(e) {
      const box = e.target.closest("#nsc-composer-box");
      if (!box) return;
      if (e.relatedTarget && box.contains(e.relatedTarget)) return;
      box.classList.remove("is-dragover");
    }

    async handleDrop(e) {
      const box = e.target.closest("#nsc-composer-box");
      if (!box) return;
      box.classList.remove("is-dragover");
      const imgFile = this.extractImageFile(e.dataTransfer);
      if (!imgFile) return;
      e.preventDefault();
      try {
        const md = await this.uploadImageFile(imgFile);
        if (md) {
          this.state.composerExpanded = true;
          let ta = this.rootEl.querySelector("#nsc-reply-input");
          if (!ta) {
            this.renderComposerState();
            ta = this.rootEl.querySelector("#nsc-reply-input");
          }
          if (ta) this.insertAtTextarea(ta, `\n${md}\n`);
          else {
            this.state.replyText = `${this.state.replyText}\n${md}\n`;
            ns.saveDraft(`reply:${this.state.postId}`, this.state.replyText);
          }
        }
      } catch (err) {
        this.toast(err.message || "图片上传失败", "error");
      }
    }

    async handleToggleCollect() {
      if (!this.state.post) return;
      if (!this.state.user.signedIn) {
        this.toast("请先登录 NodeSeek 账号", "error");
        return;
      }
      const nextAdd = !this.state.post.collected;
      try {
        await ns.api.toggleCollection(this.state.post.id, nextAdd);
        this.state.post.collected = nextAdd;
        const curCnt = Number(this.state.post.collectionCount || 0);
        this.state.post.collectionCount = Math.max(0, curCnt + (nextAdd ? 1 : -1));
        this.toast(nextAdd ? "已加入官方收藏" : "已取消收藏", "success");
        this.renderDetail(true);
      } catch (err) {
        this.toast(err.message || "收藏操作失败", "error");
      }
    }

    async handleSendReply() {
      if (!this.state.post || this.state.replySending) return;
      if (!this.state.user.signedIn) {
        this.toast("请先切回原站登录账号后再回复", "error");
        return;
      }
      let content = this.state.replyText.trim();
      if (!content) {
        this.toast("请输入回复内容", "info");
        return;
      }
      if (this.state.replyQuote) {
        content = `> @${this.state.replyQuote.author} (#${this.state.replyQuote.floor})\n\n${content}`;
      }
      this.state.replySending = true;
      this.renderComposerState();
      try {
        await ns.api.createComment(this.state.post.id, content);
        const replyPid = Number(this.state.post.id);
        const maxLoadedFloor = (this.state.post.comments || []).reduce((mx, c) => Math.max(mx, Number(c.floor || 0)), 0);
        const estFloor = Math.max(maxLoadedFloor, Number(this.state.post.replies || 0)) + 1;
        if (ns.tradeTools) {
          ns.tradeTools.recordMyReply(replyPid, estFloor);
          const lucky = ns.tradeTools.parseLuckyLinkFromText(this.state.post.opMarkdown || this.state.post.contentHTML || "");
          if (lucky && lucky.postId === replyPid) {
            ns.tradeTools.upsertLuckyRecord({
              postId: replyPid,
              title: this.state.post.title || `抽奖帖 #${replyPid}`,
              role: "participant",
              time: lucky.time,
              count: lucky.count,
              start: lucky.start,
              dedupe: lucky.dedupe
            });
          }
        }
        this.state.replyText = "";
        this.state.replyQuote = null;
        this.state.replyPreview = false;
        this.state.composerExpanded = false;
        await ns.saveDraft(`reply:${this.state.post.id}`, "");
        this.toast("回复已发布", "success");
        await this.loadPost(this.state.post.id, this.state.post.totalPages || this.state.postPage, false);
        const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      } catch (err) {
        this.toast(err.message || "回复发送失败", "error");
      } finally {
        this.state.replySending = false;
        this.renderComposerState();
      }
    }

    async uploadImageFile(file) {
      if (!file) return null;
      const apiKey = String(this.prefs.nodeImageKey || "").trim();
      const loadingToast = this.toast(apiKey ? "正在上传图片到 NodeImage..." : "正在自动连接 NodeImage 上传图片...", "info", true);
      let res;
      try {
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = String(reader.result || "");
            const idx = dataUrl.indexOf(",");
            resolve(idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl);
          };
          reader.onerror = () => reject(new Error("读取图片失败"));
          reader.readAsDataURL(file);
        });
        const ext = ((file.type && file.type.split("/")[1]) || "png").replace(/[^a-z0-9]/gi, "").toLowerCase() || "png";
        const safeName = file.name && /\.[a-z0-9]+$/i.test(file.name) ? file.name : `paste-${Date.now()}.${ext === "jpeg" ? "jpg" : ext}`;
        res = await ns.sendMessage({
          type: "NSC_UPLOAD_IMAGE",
          payload: {
            apiKey,
            base64,
            mime: file.type || "image/png",
            filename: safeName
          }
        });
      } finally {
        if (loadingToast && loadingToast.remove) loadingToast.remove();
      }
      if (!res || !res.ok) {
        const msg = (res && res.error) || "图片上传失败";
        if (/401|403|登录|api\s*key|unauth/i.test(msg)) {
          throw new Error("未检测到 NodeImage 登录态，请先打开 nodeimage.com 登录或在「设置」中点自动获取/填写 API Key");
        }
        throw new Error(msg);
      }
      if (res.data && res.data.apiKey && res.data.apiKey !== apiKey) {
        this.prefs = await ns.savePrefs({ nodeImageKey: res.data.apiKey });
      }
      this.toast("图片已上传到 NodeImage", "success");
      return res.data.markdown;
    }

    async fetchAndSaveNodeImageKey(updateInput = false) {
      this.toast("正在从 NodeImage 登录态获取 API Key...", "info");
      const res = await ns.sendMessage({ type: "NSC_FETCH_NODEIMAGE_KEY" });
      if (!res || !res.ok || !res.apiKey) {
        throw new Error((res && res.error) || "获取失败，请确认已在浏览器登录 nodeimage.com");
      }
      this.prefs = await ns.savePrefs({ nodeImageKey: res.apiKey });
      if (updateInput) {
        const inp = this.modalHost.querySelector("#nsc-set-nodeimage");
        if (inp) inp.value = res.apiKey;
      }
      this.toast("已自动获取并保存 NodeImage API Key", "success");
      return res.apiKey;
    }

    extractImageFile(dt) {
      if (!dt) return null;
      const items = Array.from(dt.items || []);
      for (const it of items) {
        if (it && it.kind === "file" && it.type && it.type.startsWith("image/")) {
          const f = it.getAsFile();
          if (f) return f;
        }
      }
      const files = Array.from(dt.files || []);
      for (const f of files) {
        if (f && ((f.type && f.type.startsWith("image/")) || /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(f.name || ""))) {
          return f;
        }
      }
      return null;
    }

    pushMdHistory(ta) {
      if (!ta || !ta.id) return;
      if (!this._mdHist) this._mdHist = new Map();
      let st = this._mdHist.get(ta.id);
      if (!st) {
        st = { undo: [], redo: [] };
        this._mdHist.set(ta.id, st);
      }
      const snap = {
        value: ta.value,
        start: typeof ta.selectionStart === "number" ? ta.selectionStart : ta.value.length,
        end: typeof ta.selectionEnd === "number" ? ta.selectionEnd : ta.value.length
      };
      const top = st.undo[st.undo.length - 1];
      if (!top || top.value !== snap.value) {
        st.undo.push(snap);
        if (st.undo.length > 80) st.undo.shift();
        st.redo = [];
      }
    }

    setTextareaState(ta, value, start, end) {
      if (!ta) return;
      ta.value = value;
      ta.focus();
      const s = Math.max(0, Math.min(value.length, start));
      const e = Math.max(s, Math.min(value.length, end));
      ta.selectionStart = s;
      ta.selectionEnd = e;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }

    applyMdFormat(ta, fmt) {
      if (!ta) return;
      if (!this._mdHist) this._mdHist = new Map();
      const st = this._mdHist.get(ta.id) || { undo: [], redo: [] };
      this._mdHist.set(ta.id, st);

      if (fmt === "undo") {
        if (!st.undo.length) return;
        const cur = {
          value: ta.value,
          start: typeof ta.selectionStart === "number" ? ta.selectionStart : ta.value.length,
          end: typeof ta.selectionEnd === "number" ? ta.selectionEnd : ta.value.length
        };
        const prev = st.undo.pop();
        st.redo.push(cur);
        this.setTextareaState(ta, prev.value, prev.start, prev.end);
        return;
      }
      if (fmt === "redo") {
        if (!st.redo.length) return;
        const cur = {
          value: ta.value,
          start: typeof ta.selectionStart === "number" ? ta.selectionStart : ta.value.length,
          end: typeof ta.selectionEnd === "number" ? ta.selectionEnd : ta.value.length
        };
        const next = st.redo.pop();
        st.undo.push(cur);
        this.setTextareaState(ta, next.value, next.start, next.end);
        return;
      }

      this.pushMdHistory(ta);
      const val = ta.value;
      const start = typeof ta.selectionStart === "number" ? ta.selectionStart : val.length;
      const end = typeof ta.selectionEnd === "number" ? ta.selectionEnd : val.length;
      const sel = val.slice(start, end);
      const before = val.slice(0, start);
      const after = val.slice(end);

      const toggleWrap = (marker, placeholder) => {
        const len = marker.length;
        // Already wrapped outside selection
        if (before.endsWith(marker) && after.startsWith(marker)) {
          const nextVal = before.slice(0, -len) + sel + after.slice(len);
          this.setTextareaState(ta, nextVal, start - len, end - len);
          return;
        }
        // Already wrapped inside selection
        if (sel.length >= len * 2 && sel.startsWith(marker) && sel.endsWith(marker)) {
          const inner = sel.slice(len, -len);
          this.setTextareaState(ta, before + inner + after, start, start + inner.length);
          return;
        }
        const text = sel || placeholder;
        const nextVal = before + marker + text + marker + after;
        this.setTextareaState(ta, nextVal, start + len, start + len + text.length);
      };

      const prefixSelectedLines = (fn) => {
        const lineStart = before.lastIndexOf("\n") + 1;
        const nextNl = after.indexOf("\n");
        const lineEnd = nextNl === -1 ? val.length : end + nextNl;
        const block = val.slice(lineStart, lineEnd);
        const lines = block.split("\n");
        const nextBlock = fn(lines).join("\n");
        const nextVal = val.slice(0, lineStart) + nextBlock + val.slice(lineEnd);
        this.setTextareaState(ta, nextVal, lineStart, lineStart + nextBlock.length);
      };

      switch (fmt) {
        case "bold":
          toggleWrap("**", "粗体文字");
          break;
        case "italic":
          toggleWrap("*", "斜体文字");
          break;
        case "strike":
          toggleWrap("~~", "删除线文字");
          break;
        case "inline-code":
          toggleWrap("`", "code");
          break;
        case "code-block": {
          const text = sel || "// 代码内容";
          const padBefore = before && !before.endsWith("\n") ? "\n" : "";
          const padAfter = after && !after.startsWith("\n") ? "\n" : "";
          const ins = `${padBefore}\`\`\`\n${text}\n\`\`\`${padAfter}`;
          const codeStart = start + padBefore.length + 4;
          this.setTextareaState(ta, before + ins + after, codeStart, codeStart + text.length);
          break;
        }
        case "heading":
          prefixSelectedLines((lines) =>
            lines.map((l) => {
              if (/^###\s+/.test(l)) return l.replace(/^###\s+/, "# ");
              if (/^##\s+/.test(l)) return l.replace(/^##\s+/, "### ");
              if (/^#\s+/.test(l)) return l.replace(/^#\s+/, "");
              return `## ${l || "标题"}`;
            })
          );
          break;
        case "ul":
          prefixSelectedLines((lines) => {
            const allList = lines.every((l) => /^[-*]\s+/.test(l) || !l.trim());
            return lines.map((l) => (allList ? l.replace(/^[-*]\s+/, "") : `- ${l.replace(/^[-*]\s+/, "")}`));
          });
          break;
        case "ol":
          prefixSelectedLines((lines) => {
            const allOl = lines.every((l) => /^\d+\.\s+/.test(l) || !l.trim());
            return lines.map((l, i) => (allOl ? l.replace(/^\d+\.\s+/, "") : `${i + 1}. ${l.replace(/^\d+\.\s+/, "")}`));
          });
          break;
        case "quote":
          prefixSelectedLines((lines) => {
            const allQ = lines.every((l) => /^>\s?/.test(l) || !l.trim());
            return lines.map((l) => (allQ ? l.replace(/^>\s?/, "") : `> ${l}`));
          });
          break;
        case "callout": {
          const text = sel || "在这里输入提示内容";
          const padBefore = before && !before.endsWith("\n") ? "\n" : "";
          const ins = `${padBefore}> [!note] 提示\n> ${text}\n`;
          const innerStart = start + padBefore.length + "> [!note] 提示\n> ".length;
          this.setTextareaState(ta, before + ins + after, innerStart, innerStart + text.length);
          break;
        }
        case "link": {
          const isURL = /^https?:\/\/\S+$/i.test(sel.trim());
          if (isURL) {
            const ins = `[链接文字](${sel.trim()})`;
            this.setTextareaState(ta, before + ins + after, start + 1, start + 5);
          } else {
            const text = sel || "链接文字";
            const ins = `[${text}](https://)`;
            const urlStart = start + text.length + 3;
            this.setTextareaState(ta, before + ins + after, urlStart, urlStart + 8);
          }
          break;
        }
        case "table": {
          const padBefore = before && !before.endsWith("\n") ? "\n\n" : "";
          const tpl = `${padBefore}| 列1 | 列2 | 列3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |\n`;
          this.setTextareaState(ta, before + tpl + after, start + padBefore.length + 2, start + padBefore.length + 4);
          break;
        }
        case "hr": {
          const padBefore = before && !before.endsWith("\n") ? "\n\n" : before.endsWith("\n\n") ? "" : "\n";
          const tpl = `${padBefore}---\n\n`;
          this.setTextareaState(ta, before + tpl + after, start + tpl.length, start + tpl.length);
          break;
        }
        case "clear": {
          const cleaned = sel
            .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*]\s+|\d+\.\s+)/gm, "")
            .replace(/\*\*(.*?)\*\*/g, "$1")
            .replace(/~~(.*?)~~/g, "$1")
            .replace(/\*(.*?)\*/g, "$1")
            .replace(/`([^`\n]+)`/g, "$1");
          if (sel) {
            this.setTextareaState(ta, before + cleaned + after, start, start + cleaned.length);
          } else {
            this.toast("请先选中要清除格式的文字", "info");
          }
          break;
        }
      }
    }

    buildMdToolbarHTML(targetId, textVal = "") {
      const btn = (fmt, title, iconHTML) =>
        `<button type="button" class="nsc-md-btn" data-modal-action="md-fmt" data-target="${targetId}" data-fmt="${fmt}" title="${title}">${iconHTML}</button>`;
      const len = String(textVal || "").length;
      return `
        <div class="nsc-md-toolbar" role="toolbar" aria-label="Markdown 工具栏">
          ${btn("bold", "加粗 (Ctrl+B)", I.bold(13))}
          ${btn("italic", "斜体 (Ctrl+I)", I.italic(13))}
          ${btn("strike", "删除线 (Ctrl+Shift+X)", I.strike(13))}
          ${btn("heading", "标题（循环 H2/H3/H1）", I.heading(13))}
          <span class="nsc-md-sep"></span>
          ${btn("ul", "无序列表", I.listUl(13))}
          ${btn("ol", "有序列表", I.listOl(13))}
          ${btn("quote", "引用", I.quote(13))}
          ${btn("callout", "插入 Callout 提示框", '<span class="nsc-mono" style="font-size:11px;font-weight:600">!</span>')}
          <span class="nsc-md-sep"></span>
          ${btn("link", "超链接 (Ctrl+K)", I.link(13))}
          ${btn("inline-code", "行内代码", I.code(13))}
          ${btn("code-block", "代码块", '<span class="nsc-mono" style="font-size:10px;font-weight:600">{}</span>')}
          ${btn("table", "插入表格", I.table(13))}
          ${btn("hr", "分割线", I.hr(13))}
          <span class="nsc-md-sep"></span>
          ${btn("undo", "撤销 (Ctrl+Z)", I.undo(13))}
          ${btn("redo", "重做 (Ctrl+Y)", I.redo(13))}
          ${btn("clear", "清除选中文字格式", I.eraser(13))}
          <span class="nsc-word-count" id="${targetId}-count">${len} 字</span>
        </div>
      `;
    }

    insertAtTextarea(textarea, snippet) {
      if (!textarea) return;
      this.pushMdHistory(textarea);
      const start = typeof textarea.selectionStart === "number" ? textarea.selectionStart : textarea.value.length;
      const end = typeof textarea.selectionEnd === "number" ? textarea.selectionEnd : textarea.value.length;
      const next = textarea.value.slice(0, start) + snippet + textarea.value.slice(end);
      this.setTextareaState(textarea, next, start + snippet.length, start + snippet.length);
    }

    openPopover(popoverData) {
      if (
        this.state.popover &&
        this.state.popover.type === popoverData.type &&
        this.state.popover.uid === popoverData.uid
      ) {
        this.closePopover();
        return;
      }
      this.state.popover = popoverData;
      this.renderPopover();
      if (popoverData.type === "user" && popoverData.uid) {
        ns.api.fetchUserInfo(popoverData.uid).then((info) => {
          if (info && this.state.popover && this.state.popover.type === "user" && this.state.popover.uid === popoverData.uid) {
            this.state.popover.info = info;
            this.renderPopover();
          }
        });
      }
      if (popoverData.type === "self" && this.state.user.signedIn && this.state.user.uid) {
        ns.api.fetchUserInfo(this.state.user.uid).then((info) => {
          if (info) {
            this.state.user = Object.assign({}, this.state.user, info, { signedIn: true });
            this.renderSidebar();
            if (this.state.popover && this.state.popover.type === "self") this.renderPopover();
          }
        });
      }
    }

    closePopover() {
      if (!this.state.popover) return;
      this.state.popover = null;
      this.popoverHost.innerHTML = "";
    }

    handleOutsideClick(e) {
      if (!this.state.popover) return;
      if (e.target.closest(".nsc-popover") || e.target.closest("[data-popover-trigger]")) return;
      this.closePopover();
    }

    handleKeyDown(e) {
      if (e.key === "Escape") {
        if (this.state.popover) {
          this.closePopover();
          return;
        }
        if (this.state.modal) {
          this.state.modal = null;
          this.renderModal();
        }
        return;
      }
      if (this.state.modal && this.state.modal.type === "lightbox") {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          this.stepLightbox(-1);
          return;
        }
        if (e.key === "ArrowRight") {
          e.preventDefault();
          this.stepLightbox(1);
          return;
        }
        if (e.key === "+" || e.key === "=") {
          e.preventDefault();
          this.zoomLightbox(0.25);
          return;
        }
        if (e.key === "-") {
          e.preventDefault();
          this.zoomLightbox(-0.25);
          return;
        }
        if (e.key === "0") {
          e.preventDefault();
          this.resetLightboxZoom();
          return;
        }
      }
      const active = this.shadow.activeElement;
      const isTyping = active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT");
      const isMdEditor = active && (active.id === "nsc-reply-input" || active.id === "nsc-new-content" || active.id === "nsc-edit-content");
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && active && active.id === "nsc-dm-reply-input") {
        e.preventDefault();
        this.handleSendDMReply();
        return;
      }
      if (active && active.id === "nsc-lk-import-inp" && e.key === "Enter") {
        e.preventDefault();
        const addBtn = this.modalHost.querySelector('[data-modal-action="lucky-import-manual"]');
        if (addBtn) addBtn.click();
        return;
      }
      if (active && active.id === "nsc-lk-note-inp") {
        if (e.key === "Enter") {
          e.preventDefault();
          const saveBtn = this.modalHost.querySelector('[data-modal-action="lucky-save-note"]');
          if (saveBtn) saveBtn.click();
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          const cancelBtn = this.modalHost.querySelector('[data-modal-action="lucky-cancel-note"]');
          if (cancelBtn) cancelBtn.click();
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && isMdEditor) {
        const lk = e.key.toLowerCase();
        if (lk === "b") {
          e.preventDefault();
          this.applyMdFormat(active, "bold");
          return;
        }
        if (lk === "i") {
          e.preventDefault();
          this.applyMdFormat(active, "italic");
          return;
        }
        if (e.shiftKey && lk === "x") {
          e.preventDefault();
          this.applyMdFormat(active, "strike");
          return;
        }
        if (lk === "k") {
          e.preventDefault();
          this.applyMdFormat(active, "link");
          return;
        }
        if (lk === "z" && !e.shiftKey) {
          const st = this._mdHist && this._mdHist.get(active.id);
          if (st && st.undo.length) {
            e.preventDefault();
            this.applyMdFormat(active, "undo");
            return;
          }
        }
        if ((lk === "y" || (lk === "z" && e.shiftKey))) {
          const st = this._mdHist && this._mdHist.get(active.id);
          if (st && st.redo.length) {
            e.preventDefault();
            this.applyMdFormat(active, "redo");
            return;
          }
        }
        if (e.key === "Enter") {
          e.preventDefault();
          if (active.id === "nsc-reply-input") this.handleSendReply();
          else if (active.id === "nsc-new-content") {
            const sub = this.modalHost.querySelector('[data-modal-action="submit-new-post"]');
            if (sub) sub.click();
          } else if (active.id === "nsc-edit-content") {
            const sub = this.modalHost.querySelector('[data-modal-action="submit-edit-post"]');
            if (sub) sub.click();
          }
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        this.openSearchModal();
        return;
      }
      if (e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        this.openNewPostModal();
        return;
      }
      if (e.altKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        this.onSwitchOriginal();
        return;
      }
      if (e.altKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        this.handleToggleListCol();
        return;
      }

      if (!isTyping && !this.state.modal) {
        if (e.key === "/") {
          e.preventDefault();
          this.openSearchModal();
        } else if (e.key.toLowerCase() === "r") {
          e.preventDefault();
          this.state.page = 1;
          if (ns.api.invalidateFeed) ns.api.invalidateFeed();
          this.loadList(false, true);
          if (this.state.rightMode === "post" && this.state.postId) {
            if (ns.api.invalidatePost) ns.api.invalidatePost(this.state.postId);
            this.loadPost(this.state.postId, 1, false);
          }
        } else if (e.key.toLowerCase() === "j" || e.key.toLowerCase() === "k") {
          const items = (this.state.items || []).filter((it) => it && (it.id || it.postId));
          if (!items.length) return;
          e.preventDefault();
          const curId = Number(this.state.postId || 0);
          const idx = items.findIndex((it) => Number(it.id || it.postId) === curId);
          const dir = e.key.toLowerCase() === "j" ? 1 : -1;
          const nextIdx = idx === -1 ? (dir > 0 ? 0 : items.length - 1) : Math.max(0, Math.min(items.length - 1, idx + dir));
          const target = items[nextIdx];
          if (target) {
            const tid = Number(target.id || target.postId);
            const tpage = Number(target.page || 1);
            this.openPost(tid, tpage);
            const row = this.rootEl.querySelector(`.nsc-thread-item[data-id="${tid}"]`);
            if (row) row.scrollIntoView({ block: "nearest" });
          }
        } else if (e.key === "[" && this.state.page > 1 && this.state.view !== "notifications" && this.state.view !== "history") {
          e.preventDefault();
          this.state.page -= 1;
          if (this.state.view === "feed") this.pushURL(buildFeedPath(this.state.category, this.state.page));
          this.loadList(false);
        } else if (e.key === "]" && this.state.hasMore && this.state.view !== "notifications" && this.state.view !== "history") {
          e.preventDefault();
          this.state.page += 1;
          if (this.state.view === "feed") this.pushURL(buildFeedPath(this.state.category, this.state.page));
          this.loadList(false);
        } else if (e.key === "g" && !e.shiftKey) {
          const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
          if (scroller) {
            e.preventDefault();
            scroller.scrollTo({ top: 0, behavior: "smooth" });
          }
        } else if (e.key === "G" && e.shiftKey) {
          const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
          if (scroller) {
            e.preventDefault();
            scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" });
          }
        }
      }
    }

    handleInput(e) {
      const target = e.target;
      if (target && target.id === "nsc-reply-input") {
        this.state.replyText = target.value;
        ns.saveDraft(`reply:${this.state.postId}`, target.value);
      } else if (target && target.id === "nsc-post-filter-input") {
        this.state.postFilter = target.value;
        this.applyPostFilterDOM();
      } else if (target && target.id === "nsc-col-search-input") {
        this.state.colQuery = target.value;
        if (this.state.colMode === "title" || !target.value.trim()) {
          if (!target.value.trim()) this.state.colSnippets = {};
          this.renderColListBodyOnly();
        }
      } else if (target && target.id === "nsc-hist-search-input") {
        this.state.histQuery = target.value;
        if (this.state.histMode === "title" || !target.value.trim()) {
          if (!target.value.trim()) this.state.histSnippets = {};
          this.renderHistListBodyOnly();
        }
      } else if (target && target.id === "nsc-dm-reply-input") {
        this.state.dmReplyDraft = target.value;
      }
    }

    handleRootChange(e) {
      const t = e.target;
      if (!t) return;
      if (t.id === "nsc-ff-rank") {
        this.state.feedMaxRank = Number(t.value || 0);
        this.renderList(false);
      } else if (t.id === "nsc-ff-days") {
        this.state.feedDays = Number(t.value || 0);
        this.renderList(false);
      }
    }

    applyPostFilterDOM() {
      const q = String(this.state.postFilter || "").trim().toLowerCase();
      const nodes = this.rootEl.querySelectorAll(".nsc-detail-scroll article.nsc-msg:not(.op)");
      let shown = 0;
      nodes.forEach((art) => {
        if (!q) {
          art.style.display = "";
          shown++;
          return;
        }
        const match = (art.textContent || "").toLowerCase().includes(q);
        art.style.display = match ? "" : "none";
        if (match) shown++;
      });
      const stat = this.rootEl.querySelector("#nsc-post-filter-stat");
      if (stat) stat.textContent = q ? `匹配 ${shown} / ${nodes.length} 楼` : `共 ${nodes.length} 楼已加载`;
    }

    buildVoteCountHTML(n) {
      return Number(n || 0) > 0 ? `<span class="nsc-vote-cnt nsc-mono">${Number(n)}</span>` : "";
    }

    renderColListBodyOnly() {
      const oldInput = this.rootEl.querySelector("#nsc-col-search-input");
      const pos = oldInput ? oldInput.selectionStart : null;
      this.renderList(false);
      const nextInput = this.rootEl.querySelector("#nsc-col-search-input");
      if (nextInput) {
        nextInput.focus();
        if (pos !== null) nextInput.setSelectionRange(pos, pos);
      }
    }

    updateModalPreview(previewId, mdText) {
      const box = this.modalHost.querySelector(`#${previewId}`);
      if (!box) return;
      const raw = String(mdText || "");
      box.innerHTML = raw.trim()
        ? ns.renderSimpleMarkdown(raw)
        : '<span style="color:var(--fg-muted);font-size:12.5px">预览为空，输入 Markdown 或粘贴图片后实时显示</span>';
      this.enhanceProse(box);
    }

    syncModalDraftFields() {
      const m = this.state.modal;
      if (!m) return;
      if (m.type === "new") {
        const titleEl = this.modalHost.querySelector("#nsc-new-title");
        const catEl = this.modalHost.querySelector("#nsc-new-cat");
        const rankEl = this.modalHost.querySelector("#nsc-new-rank");
        const contentEl = this.modalHost.querySelector("#nsc-new-content");
        if (titleEl) m.title = titleEl.value;
        if (catEl) m.category = catEl.value;
        if (rankEl) m.rank = Number(rankEl.value || 0);
        if (contentEl) m.content = contentEl.value;
      } else if (m.type === "edit") {
        const titleEl = this.modalHost.querySelector("#nsc-edit-title");
        const rankEl = this.modalHost.querySelector("#nsc-edit-rank");
        const contentEl = this.modalHost.querySelector("#nsc-edit-content");
        if (titleEl) m.editTitle = titleEl.value;
        if (rankEl) m.editRank = Number(rankEl.value || 0);
        if (contentEl) m.editContent = contentEl.value;
      }
    }

    handleModalInput(e) {
      const id = e.target && e.target.id;
      const m = this.state.modal;
      if (id === "nsc-new-title" || id === "nsc-new-content") {
        const title = (this.modalHost.querySelector("#nsc-new-title") || {}).value || "";
        const content = (this.modalHost.querySelector("#nsc-new-content") || {}).value || "";
        const cntEl = this.modalHost.querySelector("#nsc-new-content-count");
        if (cntEl) cntEl.textContent = `${content.length} 字`;
        if (m && m.type === "new") {
          m.title = title;
          m.content = content;
          if (m.previewMode === "split") this.updateModalPreview("nsc-new-preview", content);
        }
        ns.saveDraft("newpost:draft", JSON.stringify({ title, content }));
      } else if (id === "nsc-edit-title" || id === "nsc-edit-content") {
        const title = (this.modalHost.querySelector("#nsc-edit-title") || {}).value || "";
        const content = (this.modalHost.querySelector("#nsc-edit-content") || {}).value || "";
        const cntEl = this.modalHost.querySelector("#nsc-edit-content-count");
        if (cntEl) cntEl.textContent = `${content.length} 字`;
        if (m && m.type === "edit") {
          m.editTitle = title;
          m.editContent = content;
          if (m.previewMode === "split") this.updateModalPreview("nsc-edit-preview", content);
        }
      }
    }

    async handlePaste(e) {
      const target = e.target;
      if (!target || target.id !== "nsc-reply-input") return;
      const imgFile = this.extractImageFile(e.clipboardData);
      if (!imgFile) return;
      e.preventDefault();
      if (!this.state.composerExpanded) {
        this.state.composerExpanded = true;
        this.renderComposerState();
      }
      try {
        const md = await this.uploadImageFile(imgFile);
        if (!md) return;
        const freshTa = this.rootEl.querySelector("#nsc-reply-input");
        if (freshTa) this.insertAtTextarea(freshTa, `\n${md}\n`);
        else {
          this.state.replyText = `${this.state.replyText}\n${md}\n`;
          ns.saveDraft(`reply:${this.state.postId}`, this.state.replyText);
        }
      } catch (err) {
        this.toast(err.message || "图片上传失败", "error");
      }
    }

    async handleModalPaste(e) {
      const target = e.target;
      if (!target || (target.id !== "nsc-new-content" && target.id !== "nsc-edit-content")) return;
      const imgFile = this.extractImageFile(e.clipboardData);
      if (!imgFile) return;
      e.preventDefault();
      const targetId = target.id;
      try {
        const md = await this.uploadImageFile(imgFile);
        if (!md) return;
        const freshTa = this.modalHost.querySelector(`#${targetId}`);
        if (freshTa) this.insertAtTextarea(freshTa, `\n${md}\n`);
      } catch (err) {
        this.toast(err.message || "图片上传失败", "error");
      }
    }

    handleModalDragOver(e) {
      const ta = e.target.closest("#nsc-new-content, #nsc-edit-content");
      if (!ta) return;
      const types = (e.dataTransfer && e.dataTransfer.types) || [];
      if (Array.from(types).includes("Files")) e.preventDefault();
    }

    async handleModalDrop(e) {
      const ta = e.target.closest("#nsc-new-content, #nsc-edit-content");
      if (!ta) return;
      const imgFile = this.extractImageFile(e.dataTransfer);
      if (!imgFile) return;
      e.preventDefault();
      const targetId = ta.id;
      try {
        const md = await this.uploadImageFile(imgFile);
        if (!md) return;
        const freshTa = this.modalHost.querySelector(`#${targetId}`);
        if (freshTa) this.insertAtTextarea(freshTa, `\n${md}\n`);
      } catch (err) {
        this.toast(err.message || "图片上传失败", "error");
      }
    }

    handleClick(e) {
      const link = e.target.closest(".nsc-prose a");
      if (link) {
        const href = link.getAttribute("href") || "";
        // Fallback unwrap for any /jump?to=... external redirect link (plus anti-AFF cleaning)
        if (/^(?:https?:\/\/www\.nodeseek\.com)?\/jump\?/i.test(href)) {
          try {
            const parsed = new URL(href, ns.BASE_URL);
            const to = parsed.searchParams.get("to");
            if (to) {
              const inner = new URL(to);
              if (inner.protocol === "http:" || inner.protocol === "https:") {
                e.preventDefault();
                let finalUrl = inner.href;
                if (this.prefs.cleanAff && ns.extras && ns.extras.cleanAffURL) {
                  const res = ns.extras.cleanAffURL(finalUrl, this.prefs.affWhitelist || "");
                  if (res.changed) {
                    finalUrl = res.url;
                    ns.extras.addAffCleanedCount(1);
                    this.toast(`已净化 AFF（${res.reasons.join(", ")}）`, "info");
                  }
                }
                window.open(finalUrl, "_blank", "noopener,noreferrer");
                return;
              }
            }
          } catch (_) {}
        }
        // Click-time anti-AFF safety net for any external link
        if (this.prefs.cleanAff && ns.extras && ns.extras.cleanAffURL && /^https?:\/\//i.test(href) && !/^https?:\/\/(?:www\.)?nodeseek\.com\b/i.test(href) && !link.dataset.nscAffCleaned) {
          const res = ns.extras.cleanAffURL(href, this.prefs.affWhitelist || "");
          if (res.changed) {
            e.preventDefault();
            link.setAttribute("href", res.url);
            link.dataset.nscAffCleaned = "1";
            ns.extras.addAffCleanedCount(1);
            this.toast(`已净化 AFF（${res.reasons.join(", ")}）`, "info");
            window.open(res.url, "_blank", "noopener,noreferrer");
            return;
          }
        }
        const pm = href.match(/^(?:https?:\/\/www\.nodeseek\.com)?\/post-(\d+)(?:-(\d+))?(?:#(\d+))?/i);
        if (pm) {
          e.preventDefault();
          const pid = Number(pm[1]);
          const fl = pm[3] ? Number(pm[3]) : 0;
          const pg = pm[2] ? Number(pm[2]) : fl > 0 ? Math.floor((fl - 1) / 10) + 1 : 1;
          this.openPost(pid, pg, fl);
          return;
        }
        const sm = href.match(/^(?:https?:\/\/www\.nodeseek\.com)?\/space\/(\d+)/i);
        if (sm) {
          e.preventDefault();
          const label = (link.textContent || "").trim().replace(/^@/, "");
          const cleanName = label && !/^https?:/i.test(label) ? label : `UID ${sm[1]}`;
          this.openProfile(Number(sm[1]), cleanName, "discussions", true);
          return;
        }
      }

      if (e.target.tagName === "IMG" && e.target.closest(".nsc-prose") && !e.target.classList.contains("sticker") && !e.target.classList.contains("nq-badge")) {
        const scope = e.target.closest(".nsc-thread-container, .nsc-dm-wrap, .nsc-profile-wrap") || e.target.closest(".nsc-prose");
        const allImgs = Array.from(scope.querySelectorAll(".nsc-prose img"))
          .filter((im) => !im.classList.contains("sticker") && !im.classList.contains("nq-badge") && im.src);
        const images = allImgs.map((im) => ({
          src: im.currentSrc || im.src,
          alt: im.alt || "",
          refPol: im.getAttribute("referrerpolicy") || (ns.resolveImageReferrerPolicy ? ns.resolveImageReferrerPolicy(im.src) : "origin")
        }));
        const idx = Math.max(0, allImgs.indexOf(e.target));
        this.state.modal = {
          type: "lightbox",
          src: images[idx] ? images[idx].src : e.target.src,
          images: images.length ? images : [{ src: e.target.src, alt: e.target.alt || "", refPol: "origin" }],
          index: idx,
          zoom: 1,
          tx: 0,
          ty: 0
        };
        this.renderModal();
        return;
      }

      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const action = btn.dataset.action;

      switch (action) {
        case "toggle-sidebar":
          this.handleToggleSidebar();
          break;
        case "toggle-list-col":
          this.handleToggleListCol();
          break;
        case "toggle-nav-group": {
          const grp = btn.dataset.group;
          if (grp) {
            this.state.navCollapse = this.state.navCollapse || {};
            this.state.navCollapse[grp] = !this.state.navCollapse[grp];
            this.renderSidebar();
          }
          break;
        }
        case "new-post":
          this.openNewPostModal();
          break;
        case "open-search":
          this.openSearchModal();
          break;
        case "cat":
          this.switchCategory(btn.dataset.slug);
          break;
        case "view-notifications":
          this.closePopover();
          this.state.view = "notifications";
          this.state.page = 1;
          this.state.mobileDetail = false;
          this.pushURL("/notification");
          this.renderSidebar();
          this.loadList(false);
          break;
        case "view-collections":
          this.closePopover();
          this.state.view = "collections";
          this.state.page = 1;
          this.state.mobileDetail = false;
          this.renderSidebar();
          this.loadList(false);
          break;
        case "view-history":
          this.closePopover();
          this.state.view = "history";
          this.state.page = 1;
          this.state.mobileDetail = false;
          this.renderSidebar();
          this.loadList(false);
          break;
        case "open-filter-center":
          this.openFilterCenter(btn.dataset.tab || "keywords");
          break;
        case "notif-tab":
          this.state.notifTab = btn.dataset.tab;
          this.loadList(false);
          break;
        case "mark-all-read":
          this.markNotifRead(this.state.notifTab, 0, true).then(() => {
            this.toast("当前分类已全部标为已读", "success");
          });
          break;
        case "checkin":
          this.handleCheckIn(this.prefs.autoCheckinMode === "random", true);
          break;
        case "toggle-theme":
          this.handleToggleTheme();
          break;
        case "open-settings":
          this.closePopover();
          this.state.modal = { type: "settings" };
          this.renderModal();
          break;
        case "switch-original":
          this.onSwitchOriginal();
          break;
        case "open-self-popover":
          this.openPopover({ type: "self", anchorRect: btn.getBoundingClientRect() });
          break;
        case "open-user-popover": {
          e.stopPropagation();
          const uid = Number(btn.dataset.uid || 0);
          if (!uid && !btn.dataset.name) break;
          this.openPopover({
            type: "user",
            uid,
            username: btn.dataset.name || `UID ${uid}`,
            avatar: btn.dataset.avatar || (uid ? `${ns.BASE_URL}/avatar/${uid}.png` : ""),
            anchorRect: btn.getBoundingClientRect()
          });
          break;
        }
        case "open-quick-reply":
          this.openPopover({ type: "quick-reply", anchorRect: btn.getBoundingClientRect() });
          break;
        case "open-admin-call":
          this.openPopover({
            type: "admin-call",
            targetId: btn.dataset.target || "nsc-reply-input",
            anchorRect: btn.getBoundingClientRect()
          });
          break;
        case "open-calculator":
          this.openCalculatorModal(btn.dataset.target || "nsc-reply-input");
          break;
        case "open-lucky-tracker":
          this.openLuckyTrackerModal();
          break;
        case "open-lucky-announce":
          this.openLuckyAnnounceModal();
          break;
        case "set-trade-status":
          this.handleSetTradeStatus(btn.dataset.status || "", btn);
          break;
        case "jump-my-floor": {
          const fl = Number(btn.dataset.floor || 0);
          if (fl > 0) {
            const target = this.rootEl.querySelector(`#nsc-floor-${fl}`);
            if (target) {
              target.scrollIntoView({ behavior: "smooth", block: "center" });
              target.classList.remove("floor-pulse");
              void target.offsetWidth;
              target.classList.add("floor-pulse");
            } else {
              const pg = Math.floor((fl - 1) / 10) + 1;
              if (this.state.postId) this.openPost(this.state.postId, pg, fl);
            }
          }
          break;
        }
        case "open-sticker-picker":
          this.openPopover({
            type: "sticker-picker",
            tab: "emoji",
            targetId: btn.dataset.target || "nsc-reply-input",
            anchorRect: btn.getBoundingClientRect()
          });
          break;
        case "vote-comment": {
          const kind = btn.dataset.kind;
          const cid = Number(btn.dataset.cid || 0);
          const pid = Number(btn.dataset.pid || (this.state.post && this.state.post.id) || 0);
          if (!this.state.user.signedIn) {
            this.toast("请先登录 NodeSeek 后再操作", "error");
            break;
          }
          if (!cid && !pid) {
            this.toast("未获取到楼层或帖子 ID，请在原站操作", "info");
            break;
          }
          const isVoted = btn.classList.contains("voted");
          ns.api
            .voteComment(kind, cid, !isVoted, pid)
            .then((res) => {
              btn.classList.toggle("voted", !isVoted);
              const cntEl = btn.querySelector(".nsc-vote-cnt");
              const nextCnt =
                res && typeof res.current === "number"
                  ? res.current
                  : Math.max(0, Number((cntEl && cntEl.textContent) || 0) + (!isVoted ? 1 : -1));
              if (cntEl) {
                cntEl.textContent = nextCnt > 0 ? String(nextCnt) : "";
              } else if (nextCnt > 0) {
                const s = document.createElement("span");
                s.className = "nsc-vote-cnt nsc-mono";
                s.textContent = String(nextCnt);
                btn.appendChild(s);
              }
              if (res && typeof res.coin === "number") {
                this.state.user.coin = res.coin;
                this.renderSidebar();
              }
              // Persist updated vote count in memory so re-renders (onlyOP/sort) keep it
              if (this.state.post && Number(this.state.post.id) === pid) {
                const field = kind === "like" ? "likes" : kind === "upvote" ? "upvotes" : "dislikes";
                if (cid > 0 && cid === Number(this.state.post.opCommentId || 0)) {
                  this.state.post.opVotes = this.state.post.opVotes || { likes: 0, upvotes: 0, dislikes: 0 };
                  this.state.post.opVotes[field] = nextCnt;
                } else if (cid > 0 && Array.isArray(this.state.post.comments)) {
                  const targetC = this.state.post.comments.find((c) => Number(c.commentId) === cid);
                  if (targetC) targetC[field] = nextCnt;
                }
              }
              const label = kind === "like" ? "鸡腿" : kind === "upvote" ? "赞" : "踩";
              const extra = kind === "like" && res && typeof res.coin === "number" ? `（剩余 ${res.coin} 鸡腿）` : "";
              this.toast((!isVoted ? `已${label}` : `已取消${label}`) + extra, "success");
            })
            .catch((err) => this.toast(err.message || "操作失败", "error"));
          break;
        }
        case "toggle-post-filter":
          this.state.postFilterOpen = !this.state.postFilterOpen;
          if (!this.state.postFilterOpen) this.state.postFilter = "";
          this.renderDetail(true);
          if (this.state.postFilterOpen) {
            const inp = this.rootEl.querySelector("#nsc-post-filter-input");
            if (inp) inp.focus();
          }
          break;
        case "clear-post-filter":
          this.state.postFilter = "";
          this.applyPostFilterDOM();
          {
            const inp = this.rootEl.querySelector("#nsc-post-filter-input");
            if (inp) { inp.value = ""; inp.focus(); }
          }
          break;
        case "jump-post-page": {
          if (!this.state.post || this.state.post.totalPages <= 1) break;
          const raw = window.prompt(`输入要跳转的页码（1 - ${this.state.post.totalPages}）：`, String(this.state.postPage || 1));
          if (raw === null) break;
          const targetPage = Math.max(1, Math.min(this.state.post.totalPages, parseInt(raw, 10) || 1));
          this.openPost(this.state.post.id, targetPage);
          break;
        }
        case "open-native-floor": {
          const floor = Number(btn.dataset.floor || 0);
          const fpage = floor > 0 ? Math.floor((floor - 1) / 10) + 1 : 1;
          this.onSwitchOriginal(`/post-${this.state.postId}-${fpage}${floor > 0 ? `#${floor}` : ""}`);
          break;
        }
        case "reveal-item":
          this._revealedIds.add(Number(btn.dataset.id));
          this.renderList(true);
          break;
        case "reveal-floor":
          this._revealedFloors.add(Number(btn.dataset.floor));
          this.renderDetail(true);
          break;
        case "refresh-list":
          this.state.page = 1;
          if (ns.api.invalidateFeed) ns.api.invalidateFeed();
          this.loadList(false, true);
          break;
        case "toggle-source": {
          const order = ["auto", "web", "rss"];
          const next = order[(order.indexOf(this.prefs.sourceMode) + 1) % order.length];
          ns.savePrefs({ sourceMode: next }).then((p) => {
            this.prefs = p;
            this.state.page = 1;
            this.toast(`数据源切换为：${next.toUpperCase()}`, "info");
            this.loadList(false);
          });
          break;
        }
        case "load-more-list":
          this.loadList(true);
          break;
        case "load-more-comments":
          if (this.state.post) this.loadPost(this.state.post.id, this.state.postMaxLoadedPage + 1, true);
          break;
        case "list-prev":
          if (this.state.page > 1) {
            this.state.page -= 1;
            if (this.state.view === "feed") this.pushURL(buildFeedPath(this.state.category, this.state.page));
            this.loadList(false);
          }
          break;
        case "list-next":
          if (this.state.hasMore) {
            this.state.page += 1;
            if (this.state.view === "feed") this.pushURL(buildFeedPath(this.state.category, this.state.page));
            this.loadList(false);
          }
          break;
        case "col-mode":
          this.state.colMode = btn.dataset.mode === "body" ? "body" : "title";
          this.renderList(false);
          break;
        case "col-search-go":
          if (this.state.colMode === "body") {
            this.runCollectionBodySearch();
          } else {
            this.renderList(false);
          }
          break;
        case "col-load-all":
          this.loadAllCollections();
          break;
        case "col-clear":
          this.state.colQuery = "";
          this.state.colSnippets = {};
          this.state.colProgress = "";
          this.renderList(false);
          break;
        case "hist-mode":
          this.state.histMode = btn.dataset.mode === "body" ? "body" : "title";
          this.renderList(false);
          break;
        case "hist-search-go":
          if (this.state.histMode === "body") {
            this.runHistoryBodySearch();
          } else {
            this.renderList(false);
          }
          break;
        case "hist-clear":
          this.state.histQuery = "";
          this.state.histSnippets = {};
          this.state.histProgress = "";
          this.renderList(false);
          break;
        case "hist-tab":
          this.state.histTab = btn.dataset.tab === "closed" ? "closed" : "all";
          this.state.histQuery = "";
          this.state.histSnippets = {};
          this.state.histProgress = "";
          this.loadList(false);
          break;
        case "closed-clear":
          if (ns.extras) ns.extras.clearRecentlyClosed();
          this.toast("已清空最近关闭记录", "info");
          this.loadList(false);
          break;
        case "toggle-feed-filter":
          this.state.feedFilterOpen = !this.state.feedFilterOpen;
          this.renderList(true);
          break;
        case "feed-sort":
          this.state.feedSort = btn.dataset.sort || "default";
          this.renderList(false);
          break;
        case "feed-filter-reset":
          this.state.feedSort = "default";
          this.state.feedMaxRank = 0;
          this.state.feedDays = 0;
          this.renderList(false);
          break;
        case "feed-multi-fetch":
          this.handleMultiFetchFeed(Number(btn.dataset.count || 3));
          break;
        case "open-discover-hub":
          this.openDiscoverHub(btn.dataset.tab || "hot");
          break;
        case "open-dm-with-user": {
          e.stopPropagation();
          const uid = Number(btn.dataset.uid || 0);
          const name = btn.dataset.name || "";
          if (uid > 0) this.openDMWithUser(uid, name);
          break;
        }
        case "dm-send-reply":
          this.handleSendDMReply();
          break;
        case "dm-refresh-thread":
          if (this.state.activeDM && this.state.activeDM.peerUID && !this.state.activeDM.isSystem) {
            this.openDMWithUser(this.state.activeDM.peerUID, this.state.activeDM.actor || "", true);
          }
          break;
        case "set-feed-time-sort": {
          const mode = btn.dataset.mode === "post" ? "post" : "reply";
          if ((this.prefs.feedTimeSort || "reply") === mode) break;
          ns.savePrefs({ feedTimeSort: mode }).then((p) => {
            this.prefs = p;
            this.state.page = 1;
            this.toast(mode === "post" ? "已切换为：新帖优先（按发布时间）" : "已切换为：新评优先（按最新回复）", "info");
            this.loadList(false);
          });
          break;
        }
        case "open-account-links":
          this.closePopover();
          this.state.modal = { type: "account-links" };
          this.renderModal();
          break;
        case "dm-copy-draft": {
          const text = String(this.state.dmReplyDraft || "").trim();
          if (text && navigator.clipboard) {
            navigator.clipboard.writeText(text).then(() => this.toast("已复制私信草稿", "success")).catch(() => {});
          }
          break;
        }
        case "open-tip-transfer": {
          const uid = Number(btn.dataset.uid || 0);
          window.open(`${ns.BASE_URL}${uid ? `/space/${uid}?nsc_native=1` : "/credit"}`, "_blank", "noopener");
          break;
        }
        case "open-post": {
          const pid = Number(btn.dataset.id);
          const ppage = Number(btn.dataset.page || 1);
          const floor = Number(btn.dataset.floor || 0);
          const notifKind = btn.dataset.notifKind || "";
          const notifId = Number(btn.dataset.notifId || 0);

          if (notifKind === "message") {
            const peerUID = Number(btn.dataset.peerUid || 0);
            const item = this.state.items.find((x) => (notifId > 0 && Number(x.rawId) === notifId) || (peerUID > 0 && Number(x.peerUID) === peerUID));
            this.state.rightMode = "dm";
            this.state.activeDM = item || {
              actor: btn.dataset.actor || "私信会话",
              peerUID,
              contentHTML: "",
              excerpt: "",
              createdAt: ""
            };
            this.state.dmReplyDraft = "";
            this.state.dmLastError = "";
            this.state.dmLoadError = "";
            this.state.mobileDetail = true;
            if (item && !item.read && notifId > 0) {
              this.markNotifRead("message", notifId, false);
            }
            const shouldFetchThread = peerUID > 0 && !(this.state.activeDM && this.state.activeDM.isSystem) && ns.api.fetchDMThread;
            this.state.dmLoading = Boolean(shouldFetchThread);
            this.renderDetail(false);
            if (shouldFetchThread) {
              const token = (this._dmFetchToken = (this._dmFetchToken || 0) + 1);
              ns.api.fetchDMThread(peerUID, this.state.user.uid, this.state.activeDM.actor, this.state.user.username)
                .then((thread) => {
                  if (this._dmFetchToken !== token) return;
                  this.state.dmLoading = false;
                  this.state.dmLoadError = "";
                  if (this.state.rightMode === "dm" && this.state.activeDM && Number(this.state.activeDM.peerUID) === peerUID) {
                    if (thread && thread.length) {
                      this.state.activeDM = Object.assign({}, this.state.activeDM, {
                        actor: this.state.activeDM.actor || thread[thread.length - 1].actor,
                        createdAt: thread[thread.length - 1].createdAt || this.state.activeDM.createdAt
                      });
                    }
                    this.renderDetail(true);
                    const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
                    if (scroller) scroller.scrollTop = scroller.scrollHeight;
                  }
                })
                .catch((err) => {
                  if (this._dmFetchToken !== token) return;
                  this.state.dmLoading = false;
                  this.state.dmLoadError = (err && err.message) || "加载对话记录失败";
                  if (this.state.rightMode === "dm" && this.state.activeDM && Number(this.state.activeDM.peerUID) === peerUID) {
                    this.renderDetail(true);
                  }
                });
            }
            break;
          }

          if (notifKind) {
            const nItem = this.state.items.find((x) => notifId > 0 && Number(x.rawId) === notifId);
            if (nItem && !nItem.read && notifId > 0) {
              this.markNotifRead(notifKind, notifId, false);
            }
          }

          if (pid) {
            if (!notifKind && this.prefs.openInNewTab) {
              window.open(`${ns.BASE_URL}/post-${pid}-${ppage}`, "_blank", "noopener");
              break;
            }
            this.state.targetFloor = floor;
            this.openPost(pid, ppage);
          } else if (notifKind) {
            this.toast("该通知未关联有效帖子（可能已被删除）", "info");
          }
          break;
        }
        case "open-native-dm": {
          const peerUID = Number(btn.dataset.peerUid || 0);
          const target = peerUID
            ? `/notification#/message?mode=talk&to=${peerUID}`
            : `/notification#/message?mode=list`;
          this.onSwitchOriginal(target);
          break;
        }
        case "profile-tab":
          if (this.state.profile) this.loadProfileTab(btn.dataset.tab, 1);
          break;
        case "profile-page":
          if (this.state.profile) this.loadProfileTab(this.state.profile.tab, Number(btn.dataset.page || 1));
          break;
        case "profile-toggle-block":
          if (this.state.profile) this.toggleBlacklist(this.state.profile.uid, this.state.profile.username);
          break;
        case "profile-open-note":
          if (this.state.profile) {
            const f = this.getFriend(this.state.profile.uid, this.state.profile.username);
            this.state.modal = { type: "note", uid: this.state.profile.uid, name: this.state.profile.username, note: f ? f.note : "" };
            this.renderModal();
          }
          break;
        case "profile-native":
          if (this.state.profile) this.onSwitchOriginal(`/space/${this.state.profile.uid}`);
          break;
        case "mobile-back":
          this.state.mobileDetail = false;
          this.rootEl.classList.remove("mobile-detail");
          break;
        case "toggle-only-op":
          ns.savePrefs({ onlyOP: !this.prefs.onlyOP }).then((p) => {
            this.prefs = p;
            this.renderDetail(true);
          });
          break;
        case "toggle-comment-order":
          ns.savePrefs({ commentOrder: this.prefs.commentOrder === "desc" ? "asc" : "desc" }).then((p) => {
            this.prefs = p;
            this.renderDetail(true);
          });
          break;
        case "jump-top": {
          const s = this.rootEl.querySelector(".nsc-detail-scroll");
          if (s) s.scrollTo({ top: 0, behavior: "smooth" });
          break;
        }
        case "jump-bottom": {
          const s = this.rootEl.querySelector(".nsc-detail-scroll");
          if (s) s.scrollTo({ top: s.scrollHeight, behavior: "smooth" });
          break;
        }
        case "jump-floor": {
          if (!this.state.post) break;
          const raw = window.prompt("输入要跳转的楼层号（#1 起）：", "1");
          if (raw === null) break;
          const floor = parseInt(String(raw).replace(/[^\d]/g, ""), 10);
          if (!floor || floor < 0) break;
          if (floor === 0) {
            const s = this.rootEl.querySelector(".nsc-detail-scroll");
            if (s) s.scrollTo({ top: 0, behavior: "smooth" });
            break;
          }
          const elFloor = this.rootEl.querySelector(`#nsc-floor-${floor}`);
          if (elFloor) {
            elFloor.scrollIntoView({ behavior: "smooth", block: "center" });
            elFloor.classList.remove("floor-pulse");
            void elFloor.offsetWidth;
            elFloor.classList.add("floor-pulse");
          } else {
            const targetPage = Math.floor((floor - 1) / 10) + 1;
            this.state.targetFloor = floor;
            this.openPost(this.state.post.id, targetPage);
          }
          break;
        }
        case "toggle-collect":
          this.handleToggleCollect();
          break;
        case "refresh-post":
          if (this.state.postId) this.loadPost(this.state.postId, 1, false);
          break;
        case "edit-post":
          if (this.state.post) {
            this.state.modal = { type: "edit", post: this.state.post };
            this.renderModal();
          }
          break;
        case "copy-post-link":
          navigator.clipboard
            .writeText(`${ns.BASE_URL}/post-${this.state.postId}-${this.state.postPage}`)
            .then(() => this.toast("帖子链接已复制", "success"))
            .catch(() => this.toast("复制失败", "error"));
          break;
        case "copy-floor-link": {
          const floor = Number(btn.dataset.floor || 1);
          const fpage = Math.floor((floor - 1) / 10) + 1;
          navigator.clipboard
            .writeText(`${ns.BASE_URL}/post-${this.state.postId}-${fpage}#${floor}`)
            .then(() => this.toast(`已复制 #${floor} 楼链接`, "success"))
            .catch(() => {});
          break;
        }
        case "open-native-post":
          this.onSwitchOriginal(`/post-${this.state.postId}-${this.state.postPage}`);
          break;
        case "post-page": {
          const targetPage = Number(btn.dataset.page);
          if (targetPage >= 1 && this.state.post) {
            this.openPost(this.state.post.id, targetPage);
          }
          break;
        }
        case "quote-floor": {
          this.state.replyQuote = { floor: btn.dataset.floor, author: btn.dataset.author };
          this.state.composerExpanded = true;
          this.renderComposerState();
          const ta = this.rootEl.querySelector("#nsc-reply-input");
          if (ta) ta.focus();
          break;
        }
        case "clear-quote":
          this.state.replyQuote = null;
          this.renderComposerState();
          break;
        case "toggle-preview":
          this.state.replyPreview = !this.state.replyPreview;
          this.renderComposerState();
          break;
        case "md-insert": {
          const ta = this.rootEl.querySelector("#nsc-reply-input");
          this.insertAtTextarea(ta, btn.dataset.snippet || "");
          break;
        }
        case "md-fmt": {
          const ta = this.rootEl.querySelector("#nsc-reply-input");
          this.applyMdFormat(ta, btn.dataset.fmt || "");
          break;
        }
        case "pick-image": {
          const fi = document.createElement("input");
          fi.type = "file";
          fi.accept = "image/*";
          fi.onchange = async () => {
            if (fi.files && fi.files[0]) {
              try {
                const md = await this.uploadImageFile(fi.files[0]);
                const ta = this.rootEl.querySelector("#nsc-reply-input");
                if (md) this.insertAtTextarea(ta, `\n${md}\n`);
              } catch (err) {
                this.toast(err.message || "图片上传失败", "error");
              }
            }
          };
          fi.click();
          break;
        }
        case "send-reply":
          this.handleSendReply();
          break;
        case "open-dm-target": {
          e.stopPropagation();
          const pid = Number(btn.dataset.postId || 0);
          const fl = Number(btn.dataset.floor || 0);
          const pg = Number(btn.dataset.page || (fl > 0 ? Math.floor((fl - 1) / 10) + 1 : 1));
          const notifId = Number(btn.dataset.notifId || 0);
          if (notifId > 0) this.markNotifRead("message", notifId, false);
          if (pid > 0) this.openPost(pid, pg, fl);
          break;
        }
        case "toggle-ansi-fold": {
          const wrap = btn.closest(".nsc-code-wrap");
          if (wrap) {
            const collapsed = wrap.classList.toggle("is-collapsed");
            btn.textContent = collapsed ? "展开全部" : "收起";
          }
          break;
        }
        case "toggle-poll-opt": {
          this.handlePollToggle(btn);
          break;
        }
        case "submit-poll": {
          this.handlePollSubmit(btn);
          break;
        }
        case "retry-poll":
        case "refresh-poll":
        case "load-poll": {
          const card = btn.closest(".nsc-poll-card");
          const vid = Number((card && card.dataset.voteId) || btn.dataset.voteId || 0);
          if (card && vid) {
            if (action === "load-poll") {
              if (!this._pollManualLoaded) this._pollManualLoaded = new Set();
              this._pollManualLoaded.add(vid);
            }
            this.loadPollCard(card, vid, action === "retry-poll" || action === "refresh-poll", action === "refresh-poll");
          }
          break;
        }
        case "copy-code-plain": {
          const wrap = btn.closest(".nsc-code-wrap");
          const codeEl = wrap && wrap.querySelector("code");
          if (codeEl) {
            const plain = ns.stripANSICodes ? ns.stripANSICodes(codeEl.textContent || "") : codeEl.textContent || "";
            navigator.clipboard
              .writeText(plain)
              .then(() => {
                btn.textContent = "已复制";
                setTimeout(() => { btn.textContent = "纯文本"; }, 1400);
              })
              .catch(() => {});
          }
          break;
        }
        case "copy-code": {
          const pre = btn.closest(".nsc-code-wrap") && btn.closest(".nsc-code-wrap").querySelector("code");
          if (pre) {
            navigator.clipboard
              .writeText(pre.textContent || "")
              .then(() => {
                btn.textContent = "已复制";
                setTimeout(() => {
                  btn.innerHTML = `${I.copy(12)} 复制`;
                }, 1400);
              })
              .catch(() => {});
          }
          break;
        }
      }
    }

    handlePopoverClick(e) {
      const btn = e.target.closest("[data-pop-action]");
      if (!btn) return;
      const act = btn.dataset.popAction;

      if (act === "set-checkin-mode") {
        this.setCheckinMode(btn.dataset.mode);
      } else if (act === "checkin-now") {
        this.handleCheckIn(this.prefs.autoCheckinMode === "random", true);
      } else if (act === "checkin-fixed") {
        this.setCheckinMode("fixed");
      } else if (act === "checkin-random") {
        this.setCheckinMode("random");
      } else if (act === "my-profile") {
        if (!this.state.user.uid) return;
        this.openProfile(this.state.user.uid, this.state.user.username, "discussions", true);
      } else if (act === "user-profile") {
        const uid = Number(btn.dataset.uid || 0);
        if (!uid) return;
        this.openProfile(uid, btn.dataset.name || `UID ${uid}`, "discussions", true);
      } else if (act === "user-comments") {
        const uid = Number(btn.dataset.uid || 0);
        if (!uid) return;
        this.openProfile(uid, btn.dataset.name || `UID ${uid}`, "comments", true);
      } else if (act === "toggle-block-user") {
        this.toggleBlacklist(btn.dataset.uid, btn.dataset.name);
      } else if (act === "open-note-modal") {
        const uid = Number(btn.dataset.uid || 0);
        const name = btn.dataset.name || `UID ${uid}`;
        const f = this.getFriend(uid, name);
        this.closePopover();
        this.state.modal = { type: "note", uid, name, note: f ? f.note : "" };
        this.renderModal();
      } else if (act === "open-collections") {
        this.closePopover();
        this.state.view = "collections";
        this.state.page = 1;
        this.renderSidebar();
        this.loadList(false);
      } else if (act === "open-notifications") {
        this.closePopover();
        this.state.view = "notifications";
        this.state.page = 1;
        this.renderSidebar();
        this.loadList(false);
      } else if (act === "open-history") {
        this.closePopover();
        this.state.view = "history";
        this.state.page = 1;
        this.renderSidebar();
        this.loadList(false);
      } else if (act === "open-filter-center") {
        this.openFilterCenter(btn.dataset.tab || "keywords");
      } else if (act === "open-native-space") {
        const uid = Number(btn.dataset.uid || 0);
        this.closePopover();
        if (uid) this.onSwitchOriginal(`/space/${uid}`);
      } else if (act === "open-tip-transfer") {
        const uid = Number(btn.dataset.uid || 0);
        this.closePopover();
        window.open(`${ns.BASE_URL}${uid ? `/space/${uid}?nsc_native=1` : "/credit"}`, "_blank", "noopener");
      } else if (act === "open-account-links") {
        this.closePopover();
        this.state.modal = { type: "account-links" };
        this.renderModal();
      } else if (act === "open-dm-with-user") {
        const uid = Number(btn.dataset.uid || 0);
        const name = btn.dataset.name || "";
        this.closePopover();
        if (uid > 0) this.openDMWithUser(uid, name);
      } else if (act === "go-login") {
        this.closePopover();
        this.onSwitchOriginal("/signIn.html");
      } else if (act === "qr-insert") {
        const ta = this.rootEl.querySelector("#nsc-reply-input");
        this.insertAtTextarea(ta, btn.dataset.text || "");
        this.closePopover();
      } else if (act === "qr-add") {
        const inp = this.popoverHost.querySelector("#nsc-qr-new");
        const val = (inp && inp.value.trim()) || "";
        if (!val) return;
        addQuickReply(val);
        this.toast("已添加快捷回复", "success");
        this.renderPopover();
      } else if (act === "qr-del") {
        removeQuickReply(btn.dataset.group, btn.dataset.idx);
        this.renderPopover();
      } else if (act === "admin-call-insert") {
        const targetId = (this.state.popover && this.state.popover.targetId) || "nsc-reply-input";
        const ta = this.shadow.getElementById(targetId) || this.modalHost.querySelector(`#${targetId}`);
        const val = btn.dataset.text || "";
        if (ta && val) {
          this.state.composerExpanded = true;
          this.insertAtTextarea(ta, `${val} `);
        } else if (val && navigator.clipboard) {
          navigator.clipboard.writeText(val).then(() => this.toast("已复制呼叫文案", "success")).catch(() => {});
        }
        this.closePopover();
      } else if (act === "picker-tab") {
        if (this.state.popover) {
          this.state.popover.tab = btn.dataset.tab;
          this.renderPopover();
        }
      } else if (act === "picker-insert") {
        const targetId = (this.state.popover && this.state.popover.targetId) || "nsc-reply-input";
        const ta = this.shadow.getElementById(targetId);
        const val = btn.dataset.value || "";
        if (ta && val) this.insertAtTextarea(ta, val);
        if (!btn.dataset.keepOpen) this.closePopover();
      } else if (act === "picker-add-custom") {
        const inp = this.popoverHost.querySelector("#nsc-custom-sticker-url");
        const nameInp = this.popoverHost.querySelector("#nsc-custom-sticker-name");
        const url = (inp && inp.value.trim()) || "";
        const name = (nameInp && nameInp.value.trim()) || "sticker";
        if (!ns.addCustomSticker(url, name)) {
          this.toast("请输入有效的 http(s):// 图片直链", "error");
          return;
        }
        this.toast("已添加到自定义表情（所有人都可见）", "success");
        this.renderPopover();
      } else if (act === "picker-del-custom") {
        ns.removeCustomSticker(btn.dataset.url || "");
        this.renderPopover();
      }
    }

    openSearchModal() {
      this.closePopover();
      this.state.modal = { type: "search" };
      this.renderModal();
    }

    async openNewPostModal() {
      this.closePopover();
      if (!this.state.user.signedIn) {
        this.toast("请先切回原站登录 NodeSeek 账号后再发帖", "error");
        return;
      }
      let draft = { title: "", content: "" };
      try {
        const raw = await ns.getDraft("newpost:draft");
        if (raw) draft = Object.assign(draft, JSON.parse(raw));
      } catch (_) {}
      this.state.modal = {
        type: "new",
        category: this.state.category === "all" ? "daily" : this.state.category,
        title: draft.title || "",
        content: draft.content || ""
      };
      this.renderModal();
    }

    handleModalClick(e) {
      if (e.target.classList.contains("nsc-backdrop")) {
        this.closePopover();
        this.state.modal = null;
        this.renderModal();
        return;
      }
      if (e.target && e.target.id === "nsc-lb-img") return;
      const btn = e.target.closest("[data-modal-action]");
      if (!btn) return;
      const act = btn.dataset.modalAction;

      if (act === "close") {
        this.closePopover();
        this.state.modal = null;
        this.renderModal();
        return;
      }

      if (act === "lb-prev") { this.stepLightbox(-1); return; }
      if (act === "lb-next") { this.stepLightbox(1); return; }
      if (act === "lb-zoom-in") { this.zoomLightbox(0.3); return; }
      if (act === "lb-zoom-out") { this.zoomLightbox(-0.3); return; }
      if (act === "lb-zoom-reset") { this.resetLightboxZoom(); return; }
      if (act === "lb-download") { this.downloadLightboxImage(); return; }

      if (act === "hub-tab" && this.state.modal && this.state.modal.type === "discover-hub") {
        this.state.modal.tab = btn.dataset.tab || "hot";
        this.renderModal();
        return;
      }
      if (act === "hub-refresh" && this.state.modal && this.state.modal.type === "discover-hub") {
        this.loadDiscoverHubData(true);
        return;
      }
      if (act === "hub-open-post" && this.state.modal && this.state.modal.type === "discover-hub") {
        const pid = Number(btn.dataset.id || 0);
        this.state.modal = null;
        this.renderModal();
        if (pid > 0) this.openPost(pid, 1);
        return;
      }

      if (act === "cat-move-up" || act === "cat-move-down" || act === "cat-toggle-hide" || act === "cat-reset-order") {
        const m = this.state.modal;
        if (!m || m.type !== "settings") return;
        const slug = btn.dataset.slug || "";
        const curOrdered = ns.extras ? ns.extras.getOrderedCategories(m._catDraft || this.prefs, true) : ns.CATEGORIES.map((c) => Object.assign({}, c, { hidden: false }));
        const order = curOrdered.map((c) => c.slug);
        const hidden = new Set(curOrdered.filter((c) => c.hidden).map((c) => c.slug));
        if (act === "cat-reset-order") {
          m._catDraft = { categoryOrder: [], hiddenCategories: [] };
        } else if (act === "cat-toggle-hide" && slug && slug !== "all") {
          if (hidden.has(slug)) hidden.delete(slug);
          else hidden.add(slug);
          m._catDraft = { categoryOrder: order, hiddenCategories: Array.from(hidden) };
        } else if (act === "cat-move-up" && slug) {
          const i = order.indexOf(slug);
          if (i > 0) { const tmp = order[i - 1]; order[i - 1] = order[i]; order[i] = tmp; }
          m._catDraft = { categoryOrder: order, hiddenCategories: Array.from(hidden) };
        } else if (act === "cat-move-down" && slug) {
          const i = order.indexOf(slug);
          if (i >= 0 && i < order.length - 1) { const tmp = order[i + 1]; order[i + 1] = order[i]; order[i] = tmp; }
          m._catDraft = { categoryOrder: order, hiddenCategories: Array.from(hidden) };
        }
        const catBox = this.modalHost.querySelector(".nsc-cat-mgr-list");
        if (catBox && ns.extras) {
          catBox.innerHTML = ns.extras.getOrderedCategories(m._catDraft || this.prefs, true).map((c, idx, arr) => `<div class="nsc-cat-mgr-row">
            <span class="nsc-cat-mgr-left">
              <input type="checkbox" data-modal-action="cat-toggle-hide" data-slug="${c.slug}" ${c.hidden ? "" : "checked"} ${c.slug === "all" ? "disabled" : ""} title="${c.slug === "all" ? "广场不可隐藏" : "显示/隐藏此板块"}">
              <span style="color:${c.hidden ? "var(--fg-muted)" : "var(--fg)"}">${esc(c.name)}</span>
            </span>
            <span class="nsc-cat-mgr-btns">
              <button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px" data-modal-action="cat-move-up" data-slug="${c.slug}" ${idx === 0 ? "disabled" : ""}>↑</button>
              <button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px" data-modal-action="cat-move-down" data-slug="${c.slug}" ${idx === arr.length - 1 ? "disabled" : ""}>↓</button>
            </span>
          </div>`).join("");
        } else {
          this.renderModal();
        }
        return;
      }

      if (act === "open-modal-sticker") {
        e.stopPropagation();
        this.openPopover({
          type: "sticker-picker",
          tab: "emoji",
          targetId: btn.dataset.target || "nsc-new-content",
          anchorRect: btn.getBoundingClientRect()
        });
        return;
      }

      if (act === "cmd") {
        const c = btn.dataset.cmd;
        this.state.modal = null;
        this.renderModal();
        if (c === "checkin") this.handleCheckIn(false, true);
        else if (c === "new-post") this.openNewPostModal();
        else if (c === "my-profile" && this.state.user.uid) this.openProfile(this.state.user.uid, this.state.user.username, "discussions", true);
        else if (c === "center") this.openFilterCenter("keywords");
        else if (c === "theme") this.handleToggleTheme();
        else if (c === "settings") { this.state.modal = { type: "settings" }; this.renderModal(); }
        else if (c === "original") this.onSwitchOriginal();
        return;
      }

      if (act === "search-mode-tab" && this.state.modal && this.state.modal.type === "search") {
        const inp = this.modalHost.querySelector("#nsc-modal-search");
        this.state.modal.draft = inp ? inp.value : (this.state.modal.draft || "");
        this.state.modal.mode = btn.dataset.mode === "user" ? "user" : "post";
        this.renderModal();
        return;
      }

      if (act === "search-user-open" && this.state.modal && this.state.modal.type === "search") {
        const uid = Number(btn.dataset.uid || 0);
        const name = btn.dataset.name || "";
        this.state.modal = null;
        this.renderModal();
        if (uid > 0) this.openProfile(uid, name, "discussions", true);
        return;
      }

      if (act === "search-user-dm" && this.state.modal && this.state.modal.type === "search") {
        const uid = Number(btn.dataset.uid || 0);
        const name = btn.dataset.name || "";
        this.state.modal = null;
        this.renderModal();
        if (uid > 0) this.openDMWithUser(uid, name);
        return;
      }

      if (act === "submit-search") {
        const input = this.modalHost.querySelector("#nsc-modal-search");
        const q = (input && input.value.trim()) || "";
        if (!q) return;
        const mode = (this.state.modal && this.state.modal.mode) || "post";
        if (mode === "user") {
          this.state.modal.draft = q;
          this.runModalUserSearch(q);
          return;
        }
        this.state.view = "search";
        this.state.query = q;
        this.state.page = 1;
        this.state.mobileDetail = false;
        this.state.modal = null;
        this.renderModal();
        this.renderSidebar();
        this.pushURL(`/search?q=${encodeURIComponent(q)}`);
        this.loadList(false);
        return;
      }

      if (act === "center-tab") {
        this.state.modal.tab = btn.dataset.tab;
        this.renderModal();
        return;
      }

      if (act === "center-toggle-aff") {
        ns.savePrefs({ cleanAff: !this.prefs.cleanAff }).then((p) => {
          this.prefs = p;
          this.toast(p.cleanAff ? "已开启去 AFF 推广链接净化" : "已关闭去 AFF", "info");
          this.renderModal();
          if (this.state.rightMode === "post" && this.state.post) this.renderDetail(true);
        });
        return;
      }

      if (act === "center-add-tempmute") {
        const kwInp = this.modalHost.querySelector("#nsc-tm-kw");
        const amtInp = this.modalHost.querySelector("#nsc-tm-amt");
        const unitSel = this.modalHost.querySelector("#nsc-tm-unit");
        const rawKw = (kwInp && kwInp.value.trim()) || "";
        const kws = parseKeywords(rawKw);
        if (!kws.length) {
          this.toast("请输入要临时屏蔽的关键词", "info");
          return;
        }
        const amt = Number((amtInp && amtInp.value) || 2);
        const unit = (unitSel && unitSel.value) || "days";
        const ms = ns.extras ? ns.extras.parseTempMuteDurationMs(amt, unit) : Math.max(1, amt) * 86400000;
        if (ms <= 0) {
          this.toast("请输入有效的屏蔽时长", "error");
          return;
        }
        const now = Date.now();
        const expiresAt = now + ms;
        const label = `${amt}${unit === "hours" ? "小时" : "天"}`;
        const cur = ns.extras ? ns.extras.pruneExpiredTempMutes(this.prefs.tempMuteKeywords, now) : (this.prefs.tempMuteKeywords || []).slice();
        const kwSet = new Set(kws);
        const next = cur.filter((x) => !kwSet.has(String(x.kw || "").toLowerCase()));
        for (const kw of kws) {
          next.unshift({ kw, expiresAt, createdAt: now, label });
        }
        ns.savePrefs({ tempMuteKeywords: next }).then((p) => {
          this.prefs = p;
          this.toast(`已定时屏蔽 ${kws.length} 个词（${label}后自动解除）`, "success");
          this.renderModal();
          this.renderList(true);
        });
        return;
      }

      if (act === "center-del-tempmute") {
        const targetKw = String(btn.dataset.kw || "").toLowerCase();
        const now = Date.now();
        const next = (ns.extras ? ns.extras.pruneExpiredTempMutes(this.prefs.tempMuteKeywords, now) : (this.prefs.tempMuteKeywords || []))
          .filter((x) => String(x.kw || "").toLowerCase() !== targetKw);
        ns.savePrefs({ tempMuteKeywords: next }).then((p) => {
          this.prefs = p;
          this.toast(`已解除临时屏蔽：${btn.dataset.kw}`, "info");
          this.renderModal();
          this.renderList(true);
        });
        return;
      }

      if (act === "center-tm-preset") {
        const amtInp = this.modalHost.querySelector("#nsc-tm-amt");
        const unitSel = this.modalHost.querySelector("#nsc-tm-unit");
        if (amtInp) amtInp.value = btn.dataset.amt || "2";
        if (unitSel) unitSel.value = btn.dataset.unit || "days";
        return;
      }

      if (act === "center-save-kw") {
        const muteKeywords = (this.modalHost.querySelector("#nsc-c-mute").value || "").trim();
        const muteMode = this.modalHost.querySelector("#nsc-c-mutemode").value;
        const highlightKeywords = (this.modalHost.querySelector("#nsc-c-hl").value || "").trim();
        ns.savePrefs({ muteKeywords, muteMode, highlightKeywords }).then((p) => {
          this.prefs = p;
          this.toast("关键词规则已保存", "success");
          this.renderList(true);
        });
        return;
      }

      if (act === "center-add-block") {
        const raw = (this.modalHost.querySelector("#nsc-c-block-input").value || "").trim();
        if (!raw) return;
        const isNum = /^\d+$/.test(raw);
        this.toggleBlacklist(isNum ? Number(raw) : 0, isNum ? `UID ${raw}` : raw);
        return;
      }

      if (act === "center-unblock") {
        this.toggleBlacklist(Number(btn.dataset.uid || 0), btn.dataset.name || "");
        return;
      }

      if (act === "center-add-friend") {
        const name = (this.modalHost.querySelector("#nsc-c-friend-name").value || "").trim();
        const note = (this.modalHost.querySelector("#nsc-c-friend-note").value || "").trim();
        if (!name) return;
        const isNum = /^\d+$/.test(name);
        this.saveFriendNote(isNum ? Number(name) : 0, isNum ? `UID ${name}` : name, note || "关注");
        return;
      }

      if (act === "center-del-friend") {
        this.removeFriend(Number(btn.dataset.uid || 0), btn.dataset.name || "");
        return;
      }

      if (act === "center-set-checkin-mode") {
        this.setCheckinMode(btn.dataset.mode);
        return;
      }

      if (act === "center-retry-checkin") {
        this.handleCheckIn(this.prefs.autoCheckinMode === "random", true);
        return;
      }

      if (act === "save-note") {
        const note = (this.modalHost.querySelector("#nsc-note-input").value || "").trim();
        const m = this.state.modal;
        this.state.modal = null;
        this.renderModal();
        this.saveFriendNote(m.uid, m.name, note);
        return;
      }

      if (act === "del-note") {
        const m = this.state.modal;
        this.state.modal = null;
        this.renderModal();
        this.removeFriend(m.uid, m.name);
        return;
      }

      if (act === "modal-preview-mode") {
        const m = this.state.modal;
        if (!m || (m.type !== "new" && m.type !== "edit")) return;
        this.closePopover();
        this.syncModalDraftFields();
        m.previewMode = btn.dataset.mode || "edit";
        this.renderModal();
        return;
      }

      if (act === "modal-toggle-fullscreen") {
        const m = this.state.modal;
        if (!m || (m.type !== "new" && m.type !== "edit")) return;
        this.syncModalDraftFields();
        m.fullscreen = !m.fullscreen;
        this.renderModal();
        return;
      }

      if (act === "md-fmt") {
        const targetId = btn.dataset.target || "";
        const ta = targetId ? this.modalHost.querySelector(`#${targetId}`) : null;
        this.applyMdFormat(ta, btn.dataset.fmt || "");
        return;
      }

      if (this.handleTradeModalAction(act, btn)) return;

      if (act === "submit-new-post") {
        this.syncModalDraftFields();
        const m = this.state.modal || {};
        const title = String(m.title || "").trim();
        const category = m.category || "daily";
        const rank = Number(m.rank || 0);
        const content = String(m.content || "").trim();
        if (!title || !content) {
          this.toast("标题与正文不能为空", "error");
          return;
        }
        btn.disabled = true;
        ns.api
          .createDiscussion({ title, category, rank, content })
          .then(async (res) => {
            await ns.saveDraft("newpost:draft", "");
            this.toast("主题已发布", "success");
            this.closePopover();
            this.state.modal = null;
            this.renderModal();
            const newId = Number(res.postId || res.id || (res.data && res.data.id) || 0);
            // Auto-complete lucky draw link __POST_ID__ and register host record
            if (newId > 0 && ns.tradeTools && content.includes(ns.tradeTools.LUCKY_PLACEHOLDER)) {
              const replacedContent = content.replaceAll(ns.tradeTools.LUCKY_PLACEHOLDER, String(newId));
              try {
                await ns.api.editDiscussion({ postId: newId, title, rank, content: replacedContent });
                const draw = ns.tradeTools.parseLuckyLinkFromText(replacedContent);
                if (draw) {
                  ns.tradeTools.upsertLuckyRecord({
                    postId: newId,
                    title,
                    role: "host",
                    time: draw.time,
                    count: draw.count,
                    start: draw.start,
                    dedupe: draw.dedupe
                  });
                }
                this.toast("已自动补全开奖链接并加入抽奖跟踪", "success");
              } catch (err) {
                this.toast(`帖子已发布，但自动补全开奖链接失败：${err.message || err}`, "error");
              }
            }
            this.state.page = 1;
            this.loadList(false);
            if (newId) this.openPost(newId, 1);
          })
          .catch((err) => {
            this.toast(err.message || "发帖失败", "error");
            btn.disabled = false;
          });
        return;
      }

      if (act === "submit-edit-post") {
        this.syncModalDraftFields();
        const m = this.state.modal;
        const post = m && m.post;
        if (!post) return;
        const title = String(m.editTitle !== undefined ? m.editTitle : post.title || "").trim();
        const rank = Number(m.editRank !== undefined ? m.editRank : post.rank || 0);
        const content = String(m.editContent !== undefined ? m.editContent : post.opMarkdown || "").trim();
        if (!title || !content) {
          this.toast("标题与正文不能为空", "error");
          return;
        }
        btn.disabled = true;
        ns.api
          .editDiscussion({ postId: post.id, title, rank, content })
          .then(() => {
            this.toast("修改已保存", "success");
            this.closePopover();
            this.state.modal = null;
            this.renderModal();
            this.loadPost(post.id, 1, false);
          })
          .catch((err) => {
            this.toast(err.message || "编辑失败", "error");
            btn.disabled = false;
          });
        return;
      }

      if (act === "export-backup") {
        this.exportBackup();
        return;
      }

      if (act === "import-backup") {
        this.importBackup();
        return;
      }

      if (act === "fetch-nodeimage-key") {
        this.fetchAndSaveNodeImageKey(true).catch((err) => {
          this.toast(err.message || "自动获取失败", "error");
        });
        return;
      }

      if (act === "modal-pick-image") {
        const targetId = btn.dataset.target || "nsc-new-content";
        const fi = document.createElement("input");
        fi.type = "file";
        fi.accept = "image/*";
        fi.onchange = async () => {
          if (fi.files && fi.files[0]) {
            try {
              const md = await this.uploadImageFile(fi.files[0]);
              const freshTa = this.modalHost.querySelector(`#${targetId}`);
              if (md && freshTa) this.insertAtTextarea(freshTa, `\n${md}\n`);
            } catch (err) {
              this.toast(err.message || "图片上传失败", "error");
            }
          }
        };
        fi.click();
        return;
      }

      if (act === "save-settings") {
        let theme = this.modalHost.querySelector("#nsc-set-theme").value;
        const paletteEl = this.modalHost.querySelector("#nsc-set-palette");
        const palette = paletteEl ? paletteEl.value : this.prefs.palette || "charcoal";
        const prevPalette = this.prefs.palette || "charcoal";
        if (palette !== prevPalette) {
          if (palette === "obsidian" || palette === "charcoal") theme = "dark";
          else if (palette === "paper" || palette === "mist") theme = "light";
        }
        const fontSize = this.modalHost.querySelector("#nsc-set-density").value;
        const sourceMode = this.modalHost.querySelector("#nsc-set-source").value;
        const autoLoad = this.modalHost.querySelector("#nsc-set-autoload").checked;
        const openInNewTab = this.modalHost.querySelector("#nsc-set-newtab").checked;
        const autoCheckin = this.modalHost.querySelector("#nsc-set-autocheckin").checked;
        const autoCheckinMode = this.modalHost.querySelector("#nsc-set-checkinmode").value;
        const nodeImageKey = this.modalHost.querySelector("#nsc-set-nodeimage").value.trim();
        const watchEnabled = this.modalHost.querySelector("#nsc-set-watch-on").checked;
        const watchKeywords = this.modalHost.querySelector("#nsc-set-watch-kw").value.trim();
        const enableTradeTemplates = this.modalHost.querySelector("#nsc-set-tpl").checked;
        const enableCalculator = this.modalHost.querySelector("#nsc-set-calc").checked;
        const enableLuckyTools = this.modalHost.querySelector("#nsc-set-lucky").checked;
        const enableAdminCall = this.modalHost.querySelector("#nsc-set-admincall").checked;
        const enableTradeStatus = this.modalHost.querySelector("#nsc-set-tradestatus").checked;
        const enableRepliedBadge = this.modalHost.querySelector("#nsc-set-replied").checked;
        const hideSigEl = this.modalHost.querySelector("#nsc-set-hidesig");
        const hideSignatures = hideSigEl ? hideSigEl.checked : Boolean(this.prefs.hideSignatures);
        const cleanAffEl = this.modalHost.querySelector("#nsc-set-cleanaff");
        const cleanAff = cleanAffEl ? cleanAffEl.checked : Boolean(this.prefs.cleanAff);
        const affWlEl = this.modalHost.querySelector("#nsc-set-affwl");
        const affWhitelist = affWlEl ? affWlEl.value.trim() : String(this.prefs.affWhitelist || "");
        const catDraft = this.state.modal && this.state.modal._catDraft;
        const categoryOrder = catDraft ? catDraft.categoryOrder : (this.prefs.categoryOrder || []);
        const hiddenCategories = catDraft ? catDraft.hiddenCategories : (this.prefs.hiddenCategories || []);
        ns.savePrefs({ theme, palette, fontSize, sourceMode, autoLoad, openInNewTab, autoCheckin, autoCheckinMode, nodeImageKey, watchEnabled, watchKeywords, enableTradeTemplates, enableCalculator, enableLuckyTools, enableAdminCall, enableTradeStatus, enableRepliedBadge, hideSignatures, cleanAff, affWhitelist, categoryOrder, hiddenCategories }).then((p) => {
          this.prefs = p;
          this.syncTheme(p.theme);
          this.rootEl.dataset.density = p.fontSize || "normal";
          this.rootEl.dataset.hideSig = p.hideSignatures ? "1" : "0";
          ns.sendMessage({ type: "NSC_SYNC_ALARM" }).catch(() => {});
          this.state.modal = null;
          this.state.page = 1;
          this.renderModal();
          this.renderSidebar();
          this.toast("设置已保存", "success");
          this.loadList(false);
          if (this.state.rightMode === "post" && this.state.post) this.renderDetail(true);
        });
      }
    }

    applyAffCleanDOM(container) {
      if (!container || !this.prefs.cleanAff || !ns.extras || !ns.extras.cleanAffURL) return 0;
      const wl = this.prefs.affWhitelist || "";
      let count = 0;
      container.querySelectorAll('.nsc-prose a[href^="http"]').forEach((a) => {
        if (a.dataset.nscAffCleaned === "1") return;
        const rawHref = a.getAttribute("href") || "";
        const res = ns.extras.cleanAffURL(rawHref, wl);
        if (!res || !res.changed) return;
        a.dataset.nscAffCleaned = "1";
        a.dataset.nscAffOrig = res.original;
        a.setAttribute("href", res.url);
        a.setAttribute("rel", "noopener noreferrer nofollow");
        const reasonStr = (res.reasons || []).join(", ");
        a.title = `已去 AFF（${reasonStr}）\n直链：${res.url}`;
        const pill = document.createElement("span");
        pill.className = "nsc-aff-pill";
        pill.textContent = "已去AFF";
        pill.title = `原链接含推广参数（${reasonStr}），已自动改写为：\n${res.url}`;
        a.after(pill);
        count += 1;
      });
      if (count > 0) {
        ns.extras.addAffCleanedCount(count);
        const byline = container.querySelector(".nsc-post-byline");
        if (byline && !byline.querySelector(".nsc-aff-summary-pill")) {
          const sum = document.createElement("button");
          sum.type = "button";
          sum.className = "nsc-aff-summary-pill";
          sum.dataset.action = "open-settings";
          sum.title = "本帖已自动净化 AFF 推广链接，点击可调整去 AFF 开关或白名单";
          sum.textContent = `🛡 已净化 ${count} 处 AFF`;
          byline.appendChild(sum);
        }
      }
      return count;
    }

    enhanceProse(container) {
      if (!container) return;
      this.applyAffCleanDOM(container);
      container.querySelectorAll("blockquote").forEach((bq) => {
        if (bq.dataset.nscCalloutDone) return;
        bq.dataset.nscCalloutDone = "1";
        const firstP = bq.querySelector(":scope > p");
        const raw = firstP ? firstP.innerHTML.trim() : bq.innerHTML.trim();
        const m = raw.match(/^\[!(\w+)\][+-]?(?:\s+([^<\n]+))?(?:<br\s*\/?>)?([\s\S]*)$/i);
        if (!m) return;
        const type = m[1].toLowerCase();
        const title = (m[2] || type.toUpperCase()).trim();
        const rest = (m[3] || "").trim();
        const wrap = document.createElement("div");
        wrap.className = "nsc-callout";
        wrap.dataset.callout = type;
        const head = document.createElement("div");
        head.className = "nsc-callout-title";
        head.textContent = title;
        const body = document.createElement("div");
        body.className = "nsc-callout-body";
        if (rest) body.appendChild(ns.sanitizeHTMLToFragment(`<p>${rest}</p>`));
        if (firstP) {
          let sib = firstP.nextSibling;
          while (sib) {
            const nxt = sib.nextSibling;
            body.appendChild(sib);
            sib = nxt;
          }
        }
        wrap.appendChild(head);
        if (body.childNodes.length) wrap.appendChild(body);
        bq.replaceWith(wrap);
      });

      // Code block header + copy button (with full 16/256/TrueColor ANSI support for NQ benchmarks)
      let hasAnyAnsi = false;
      container.querySelectorAll("pre").forEach((pre) => {
        if (pre.parentElement && pre.parentElement.classList.contains("nsc-code-wrap")) return;
        const codeEl = pre.querySelector("code");
        let lang = "code";
        if (codeEl && codeEl.className) {
          const m = codeEl.className.match(/language-([a-zA-Z0-9_+-]+)/);
          if (m) lang = m[1];
        }
        const rawText = (codeEl || pre).textContent || "";
        const isAnsi =
          lang.toLowerCase() === "ansi" ||
          lang.toLowerCase() === "terminal" ||
          (ns.hasANSICodes && ns.hasANSICodes(rawText));

        if (isAnsi) hasAnyAnsi = true;
        const lineCount = rawText.split("\n").length;
        const canFold = isAnsi && lineCount > 40;

        const wrap = document.createElement("div");
        wrap.className = `nsc-code-wrap${isAnsi ? " is-ansi" : ""}`;
        const bar = document.createElement("div");
        bar.className = "nsc-code-bar";
        bar.innerHTML = `<span>${esc(isAnsi && lang === "code" ? "ansi" : lang)}</span><div class="nsc-code-actions">${canFold ? `<button class="nsc-code-copy" type="button" data-action="toggle-ansi-fold">收起</button>` : ""}${isAnsi ? `<button class="nsc-code-copy" type="button" data-action="copy-code-plain" title="复制去除 ANSI 控制码后的纯文本">纯文本</button>` : ""}<button class="nsc-code-copy" type="button" data-action="copy-code">${I.copy(12)} 复制</button></div>`;

        if (isAnsi && ns.renderANSI && codeEl) {
          // Cache rendered ANSI HTML so toggles (collect / sort / onlyOP) re-render in <1ms
          if (!this._ansiCache) this._ansiCache = new Map();
          const cacheKey = `${rawText.length}:${rawText.slice(0, 64)}:${rawText.slice(-64)}`;
          let rendered = this._ansiCache.get(cacheKey);
          if (!rendered) {
            rendered = ns.renderANSI(rawText);
            if (this._ansiCache.size > 16) {
              const firstKey = this._ansiCache.keys().next().value;
              this._ansiCache.delete(firstKey);
            }
            this._ansiCache.set(cacheKey, rendered);
          }
          const tpl = document.createElement("template");
          tpl.innerHTML = rendered;
          codeEl.textContent = "";
          codeEl.appendChild(tpl.content);
        } else if (!isAnsi && ns.highlightCode && codeEl && rawText.length > 0 && rawText.length < 24000) {
          if (!this._hlCache) this._hlCache = new Map();
          const hlKey = `${rawText.length}:${rawText.slice(0, 64)}:${rawText.slice(-64)}`;
          let highlighted = this._hlCache.get(hlKey);
          if (!highlighted) {
            highlighted = ns.highlightCode(rawText);
            if (this._hlCache.size > 32) {
              const firstKey = this._hlCache.keys().next().value;
              this._hlCache.delete(firstKey);
            }
            this._hlCache.set(hlKey, highlighted);
          }
          const tpl = document.createElement("template");
          tpl.innerHTML = highlighted;
          codeEl.textContent = "";
          codeEl.appendChild(tpl.content);
        }

        pre.parentNode.insertBefore(wrap, pre);
        wrap.appendChild(bar);
        wrap.appendChild(pre);
      });

      if (hasAnyAnsi) {
        const tc = container.querySelector(".nsc-thread-container");
        if (tc) tc.classList.add("is-wide");
      }

      // Highlight @currentUser mentions unmistakably (including parent comment floor)
      const myName = this.state.user && this.state.user.signedIn ? String(this.state.user.username || "").trim() : "";
      if (myName) {
        const myLower = myName.toLowerCase();
        container.querySelectorAll(".nsc-prose").forEach((prose) => {
          let mentionedMe = false;
          prose.querySelectorAll("a").forEach((a) => {
            const txt = (a.textContent || "").trim().toLowerCase();
            if (txt === `@${myLower}` || txt === `@${myLower}:`) {
              a.classList.add("nsc-mention-me");
              mentionedMe = true;
            }
          });
          // Also catch bare @username text not wrapped in <a>
          if (!mentionedMe && (prose.textContent || "").toLowerCase().includes(`@${myLower}`)) {
            const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
            const matches = [];
            let node;
            while ((node = walker.nextNode())) {
              if (node.parentElement && node.parentElement.closest("pre, code, a.nsc-mention-me")) continue;
              if ((node.nodeValue || "").toLowerCase().includes(`@${myLower}`)) matches.push(node);
            }
            const escapedName = myName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const re = new RegExp(`(@${escapedName})(?![a-zA-Z0-9_])`, "gi");
            for (const tn of matches) {
              const parts = (tn.nodeValue || "").split(re);
              if (parts.length <= 1) continue;
              const frag = document.createDocumentFragment();
              for (const part of parts) {
                if (part.toLowerCase() === `@${myLower}`) {
                  const sp = document.createElement("span");
                  sp.className = "nsc-mention-me";
                  sp.textContent = part;
                  frag.appendChild(sp);
                  mentionedMe = true;
                } else if (part) {
                  frag.appendChild(document.createTextNode(part));
                }
              }
              tn.parentNode.replaceChild(frag, tn);
            }
          }
          if (mentionedMe) {
            const msg = prose.closest(".nsc-msg");
            if (msg && !msg.classList.contains("is-mentioning-me")) {
              msg.classList.add("is-mentioning-me");
              const authorBar = msg.querySelector(".nsc-msg-author");
              if (authorBar && !authorBar.querySelector(".nsc-mention-me-badge")) {
                const badge = document.createElement("span");
                badge.className = "nsc-mention-me-badge";
                badge.textContent = "@我";
                authorBar.appendChild(badge);
              }
            }
          }
        });
      }

      // Hydrate NodeSeek inline polls (nsapp://vote?id=N)
      if (!container.classList.contains("nsc-modal-preview") && !container.closest(".nsc-modal-preview")) {
        this.hydratePolls(container);
      }
    }

    hydratePolls(container) {
      if (!container || !ns.api || !ns.api.fetchVoteInfo) return;
      const targets = [];

      // 1) Sanitized <a data-nsapp-vote="N"> or <a>nsapp://vote?id=N</a>
      container.querySelectorAll("[data-nsapp-vote], .nsc-prose a").forEach((el) => {
        if (el.closest(".nsc-poll-card, .nsc-poll-preview-pill, pre, code")) return;
        let vid = Number(el.getAttribute("data-nsapp-vote") || 0);
        if (!vid) {
          const m = (el.textContent || "").trim().match(/^nsapp:\/\/vote\?id=(\d+)$/i);
          if (m) vid = Number(m[1]);
        }
        if (vid > 0) targets.push({ node: el, voteId: vid });
      });

      // 2) Bare text nodes containing nsapp://vote?id=N
      container.querySelectorAll(".nsc-prose").forEach((prose) => {
        const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
        const textNodes = [];
        let node;
        while ((node = walker.nextNode())) {
          if (!node.nodeValue || !/nsapp:\/\/vote\?id=\d+/i.test(node.nodeValue)) continue;
          if (node.parentElement && node.parentElement.closest("pre, code, a, .nsc-poll-card, .nsc-poll-preview-pill, [data-nsapp-vote]")) continue;
          textNodes.push(node);
        }
        for (const tn of textNodes) {
          const re = /nsapp:\/\/vote\?id=(\d+)/gi;
          const val = tn.nodeValue || "";
          let last = 0;
          let m;
          const frag = document.createDocumentFragment();
          const localCards = [];
          while ((m = re.exec(val)) !== null) {
            if (m.index > last) frag.appendChild(document.createTextNode(val.slice(last, m.index)));
            const vid = Number(m[1]);
            const ph = document.createElement("span");
            ph.setAttribute("data-nsapp-vote-inline", String(vid));
            frag.appendChild(ph);
            localCards.push({ node: ph, voteId: vid });
            last = m.index + m[0].length;
          }
          if (!localCards.length) continue;
          if (last < val.length) frag.appendChild(document.createTextNode(val.slice(last)));
          tn.parentNode.replaceChild(frag, tn);
          targets.push(...localCards);
        }
      });

      if (!targets.length) return;
      if (!this._pollManualLoaded) this._pollManualLoaded = new Set();
      const autoLoadedIds = new Set();
      const MAX_AUTO_POLLS = 5;

      for (const { node, voteId } of targets) {
        if (!node.parentNode) continue;
        const card = document.createElement("div");
        card.className = "nsc-poll-card";
        card.dataset.voteId = String(voteId);
        node.replaceWith(card);

        const shouldAutoLoad =
          autoLoadedIds.has(voteId) ||
          autoLoadedIds.size < MAX_AUTO_POLLS ||
          this._pollManualLoaded.has(voteId);
        if (shouldAutoLoad) {
          autoLoadedIds.add(voteId);
          this.loadPollCard(card, voteId, false);
        } else {
          card.innerHTML = `
            <div class="nsc-poll-loading">
              <span>投票 #${voteId}（单页超过 ${MAX_AUTO_POLLS} 个投票已按需折叠）</span>
              <div class="nsc-poll-foot-actions">
                <button type="button" class="nsc-btn sm" data-action="load-poll" data-vote-id="${voteId}">加载投票</button>
                <button type="button" class="nsc-btn ghost sm" data-action="open-native-post">原站查看</button>
              </div>
            </div>
          `;
        }
      }
    }

    async loadPollCard(card, voteId, force = false, notify = false) {
      if (!card || !voteId) return;
      if (!force && ns.api.getCachedVote) {
        const cached = ns.api.getCachedVote(voteId);
        if (cached) {
          this.renderPollCard(card, cached);
          return;
        }
      }
      card.innerHTML = `<div class="nsc-poll-loading"><span>正在加载投票 #${voteId}...</span></div>`;
      try {
        const info = await ns.api.fetchVoteInfo(voteId, force);
        if (!card.isConnected) return;
        this.renderPollCard(card, info);
        if (notify) this.toast("投票状态已刷新", "success");
      } catch (err) {
        if (!card.isConnected) return;
        const msg = esc((err && err.message) || "加载失败");
        if (notify) this.toast((err && err.message) || "刷新失败", "error");
        card.innerHTML = `
          <div class="nsc-poll-error">
            <span>投票 #${voteId} 暂不可用：${msg}</span>
            <div class="nsc-poll-foot-actions">
              <button type="button" class="nsc-btn sm" data-action="retry-poll" data-vote-id="${voteId}">重试</button>
              <button type="button" class="nsc-btn ghost sm" data-action="open-native-post">原站投票</button>
            </div>
          </div>
        `;
      }
    }

    renderPollCard(card, info) {
      if (!card || !info) return;
      if (!this._pollDataMap) this._pollDataMap = new Map();
      if (!this._pollSelections) this._pollSelections = new Map();
      this._pollDataMap.set(info.id, info);

      const signedIn = Boolean(this.state.user && this.state.user.signedIn);
      const canVote = signedIn && !info.hasVoted && !info.locked && info.items.length > 0;
      const selected = this._pollSelections.get(info.id) || new Set();
      const total = info.totalVotes >= 0 ? info.totalVotes : 0;

      const tags = [];
      tags.push(`<span class="nsc-poll-tag">${info.multiple ? (info.maxChoices > 1 && info.maxChoices < info.items.length ? `多选(最多${info.maxChoices})` : "多选") : "单选"}</span>`);
      if (info.isPublic === true) tags.push(`<span class="nsc-poll-tag">公开</span>`);
      else if (info.isPublic === false) tags.push(`<span class="nsc-poll-tag">匿名</span>`);
      if (info.hasVoted) tags.push(`<span class="nsc-poll-tag is-voted"${info._rawKeys ? ` title="字段: ${esc(info._rawKeys)}${info._itemKeys ? ` | 选项: ${esc(info._itemKeys)}` : ""}"` : ""}>已投</span>`);
      if (info.locked) tags.push(`<span class="nsc-poll-tag is-locked">已结束</span>`);

      const optsHtml = info.items.length
        ? info.items
            .map((it) => {
              const isSelected = selected.has(it.id);
              const pct = info.showResults && total > 0 && it.count >= 0 ? Math.round((it.count / total) * 100) : 0;
              const statText = info.showResults && it.count >= 0 ? `${it.count} 票 · ${pct}%` : "";
              const barHtml = info.showResults && it.count >= 0 ? `<span class="nsc-poll-bar" style="width:${pct}%"></span>` : "";
              const checkHtml = `<span class="nsc-poll-check${info.multiple ? " is-multi" : ""}">${it.voted || isSelected ? "✓" : ""}</span>`;
              if (canVote) {
                return `
                  <button type="button" class="nsc-poll-opt is-selectable${isSelected ? " is-selected" : ""}" data-action="toggle-poll-opt" data-vote-id="${info.id}" data-item-id="${it.id}">
                    ${barHtml}
                    <span class="nsc-poll-opt-left">${checkHtml}<span class="nsc-poll-opt-text">${esc(it.text)}</span></span>
                    ${statText ? `<span class="nsc-poll-stat">${statText}</span>` : ""}
                  </button>
                `;
              }
              return `
                <div class="nsc-poll-opt${it.voted ? " is-voted" : ""}">
                  ${barHtml}
                  <span class="nsc-poll-opt-left">${info.hasVoted || info.locked ? checkHtml : ""}<span class="nsc-poll-opt-text">${esc(it.text)}</span></span>
                  ${statText ? `<span class="nsc-poll-stat">${statText}</span>` : ""}
                </div>
              `;
            })
            .join("")
        : `<div class="nsc-poll-loading"><span>暂无选项</span></div>`;

      const footParts = [];
      if (info.showResults && info.totalVotes >= 0) footParts.push(`共 ${info.totalVotes} 票`);
      if (info.voterCount > 0) footParts.push(`${info.voterCount} 人参与`);
      if (!signedIn && !info.locked) footParts.push("登录后可投票");
      else if (info.pendingSync) footParts.push("已提交，等待票数同步");
      else if (canVote && !info.showResults) footParts.push("投票后查看结果 · 提交后不可修改");
      if (info.deadline) footParts.push(`截止 ${esc(info.deadline.slice(0, 16).replace("T", " "))}`);

      card.innerHTML = `
        <div class="nsc-poll-head">
          <div class="nsc-poll-title">${esc(info.title)}</div>
          <div class="nsc-poll-tags">${tags.join("")}</div>
        </div>
        <div class="nsc-poll-options">${optsHtml}</div>
        <div class="nsc-poll-foot">
          <span>${footParts.join(" · ") || `投票 #${info.id}`}</span>
          <div class="nsc-poll-foot-actions">
            <button type="button" class="nsc-btn ghost sm" data-action="refresh-poll" data-vote-id="${info.id}" title="刷新投票结果">刷新</button>
            <button type="button" class="nsc-btn ghost sm" data-action="open-native-post" title="在原站查看投票详情/投票人">原站</button>
            ${canVote ? `<button type="button" class="nsc-btn primary sm" data-action="submit-poll" data-vote-id="${info.id}" ${selected.size ? "" : "disabled"}>提交投票</button>` : ""}
          </div>
        </div>
      `;
    }

    handlePollToggle(btn) {
      const card = btn.closest(".nsc-poll-card");
      const voteId = Number(btn.dataset.voteId || (card && card.dataset.voteId) || 0);
      const rawItemId = btn.dataset.itemId;
      const itemId = rawItemId !== undefined && rawItemId !== "" ? Number(rawItemId) : NaN;
      if (!card || !voteId || !Number.isFinite(itemId) || itemId < 0) return;
      const info = this._pollDataMap && this._pollDataMap.get(voteId);
      if (!info || info.hasVoted || info.locked) return;
      if (!this._pollSelections) this._pollSelections = new Map();
      const sel = this._pollSelections.get(voteId) || new Set();
      if (info.multiple) {
        if (sel.has(itemId)) {
          sel.delete(itemId);
        } else {
          if (info.maxChoices > 0 && sel.size >= info.maxChoices) {
            this.toast(`最多只能选择 ${info.maxChoices} 项`, "info");
            return;
          }
          sel.add(itemId);
        }
      } else {
        sel.clear();
        sel.add(itemId);
      }
      this._pollSelections.set(voteId, sel);
      this.renderPollCard(card, info);
    }

    async handlePollSubmit(btn) {
      const card = btn.closest(".nsc-poll-card");
      const voteId = Number(btn.dataset.voteId || (card && card.dataset.voteId) || 0);
      if (!card || !voteId) return;
      const sel = this._pollSelections && this._pollSelections.get(voteId);
      const ids = sel ? Array.from(sel) : [];
      if (!ids.length) {
        this.toast("请先选择投票选项", "info");
        return;
      }
      btn.disabled = true;
      btn.textContent = "提交中...";
      card.querySelectorAll(".nsc-poll-inline-err").forEach((el) => el.remove());
      try {
        const updated = await ns.api.submitVote(voteId, ids);
        this._pollSelections.delete(voteId);
        this.toast("投票成功", "success");
        if (updated && updated.items && updated.items.length) {
          this.renderPollCard(card, updated);
          if (updated.pendingSync) {
            setTimeout(() => {
              if (card.isConnected) {
                ns.api.fetchVoteInfo(voteId, true).then((fresh) => {
                  if (card.isConnected) this.renderPollCard(card, fresh);
                }).catch(() => {});
              }
            }, 1200);
          }
        } else {
          await this.loadPollCard(card, voteId, true);
        }
      } catch (err) {
        btn.disabled = false;
        btn.textContent = "提交投票";
        const msg = (err && err.message) || "投票失败，请尝试在原站投票";
        this.toast(msg, "error");
        const foot = card.querySelector(".nsc-poll-foot");
        if (foot) {
          const hint = document.createElement("div");
          hint.className = "nsc-poll-inline-err";
          const info = this._pollDataMap && this._pollDataMap.get(voteId);
          const diag = info && info._itemKeys ? `（选项字段: ${info._itemKeys}）` : "";
          hint.innerHTML = `<span>提交失败：${esc(msg)}</span><button type="button" class="nsc-btn sm" data-action="open-native-post" title="在原站完成投票${esc(diag)}">前往原站投票</button>`;
          foot.after(hint);
        }
      }
    }

    bindListScroll() {
      const listEl = this.rootEl.querySelector(".nsc-thread-list");
      if (!listEl || listEl.dataset.scrollBound) return;
      listEl.dataset.scrollBound = "1";
      let ticking = false;
      listEl.addEventListener(
        "scroll",
        () => {
          if (ticking || !this.prefs.autoLoad || !this.state.hasMore || this.state.listLoadingMore || this.state.listLoading) return;
          ticking = true;
          setTimeout(() => {
            ticking = false;
            if (this.prefs.autoLoad && this.state.hasMore && !this.state.listLoadingMore && !this.state.listLoading) {
              if (listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 220) this.loadList(true);
            }
          }, 140);
        },
        { passive: true }
      );
    }

    bindDetailScroll() {
      const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
      if (!scroller || scroller.dataset.scrollBound) return;
      scroller.dataset.scrollBound = "1";
      const progBar = this.rootEl.querySelector("#nsc-prog-bar");
      const updateProgress = () => {
        if (!progBar) return;
        const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        const pct = max > 0 ? Math.min(100, Math.max(0, (scroller.scrollTop / max) * 100)) : 0;
        progBar.style.width = `${pct.toFixed(1)}%`;
      };
      updateProgress();
      let ticking = false;
      scroller.addEventListener(
        "scroll",
        () => {
          updateProgress();
          if (ticking || this.state.rightMode !== "post" || !this.prefs.autoLoad || !this.state.post || this.state.postLoadingMore || this.state.postLoading) return;
          if (this.state.postMaxLoadedPage >= this.state.post.totalPages) return;
          ticking = true;
          setTimeout(() => {
            ticking = false;
            if (this.state.rightMode === "post" && this.prefs.autoLoad && this.state.post && !this.state.postLoadingMore && this.state.postMaxLoadedPage < this.state.post.totalPages) {
              if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 280) {
                this.loadPost(this.state.post.id, this.state.postMaxLoadedPage + 1, true);
              }
            }
          }, 160);
        },
        { passive: true }
      );
    }

    render() {
      if (!this.rootEl.querySelector(".nsc-sidebar")) {
        this.rootEl.innerHTML = `
          <aside class="nsc-sidebar"></aside>
          <section class="nsc-list-col"></section>
          <main class="nsc-detail-col"></main>
        `;
      }
      this.rootEl.classList.toggle("mobile-detail", this.state.mobileDetail);
      this.renderSidebar();
      this.renderList(false);
      this.renderDetail(false);
      this.renderPopover();
      this.renderModal();
    }

    renderSidebar() {
      const el = this.rootEl.querySelector(".nsc-sidebar");
      if (!el) return;
      const u = this.state.user;
      const unread = this.state.unread.total || 0;
      const blCount = (this.prefs.blacklist || []).length;
      const themeLabel = this.prefs.theme === "system" ? "系统" : this.prefs.theme === "light" ? "浅色" : "深色";
      const checkedToday = this.prefs.lastCheckinDate === ns.beijingToday();

      const navCollapse = this.state.navCollapse || {};
      const wsCollapsed = Boolean(navCollapse.workspace);
      const psCollapsed = Boolean(navCollapse.personal);

      const orderedCats = ns.extras ? ns.extras.getOrderedCategories(this.prefs, false) : ns.CATEGORIES;
      const catsHTML = orderedCats.map((c) => {
        const active = this.state.view === "feed" && this.state.category === c.slug;
        return `<button type="button" class="nsc-nav-item ${active ? "active" : ""}" data-action="cat" data-slug="${c.slug}">
          <span class="nav-left"><span class="nav-cat-ico">${I.catIcon ? I.catIcon(c.slug, 14) : `<span class="nsc-cat-dot" style="background:${c.dot}"></span>`}</span><span>${esc(c.name)}</span></span>
        </button>`;
      }).join("");

      const rankText = u.signedIn && u.rank !== null && u.rank !== undefined ? `Lv${u.rank}` : "";

      el.innerHTML = `
        <div class="nsc-brand-row">
          <div class="nsc-brand">
            <span class="nsc-brand-name">NodeSeek Desk</span>
            <span class="nsc-brand-badge" title="当前版本 v${esc(ns.APP_VERSION || "2.4.0")}">v${esc(ns.APP_VERSION || "2.4.0")}</span>
          </div>
          <button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="折叠侧边栏">${I.sidebar(15)}</button>
        </div>

        <div class="nsc-sidebar-actions">
          <button type="button" class="nsc-new-btn" data-action="new-post">${I.plus(15)}<span>新建主题</span></button>
          <button type="button" class="nsc-search-trigger" data-action="open-search">
            <span class="left">${I.search(13)}<span>搜索 / 命令...</span></span>
            <span class="nsc-kbd">Ctrl K</span>
          </button>
        </div>

        <div class="nsc-nav-scroll nsc-scroll">
          <button type="button" class="nsc-nav-group-btn ${wsCollapsed ? "collapsed" : ""}" data-action="toggle-nav-group" data-group="workspace">
            <span>Workspace · 板块</span>
            ${I.chevronDown ? I.chevronDown(12) : ""}
          </button>
          ${wsCollapsed ? "" : catsHTML}

          <button type="button" class="nsc-nav-group-btn ${psCollapsed ? "collapsed" : ""}" data-action="toggle-nav-group" data-group="personal">
            <span>Personal · 个人</span>
            ${I.chevronDown ? I.chevronDown(12) : ""}
          </button>
          ${
            psCollapsed
              ? ""
              : `<button type="button" class="nsc-nav-item ${this.state.view === "notifications" ? "active" : ""}" data-action="view-notifications">
            <span class="nav-left">${I.bell(14)}<span>通知中心</span></span>
            ${unread > 0 ? `<span class="nsc-badge-count">${unread > 99 ? "99+" : unread}</span>` : ""}
          </button>
          <button type="button" class="nsc-nav-item ${this.state.view === "collections" ? "active" : ""}" data-action="view-collections">
            <span class="nav-left">${I.bookmark(14)}<span>官方收藏</span></span>
          </button>
          <button type="button" class="nsc-nav-item" data-action="open-discover-hub" data-tab="hot" title="NS 热榜、最新交易与最新抽奖速览（点击按需拉取）">
            <span class="nav-left">${I.sparkle ? I.sparkle(14) : I.star(14)}<span>热榜与速览</span></span>
            <span class="nsc-mono" style="font-size:10px;color:var(--amber)">HOT</span>
          </button>
          <button type="button" class="nsc-nav-item ${this.state.view === "history" ? "active" : ""}" data-action="view-history">
            <span class="nav-left">${I.history(14)}<span>浏览历史</span></span>
          </button>
          <button type="button" class="nsc-nav-item" data-action="open-filter-center" data-tab="keywords">
            <span class="nav-left">${I.shield(14)}<span>过滤与拉黑</span></span>
            ${blCount > 0 ? `<span class="nsc-mono" style="font-size:10.5px;color:var(--fg-muted)">${blCount}</span>` : ""}
          </button>
          <button type="button" class="nsc-nav-item" data-action="checkin" title="当前模式：${this.prefs.autoCheckinMode === "random" ? "随机鸡腿" : "固定 +5 鸡腿"}（点击立即签到）">
            <span class="nav-left">${I.checkCircle(14)}<span>${checkedToday ? "今日已签到" : "每日签到"}</span></span>
            <span class="nsc-mono" style="font-size:10.5px;color:${checkedToday ? "var(--accent)" : "var(--fg-muted)"}">${checkedToday ? "已签" : this.prefs.autoCheckinMode === "random" ? "随机" : "+5"}</span>
          </button>
          ${this.prefs.enableLuckyTools !== false ? (() => {
            const lBadge = ns.tradeTools ? ns.tradeTools.getLuckyBadgeCount() : 0;
            return `<button type="button" class="nsc-nav-item" data-action="open-lucky-tracker" title="我发起与参与的抽奖跟踪">
              <span class="nav-left">${I.star(14)}<span>抽奖跟踪</span></span>
              ${lBadge > 0 ? `<span class="nsc-badge-count">${lBadge}</span>` : ""}
            </button>`;
          })() : ""}`
          }
        </div>

        <div class="nsc-sidebar-footer">
          <div class="nsc-footer-tools">
            <button type="button" class="nsc-tool-btn" data-action="toggle-theme" title="切换主题（深色/浅色/跟随系统）">${this.prefs.theme === "light" ? I.sun(13) : I.moon(13)}<span>${themeLabel}</span></button>
            <button type="button" class="nsc-tool-btn" data-action="open-settings" title="设置">${I.settings(13)}<span>设置</span></button>
            <button type="button" class="nsc-tool-btn" data-action="switch-original" title="切回原站 (Alt+O)">${I.swap(13)}<span>原站</span></button>
          </div>
          <div class="nsc-user-card" data-action="open-self-popover" data-popover-trigger="self" title="点击展开账号浮窗">
            ${
              u.signedIn && u.avatar
                ? `<img class="nsc-avatar" src="${esc(u.avatar)}" alt="" referrerpolicy="no-referrer">`
                : `<div class="nsc-avatar">${u.signedIn ? esc(initialLetter(u.username)) : I.user(14)}</div>`
            }
            <div class="nsc-user-meta">
              <div style="display:flex;align-items:center;gap:5px;min-width:0">
                <span class="nsc-user-name">${u.signedIn ? esc(u.username) : "未登录 · 点击"}</span>
                ${rankText ? `<span class="${lvBadgeClass(u.rank)}">${rankText}</span>` : ""}
              </div>
              <div class="nsc-user-sub">${u.signedIn ? `${u.coin ? `${u.coin} 鸡腿` : `UID ${u.uid}`}${u.regDays ? ` · ${u.regDays}天` : ""}` : "reuse browser session"}</div>
            </div>
          </div>
        </div>
      `;
    }

    renderLoadMore() {
      const box = this.rootEl.querySelector(".nsc-load-more");
      if (!box) return;
      if (this.state.listLoadingMore) {
        box.textContent = "正在加载更多帖子...";
      } else if (this.state.hasMore) {
        box.innerHTML = `<button type="button" class="nsc-btn sm" data-action="load-more-list">加载更多（第 ${this.state.page + 1} 页）</button>`;
      } else if (this.state.items.length > 0) {
        box.textContent = `已加载全部 ${this.state.items.length} 条`;
      } else {
        box.textContent = "";
      }
    }

    buildThreadItemHTML(it, visited, myRank, colQ, snippetMap = null) {
      const blocked = this.isBlacklisted(it.authorUID, it.author);
      const muteKw = this.matchMuteKeyword(it);
      if ((blocked || muteKw) && !this._revealedIds.has(Number(it.id))) {
        if (this.prefs.muteMode === "hide") return "";
        const reason = blocked ? `已拉黑用户 ${it.author}` : `匹配屏蔽词 [${muteKw}]`;
        return `<div class="nsc-folded-row"><span>${esc(reason)}</span><button type="button" class="nsc-btn ghost sm" data-action="reveal-item" data-id="${it.id}">查看</button></div>`;
      }
      const friend = this.getFriend(it.authorUID, it.author);
      const active = this.state.rightMode === "post" && Number(this.state.postId) === Number(it.id);
      const isVisited = visited.has(`post:${it.id}`) || visited.has(String(it.id));
      const isLocked = it.reqRank > 0 && it.reqRank > myRank;
      const isHL = this.isHighlighted(it);
      const snips = snippetMap || this.state.colSnippets;
      const snippet = colQ && snips ? snips[it.id] || "" : "";
      const cls = [
        "nsc-thread-item",
        active ? "active" : "",
        isVisited ? "is-visited" : "",
        isLocked ? "is-locked" : "",
        isHL ? "is-highlighted" : ""
      ]
        .filter(Boolean)
        .join(" ");
      return `<div class="${cls}" role="button" tabindex="0" data-action="open-post" data-id="${it.id}" data-page="1">
        <div class="nsc-thread-title">${it.isPinned ? '<span class="nsc-pin-tag">PIN</span>' : ""}${it.reqRank > 0 ? `<span class="nsc-lock-badge">${I.lock(9)}Lv${it.reqRank}</span>` : ""}${colQ ? this.highlightText(it.title, colQ) : esc(it.title)}</div>
        ${snippet ? `<div class="nsc-thread-excerpt">${this.highlightText(snippet, colQ)}</div>` : ""}
        <div class="nsc-thread-meta">
          <span class="nsc-meta-left">
            <span class="nsc-cat-tag">${esc(it.categoryName)}</span>
            ${this.prefs.enableRepliedBadge !== false && ns.tradeTools && ns.tradeTools.hasRepliedPost(it.id) ? `<span class="nsc-replied-pill" title="你曾回复过此主题">已回</span>` : ""}
            ${
              it.authorUID
                ? `<button type="button" class="nsc-list-author-btn" data-action="open-user-popover" data-popover-trigger="user" data-uid="${it.authorUID}" data-name="${esc(it.author)}" data-avatar="${esc(it.avatar || "")}" title="查看 ${esc(it.author)} 的主页、主题与评论">${esc(it.author)}</button>`
                : `<span>${esc(it.author)}</span>`
            }
            ${friend ? `<span class="nsc-friend-badge">${I.star(9)}${esc(friend.note)}</span>` : ""}
          </span>
          <span class="nsc-meta-right">
            ${
              it.source !== "local" && it.source !== "rss"
                ? `<span class="nsc-stat" title="${Number(it.views || 0)} 次浏览">${I.eye(11)}${fmtCount(it.views)}</span><span class="nsc-stat" title="${Number(it.replies || 0)} 条评论">${I.message(11)}${fmtCount(it.replies)}</span>`
                : it.replies
                ? `<span class="nsc-stat" title="${Number(it.replies)} 条评论">${I.message(11)}${fmtCount(it.replies)}</span>`
                : ""
            }
            ${it.timeText ? `<span>${esc(it.timeText)}</span>` : ""}
          </span>
        </div>
      </div>`;
    }

    appendListItems(newItems) {
      const listEl = this.rootEl.querySelector(".nsc-thread-list");
      const loadMoreEl = listEl && listEl.querySelector(".nsc-load-more");
      if (!listEl || !loadMoreEl) {
        this.renderList(true);
        return;
      }
      const visited = getVisitedSet();
      const myRank = this.state.user.signedIn && this.state.user.rank !== null ? Number(this.state.user.rank) : 99;
      const colQ = this.state.view === "collections" ? String(this.state.colQuery || "").trim().toLowerCase() : "";
      const visible = colQ
        ? newItems.filter((it) => {
            if (String(it.title || "").toLowerCase().includes(colQ)) return true;
            if (this.state.colMode === "body" && this.state.colSnippets && this.state.colSnippets[it.id]) return true;
            return false;
          })
        : newItems;
      const html = visible.map((it) => this.buildThreadItemHTML(it, visited, myRank, colQ)).join("");
      if (html) loadMoreEl.insertAdjacentHTML("beforebegin", html);
    }

    updateListPager() {
      const pager = this.rootEl.querySelector(".nsc-pager");
      if (!pager) return;
      const prev = pager.querySelector('[data-action="list-prev"]');
      const next = pager.querySelector('[data-action="list-next"]');
      const label = pager.querySelector("span");
      if (prev) prev.disabled = this.state.page <= 1;
      if (next) next.disabled = !this.state.hasMore;
      if (label) label.textContent = `${this.state.items.length} 条 · P${this.state.page}`;
    }

    renderList(preserveScroll = false) {
      const el = this.rootEl.querySelector(".nsc-list-col");
      if (!el) return;
      this.rootEl.classList.toggle("mobile-detail", this.state.mobileDetail);

      const oldList = el.querySelector(".nsc-thread-list");
      const savedTop = preserveScroll && oldList ? oldList.scrollTop : 0;

      let title = ns.categoryName(this.state.category);
      if (this.state.view === "search") title = `搜索: ${this.state.query}`;
      else if (this.state.view === "collections") title = "官方收藏";
      else if (this.state.view === "history") title = "浏览历史";
      else if (this.state.view === "notifications") title = "通知中心";

      const tabsHTML =
        this.state.view === "notifications"
          ? `<div class="nsc-tabs">
              <button type="button" class="nsc-tab ${this.state.notifTab === "reply" ? "active" : ""}" data-action="notif-tab" data-tab="reply">回复${this.state.unread.reply > 0 ? `<span class="nsc-tab-badge">${this.state.unread.reply}</span>` : ""}</button>
              <button type="button" class="nsc-tab ${this.state.notifTab === "at" ? "active" : ""}" data-action="notif-tab" data-tab="at">@我${this.state.unread.at > 0 ? `<span class="nsc-tab-badge">${this.state.unread.at}</span>` : ""}</button>
              <button type="button" class="nsc-tab ${this.state.notifTab === "message" ? "active" : ""}" data-action="notif-tab" data-tab="message">私信${this.state.unread.message > 0 ? `<span class="nsc-tab-badge">${this.state.unread.message}</span>` : ""}</button>
              <button type="button" class="nsc-tab" data-action="mark-all-read" title="全部标为已读">全部已读</button>
            </div>`
          : this.state.view === "collections"
          ? `<div class="nsc-col-search-bar">
              <div class="nsc-col-search-row">
                <input id="nsc-col-search-input" class="nsc-input" type="search" value="${esc(this.state.colQuery || "")}" placeholder="${this.state.colMode === "body" ? "搜索收藏标题与正文（Enter 开始）" : "筛选收藏标题..."}">
                ${this.state.colQuery ? `<button type="button" class="nsc-btn ghost icon-only" style="width:28px;height:28px" data-action="col-clear" title="清除">${I.close(13)}</button>` : ""}
                <button type="button" class="nsc-btn primary sm" data-action="col-search-go" ${this.state.colSearching ? "disabled" : ""}>${this.state.colMode === "body" ? "搜正文" : "搜索"}</button>
              </div>
              <div class="nsc-col-search-meta">
                <div class="modes">
                  <button type="button" class="nsc-btn sm ${this.state.colMode !== "body" ? "active" : "ghost"}" style="height:22px;padding:0 7px;font-size:11px" data-action="col-mode" data-mode="title">仅标题</button>
                  <button type="button" class="nsc-btn sm ${this.state.colMode === "body" ? "active" : "ghost"}" style="height:22px;padding:0 7px;font-size:11px" data-action="col-mode" data-mode="body">含正文</button>
                  ${this.state.hasMore ? `<button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 7px;font-size:11px" data-action="col-load-all" ${this.state.colSearching ? "disabled" : ""}>拉取全部</button>` : ""}
                </div>
                <span id="nsc-col-progress">${esc(this.state.colProgress || "")}</span>
              </div>
            </div>`
          : this.state.view === "history"
          ? `<div class="nsc-tabs">
              <button type="button" class="nsc-tab ${this.state.histTab !== "closed" ? "active" : ""}" data-action="hist-tab" data-tab="all">全部历史</button>
              <button type="button" class="nsc-tab ${this.state.histTab === "closed" ? "active" : ""}" data-action="hist-tab" data-tab="closed">最近关闭</button>
              ${this.state.histTab === "closed" ? `<button type="button" class="nsc-tab" data-action="closed-clear" title="清空最近关闭记录">清空</button>` : ""}
            </div>
            <div class="nsc-col-search-bar">
              <div class="nsc-col-search-row">
                <input id="nsc-hist-search-input" class="nsc-input" type="search" value="${esc(this.state.histQuery || "")}" placeholder="${this.state.histMode === "body" ? "搜索历史标题与正文（Enter 开始）" : "筛选历史标题..."}">
                ${this.state.histQuery ? `<button type="button" class="nsc-btn ghost icon-only" style="width:28px;height:28px" data-action="hist-clear" title="清除">${I.close(13)}</button>` : ""}
                <button type="button" class="nsc-btn primary sm" data-action="hist-search-go" ${this.state.histSearching ? "disabled" : ""}>${this.state.histMode === "body" ? "搜正文" : "搜索"}</button>
              </div>
              <div class="nsc-col-search-meta">
                <div class="modes">
                  <button type="button" class="nsc-btn sm ${this.state.histMode !== "body" ? "active" : "ghost"}" style="height:22px;padding:0 7px;font-size:11px" data-action="hist-mode" data-mode="title">仅标题</button>
                  <button type="button" class="nsc-btn sm ${this.state.histMode === "body" ? "active" : "ghost"}" style="height:22px;padding:0 7px;font-size:11px" data-action="hist-mode" data-mode="body">含正文</button>
                </div>
                <span id="nsc-hist-progress">${esc(this.state.histProgress || "")}</span>
              </div>
            </div>`
          : (this.state.view === "feed" || this.state.view === "search") && this.state.feedFilterOpen
          ? `<div class="nsc-feed-filter-bar">
              <div class="nsc-ff-row">
                <span style="color:var(--fg-muted);font-size:10.5px">排序</span>
                <button type="button" class="nsc-ff-chip ${this.state.feedSort === "default" ? "active" : ""}" data-action="feed-sort" data-sort="default">默认</button>
                <button type="button" class="nsc-ff-chip ${this.state.feedSort === "views" ? "active" : ""}" data-action="feed-sort" data-sort="views">浏览↓</button>
                <button type="button" class="nsc-ff-chip ${this.state.feedSort === "replies" ? "active" : ""}" data-action="feed-sort" data-sort="replies">评论↓</button>
                ${(this.state.feedSort !== "default" || this.state.feedMaxRank > 0 || this.state.feedDays > 0) ? `<button type="button" class="nsc-ff-chip" data-action="feed-filter-reset" style="margin-left:auto">重置</button>` : ""}
              </div>
              <div class="nsc-ff-row">
                <select id="nsc-ff-rank" class="nsc-ff-select" title="按阅读等级上限过滤">
                  <option value="0" ${!this.state.feedMaxRank ? "selected" : ""}>等级不限</option>
                  <option value="1" ${this.state.feedMaxRank === 1 ? "selected" : ""}>≤ Lv1</option>
                  <option value="2" ${this.state.feedMaxRank === 2 ? "selected" : ""}>≤ Lv2</option>
                  <option value="3" ${this.state.feedMaxRank === 3 ? "selected" : ""}>≤ Lv3</option>
                  <option value="4" ${this.state.feedMaxRank === 4 ? "selected" : ""}>≤ Lv4</option>
                  <option value="5" ${this.state.feedMaxRank === 5 ? "selected" : ""}>≤ Lv5</option>
                </select>
                <select id="nsc-ff-days" class="nsc-ff-select" title="按发布时间过滤">
                  <option value="0" ${!this.state.feedDays ? "selected" : ""}>时间不限</option>
                  <option value="1" ${this.state.feedDays === 1 ? "selected" : ""}>1 天内</option>
                  <option value="3" ${this.state.feedDays === 3 ? "selected" : ""}>3 天内</option>
                  <option value="7" ${this.state.feedDays === 7 ? "selected" : ""}>7 天内</option>
                  <option value="30" ${this.state.feedDays === 30 ? "selected" : ""}>30 天内</option>
                </select>
                ${this.state.view === "feed" ? `<button type="button" class="nsc-ff-chip" data-action="feed-multi-fetch" data-count="3" ${this.state.feedMultiLoading ? "disabled" : ""} style="margin-left:auto" title="一次性追加拉取 3 页帖子用于排序筛选">${this.state.feedMultiLoading ? "拉取中..." : "+3页"}</button><button type="button" class="nsc-ff-chip" data-action="feed-multi-fetch" data-count="5" ${this.state.feedMultiLoading ? "disabled" : ""} title="一次性追加拉取 5 页帖子">+5页</button>` : ""}
              </div>
            </div>`
          : "";

      const noticeHTML = this.state.listNotice ? `<div class="nsc-notice-bar"><span>${esc(this.state.listNotice)}</span></div>` : "";
      const visited = getVisitedSet();
      const myRank = this.state.user.signedIn && this.state.user.rank !== null ? Number(this.state.user.rank) : 99;

      let bodyHTML = "";
      if (this.state.listLoading) {
        bodyHTML = `<div class="nsc-skeleton"></div>`.repeat(8);
      } else if (!this.state.items.length) {
        bodyHTML = `<div class="nsc-empty" style="height:260px"><p style="margin:0">暂无内容</p></div>`;
      } else if (this.state.view === "notifications") {
        bodyHTML = this.state.items
          .map((it) => {
            const actorUid = Number(it.actorUID || it.peerUID || 0);
            const actorHTML = actorUid
              ? `<button type="button" class="nsc-list-author-btn" data-action="open-user-popover" data-popover-trigger="user" data-uid="${actorUid}" data-name="${esc(it.actor)}" title="查看 ${esc(it.actor)} 的主页、主题与评论">${esc(it.actor)}</button>`
              : esc(it.actor);
            return `<div class="nsc-thread-item ${!it.read ? "unread" : ""}" role="button" tabindex="0" data-action="open-post" data-id="${it.postId}" data-page="${it.page || 1}" data-floor="${it.floor || 0}" data-notif-id="${it.rawId || 0}" data-notif-kind="${esc(it.kind || this.state.notifTab)}" data-peer-uid="${it.peerUID || 0}" data-actor="${esc(it.actor)}">
              <div class="nsc-thread-title">${!it.read ? '<span class="nsc-unread-pill">未读</span>' : ""}${actorHTML} · ${esc(it.title)}</div>
              ${it.excerpt ? `<div class="nsc-thread-excerpt">${esc(it.excerpt)}</div>` : ""}
              <div class="nsc-thread-meta">
                <span class="nsc-meta-left">${it.kind === "message" ? (it.postId > 0 ? `<button type="button" class="nsc-dm-quick-jump" data-action="open-dm-target" data-post-id="${it.postId}" data-page="${it.page || 1}" data-floor="${it.floor || 0}" data-notif-id="${it.rawId || 0}" title="一键跳转原帖${it.floor > 0 ? ` #${it.floor} 楼` : ""}">${it.floor > 0 ? `看 #${it.floor}` : "看帖"}</button>` : '<span class="nsc-cat-tag">私信</span>') : it.floor ? `<span class="nsc-mono">#${it.floor}</span>` : ""}</span>
                <span class="nsc-meta-right">${esc(it.createdAt)}</span>
              </div>
            </div>`;
          })
          .join("");
      } else {
        const activeSearchQ =
          this.state.view === "collections"
            ? String(this.state.colQuery || "").trim()
            : this.state.view === "history"
            ? String(this.state.histQuery || "").trim()
            : "";
        const activeSearchMode = this.state.view === "history" ? this.state.histMode : this.state.colMode;
        const activeSnippets = this.state.view === "history" ? this.state.histSnippets : this.state.colSnippets;
        const colQ = activeSearchQ.toLowerCase();
        let visibleItems = colQ
          ? this.state.items.filter((it) => {
              if (String(it.title || "").toLowerCase().includes(colQ)) return true;
              if (activeSearchMode === "body" && activeSnippets && activeSnippets[it.id]) return true;
              return false;
            })
          : this.state.items;
        if ((this.state.view === "feed" || this.state.view === "search") && ns.extras && (this.state.feedSort !== "default" || this.state.feedMaxRank > 0 || this.state.feedDays > 0)) {
          visibleItems = ns.extras.filterAndSortFeed(visibleItems, {
            sort: this.state.feedSort,
            maxRank: this.state.feedMaxRank,
            days: this.state.feedDays
          });
        }
        if (!visibleItems.length) {
          bodyHTML = `<div class="nsc-empty" style="height:220px"><p style="margin:0">${colQ ? (this.state.view === "history" ? "没有匹配的历史记录" : "没有匹配的收藏") : (this.state.feedMaxRank || this.state.feedDays ? "当前筛选条件下暂无帖子" : "暂无内容")}</p></div>`;
        } else {
        bodyHTML = visibleItems.map((it) => this.buildThreadItemHTML(it, visited, myRank, activeSearchQ, activeSnippets)).join("");
        }
      }

      const showPager = this.state.view !== "notifications" && this.state.view !== "history";

      el.innerHTML = `
        <div class="nsc-list-header">
          <div class="nsc-list-title-wrap">
            ${this.prefs.sidebarCollapsed ? `<button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="展开侧边栏">${I.sidebar(14)}</button>` : ""}
            <span class="nsc-list-title">${esc(title)}</span>
            <span class="nsc-source-pill ${this.state.listSource === "rss" ? "rss" : ""}" data-action="toggle-source" style="cursor:pointer" title="点击切换数据源模式">${esc(this.state.listSource)}</span>
            ${this.state.view === "feed" ? `<div class="nsc-time-sort-seg" role="group" aria-label="排序方式">
              <button type="button" class="nsc-time-sort-btn ${(this.prefs.feedTimeSort || "reply") !== "post" ? "active" : ""}" data-action="set-feed-time-sort" data-mode="reply" title="按最新回复排序（新评优先）">新评</button>
              <button type="button" class="nsc-time-sort-btn ${this.prefs.feedTimeSort === "post" ? "active" : ""}" data-action="set-feed-time-sort" data-mode="post" title="按发帖时间排序（新帖优先）">新帖</button>
            </div>` : ""}
          </div>
          <div class="nsc-list-actions">
            ${(this.state.view === "feed" || this.state.view === "search") ? `<button type="button" class="nsc-btn ghost icon-only ${this.state.feedFilterOpen || this.state.feedSort !== "default" || this.state.feedMaxRank > 0 || this.state.feedDays > 0 ? "active" : ""}" data-action="toggle-feed-filter" title="筛选 / 排序 / 多页拉取">${I.sort ? I.sort(13) : "⇅"}</button>` : ""}
            <button type="button" class="nsc-btn ghost icon-only" data-action="refresh-list" title="刷新 (R)">${I.refresh(13)}</button>
          </div>
        </div>
        ${tabsHTML}
        ${noticeHTML}
        <div class="nsc-thread-list nsc-scroll">
          ${bodyHTML}
          ${showPager && !this.state.listLoading ? `<div class="nsc-load-more"></div>` : ""}
        </div>
        ${
          showPager
            ? `<div class="nsc-pager">
                <button type="button" class="nsc-btn sm" data-action="list-prev" ${this.state.page <= 1 ? "disabled" : ""}>上一页</button>
                <span>${this.state.items.length} 条 · P${this.state.page}</span>
                <button type="button" class="nsc-btn sm" data-action="list-next" ${!this.state.hasMore ? "disabled" : ""}>下一页</button>
              </div>`
            : ""
        }
        <div class="nsc-resize-handle" data-resize="list" title="拖拽调整宽度，双击重置"></div>
      `;

      this.renderLoadMore();
      this.bindListScroll();
      const colInp = el.querySelector("#nsc-col-search-input");
      if (colInp && !colInp.dataset.enterBound) {
        colInp.dataset.enterBound = "1";
        colInp.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            if (this.state.colMode === "body") this.runCollectionBodySearch();
            else this.renderList(false);
          }
        });
      }
      const histInp = el.querySelector("#nsc-hist-search-input");
      if (histInp && !histInp.dataset.enterBound) {
        histInp.dataset.enterBound = "1";
        histInp.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            if (this.state.histMode === "body") this.runHistoryBodySearch();
            else this.renderList(false);
          }
        });
      }
      if (preserveScroll) {
        const nextList = el.querySelector(".nsc-thread-list");
        if (nextList) nextList.scrollTop = savedTop;
      }
    }

    renderPostLoadMore() {
      const box = this.rootEl.querySelector(".nsc-post-load-more");
      if (!box || !this.state.post) return;
      if (this.state.postLoadingMore) {
        box.textContent = "正在加载后续楼层...";
      } else if (this.state.postMaxLoadedPage < this.state.post.totalPages) {
        box.innerHTML = `<button type="button" class="nsc-btn sm" data-action="load-more-comments">加载第 ${this.state.postMaxLoadedPage + 1} / ${this.state.post.totalPages} 页回复</button>`;
      } else {
        box.textContent = this.state.post.comments.length ? `已显示全部 ${this.state.post.comments.length} 条楼层` : "";
      }
    }

    renderProfileView(el) {
      const pr = this.state.profile;
      if (!pr) return;
      const info = pr.info;
      const name = (info && info.username) || pr.username;
      const avatar = (info && info.avatar) || `${ns.BASE_URL}/avatar/${pr.uid}.png`;
      const isSelf = this.state.user.signedIn && this.state.user.uid === pr.uid;
      const isBlocked = this.isBlacklisted(pr.uid, name);
      const friend = this.getFriend(pr.uid, name);

      let listHTML = "";
      if (pr.tab === "readme") {
        listHTML =
          info && info.readme
            ? `<div class="nsc-profile-readme nsc-prose">${ns.renderSimpleMarkdown(info.readme)}</div>`
            : `<div class="nsc-empty" style="height:180px"><p style="margin:0">该用户未设置个人简介</p></div>`;
      } else if (pr.loading) {
        listHTML = `<div class="nsc-skeleton" style="height:70px"></div>`.repeat(5);
      } else if (pr.error) {
        listHTML = `<div class="nsc-notice-bar" style="border-radius:9px;border:1px solid var(--border)">${esc(pr.error)}</div>`;
      } else if (!pr.items.length) {
        listHTML = `<div class="nsc-empty" style="height:180px"><p style="margin:0">暂无记录</p></div>`;
      } else if (pr.tab === "comments") {
        listHTML = pr.items
          .map(
            (it) => `<button type="button" class="nsc-profile-item" data-action="open-post" data-id="${it.postId}" data-page="${it.page || 1}" data-floor="${it.floor || 0}">
              <div class="nsc-profile-item-title">${esc(it.title)}</div>
              ${it.excerpt ? `<div class="nsc-profile-item-excerpt">${esc(it.excerpt)}</div>` : ""}
              <div class="nsc-profile-item-meta">
                ${it.floor ? `<span>#${it.floor}</span>` : ""}
                <span>${esc(it.createdAt)}</span>
              </div>
            </button>`
          )
          .join("");
      } else {
        listHTML = pr.items
          .map(
            (it) => `<button type="button" class="nsc-profile-item" data-action="open-post" data-id="${it.id || it.postId}" data-page="1">
              <div class="nsc-profile-item-title">${it.rank > 0 ? `<span class="nsc-lock-badge">${I.lock(9)}Lv${it.rank}</span>` : ""}${esc(it.title)}</div>
              <div class="nsc-profile-item-meta">
                ${it.categoryName ? `<span class="nsc-cat-tag">${esc(it.categoryName)}</span>` : ""}
                <span>${esc(it.createdAt || it.timeText || "")}</span>
              </div>
            </button>`
          )
          .join("");
      }

      const showPager = pr.tab !== "readme" && (pr.page > 1 || pr.hasMore);

      el.innerHTML = `
        <div class="nsc-detail-header">
          <div class="nsc-crumb">
            <button type="button" class="nsc-btn ghost icon-only nsc-mobile-back" data-action="mobile-back">${I.arrowLeft(14)}</button>
            ${this.prefs.sidebarCollapsed ? `<button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="展开侧边栏">${I.sidebar(14)}</button>` : ""}
            <button type="button" class="nsc-btn ghost icon-only" data-action="toggle-list-col" title="${this.prefs.listCollapsed ? "展开列表 (Alt+L)" : "收起列表 (Alt+L)"}">${I.panelList ? I.panelList(14) : I.sidebar(14)}</button>
            <span>space</span><span>/</span><strong>${esc(name)}</strong>
          </div>
          <div class="nsc-detail-toolbar">
            ${isSelf ? `<button type="button" class="nsc-btn sm" data-action="open-account-links">${I.edit(13)}<span>编辑资料 / 设置</span></button>` : ""}
            <button type="button" class="nsc-btn sm" data-action="profile-native">${I.external(13)}<span>原站主页</span></button>
          </div>
        </div>
        <div class="nsc-detail-scroll nsc-scroll">
          <div class="nsc-profile-wrap">
            <div class="nsc-profile-banner">
              <div class="nsc-profile-top">
                <img class="nsc-profile-avatar" src="${esc(avatar)}" alt="" referrerpolicy="no-referrer">
                <div class="nsc-profile-info">
                  <div class="nsc-profile-name-row">
                    <span class="nsc-profile-name">${esc(name)}</span>
                    ${info ? `<span class="${lvBadgeClass(info.rank)}">Lv${info.rank}</span>` : ""}
                    ${info && ns.extras ? (() => { const tr = ns.extras.calcUserTrustScore(info); return `<span class="nsc-trust-pill ${tr.level}" title="${esc(tr.summary)}">信誉 ${tr.score} · ${tr.tier}</span>`; })() : ""}
                    ${friend ? `<span class="nsc-friend-badge">${I.star(10)}${esc(friend.note)}</span>` : ""}
                    ${isBlocked ? `<span class="nsc-lock-badge" style="color:var(--danger);background:var(--danger-soft)">已拉黑</span>` : ""}
                  </div>
                  <div class="nsc-profile-sub">
                    <span>UID ${pr.uid}</span>
                    ${info && info.joinedDate ? `<span>${I.calendar(12)} ${esc(info.joinedDate)} 加入</span>` : ""}
                    ${info && info.regDays >= 0 ? `<span style="color:var(--accent)">已注册 ${info.regDays} 天</span>` : ""}
                  </div>
                </div>
                ${
                  !isSelf
                    ? `<div class="nsc-profile-actions">
                        <button type="button" class="nsc-btn primary sm" data-action="open-dm-with-user" data-uid="${pr.uid}" data-name="${esc(name)}" title="直接给 ${esc(name)} 发私信">${I.message(12)}<span>私信</span></button>
                        <button type="button" class="nsc-btn sm" data-action="open-tip-transfer" data-uid="${pr.uid}" title="前往原站打赏鸡腿或转账">🍗 打赏</button>
                        <button type="button" class="nsc-btn sm ${friend ? "active" : ""}" data-action="profile-open-note">${I.star(12)}<span>${friend ? "改备注" : "关注"}</span></button>
                        <button type="button" class="nsc-btn sm ${isBlocked ? "danger" : ""}" data-action="profile-toggle-block">${I.ban(12)}<span>${isBlocked ? "取消拉黑" : "拉黑"}</span></button>
                      </div>`
                    : ""
                }
              </div>

              <div class="nsc-profile-stats-grid">
                <div class="nsc-profile-stat"><div class="val">${info ? `Lv${info.rank}` : "..."}</div><div class="lbl">等级</div></div>
                <div class="nsc-profile-stat"><div class="val">${info ? info.regDays : "..."}</div><div class="lbl">注册天数</div></div>
                <div class="nsc-profile-stat"><div class="val">${info ? info.coin : "..."}</div><div class="lbl">鸡腿</div></div>
                <button type="button" class="nsc-profile-stat ${pr.tab === "discussions" ? "active" : ""}" data-action="profile-tab" data-tab="discussions" title="点击查看全部主题"><div class="val">${info ? info.nPost : "..."}</div><div class="lbl">主题</div></button>
                <button type="button" class="nsc-profile-stat ${pr.tab === "comments" ? "active" : ""}" data-action="profile-tab" data-tab="comments" title="点击查看全部评论"><div class="val">${info ? info.nComment : "..."}</div><div class="lbl">评论</div></button>
              </div>

              ${info && info.bio ? `<div class="nsc-profile-bio">${esc(info.bio)}</div>` : ""}
            </div>

            <div class="nsc-profile-tabs">
              <button type="button" class="nsc-btn sm ${pr.tab === "discussions" ? "active" : "ghost"}" data-action="profile-tab" data-tab="discussions">主题${info && info.nPost ? ` (${info.nPost})` : ""}</button>
              <button type="button" class="nsc-btn sm ${pr.tab === "comments" ? "active" : "ghost"}" data-action="profile-tab" data-tab="comments">评论${info && info.nComment ? ` (${info.nComment})` : ""}</button>
              ${info && info.readme ? `<button type="button" class="nsc-btn sm ${pr.tab === "readme" ? "active" : "ghost"}" data-action="profile-tab" data-tab="readme">简介</button>` : ""}
              ${isSelf ? `<button type="button" class="nsc-btn sm ${pr.tab === "collections" ? "active" : "ghost"}" data-action="profile-tab" data-tab="collections">收藏</button>` : ""}
            </div>

            ${listHTML}

            ${
              showPager
                ? `<div class="nsc-floor-pager">
                    <button type="button" class="nsc-btn sm" data-action="profile-page" data-page="${pr.page - 1}" ${pr.page <= 1 ? "disabled" : ""}>上一页</button>
                    <span>第 ${pr.page} 页</span>
                    <button type="button" class="nsc-btn sm" data-action="profile-page" data-page="${pr.page + 1}" ${!pr.hasMore ? "disabled" : ""}>下一页</button>
                  </div>`
                : ""
            }
          </div>
        </div>
      `;
      this.enhanceProse(el);
    }

    renderDetail(preserveScroll = false) {
      const el = this.rootEl.querySelector(".nsc-detail-col");
      if (!el) return;

      if (this.state.rightMode === "dm" && this.state.activeDM) {
        const dm = this.state.activeDM;
        const hasTargetPost = Number(dm.postId || 0) > 0;
        const targetLabel = dm.floor > 0 ? `查看评论 #${dm.floor}` : "查看原帖";
        const linkedUID = Number(dm.linkedUserUID || 0);
        const linkedName = dm.linkedUserName || (linkedUID ? `UID ${linkedUID}` : "");
        const showLinkedUserBtn = linkedUID > 0 && linkedUID !== Number(dm.peerUID || 0);
        const threadMsgs = (!dm.isSystem && dm.peerUID && ns.api.getDMThread) ? ns.api.getDMThread(dm.peerUID) : [];
        const dmDiag = (!dm.isSystem && dm.peerUID && ns.api.getDMDiag) ? ns.api.getDMDiag(dm.peerUID) : "";
        let bubblesHTML = "";
        if (this.state.dmLoading && !threadMsgs.length) {
          bubblesHTML = `<div class="nsc-dm-bubble" style="color:var(--fg-muted);font-size:13px">正在加载与 ${esc(dm.actor || "对方")} 的完整对话记录...</div>`;
        } else if (threadMsgs.length > 0) {
          bubblesHTML = `<div class="nsc-dm-thread">${threadMsgs.map((tm) => `<div class="nsc-dm-msg-row ${tm.isFromMe ? "is-me" : ""}">
              <div class="nsc-dm-msg-bubble nsc-prose">${tm.contentHTML || `<p>${esc(tm.excerpt || "")}</p>`}</div>
              <div class="nsc-dm-msg-time">${tm.isFromMe ? "我 · " : `${esc(tm.actor || "")} · `}${esc(tm.createdAt || "")}</div>
            </div>`).join("")}</div>`;
        } else if (this.state.dmLoadError) {
          bubblesHTML = `<div class="nsc-dm-inline-err" style="margin-top:12px"><span>对话记录加载失败：${esc(this.state.dmLoadError)}</span><button type="button" class="nsc-btn sm" data-action="dm-refresh-thread">重试</button></div>`;
        } else if (dm.contentHTML || dm.excerpt) {
          bubblesHTML = `<div class="nsc-dm-bubble nsc-prose">${dm.contentHTML || `<p>${esc(dm.excerpt || "")}</p>`}</div>`;
        } else {
          bubblesHTML = `<div class="nsc-dm-bubble" style="color:var(--fg-muted);font-size:12.5px">${dmDiag ? `暂未解析到对方消息记录（接口返回字段：${esc(dmDiag)}，可点右上角刷新或去原站查看）` : "暂无历史消息记录，可在下方直接发送第一条私信。"}</div>`;
        }
        const canReplyInline = !dm.isSystem && Number(dm.peerUID || 0) > 0;
        el.innerHTML = `
          <div class="nsc-detail-header">
            <div class="nsc-crumb">
              <button type="button" class="nsc-btn ghost icon-only nsc-mobile-back" data-action="mobile-back">${I.arrowLeft(14)}</button>
              <span>message</span><span>/</span><strong>${esc(dm.actor || "私信会话")}</strong>
            </div>
            <div class="nsc-detail-toolbar">
              ${canReplyInline ? `<button type="button" class="nsc-btn ghost icon-only" data-action="dm-refresh-thread" title="刷新与对方的完整对话记录" ${this.state.dmLoading ? "disabled" : ""}>${I.refresh(13)}</button>` : ""}
              ${showLinkedUserBtn ? `<button type="button" class="nsc-btn sm" data-action="open-user-popover" data-popover-trigger="user" data-uid="${linkedUID}" data-name="${esc(linkedName)}">${I.user(13)}<span>${esc(linkedName)}</span></button>` : ""}
              ${dm.peerUID && !dm.isSystem ? `<button type="button" class="nsc-btn sm" data-action="open-user-popover" data-popover-trigger="user" data-uid="${dm.peerUID}" data-name="${esc(dm.actor || "")}">${I.user(13)}<span>对方资料</span></button>` : ""}
              ${hasTargetPost ? `<button type="button" class="nsc-btn primary sm" data-action="open-dm-target" data-post-id="${dm.postId}" data-page="${dm.page || 1}" data-floor="${dm.floor || 0}">${I.link(13)}<span>${targetLabel}</span></button>` : `<button type="button" class="nsc-btn sm" data-action="open-native-dm" data-peer-uid="${dm.peerUID || 0}">${I.external(13)}<span>原站完整对话</span></button>`}
            </div>
          </div>
          <div class="nsc-detail-scroll nsc-scroll">
            <div class="nsc-dm-wrap">
              <div class="nsc-dm-card">
                <div class="nsc-msg-head" style="margin-bottom:0">
                  <div class="nsc-msg-author">
                    ${
                      dm.peerUID
                        ? `<img class="nsc-avatar" src="${esc(ns.BASE_URL + "/avatar/" + dm.peerUID + ".png")}" alt="" referrerpolicy="no-referrer">`
                        : `<span class="nsc-avatar">${esc(initialLetter(dm.actor))}</span>`
                    }
                    <div>
                      <div style="font-size:14.5px;font-weight:600">${esc(dm.actor || "私信会话")}</div>
                      <div class="nsc-floor-badge">${dm.peerUID ? `UID ${dm.peerUID} · ` : ""}${esc(dm.createdAt || "")}${threadMsgs.length > 1 ? ` · 共 ${threadMsgs.length} 条缓存对话` : ""}</div>
                    </div>
                  </div>
                </div>
                ${bubblesHTML}
                ${canReplyInline ? `<div class="nsc-dm-composer">
                  <textarea id="nsc-dm-reply-input" class="nsc-textarea" style="min-height:74px" placeholder="发送私信给 ${esc(dm.actor || "")}（支持 Markdown，Ctrl+Enter 发送）">${esc(this.state.dmReplyDraft || "")}</textarea>
                  ${this.state.dmLastError ? `<div class="nsc-dm-inline-err">
                    <span>${esc(this.state.dmLastError)}</span>
                    <div style="display:flex;gap:6px;flex-wrap:wrap">
                      <button type="button" class="nsc-btn sm" data-action="dm-copy-draft">复制草稿</button>
                      <a class="nsc-btn primary sm" href="${esc(`${ns.BASE_URL}/notification#/message?mode=talk&to=${dm.peerUID || 0}`)}" target="_blank" rel="noopener noreferrer">${I.external(12)}<span>新标签去原站发送</span></a>
                    </div>
                  </div>` : ""}
                  <div class="nsc-dm-composer-foot">
                    <span style="font-size:11.5px;color:var(--fg-muted)">支持 Markdown 与 Ctrl+Enter 快捷发送（已直连原站私信接口）。</span>
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                      <a class="nsc-btn ghost sm" href="${esc(`${ns.BASE_URL}/notification#/message?mode=talk&to=${dm.peerUID || 0}`)}" target="_blank" rel="noopener noreferrer">${I.external(12)}<span>原站对话</span></a>
                      <button type="button" class="nsc-btn primary sm" data-action="dm-send-reply" ${this.state.dmSending ? "disabled" : ""}>${I.reply(13)}<span>${this.state.dmSending ? "发送中..." : "发送私信"}</span></button>
                    </div>
                  </div>
                </div>` : `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;gap:8px;flex-wrap:wrap">
                  <span style="font-size:12px;color:var(--fg-muted)">${hasTargetPost ? "点击文中链接或右侧按钮可直接在工作台跳转。" : "系统通知仅作提醒查看。"}</span>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    ${hasTargetPost ? `<button type="button" class="nsc-btn primary sm" data-action="open-dm-target" data-post-id="${dm.postId}" data-page="${dm.page || 1}" data-floor="${dm.floor || 0}">${I.link(13)}<span>${targetLabel}</span></button>` : `<button type="button" class="nsc-btn primary sm" data-action="open-native-dm" data-peer-uid="${dm.peerUID || 0}">${I.external(13)}<span>打开原站消息页</span></button>`}
                  </div>
                </div>`}
              </div>
            </div>
          </div>
        `;
        this.enhanceProse(el);
        return;
      }

      if (this.state.rightMode === "profile" && this.state.profile) {
        this.renderProfileView(el);
        return;
      }

      const oldScroller = el.querySelector(".nsc-detail-scroll");
      const savedTop = preserveScroll && oldScroller ? oldScroller.scrollTop : 0;

      if (this.state.rightMode === "empty" || !this.state.postId) {
        el.innerHTML = `
          <div class="nsc-detail-header">
            <div class="nsc-crumb">
              ${this.prefs.sidebarCollapsed ? `<button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="展开侧边栏">${I.sidebar(14)}</button>` : ""}
              <button type="button" class="nsc-btn ghost icon-only" data-action="toggle-list-col" title="${this.prefs.listCollapsed ? "展开列表 (Alt+L)" : "收起列表 (Alt+L)"}">${I.panelList ? I.panelList(14) : I.sidebar(14)}</button>
              <span>nodeseek</span><span>/</span><strong>${esc(this.state.category)}</strong>
            </div>
            <div class="nsc-detail-toolbar">
              ${this.prefs.enableCalculator !== false ? `<button type="button" class="nsc-btn sm ${this.state.floatCalc && this.state.floatCalc.open ? "active" : ""}" data-action="open-calculator" title="打开可拖动悬浮价值计算器（自动读取当前帖参数）">计算器</button>` : ""}
              <button type="button" class="nsc-btn sm" data-action="switch-original">${I.external(13)}<span>切回原站</span></button>
            </div>
          </div>
          <div class="nsc-empty">
            <div class="nsc-empty-icon">${I.message(22)}</div>
            <h2>NodeSeek Desk</h2>
            <p>支持无限浏览全部帖子、应用内个人主页与注册天数、固定 +5 自动签到、拉黑与关键词过滤、Callout 与快捷回复。</p>
            <div class="nsc-shortcut-grid">
              <span class="nsc-shortcut-pill"><span class="nsc-kbd">Ctrl K</span> 搜索/命令</span>
              <span class="nsc-shortcut-pill"><span class="nsc-kbd">J / K</span> 上下帖</span>
              <span class="nsc-shortcut-pill"><span class="nsc-kbd">Alt L</span> 收起列表</span>
              <span class="nsc-shortcut-pill"><span class="nsc-kbd">Alt N</span> 发新帖</span>
              <span class="nsc-shortcut-pill"><span class="nsc-kbd">R</span> 刷新</span>
              <span class="nsc-shortcut-pill"><span class="nsc-kbd">Alt O</span> 切回原站</span>
            </div>
          </div>
        `;
        return;
      }

      if (this.state.postLoading) {
        el.innerHTML = `
          <div class="nsc-detail-header">
            <div class="nsc-crumb">
              <button type="button" class="nsc-btn ghost icon-only nsc-mobile-back" data-action="mobile-back">${I.arrowLeft(14)}</button>
              ${this.prefs.sidebarCollapsed ? `<button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="展开侧边栏">${I.sidebar(14)}</button>` : ""}
              <button type="button" class="nsc-btn ghost icon-only" data-action="toggle-list-col" title="${this.prefs.listCollapsed ? "展开列表 (Alt+L)" : "收起列表 (Alt+L)"}">${I.panelList ? I.panelList(14) : I.sidebar(14)}</button>
              <span>loading #${this.state.postId}...</span>
            </div>
          </div>
          <div class="nsc-detail-scroll nsc-scroll">
            <div class="nsc-thread-container">
              <div class="nsc-skeleton" style="height:36px;width:72%"></div>
              <div class="nsc-skeleton" style="height:180px;margin-top:16px"></div>
              <div class="nsc-skeleton" style="height:96px;margin-top:12px"></div>
            </div>
          </div>
        `;
        return;
      }

      if (this.state.postError || !this.state.post) {
        el.innerHTML = `
          <div class="nsc-detail-header">
            <div class="nsc-crumb">
              <button type="button" class="nsc-btn ghost icon-only nsc-mobile-back" data-action="mobile-back">${I.arrowLeft(14)}</button>
              ${this.prefs.sidebarCollapsed ? `<button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="展开侧边栏">${I.sidebar(14)}</button>` : ""}
              <button type="button" class="nsc-btn ghost icon-only" data-action="toggle-list-col" title="${this.prefs.listCollapsed ? "展开列表 (Alt+L)" : "收起列表 (Alt+L)"}">${I.panelList ? I.panelList(14) : I.sidebar(14)}</button>
              <span>#${this.state.postId}</span>
            </div>
            <div class="nsc-detail-toolbar">
              <button type="button" class="nsc-btn sm" data-action="open-native-post">${I.external(13)} 原站打开</button>
            </div>
          </div>
          <div class="nsc-empty">
            <h2>无法加载该帖子</h2>
            <p>${esc(this.state.postError || "可能是网络异常或需要原站验证权限")}</p>
            <button type="button" class="nsc-btn primary" data-action="open-native-post">在原站打开</button>
          </div>
        `;
        return;
      }

      const p = this.state.post;
      const isAuthor =
        this.state.user.signedIn &&
        ((this.state.user.uid > 0 && this.state.user.uid === p.authorUID) ||
          (this.state.user.username && this.state.user.username === p.author));

      let comments = this.prefs.onlyOP ? p.comments.filter((c) => c.isOP) : p.comments.slice();
      if (this.prefs.commentOrder === "desc") comments.reverse();

      const commentsHTML = comments
        .map((c) => {
          const blocked = this.isBlacklisted(c.authorUID, c.author);
          if (blocked && !this._revealedFloors.has(c.floor)) {
            if (this.prefs.muteMode === "hide") return "";
            return `<div class="nsc-blocked-comment"><span>已拉黑用户 ${esc(c.author)} 的回复（#${c.floor}）</span><button type="button" class="nsc-btn ghost sm" data-action="reveal-floor" data-floor="${c.floor}">临时查看</button></div>`;
          }
          const friend = this.getFriend(c.authorUID, c.author);
          const isMyReply = this.state.user.signedIn && this.state.user.uid > 0 && Number(c.authorUID) === Number(this.state.user.uid);
          const isOPFloor = Boolean(
            c.isOP ||
            (p.authorUID > 0 && Number(c.authorUID) === Number(p.authorUID)) ||
            (p.author && p.author !== "坛友" && c.author === p.author)
          );
          return `<article class="nsc-msg ${isOPFloor ? "is-op-reply" : ""}" id="nsc-floor-${c.floor}">
            <div class="nsc-msg-head">
              <div class="nsc-msg-author">
                <button type="button" class="nsc-author-trigger" data-action="open-user-popover" data-popover-trigger="user" data-uid="${c.authorUID || 0}" data-name="${esc(c.author)}" data-avatar="${esc(c.avatar || "")}">
                  ${
                    c.avatar
                      ? `<img class="nsc-avatar sm" src="${esc(c.avatar)}" alt="" referrerpolicy="no-referrer">`
                      : `<span class="nsc-avatar sm">${esc(initialLetter(c.author))}</span>`
                  }
                  <span>${esc(c.author)}</span>
                  ${renderLvBadge(null, c.authorUID)}
                </button>
                ${friend ? `<span class="nsc-friend-badge">${I.star(9)}${esc(friend.note)}</span>` : ""}
                ${isOPFloor ? '<span class="nsc-op-badge" title="此楼为楼主本人的回复">楼主</span>' : ""}
                <button type="button" class="nsc-floor-badge" data-action="copy-floor-link" data-floor="${c.floor}" title="点击复制 #${c.floor} 楼直链">#${c.floor}</button>
                <span class="nsc-floor-badge" title="${esc(c.createdAt)}">${esc(c.timeShort || c.createdAt)}</span>
              </div>
              <div class="nsc-msg-actions">
                <button type="button" class="nsc-vote-btn" data-action="vote-comment" data-kind="like" data-cid="${c.commentId || 0}" data-pid="${p.id}" title="加鸡腿（消耗鸡腿）">🍗${this.buildVoteCountHTML(c.likes)}</button>
                <button type="button" class="nsc-vote-btn" data-action="vote-comment" data-kind="upvote" data-cid="${c.commentId || 0}" data-pid="${p.id}" title="赞同">${I.thumbsUp(12)}${this.buildVoteCountHTML(c.upvotes)}</button>
                <button type="button" class="nsc-vote-btn" data-action="vote-comment" data-kind="dislike" data-cid="${c.commentId || 0}" data-pid="${p.id}" title="反对">${I.thumbsDown(12)}${this.buildVoteCountHTML(c.dislikes)}</button>
                ${isMyReply ? `<button type="button" class="nsc-btn ghost icon-only" style="width:26px;height:26px" data-action="open-native-floor" data-floor="${c.floor}" title="在原站编辑/删除此评论">${I.edit(12)}</button>` : ""}
                <button type="button" class="nsc-btn ghost icon-only" style="width:26px;height:26px" data-action="copy-floor-link" data-floor="${c.floor}" title="复制 #${c.floor} 楼直链">${I.link(12)}</button>
                <button type="button" class="nsc-btn ghost sm" data-action="quote-floor" data-floor="${c.floor}" data-author="${esc(c.author)}" title="引用回复">${I.reply(13)} 回复</button>
              </div>
            </div>
            <div class="nsc-prose">${c.contentHTML}</div>
          </article>`;
        })
        .join("");

      const floorPager =
        p.totalPages > 1
          ? `<div class="nsc-floor-pager">
              <button type="button" class="nsc-btn sm" data-action="post-page" data-page="${p.page - 1}" ${p.page <= 1 ? "disabled" : ""}>上一页</button>
              <button type="button" class="nsc-btn ghost sm nsc-mono" data-action="jump-post-page" title="点击输入页码跳转">${this.state.postMaxLoadedPage} / ${p.totalPages}</button>
              <button type="button" class="nsc-btn sm" data-action="post-page" data-page="${this.state.postMaxLoadedPage + 1}" ${this.state.postMaxLoadedPage >= p.totalPages ? "disabled" : ""}>下一页</button>
            </div>`
          : "";

      const opFriend = this.getFriend(p.authorUID, p.author);
      const tt = ns.tradeTools;
      const tradeType = isAuthor && this.prefs.enableTradeStatus !== false && tt ? tt.detectTradeType(p.title, p.category) : "";
      const tradeStatusBtns = tradeType
        ? (tradeType === "sell"
            ? `<span class="nsc-trade-status-group"><button type="button" class="nsc-btn sm primary" data-action="set-trade-status" data-status="已出">已出</button><button type="button" class="nsc-btn sm" data-action="set-trade-status" data-status="不出了">不出了</button></span>`
            : `<span class="nsc-trade-status-group"><button type="button" class="nsc-btn sm primary" data-action="set-trade-status" data-status="已收">已收</button><button type="button" class="nsc-btn sm" data-action="set-trade-status" data-status="不收了">不收了</button></span>`)
        : "";
      const luckyDraw = tt ? tt.parseLuckyLinkFromText(p.opMarkdown || p.contentHTML || "") : null;
      const isLuckyAnnounced = /[【\[]\s*(?:已开奖|开奖)\s*[】\]]/.test(String(p.title || ""));
      const luckyAnnounceBtn =
        isAuthor && this.prefs.enableLuckyTools !== false && luckyDraw && luckyDraw.time > 0 && Date.now() >= luckyDraw.time && !isLuckyAnnounced
          ? `<button type="button" class="nsc-btn sm primary" data-action="open-lucky-announce" title="开奖时间已到，公布中奖名单">🎁 公布中奖</button>`
          : "";
      // Auto-detect my replies in loaded comments + auto-track lucky draws I hosted or joined
      if (tt && this.state.user && this.state.user.signedIn) {
        const myUid = Number(this.state.user.uid || 0);
        const myName = String(this.state.user.username || "").trim();
        let repliedInThisPost = false;
        for (const c of p.comments || []) {
          if ((myUid > 0 && Number(c.authorUID) === myUid) || (myName && c.author === myName)) {
            tt.recordMyReply(p.id, c.floor);
            repliedInThisPost = true;
          }
        }
          if (luckyDraw && luckyDraw.postId === Number(p.id) && this.prefs.enableLuckyTools !== false) {
          if (isAuthor) {
            tt.upsertLuckyRecord({
              postId: p.id, title: p.title, role: "host",
              rawUrl: luckyDraw.rawUrl || "",
              time: luckyDraw.time, count: luckyDraw.count, start: luckyDraw.start, dedupe: luckyDraw.dedupe,
              announced: isLuckyAnnounced
            });
          } else if (repliedInThisPost) {
            tt.upsertLuckyRecord({
              postId: p.id, title: p.title, role: "participant",
              rawUrl: luckyDraw.rawUrl || "",
              time: luckyDraw.time, count: luckyDraw.count, start: luckyDraw.start, dedupe: luckyDraw.dedupe
            });
          }
        }
      }
      const myFloors = this.prefs.enableRepliedBadge !== false && tt ? tt.getMyReplyFloors(p.id) : [];
      const myRepliesBarHTML = myFloors.length
        ? `<div class="nsc-my-replies-bar"><span>我的回复：</span>${myFloors.slice(0, 12).map((fl) => `<button type="button" class="nsc-btn sm" style="height:22px;padding:0 7px;font-size:11px" data-action="jump-my-floor" data-floor="${fl}">#${fl}</button>`).join("")}</div>`
        : "";
      const opVotes = p.opVotes || { likes: 0, upvotes: 0, dislikes: 0 };

      el.innerHTML = `
        <div class="nsc-detail-header">
          <div class="nsc-crumb">
            <button type="button" class="nsc-btn ghost icon-only nsc-mobile-back" data-action="mobile-back">${I.arrowLeft(14)}</button>
            ${this.prefs.sidebarCollapsed ? `<button type="button" class="nsc-btn ghost icon-only" data-action="toggle-sidebar" title="展开侧边栏">${I.sidebar(14)}</button>` : ""}
            <button type="button" class="nsc-btn ghost icon-only" data-action="toggle-list-col" title="${this.prefs.listCollapsed ? "展开列表 (Alt+L)" : "收起列表 (Alt+L)"}">${I.panelList ? I.panelList(14) : I.sidebar(14)}</button>
            <span>${esc(p.categoryName)}</span>
            <span>/</span>
            <strong>#${p.id}</strong>
          </div>
          <div class="nsc-detail-toolbar">
            <button type="button" class="nsc-btn sm ${this.prefs.onlyOP ? "active" : ""}" data-action="toggle-only-op">只看楼主</button>
            <button type="button" class="nsc-btn sm ${this.prefs.commentOrder === "desc" ? "active" : ""}" data-action="toggle-comment-order" title="切换评论顺序">${I.sort(12)}<span>${this.prefs.commentOrder === "desc" ? "倒序" : "正序"}</span></button>
            <button type="button" class="nsc-btn sm ${p.collected ? "active" : ""}" data-action="toggle-collect" title="同步官方收藏">${p.collected ? I.bookmarkFill(13) : I.bookmark(13)}<span>${p.collected ? "已收藏" : "收藏"}${p.collectionCount > 0 ? ` ${p.collectionCount}` : ""}</span></button>
            <button type="button" class="nsc-btn ghost icon-only ${this.state.postFilterOpen ? "active" : ""}" data-action="toggle-post-filter" title="在已加载楼层中搜索关键词">${I.search(13)}</button>
            ${isAuthor ? `<button type="button" class="nsc-btn sm" data-action="edit-post" title="编辑帖子">${I.edit(13)} 编辑</button>` : ""}
            ${this.prefs.enableCalculator !== false ? `<button type="button" class="nsc-btn sm ${this.state.floatCalc && this.state.floatCalc.open ? "active" : ""}" data-action="open-calculator" title="悬浮价值计算器（自动读取当前帖续费与到期日）">计算器</button>` : ""}
            <button type="button" class="nsc-btn ghost icon-only" data-action="copy-post-link" title="复制链接">${I.copy(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="refresh-post" title="刷新帖子">${I.refresh(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="open-native-post" title="在原站打开（举报/管理/原站功能）">${I.external(13)}</button>
          </div>
        </div>
        <div class="nsc-read-progress"><div id="nsc-prog-bar"></div></div>

        <div class="nsc-detail-scroll nsc-scroll">
          <div class="nsc-thread-container">
            ${p.fallbackNotice ? `<div class="nsc-notice-bar" style="margin-bottom:16px;border-radius:9px;border:1px solid var(--border)">${esc(p.fallbackNotice)}</div>` : ""}

            <header class="nsc-post-head">
              <h1 class="nsc-post-h1">${esc(p.title)}</h1>
              <div class="nsc-post-byline">
                <span class="nsc-cat-tag">${esc(p.categoryName)}</span>
                ${p.rank > 0 ? `<span class="nsc-lock-badge" style="margin-right:0">${I.lock(9)} 阅读 ≥ Lv${p.rank}</span>` : ""}
                <span class="nsc-stat nsc-mono" title="${Number(p.views || 0)} 次浏览">${I.eye(12)}${fmtCount(p.views)}</span>
                <span class="nsc-stat nsc-mono" title="${Number(p.replies || 0)} 条评论">${I.message(12)}${fmtCount(p.replies)}</span>
                <span class="nsc-mono">${esc(p.publishedAt || "")}</span>
              </div>
            </header>

            ${
              p.page === 1 || p.contentHTML
                ? `<article class="nsc-msg op">
                    <div class="nsc-msg-head">
                      <div class="nsc-msg-author">
                        <button type="button" class="nsc-author-trigger" data-action="open-user-popover" data-popover-trigger="user" data-uid="${p.authorUID || 0}" data-name="${esc(p.author || "楼主")}" data-avatar="${esc(p.avatar || "")}">
                          ${
                            p.avatar
                              ? `<img class="nsc-avatar sm" src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer">`
                              : `<span class="nsc-avatar sm">${esc(initialLetter(p.author))}</span>`
                          }
                          <span>${esc(p.author || "楼主")}</span>
                          ${renderLvBadge(null, p.authorUID)}
                        </button>
                        ${opFriend ? `<span class="nsc-friend-badge">${I.star(9)}${esc(opFriend.note)}</span>` : ""}
                        <span class="nsc-op-badge" title="主楼作者">楼主</span>
                        <button type="button" class="nsc-floor-badge" data-action="copy-post-link" title="点击复制主楼链接">#0</button>
                        ${tradeStatusBtns}
                        ${luckyAnnounceBtn}
                      </div>
                      <div class="nsc-msg-actions">
                        <button type="button" class="nsc-vote-btn" data-action="vote-comment" data-kind="like" data-cid="${p.opCommentId || 0}" data-pid="${p.id}" title="给楼主加鸡腿（消耗鸡腿）">🍗${this.buildVoteCountHTML(opVotes.likes)}</button>
                        <button type="button" class="nsc-vote-btn" data-action="vote-comment" data-kind="upvote" data-cid="${p.opCommentId || 0}" data-pid="${p.id}" title="赞同">${I.thumbsUp(12)}${this.buildVoteCountHTML(opVotes.upvotes)}</button>
                        <button type="button" class="nsc-vote-btn" data-action="vote-comment" data-kind="dislike" data-cid="${p.opCommentId || 0}" data-pid="${p.id}" title="反对">${I.thumbsDown(12)}${this.buildVoteCountHTML(opVotes.dislikes)}</button>
                        ${isAuthor ? `<button type="button" class="nsc-btn ghost icon-only" style="width:26px;height:26px" data-action="edit-post" title="编辑主楼">${I.edit(12)}</button>` : ""}
                        <button type="button" class="nsc-btn ghost icon-only" style="width:26px;height:26px" data-action="copy-post-link" title="复制帖子直链">${I.link(12)}</button>
                        <button type="button" class="nsc-btn ghost sm" data-action="quote-floor" data-floor="0" data-author="${esc(p.author || "楼主")}" title="引用回复楼主">${I.reply(13)} 回复</button>
                      </div>
                    </div>
                    <div class="nsc-prose">${p.contentHTML || "<p><em>（正文为空或需登录查看）</em></p>"}</div>
                  </article>`
                : ""
            }

            ${myRepliesBarHTML}
            <div class="nsc-comments-header">
              <span>${comments.length} 条回复${this.prefs.onlyOP ? "（仅楼主）" : ""}</span>
              ${
                p.totalPages > 1
                  ? `<button type="button" class="nsc-floor-badge" data-action="jump-post-page" title="点击输入页码跳转">已加载 ${this.state.postMaxLoadedPage} / ${p.totalPages} 页</button>`
                  : `<span>已加载 ${this.state.postMaxLoadedPage} / ${p.totalPages} 页</span>`
              }
            </div>

            ${
              this.state.postFilterOpen
                ? `<div class="nsc-post-filter-bar">
                    ${I.search(13)}
                    <input id="nsc-post-filter-input" class="nsc-input" type="search" value="${esc(this.state.postFilter || "")}" placeholder="筛选已加载楼层中的关键词或用户名...">
                    <span id="nsc-post-filter-stat" class="nsc-mono" style="font-size:11px;color:var(--fg-muted);white-space:nowrap"></span>
                    <button type="button" class="nsc-btn ghost icon-only" style="width:24px;height:24px" data-action="clear-post-filter" title="清除">${I.close(12)}</button>
                  </div>`
                : ""
            }

            ${commentsHTML || `<p style="color:var(--fg-muted);font-size:13px;text-align:center;padding:18px 0">暂无符合条件的回复</p>`}
            <div class="nsc-load-more nsc-post-load-more"></div>
            ${floorPager}
          </div>
        </div>

        <div class="nsc-jump-bar">
          <button type="button" data-action="jump-top" title="回到顶部 (G)">${I.arrowUp(14)}</button>
          <button type="button" data-action="jump-floor" title="跳转到楼层">${I.hash ? I.hash(13) : "#"}</button>
          <button type="button" data-action="jump-bottom" title="跳到底部 (Shift+G)">${I.arrowDown(14)}</button>
        </div>

        <div class="nsc-composer-dock">
          <div class="nsc-composer" id="nsc-composer-box"></div>
        </div>
      `;

      this.enhanceProse(el);
      this.renderComposerState();
      this.renderPostLoadMore();
      this.bindDetailScroll();
      if (this.state.postFilterOpen && this.state.postFilter) this.applyPostFilterDOM();
      if (preserveScroll) {
        const nextScroller = el.querySelector(".nsc-detail-scroll");
        if (nextScroller) nextScroller.scrollTop = savedTop;
        // Apply cached user levels instantaneously without firing redundant fetches on scroll-preserved re-renders
        if (ns.api._userCache && this.state.post) {
          this.shadow.querySelectorAll("[data-uid-lv]").forEach((badge) => {
            const uid = Number(badge.dataset.uidLv || 0);
            const hit = uid && ns.api._userCache.get(uid);
            if (hit && hit.data) {
              badge.textContent = `Lv${hit.data.rank}`;
              badge.className = lvBadgeClass(hit.data.rank);
              badge.style.display = "inline-flex";
            }
          });
        }
      }
    }

    renderComposerState() {
      const box = this.rootEl.querySelector("#nsc-composer-box");
      if (!box) return;
      const expanded = Boolean(this.state.composerExpanded || this.isComposerShouldStayOpen());
      box.classList.toggle("is-compact", !expanded);

      if (!expanded) {
        box.innerHTML = `
          <div class="nsc-composer-compact-row">
            <textarea id="nsc-reply-input" rows="1" placeholder="${this.state.user.signedIn ? "回复此主题...（支持拖拽 / 粘贴图片）" : "请先登录 NodeSeek 后回复..."}">${esc(this.state.replyText)}</textarea>
            <button type="button" class="nsc-send-btn" data-action="send-reply" ${this.state.replySending ? "disabled" : ""} title="发送回复">${I.arrowUp(15)}</button>
          </div>
        `;
        return;
      }

      const quoteHTML = this.state.replyQuote
        ? `<div class="nsc-quote-chip">回复 #${esc(this.state.replyQuote.floor)} @${esc(this.state.replyQuote.author)} <button type="button" data-action="clear-quote" title="取消引用">${I.close(12)}</button></div>`
        : "";
      const editorHTML = this.state.replyPreview
        ? `<div class="nsc-preview-box nsc-prose">${ns.renderSimpleMarkdown(this.state.replyText) || '<span style="color:var(--fg-muted)">预览为空</span>'}</div>`
        : `<textarea id="nsc-reply-input" placeholder="${this.state.user.signedIn ? "输入 Markdown 回复...（Ctrl+Enter 发送，支持 Ctrl+V 粘贴 / 拖拽图片）" : "请先登录 NodeSeek 后回复..."}">${esc(this.state.replyText)}</textarea>`;

      box.innerHTML = `
        ${quoteHTML}
        ${editorHTML}
        <div class="nsc-composer-bar">
          <div class="nsc-composer-tools">
            <button type="button" class="nsc-btn ghost sm ${this.state.replyPreview ? "active" : ""}" data-action="toggle-preview">${this.state.replyPreview ? "编辑" : "预览"}</button>
            <button type="button" class="nsc-btn ghost sm" data-action="open-sticker-picker" data-target="nsc-reply-input" data-popover-trigger="sticker-picker" title="表情与论坛贴图（所有人可见）">${I.smile(14)}<span>表情</span></button>
            <button type="button" class="nsc-btn ghost sm" data-action="open-quick-reply" data-popover-trigger="quick-reply" title="快捷回复">${I.zap(13)}<span>快捷</span></button>
            ${this.prefs.enableAdminCall !== false ? `<button type="button" class="nsc-btn ghost sm" data-action="open-admin-call" data-target="nsc-reply-input" data-popover-trigger="admin-call" title="快捷 @admin 呼叫管理"><span>@管理</span></button>` : ""}
            ${this.prefs.enableCalculator !== false ? `<button type="button" class="nsc-btn ghost sm" data-action="open-calculator" data-target="nsc-reply-input" title="剩余价值 & 汇率计算器"><span>计算器</span></button>` : ""}
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="bold" title="加粗 (Ctrl+B)">${I.bold(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="italic" title="斜体 (Ctrl+I)">${I.italic(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="strike" title="删除线 (Ctrl+Shift+X)">${I.strike(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="inline-code" title="行内代码">${I.code(14)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="code-block" title="代码块"><span class="nsc-mono" style="font-size:10px">{}</span></button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="callout" title="插入 Callout"><span class="nsc-mono" style="font-size:10px">!</span></button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="link" title="超链接 (Ctrl+K)">${I.link(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="md-fmt" data-fmt="undo" title="撤销 (Ctrl+Z)">${I.undo(13)}</button>
            <button type="button" class="nsc-btn ghost icon-only" data-action="pick-image" title="上传图片 (NodeImage)">${I.image(14)}</button>
          </div>
          <div style="display:flex;align-items:center">
            <span class="nsc-composer-hint">Ctrl+Enter</span>
            <button type="button" class="nsc-send-btn" data-action="send-reply" ${this.state.replySending ? "disabled" : ""} title="发送回复">${I.arrowUp(15)}</button>
          </div>
        </div>
      `;
    }

    positionPopover(popEl, rect, width = 276) {
      const pad = 10;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let left = rect.left;
      if (left + width > vw - pad) left = vw - width - pad;
      if (left < pad) left = pad;

      popEl.style.left = `${left}px`;
      if (rect.top > vh * 0.55) {
        popEl.style.bottom = `${Math.max(pad, vh - rect.top + 8)}px`;
        popEl.style.top = "auto";
      } else {
        popEl.style.top = `${Math.min(vh - pad - 240, rect.bottom + 8)}px`;
        popEl.style.bottom = "auto";
      }
    }

    renderPopover() {
      const p = this.state.popover;
      if (!p) {
        this.popoverHost.innerHTML = "";
        return;
      }

      if (p.type === "self") {
        const u = this.state.user;
        const checkedToday = this.prefs.lastCheckinDate === ns.beijingToday();
        const isRandom = this.prefs.autoCheckinMode === "random";
        const unread = this.state.unread.total || 0;
        const body = u.signedIn
          ? `
            <button type="button" class="nsc-pop-head is-clickable" data-pop-action="my-profile" title="点击打开我的主页">
              ${u.avatar ? `<img class="nsc-pop-avatar" src="${esc(u.avatar)}" alt="" referrerpolicy="no-referrer">` : `<div class="nsc-pop-avatar">${esc(initialLetter(u.username))}</div>`}
              <div style="min-width:0;flex:1">
                <div class="nsc-pop-name-row">
                  <span class="nsc-pop-name">${esc(u.username)}</span>
                  ${u.rank !== null && u.rank !== undefined ? `<span class="${lvBadgeClass(u.rank)}">Lv${u.rank}</span>` : ""}
                </div>
                <div class="nsc-pop-uid">UID ${u.uid || "-"}${u.regDays ? ` · 已注册 ${u.regDays} 天` : ""}</div>
              </div>
            </button>
            <div class="nsc-pop-stats">
              <div class="nsc-pop-stat"><div class="val">${u.regDays || "-"}</div><div class="lbl">注册天数</div></div>
              <button type="button" class="nsc-pop-stat" data-pop-action="open-filter-center" data-tab="checkin" title="查看签到日志"><div class="val">${u.coin || 0}</div><div class="lbl">鸡腿</div></button>
              <button type="button" class="nsc-pop-stat" data-pop-action="my-profile" title="查看我的全部主题"><div class="val">${u.nPost || "-"}</div><div class="lbl">主题</div></button>
            </div>
            <div class="nsc-pop-checkin-box">
              <div class="nsc-pop-checkin-label">
                <span>签到模式</span>
                <span class="nsc-mono" style="color:var(--accent)">${isRandom ? "随机" : "固定 +5"}</span>
              </div>
              <div class="nsc-seg" role="group" aria-label="签到模式选择">
                <button type="button" class="nsc-seg-btn ${!isRandom ? "active" : ""}" data-pop-action="set-checkin-mode" data-mode="fixed" aria-pressed="${!isRandom}">
                  <span class="nsc-seg-dot"></span>
                  <span>固定 +5</span>
                </button>
                <button type="button" class="nsc-seg-btn ${isRandom ? "active" : ""}" data-pop-action="set-checkin-mode" data-mode="random" aria-pressed="${isRandom}">
                  <span class="nsc-seg-dot"></span>
                  <span>随机</span>
                </button>
              </div>
              <button type="button" class="nsc-pop-checkin-action ${checkedToday ? "is-done" : ""}" data-pop-action="checkin-now">
                <span class="left">${I.checkCircle(14)}<span>${checkedToday ? "今日已签到" : "立即签到"}</span></span>
                <span class="hint">${checkedToday ? "重试" : isRandom ? "随机模式" : "+5 鸡腿"}</span>
              </button>
            </div>
            <div class="nsc-pop-menu">
              <button type="button" class="nsc-pop-item" data-pop-action="my-profile"><span class="left">${I.user(14)}<span>我的个人主页</span></span></button>
              <button type="button" class="nsc-pop-item" data-pop-action="open-account-links"><span class="left">${I.edit(14)}<span>编辑简介 / 原站设置</span></span></button>
              <button type="button" class="nsc-pop-item" data-pop-action="open-collections"><span class="left">${I.bookmark(14)}<span>官方收藏</span></span></button>
              <button type="button" class="nsc-pop-item" data-pop-action="open-notifications"><span class="left">${I.bell(14)}<span>通知中心</span></span>${unread > 0 ? `<span class="nsc-pop-badge">${unread > 99 ? "99+" : unread}</span>` : ""}</button>
              <button type="button" class="nsc-pop-item" data-pop-action="open-filter-center" data-tab="checkin"><span class="left">${I.shield(14)}<span>过滤 / 拉黑 / 签到日志</span></span></button>
              <div class="nsc-pop-sep"></div>
              <button type="button" class="nsc-pop-item" data-pop-action="open-native-space" data-uid="${u.uid}"><span class="left">${I.external(14)}<span>打开原站主页</span></span></button>
            </div>
          `
          : `
            <div style="padding:6px 4px 10px">
              <div style="font-weight:600;margin-bottom:4px">未登录 NodeSeek</div>
              <div style="font-size:12px;color:var(--fg-muted)">登录后自动复用会话，支持每日自动签到(+5)、发帖回帖、主页与拉黑。</div>
            </div>
            <button type="button" class="nsc-btn primary" style="width:100%" data-pop-action="go-login">前往原站登录</button>
          `;
        this.popoverHost.innerHTML = `<div class="nsc-popover">${body}</div>`;
        this.positionPopover(this.popoverHost.firstElementChild, p.anchorRect, 276);
        return;
      }

      if (p.type === "user") {
        const info = p.info || null;
        const name = (info && info.username) || p.username;
        const avatar = (info && info.avatar) || p.avatar;
        const rank = info ? info.rank : null;
        const isBlocked = this.isBlacklisted(p.uid, name);
        const friend = this.getFriend(p.uid, name);
        this.popoverHost.innerHTML = `
          <div class="nsc-popover">
            ${
              p.uid
                ? `<button type="button" class="nsc-pop-head is-clickable" data-pop-action="user-profile" data-uid="${p.uid}" data-name="${esc(name)}" title="点击打开 ${esc(name)} 的主页">`
                : `<div class="nsc-pop-head">`
            }
              ${avatar ? `<img class="nsc-pop-avatar" src="${esc(avatar)}" alt="" referrerpolicy="no-referrer">` : `<div class="nsc-pop-avatar">${esc(initialLetter(name))}</div>`}
              <div style="min-width:0;flex:1">
                <div class="nsc-pop-name-row">
                  <span class="nsc-pop-name">${esc(name)}</span>
                  ${rank !== null ? `<span class="${lvBadgeClass(rank)}">Lv${rank}</span>` : ""}
                  ${info && ns.extras ? (() => { const tr = ns.extras.calcUserTrustScore(info); return `<span class="nsc-trust-pill ${tr.level}" title="${esc(tr.summary)}">${tr.score}分</span>`; })() : ""}
                  ${friend ? `<span class="nsc-friend-badge">${I.star(9)}${esc(friend.note)}</span>` : ""}
                </div>
                <div class="nsc-pop-uid">${p.uid ? `UID ${p.uid}` : "loading..."}${info && info.regDays ? ` · 已注册 ${info.regDays} 天` : ""}</div>
              </div>
            ${p.uid ? `</button>` : `</div>`}
            <div class="nsc-pop-stats">
              <div class="nsc-pop-stat"><div class="val">${info ? info.regDays : "..."}</div><div class="lbl">注册天数</div></div>
              ${
                p.uid
                  ? `<button type="button" class="nsc-pop-stat" data-pop-action="user-profile" data-uid="${p.uid}" data-name="${esc(name)}" title="查看 ${esc(name)} 的全部主题"><div class="val">${info ? info.nPost : "..."}</div><div class="lbl">主题</div></button>
                     <button type="button" class="nsc-pop-stat" data-pop-action="user-comments" data-uid="${p.uid}" data-name="${esc(name)}" title="查看 ${esc(name)} 的全部评论"><div class="val">${info ? info.nComment : "..."}</div><div class="lbl">评论</div></button>`
                  : `<div class="nsc-pop-stat"><div class="val">${info ? info.nPost : "..."}</div><div class="lbl">主题</div></div>
                     <div class="nsc-pop-stat"><div class="val">${info ? info.nComment : "..."}</div><div class="lbl">评论</div></div>`
              }
            </div>
            ${info && info.bio ? `<div style="font-size:12px;color:var(--fg-secondary);padding:0 2px 8px;word-break:break-word">${esc(info.bio)}</div>` : ""}
            ${p.uid && (!this.state.user.signedIn || Number(this.state.user.uid) !== Number(p.uid)) ? `<div class="nsc-pop-dm-row">
              <button type="button" class="nsc-pop-dm-btn" data-pop-action="open-dm-with-user" data-uid="${p.uid}" data-name="${esc(name)}" title="直接给 ${esc(name)} 发私信">${I.message(14)}<span>给 TA 发私信</span></button>
            </div>` : ""}
            <div class="nsc-pop-menu">
              ${p.uid ? `<button type="button" class="nsc-pop-item" data-pop-action="user-profile" data-uid="${p.uid}" data-name="${esc(name)}"><span class="left">${I.user(14)}<span>查看完整主页 & 主题</span></span></button>` : ""}
              ${p.uid ? `<button type="button" class="nsc-pop-item" data-pop-action="user-comments" data-uid="${p.uid}" data-name="${esc(name)}"><span class="left">${I.message(14)}<span>查看 TA 的全部评论</span></span></button>` : ""}
              ${p.uid ? `<button type="button" class="nsc-pop-item" data-pop-action="open-tip-transfer" data-uid="${p.uid}"><span class="left"><span>🍗</span><span>鸡腿打赏 / 转账入口</span></span></button>` : ""}
              <button type="button" class="nsc-pop-item" data-pop-action="open-note-modal" data-uid="${p.uid}" data-name="${esc(name)}"><span class="left">${I.star(14)}<span>${friend ? "编辑关注备注" : "特别关注 / 备注"}</span></span></button>
              <button type="button" class="nsc-pop-item" data-pop-action="toggle-block-user" data-uid="${p.uid}" data-name="${esc(name)}" style="color:${isBlocked ? "var(--accent)" : "var(--danger)"}"><span class="left">${I.ban(14)}<span>${isBlocked ? "取消拉黑该用户" : "拉黑此用户"}</span></span></button>
              ${p.uid ? `<div class="nsc-pop-sep"></div><button type="button" class="nsc-pop-item" data-pop-action="open-native-space" data-uid="${p.uid}"><span class="left">${I.external(14)}<span>在原站打开主页</span></span></button>` : ""}
            </div>
          </div>`;
        this.positionPopover(this.popoverHost.firstElementChild, p.anchorRect, 276);
        return;
      }

      if (p.type === "sticker-picker") {
        this.popoverHost.style.zIndex = "2147483150";
        const tab = p.tab || "emoji";
        let body = "";
        if (tab === "emoji") {
          body = (ns.EMOJI_GROUPS || [])
            .map(
              (g) => `<div class="nsc-picker-group-title">${esc(g.name)}</div>
                <div class="nsc-emoji-grid">
                  ${g.items.map((em) => `<button type="button" class="nsc-emoji-btn" data-pop-action="picker-insert" data-value="${esc(em)}" data-keep-open="1">${em}</button>`).join("")}
                </div>`
            )
            .join("");
        } else if (tab === "kaomoji") {
          body = `<div class="nsc-kaomoji-grid">
            ${(ns.KAOMOJI || []).map((k) => `<button type="button" class="nsc-kaomoji-btn" data-pop-action="picker-insert" data-value="${esc(k)}">${esc(k)}</button>`).join("")}
          </div>`;
        } else if (tab === "custom") {
          const list = ns.getCustomStickers ? ns.getCustomStickers() : [];
          body = `
            <div style="display:flex;gap:5px;margin-bottom:8px">
              <input id="nsc-custom-sticker-url" class="nsc-input" style="padding:4px 7px;font-size:12px" placeholder="公开表情图直链 https://...">
              <input id="nsc-custom-sticker-name" class="nsc-input" style="width:72px;padding:4px 7px;font-size:12px" placeholder="名称">
              <button type="button" class="nsc-btn primary sm" data-pop-action="picker-add-custom">收藏</button>
            </div>
            <div class="nsc-sticker-grid">
              ${list
                .map(
                  (s) => `<div style="position:relative">
                    <button type="button" class="nsc-sticker-btn" style="width:100%" data-pop-action="picker-insert" data-value="${esc(`![${s.name}](${s.url})`)}" title="${esc(s.name)}">
                      <img src="${esc(s.url)}" alt="${esc(s.name)}" loading="lazy" referrerpolicy="no-referrer">
                    </button>
                    <button type="button" data-pop-action="picker-del-custom" data-url="${esc(s.url)}" style="position:absolute;top:-2px;right:-2px;width:15px;height:15px;border-radius:999px;border:none;background:var(--danger);color:#fff;font-size:10px;line-height:1;cursor:pointer" title="删除">×</button>
                  </div>`
                )
                .join("") || `<div style="grid-column:1/-1;color:var(--fg-muted);font-size:12px;text-align:center;padding:18px 0">添加公开图片直链后，插入为标准 Markdown，所有坛友都能直接看到</div>`}
            </div>`;
        } else {
          const grp = (ns.OFFICIAL_STICKER_GROUPS || []).find((g) => g.id === tab);
          if (grp) {
            body = `<div class="nsc-sticker-grid">
              ${grp.items
                .map(
                  (s) => `<button type="button" class="nsc-sticker-btn" data-pop-action="picker-insert" data-value="${esc(`:${s.name}:`)}" title="${esc(s.name)} (原站代码 :${esc(s.name)}:)">
                    <img src="${esc(s.url)}" alt="${esc(s.name)}" loading="lazy" referrerpolicy="no-referrer" data-fallback="${esc(s.fallbackUrl || "")}">
                  </button>`
                )
                .join("")}
            </div>
            <div class="nsc-field-hint" style="margin-top:8px">插入原站原生表情代码（如 :ac01:），发帖和评论与原站显示完全一致。</div>`;
          }
        }

        const tabs = [
          { id: "emoji", label: "Emoji" },
          ...(ns.OFFICIAL_STICKER_GROUPS || []).map((g) => ({ id: g.id, label: g.name })),
          { id: "kaomoji", label: "颜文字" },
          { id: "custom", label: "自定义" }
        ];
        this.popoverHost.innerHTML = `
          <div class="nsc-popover picker">
            <div class="nsc-picker-tabs">
              ${tabs.map((t) => `<button type="button" class="nsc-picker-tab ${tab === t.id ? "active" : ""}" data-pop-action="picker-tab" data-tab="${t.id}">${esc(t.label)}</button>`).join("")}
            </div>
            <div class="nsc-picker-scroll nsc-scroll">${body}</div>
          </div>`;

        // Auto fallback .png <-> .gif and hide non-existent sticker IDs cleanly
        this.popoverHost.querySelectorAll("img[data-fallback]").forEach((img) => {
          img.addEventListener("error", () => {
            const fb = img.dataset.fallback;
            if (fb && img.src !== fb) {
              img.dataset.fallback = "";
              img.src = fb;
              const btn = img.closest("button");
              if (btn && !btn.dataset.value?.startsWith(":")) btn.dataset.value = `![${img.alt}](${fb})`;
            } else {
              const btn = img.closest("button");
              if (btn) btn.style.display = "none";
            }
          });
        });
        this.positionPopover(this.popoverHost.firstElementChild, p.anchorRect, 356);
        return;
      }

      this.popoverHost.style.zIndex = "2147483080";
      if (p.type === "admin-call") {
        const presets = (ns.tradeTools && ns.tradeTools.ADMIN_CALL_PRESETS) || [];
        const rows = presets
          .map(
            (it) => `<button type="button" class="nsc-pop-item" data-pop-action="admin-call-insert" data-text="${esc(it.text)}" title="${esc(it.text)}"><span class="text">${esc(it.label)}</span></button>`
          )
          .join("");
        this.popoverHost.innerHTML = `
          <div class="nsc-popover" style="width:240px">
            <div style="font-size:12px;font-weight:600;padding-bottom:6px;margin-bottom:4px;border-bottom:1px solid var(--border)">呼叫管理</div>
            <div class="nsc-pop-qr-list nsc-scroll" style="max-height:280px">${rows}</div>
          </div>`;
        this.positionPopover(this.popoverHost.firstElementChild, p.anchorRect, 240);
        return;
      }
      if (p.type === "quick-reply") {
        const list = getQuickReplies();
        const rows = list
          .map(
            (it) => `<div class="nsc-pop-qr-row">
              <button type="button" class="nsc-pop-item" data-pop-action="qr-insert" data-text="${esc(it.text)}" title="${esc(it.text)}"><span class="text">${esc(it.title)}</span></button>
              ${!it.builtin ? `<button type="button" class="nsc-btn ghost icon-only" style="width:24px;height:24px" data-pop-action="qr-del" data-group="${esc(it.group)}" data-idx="${it.idx}" title="删除">${I.close(11)}</button>` : ""}
            </div>`
          )
          .join("");
        this.popoverHost.innerHTML = `
          <div class="nsc-popover wide">
            <div style="font-size:12.5px;font-weight:600;padding-bottom:6px;border-bottom:1px solid var(--border)">快捷回复（兼容 Nodeseek Pro）</div>
            <div class="nsc-pop-qr-list nsc-scroll">${rows}</div>
            <div style="display:flex;gap:6px;padding-top:6px;border-top:1px solid var(--border)">
              <input id="nsc-qr-new" class="nsc-input" style="padding:5px 8px;font-size:12.5px" placeholder="添加新的常用回复...">
              <button type="button" class="nsc-btn primary sm" data-pop-action="qr-add">添加</button>
            </div>
          </div>`;
        this.positionPopover(this.popoverHost.firstElementChild, p.anchorRect, 320);
      }
    }

    renderModal() {
      const m = this.state.modal;
      if (!m) {
        this.modalHost.innerHTML = "";
        return;
      }

      if (m.type === "lightbox") {
        const imgs = Array.isArray(m.images) && m.images.length
          ? m.images
          : [{ src: m.src, alt: "", refPol: ns.resolveImageReferrerPolicy ? ns.resolveImageReferrerPolicy(m.src) : "origin" }];
        const idx = Math.max(0, Math.min(imgs.length - 1, Number(m.index || 0)));
        const cur = imgs[idx];
        const zoom = Number(m.zoom || 1);
        const tx = Number(m.tx || 0);
        const ty = Number(m.ty || 0);
        const refPol = cur.refPol || (ns.resolveImageReferrerPolicy ? ns.resolveImageReferrerPolicy(cur.src) : "origin");
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop nsc-lightbox">
            ${imgs.length > 1 ? `<button type="button" class="nsc-lightbox-nav prev" data-modal-action="lb-prev" title="上一张 (←)">‹</button>` : ""}
            <div class="nsc-lightbox-stage ${zoom > 1.01 ? "is-zoomed" : ""}" data-modal-action="close">
              <img id="nsc-lb-img" src="${esc(cur.src)}" alt="${esc(cur.alt || "")}" referrerpolicy="${esc(refPol)}" style="transform:translate(${tx}px, ${ty}px) scale(${zoom})">
            </div>
            ${imgs.length > 1 ? `<button type="button" class="nsc-lightbox-nav next" data-modal-action="lb-next" title="下一张 (→)">›</button>` : ""}
            <div class="nsc-lightbox-bar">
              ${imgs.length > 1 ? `<span class="nsc-mono">${idx + 1} / ${imgs.length}</span><span class="nsc-lb-sep"></span>` : ""}
              <button type="button" class="nsc-lb-btn" data-modal-action="lb-zoom-out" title="缩小 (-)">−</button>
              <button type="button" class="nsc-lb-btn nsc-mono" id="nsc-lb-zoom-val" data-modal-action="lb-zoom-reset" title="重置缩放 (0)">${Math.round(zoom * 100)}%</button>
              <button type="button" class="nsc-lb-btn" data-modal-action="lb-zoom-in" title="放大 (+)">+</button>
              <span class="nsc-lb-sep"></span>
              <a class="nsc-lb-btn" href="${esc(cur.src)}" target="_blank" rel="noopener noreferrer" referrerpolicy="${esc(refPol)}">原图</a>
              <button type="button" class="nsc-lb-btn" data-modal-action="lb-download">下载</button>
              <button type="button" class="nsc-lb-btn" data-modal-action="close">关闭</button>
            </div>
          </div>`;
        return;
      }

      if (m.type === "discover-hub") {
        const tab = m.tab || "hot";
        const data = m.data || null;
        let listHTML = "";
        if (m.loading) {
          listHTML = `<div class="nsc-skeleton" style="height:56px;margin-bottom:6px"></div>`.repeat(6);
        } else if (m.error) {
          listHTML = `<div class="nsc-notice-bar" style="border-radius:9px;border:1px solid var(--border)">${esc(m.error)}</div>`;
        } else if (!data) {
          listHTML = `<div class="nsc-empty" style="height:180px"><p style="margin:0">暂无数据</p></div>`;
        } else {
          const rows = tab === "trade" ? data.trade || [] : tab === "lucky" ? data.lucky || [] : data.hot || [];
          if (!rows.length) {
            listHTML = `<div class="nsc-empty" style="height:180px"><p style="margin:0">${tab === "lucky" ? "近期前 2 页暂未识别到抽奖帖" : "暂无记录"}</p></div>`;
          } else {
            listHTML = rows.map((it, i) => {
              const badge = tab === "trade" && ns.extras ? ns.extras.classifyTradeBadge(it.title) : null;
              return `<button type="button" class="nsc-hub-item" data-modal-action="hub-open-post" data-id="${it.id}">
                <span class="nsc-hub-rank ${i < 3 ? "top" : ""}">${i + 1}</span>
                <div class="nsc-hub-body">
                  <div class="nsc-hub-title">${badge ? `<span class="nsc-trade-pill ${badge.cls}">${badge.label}</span>` : ""}${esc(it.title)}</div>
                  <div class="nsc-hub-meta">
                    <span class="nsc-cat-tag">${esc(it.categoryName || "")}</span>
                    <span>${esc(it.author || "")}</span>
                    ${it.views ? `<span class="nsc-mono">${fmtCount(it.views)} 浏览</span>` : ""}
                    ${it.replies ? `<span class="nsc-mono">${fmtCount(it.replies)} 评论</span>` : ""}
                    ${it.timeText ? `<span>${esc(it.timeText)}</span>` : ""}
                  </div>
                </div>
              </button>`;
            }).join("");
          }
        }
        const updText = data && data.updatedAt ? `缓存于 ${new Date(data.updatedAt).toTimeString().slice(0, 8)} · ${String(data.source || "web").toUpperCase()}` : "按需拉取，不占用后台资源";
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal" style="max-width:640px">
              <div class="nsc-modal-head">
                <span>🔥 热榜与速览</span>
                <div style="display:flex;align-items:center;gap:6px">
                  <button type="button" class="nsc-btn sm" data-modal-action="hub-refresh" ${m.loading ? "disabled" : ""}>${I.refresh(12)}<span>${m.loading ? "刷新中..." : "刷新"}</span></button>
                  <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
                </div>
              </div>
              <div class="nsc-modal-body" style="padding-top:10px">
                <div class="nsc-tpl-tabs">
                  <button type="button" class="nsc-tpl-tab ${tab === "hot" ? "active" : ""}" data-modal-action="hub-tab" data-tab="hot">🔥 NS 热榜</button>
                  <button type="button" class="nsc-tpl-tab ${tab === "trade" ? "active" : ""}" data-modal-action="hub-tab" data-tab="trade">💰 最新交易</button>
                  <button type="button" class="nsc-tpl-tab ${tab === "lucky" ? "active" : ""}" data-modal-action="hub-tab" data-tab="lucky">🎁 最新抽奖</button>
                  <span class="nsc-mono" style="margin-left:auto;font-size:10.5px;color:var(--fg-muted)">${esc(updText)}</span>
                </div>
                <div style="max-height:58vh;overflow-y:auto;padding-right:2px">${listHTML}</div>
              </div>
            </div>
          </div>`;
        return;
      }

      if (m.type === "search") {
        const mode = m.mode === "user" ? "user" : "post";
        const val = m.draft !== undefined ? m.draft : (mode === "user" ? "" : this.state.query);
        let userResultsHTML = "";
        if (mode === "user") {
          if (m.userSearching) {
            userResultsHTML = `<div class="nsc-skeleton" style="height:48px;margin-top:8px"></div>`.repeat(3);
          } else if (m.userError) {
            userResultsHTML = `<div class="nsc-notice-bar" style="margin-top:8px;border-radius:8px;border:1px solid var(--border)">${esc(m.userError)}</div>`;
          } else if (Array.isArray(m.userResults)) {
            if (!m.userResults.length) {
              userResultsHTML = `<div class="nsc-empty" style="height:100px;margin-top:8px"><p style="margin:0;font-size:12.5px">未找到匹配用户。可尝试直接输入数字 UID（如 81230）精准查找。</p></div>`;
            } else {
              userResultsHTML = `<div class="nsc-user-result-list">${m.userResults.map((u) => {
                const tr = u.regDays !== undefined && ns.extras ? ns.extras.calcUserTrustScore(u) : null;
                return `<div class="nsc-user-result-card">
                  <div class="nsc-user-result-left">
                    ${u.avatar ? `<img class="nsc-avatar sm" src="${esc(u.avatar)}" alt="" referrerpolicy="no-referrer">` : `<span class="nsc-avatar sm">${esc(initialLetter(u.username))}</span>`}
                    <div class="nsc-user-result-meta">
                      <div class="nsc-user-result-name">
                        <span>${esc(u.username)}</span>
                        ${u.rank !== null && u.rank !== undefined ? `<span class="${lvBadgeClass(u.rank)}">Lv${u.rank}</span>` : ""}
                        ${tr ? `<span class="nsc-trust-pill ${tr.level}" title="${esc(tr.summary)}">${tr.score}分</span>` : ""}
                      </div>
                      <div class="nsc-user-result-sub">UID ${u.uid}${u.regDays ? ` · 注册 ${u.regDays} 天` : ""}${u.sourceLabel ? ` · ${esc(u.sourceLabel)}` : ""}</div>
                    </div>
                  </div>
                  <div class="nsc-user-result-btns">
                    <button type="button" class="nsc-btn sm" data-modal-action="search-user-open" data-uid="${u.uid}" data-name="${esc(u.username)}">主页</button>
                    <button type="button" class="nsc-btn primary sm" data-modal-action="search-user-dm" data-uid="${u.uid}" data-name="${esc(u.username)}">私信</button>
                  </div>
                </div>`;
              }).join("")}</div>`;
            }
          }
        }
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal" style="max-width:520px">
              <div class="nsc-modal-head">
                <span>搜索 & 命令面板</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-tpl-tabs" style="margin-bottom:10px;padding-bottom:6px">
                  <button type="button" class="nsc-tpl-tab ${mode === "post" ? "active" : ""}" data-modal-action="search-mode-tab" data-mode="post">搜索帖子</button>
                  <button type="button" class="nsc-tpl-tab ${mode === "user" ? "active" : ""}" data-modal-action="search-mode-tab" data-mode="user">搜索个人 / UID</button>
                </div>
                <input id="nsc-modal-search" class="nsc-input" type="search" value="${esc(val)}" placeholder="${mode === "user" ? "输入用户名或数字 UID（例如：81230 或 phaimon）..." : "输入关键词搜索帖子，或选择下方快捷命令..."}" autofocus>
                ${mode === "user" ? userResultsHTML : `<div class="nsc-cmd-list">
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="checkin"><span class="left">${I.checkCircle(14)} 立即签到（固定 +5 鸡腿）</span><span class="hint">Attendance</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="new-post"><span class="left">${I.plus(14)} 新建主题</span><span class="hint">Alt+N</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="my-profile"><span class="left">${I.user(14)} 打开我的个人主页</span><span class="hint">Space</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="center"><span class="left">${I.shield(14)} 过滤、拉黑与签到日志</span><span class="hint">Manage</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="theme"><span class="left">${I.moon(14)} 切换深色 / 浅色 / 跟随系统</span><span class="hint">Theme</span></button>
                  <button type="button" class="nsc-cmd-item" data-modal-action="cmd" data-cmd="original"><span class="left">${I.swap(14)} 切回原站 NodeSeek</span><span class="hint">Alt+O</span></button>
                </div>`}
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="submit-search">${mode === "user" ? "搜索用户" : "搜索帖子"}</button>
              </div>
            </div>
          </div>`;
        const inp = this.modalHost.querySelector("#nsc-modal-search");
        if (inp) {
          inp.focus();
          if (mode === "post") inp.select();
          inp.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              this.modalHost.querySelector('[data-modal-action="submit-search"]').click();
            }
          });
        }
        return;
      }

      if (m.type === "account-links") {
        const links = [
          { title: "个人资料 & 简介", desc: "编辑头像、昵称展示、个人 Readme 简介", path: "/setting#introduction" },
          { title: "个性签名 & 联系", desc: "设置回帖签名档、Telegram 等联系方式", path: "/setting#signature" },
          { title: "偏好与默认排序", desc: "新帖/新评默认排序、阅读与显示偏好", path: "/setting#preference" },
          { title: "账号安全 & 2FA", desc: "密码、邮箱、登录记录与二步验证", path: "/setting#security" },
          { title: "鸡腿账单明细", desc: "查看每日签到与鸡腿收支记录", path: "/credit" },
          { title: "原站消息设置", desc: "管理私信与通知推送偏好", path: "/notification#/setting" }
        ];
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal" style="max-width:520px">
              <div class="nsc-modal-head">
                <span>编辑资料 & 原站设置</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-field-hint" style="margin:0 0 10px">点击下方卡片会在新标签直达原站对应设置页（已自动放行原站界面，不会被工作台拦截）。</div>
                <div class="nsc-acct-link-grid">
                  ${links.map((lk) => `<a class="nsc-acct-link-card" href="${esc(ns.BASE_URL + lk.path)}" target="_blank" rel="noopener noreferrer">
                    <strong>${esc(lk.title)}</strong>
                    <span>${esc(lk.desc)}</span>
                  </a>`).join("")}
                </div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn primary" data-modal-action="close">完成</button>
              </div>
            </div>
          </div>`;
        return;
      }

      if (m.type === "note") {
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal" style="max-width:420px">
              <div class="nsc-modal-head">
                <span>关注与备注 · ${esc(m.name)}</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-field">
                  <label>备注标签（会显示在列表和楼层作者旁）</label>
                  <input id="nsc-note-input" class="nsc-input" value="${esc(m.note || "")}" placeholder="例如：大佬 / 靠谱卖家 / 拼车队友">
                </div>
              </div>
              <div class="nsc-modal-foot">
                ${this.getFriend(m.uid, m.name) ? `<button type="button" class="nsc-btn danger" data-modal-action="del-note">取消关注</button>` : ""}
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="save-note">保存</button>
              </div>
            </div>
          </div>`;
        return;
      }

      if (m.type === "center") {
        const tab = m.tab || "keywords";
        let body = "";
        if (tab === "keywords") {
          const now = Date.now();
          const activeTempMutes = ns.extras
            ? ns.extras.pruneExpiredTempMutes(this.prefs.tempMuteKeywords, now)
            : Array.isArray(this.prefs.tempMuteKeywords) ? this.prefs.tempMuteKeywords.filter((x) => Number(x.expiresAt || 0) > now) : [];
          body = `
            <div class="nsc-field">
              <label>永久屏蔽关键词（逗号或换行分隔）</label>
              <textarea id="nsc-c-mute" class="nsc-textarea" style="min-height:72px" placeholder="例如：推广, 抽奖, 水贴">${esc(this.prefs.muteKeywords || "")}</textarea>
            </div>
            <div class="nsc-temp-mute-box">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                <span style="font-size:12.5px;font-weight:600">⏱ 定时屏蔽关键词（到期自动解除）</span>
                <div style="display:flex;gap:4px">
                  <button type="button" class="nsc-ff-chip" data-modal-action="center-tm-preset" data-amt="6" data-unit="hours">6小时</button>
                  <button type="button" class="nsc-ff-chip" data-modal-action="center-tm-preset" data-amt="1" data-unit="days">1天</button>
                  <button type="button" class="nsc-ff-chip" data-modal-action="center-tm-preset" data-amt="2" data-unit="days">2天</button>
                  <button type="button" class="nsc-ff-chip" data-modal-action="center-tm-preset" data-amt="7" data-unit="days">7天</button>
                </div>
              </div>
              <div class="nsc-temp-mute-add">
                <input id="nsc-tm-kw" class="nsc-input" style="flex:1;min-width:140px" placeholder="输入关键词（逗号分隔可批量添加）">
                <input id="nsc-tm-amt" type="number" min="1" max="365" value="2" class="nsc-input" style="width:62px;text-align:center">
                <select id="nsc-tm-unit" class="nsc-select" style="width:74px">
                  <option value="days" selected>天</option>
                  <option value="hours">小时</option>
                </select>
                <button type="button" class="nsc-btn primary sm" data-modal-action="center-add-tempmute">添加</button>
              </div>
              ${
                activeTempMutes.length
                  ? `<div class="nsc-temp-mute-list">${activeTempMutes
                      .map((tm) => {
                        const rem = ns.extras ? ns.extras.formatRemainingTime(tm.expiresAt, now) : "";
                        const expStr = new Date(tm.expiresAt).toLocaleString("zh-CN");
                        return `<div class="nsc-temp-mute-row" title="到期时间：${esc(expStr)}">
                          <span class="nsc-temp-mute-left">
                            <strong>${esc(tm.kw)}</strong>
                            <span class="nsc-temp-mute-rem">${esc(rem)}</span>
                          </span>
                          <button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 7px;font-size:11px;color:var(--danger)" data-modal-action="center-del-tempmute" data-kw="${esc(tm.kw)}">解除</button>
                        </div>`;
                      })
                      .join("")}</div>`
                  : `<div class="nsc-field-hint" style="margin:6px 0 0">暂无生效中的定时屏蔽词（例如只想屏蔽某个热瓜 2 天，到期自动恢复显示）。</div>`
              }
            </div>
            <div class="nsc-field" style="margin-top:10px">
              <label>屏蔽方式（永久与定时共用）</label>
              <select id="nsc-c-mutemode" class="nsc-select">
                <option value="fold" ${this.prefs.muteMode !== "hide" ? "selected" : ""}>折叠提示（可临时展开）</option>
                <option value="hide" ${this.prefs.muteMode === "hide" ? "selected" : ""}>彻底隐藏</option>
              </select>
            </div>
            <div class="nsc-field">
              <label>高亮关键词（逗号或换行分隔，琥珀色左边框）</label>
              <textarea id="nsc-c-hl" class="nsc-textarea" style="min-height:66px" placeholder="例如：dmit, 瓦工, 免费">${esc(this.prefs.highlightKeywords || "")}</textarea>
            </div>
            <div style="display:flex;justify-content:flex-end">
              <button type="button" class="nsc-btn primary" data-modal-action="center-save-kw">保存关键词规则</button>
            </div>
            <div class="nsc-aff-quick-card">
              <div>
                <div style="font-size:12.5px;font-weight:600">🛡 去 AFF 推广链接净化</div>
                <div class="nsc-field-hint" style="margin:2px 0 0">自动改写 aff / ref / aff.php / refcode / utm / clickid / m.do.co 等推广链接${ns.extras ? ` · 累计已净化 ${ns.extras.getAffCleanedTotal()} 处` : ""}</div>
              </div>
              <button type="button" class="nsc-btn sm ${this.prefs.cleanAff ? "primary" : ""}" data-modal-action="center-toggle-aff">${this.prefs.cleanAff ? "已开启" : "点击开启"}</button>
            </div>
          `;
        } else if (tab === "blacklist") {
          const list = Array.isArray(this.prefs.blacklist) ? this.prefs.blacklist : [];
          body = `
            <div style="display:flex;gap:8px">
              <input id="nsc-c-block-input" class="nsc-input" placeholder="输入用户名或 UID 后点击拉黑">
              <button type="button" class="nsc-btn danger" data-modal-action="center-add-block">拉黑</button>
            </div>
            <div class="nsc-entity-list">
              ${
                list.length
                  ? list
                      .map(
                        (b) => `<div class="nsc-entity-row">
                          <div><strong>${esc(b.name || `UID ${b.uid}`)}</strong><div class="meta">${b.uid ? `UID ${b.uid} · ` : ""}${esc(b.time || "")}</div></div>
                          <button type="button" class="nsc-btn sm" data-modal-action="center-unblock" data-uid="${b.uid || 0}" data-name="${esc(b.name || "")}">解除</button>
                        </div>`
                      )
                      .join("")
                  : `<div class="nsc-empty" style="height:120px"><p style="margin:0">暂无拉黑用户（点击任意用户头像也能一键拉黑）</p></div>`
              }
            </div>
          `;
        } else if (tab === "friends") {
          const list = Array.isArray(this.prefs.friends) ? this.prefs.friends : [];
          body = `
            <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px">
              <input id="nsc-c-friend-name" class="nsc-input" placeholder="用户名或 UID">
              <input id="nsc-c-friend-note" class="nsc-input" placeholder="备注标签">
              <button type="button" class="nsc-btn primary" data-modal-action="center-add-friend">添加</button>
            </div>
            <div class="nsc-entity-list">
              ${
                list.length
                  ? list
                      .map(
                        (f) => `<div class="nsc-entity-row">
                          <div style="display:flex;align-items:center;gap:8px"><strong>${esc(f.name)}</strong><span class="nsc-friend-badge">${I.star(9)}${esc(f.note)}</span></div>
                          <button type="button" class="nsc-btn ghost sm" data-modal-action="center-del-friend" data-uid="${f.uid || 0}" data-name="${esc(f.name || "")}">${I.trash(13)}</button>
                        </div>`
                      )
                      .join("")
                  : `<div class="nsc-empty" style="height:120px"><p style="margin:0">暂无特别关注用户</p></div>`
              }
            </div>
          `;
        } else if (tab === "checkin") {
          const logs = Array.isArray(this.prefs.checkinLogs) ? this.prefs.checkinLogs : [];
          const isRandom = this.prefs.autoCheckinMode === "random";
          body = `
            <div class="nsc-switch-row" style="flex-wrap:wrap">
              <div>
                <div style="font-size:13px;font-weight:500">自动签到：${this.prefs.autoCheckin ? "已开启" : "已关闭"} · 当前模式：${isRandom ? "随机鸡腿" : "固定 +5 鸡腿"}</div>
                <div class="nsc-field-hint" style="margin:2px 0 0">上次完成日期：${esc(this.prefs.lastCheckinDate || "尚未签到")}</div>
              </div>
              <div style="display:flex;align-items:center;gap:8px">
                <div class="nsc-seg" style="width:168px" role="group" aria-label="默认签到模式">
                  <button type="button" class="nsc-seg-btn ${!isRandom ? "active" : ""}" data-modal-action="center-set-checkin-mode" data-mode="fixed" aria-pressed="${!isRandom}">
                    <span class="nsc-seg-dot"></span><span>固定 +5</span>
                  </button>
                  <button type="button" class="nsc-seg-btn ${isRandom ? "active" : ""}" data-modal-action="center-set-checkin-mode" data-mode="random" aria-pressed="${isRandom}">
                    <span class="nsc-seg-dot"></span><span>随机</span>
                  </button>
                </div>
                <button type="button" class="nsc-btn primary sm" data-modal-action="center-retry-checkin">立即签到</button>
              </div>
            </div>
            <div class="nsc-entity-list">
              ${
                logs.length
                  ? logs
                      .map(
                        (l) => `<div class="nsc-entity-row">
                          <div><strong>${esc(l.msg || (l.ok ? "签到成功" : "记录"))}</strong><div class="meta">${esc(l.date)} ${esc(l.time || "")} · ${l.mode === "random" ? "随机" : "固定+5"}</div></div>
                          <span class="nsc-mono" style="color:${l.ok ? "var(--accent)" : "var(--fg-muted)"}">${l.gain ? `+${l.gain}` : "-"}</span>
                        </div>`
                      )
                      .join("")
                  : `<div class="nsc-empty" style="height:120px"><p style="margin:0">暂无签到记录</p></div>`
              }
            </div>
          `;
        }

        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal wide">
              <div class="nsc-modal-head">
                <span>过滤、拉黑与签到中心</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
              </div>
              <div class="nsc-center-tabs">
                <button type="button" class="nsc-center-tab ${tab === "keywords" ? "active" : ""}" data-modal-action="center-tab" data-tab="keywords">关键词</button>
                <button type="button" class="nsc-center-tab ${tab === "blacklist" ? "active" : ""}" data-modal-action="center-tab" data-tab="blacklist">黑名单 (${(this.prefs.blacklist || []).length})</button>
                <button type="button" class="nsc-center-tab ${tab === "friends" ? "active" : ""}" data-modal-action="center-tab" data-tab="friends">关注与备注 (${(this.prefs.friends || []).length})</button>
                <button type="button" class="nsc-center-tab ${tab === "checkin" ? "active" : ""}" data-modal-action="center-tab" data-tab="checkin">签到日志</button>
              </div>
              <div class="nsc-modal-body">${body}</div>
            </div>
          </div>`;
        return;
      }

      if (m.type === "new") {
        const mode = m.previewMode || "edit";
        const isFull = Boolean(m.fullscreen);
        const rankVal = Number(m.rank || 0);
        const catOpts = ns.CATEGORIES.filter((c) => c.slug !== "all")
          .map((c) => `<option value="${c.slug}" ${c.slug === m.category ? "selected" : ""}>${esc(c.name)}</option>`)
          .join("");
        const toolbarHTML = mode !== "preview" ? this.buildMdToolbarHTML("nsc-new-content", m.content || "") : "";
        const editorBodyHTML =
          mode === "preview"
            ? `<div id="nsc-new-preview" class="nsc-modal-preview nsc-prose"></div>`
            : mode === "split"
            ? `${toolbarHTML}<div class="nsc-editor-split">
                <textarea id="nsc-new-content" class="nsc-textarea" placeholder="支持 Markdown 与 > [!note] Callout 语法...">${esc(m.content || "")}</textarea>
                <div id="nsc-new-preview" class="nsc-modal-preview nsc-prose"></div>
              </div>`
            : `${toolbarHTML}<textarea id="nsc-new-content" class="nsc-textarea" placeholder="支持 Markdown 与 > [!note] Callout 语法...">${esc(m.content || "")}</textarea>`;
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal ${isFull ? "fullscreen" : mode === "split" ? "split" : "wide"}">
              <div class="nsc-modal-head">
                <span>新建主题（自动保存草稿）</span>
                <div style="display:flex;align-items:center;gap:4px">
                  <button type="button" class="nsc-btn ghost icon-only" data-modal-action="modal-toggle-fullscreen" title="${isFull ? "退出全屏" : "全屏编辑"}">${isFull ? I.minimize(14) : I.maximize(14)}</button>
                  <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
                </div>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-field">
                  <label>标题</label>
                  <input id="nsc-new-title" class="nsc-input" value="${esc(m.title || "")}" placeholder="输入主题标题">
                </div>
                <div class="nsc-field-row">
                  <div class="nsc-field">
                    <label>板块</label>
                    <select id="nsc-new-cat" class="nsc-select">${catOpts}</select>
                  </div>
                  <div class="nsc-field">
                    <label>阅读权限</label>
                    <select id="nsc-new-rank" class="nsc-select">
                      <option value="0" ${rankVal === 0 ? "selected" : ""}>公开（所有人可见）</option>
                      <option value="1" ${rankVal === 1 ? "selected" : ""}>Lv1+</option>
                      <option value="2" ${rankVal === 2 ? "selected" : ""}>Lv2+</option>
                      <option value="3" ${rankVal === 3 ? "selected" : ""}>Lv3+</option>
                      <option value="4" ${rankVal === 4 ? "selected" : ""}>Lv4+</option>
                      <option value="5" ${rankVal === 5 ? "selected" : ""}>Lv5+</option>
                      <option value="6" ${rankVal === 6 ? "selected" : ""}>Lv6+</option>
                      <option value="255" ${rankVal === 255 ? "selected" : ""}>仅自己可见</option>
                    </select>
                  </div>
                </div>
                <div class="nsc-field nsc-editor-field">
                  ${this.buildModalTplBarHTML("nsc-new-content", "new")}
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;gap:8px;flex-wrap:wrap">
                    <div class="nsc-editor-mode-bar" role="group" aria-label="编辑模式">
                      <button type="button" class="nsc-editor-mode-btn ${mode === "edit" ? "active" : ""}" data-modal-action="modal-preview-mode" data-mode="edit">编辑</button>
                      <button type="button" class="nsc-editor-mode-btn ${mode === "preview" ? "active" : ""}" data-modal-action="modal-preview-mode" data-mode="preview">预览</button>
                      <button type="button" class="nsc-editor-mode-btn ${mode === "split" ? "active" : ""}" data-modal-action="modal-preview-mode" data-mode="split">对照</button>
                    </div>
                    <div style="display:flex;gap:4px">
                      ${mode !== "preview" ? `<button type="button" class="nsc-btn ghost sm" data-modal-action="modal-pick-image" data-target="nsc-new-content">${I.image(13)}<span>上传图片</span></button><button type="button" class="nsc-btn ghost sm" data-modal-action="open-modal-sticker" data-popover-trigger="sticker-picker" data-target="nsc-new-content">${I.smile(13)}<span>表情 / 贴图</span></button>` : `<span class="nsc-field-hint" style="margin:0">实时预览中</span>`}
                    </div>
                  </div>
                  ${editorBodyHTML}
                </div>
              </div>
              <div class="nsc-modal-foot">
                <span class="nsc-field-hint" style="margin:0 auto 0 0">Ctrl+B 加粗 · Ctrl+I 斜体 · Ctrl+Enter 发布</span>
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="submit-new-post">发布主题</button>
              </div>
            </div>
          </div>`;
        if (mode !== "edit") this.updateModalPreview("nsc-new-preview", m.content || "");
        return;
      }

      if (m.type === "edit") {
        const p = m.post;
        const mode = m.previewMode || "edit";
        const isFull = Boolean(m.fullscreen);
        const curTitle = m.editTitle !== undefined ? m.editTitle : p.title || "";
        const curRank = m.editRank !== undefined ? Number(m.editRank) : Number(p.rank || 0);
        const curContent = m.editContent !== undefined ? m.editContent : p.opMarkdown || "";
        const toolbarHTML = mode !== "preview" ? this.buildMdToolbarHTML("nsc-edit-content", curContent) : "";
        const editorBodyHTML =
          mode === "preview"
            ? `<div id="nsc-edit-preview" class="nsc-modal-preview nsc-prose"></div>`
            : mode === "split"
            ? `${toolbarHTML}<div class="nsc-editor-split">
                <textarea id="nsc-edit-content" class="nsc-textarea">${esc(curContent)}</textarea>
                <div id="nsc-edit-preview" class="nsc-modal-preview nsc-prose"></div>
              </div>`
            : `${toolbarHTML}<textarea id="nsc-edit-content" class="nsc-textarea">${esc(curContent)}</textarea>`;
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal ${isFull ? "fullscreen" : mode === "split" ? "split" : "wide"}">
              <div class="nsc-modal-head">
                <span>编辑主题 #${p.id}</span>
                <div style="display:flex;align-items:center;gap:4px">
                  <button type="button" class="nsc-btn ghost icon-only" data-modal-action="modal-toggle-fullscreen" title="${isFull ? "退出全屏" : "全屏编辑"}">${isFull ? I.minimize(14) : I.maximize(14)}</button>
                  <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
                </div>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-field">
                  <label>标题</label>
                  <input id="nsc-edit-title" class="nsc-input" value="${esc(curTitle)}">
                </div>
                <div class="nsc-field">
                  <label>阅读权限</label>
                  <select id="nsc-edit-rank" class="nsc-select">
                    <option value="0" ${curRank === 0 ? "selected" : ""}>公开</option>
                    <option value="1" ${curRank === 1 ? "selected" : ""}>Lv1+</option>
                    <option value="2" ${curRank === 2 ? "selected" : ""}>Lv2+</option>
                    <option value="3" ${curRank === 3 ? "selected" : ""}>Lv3+</option>
                    <option value="4" ${curRank === 4 ? "selected" : ""}>Lv4+</option>
                    <option value="5" ${curRank === 5 ? "selected" : ""}>Lv5+</option>
                    <option value="6" ${curRank === 6 ? "selected" : ""}>Lv6+</option>
                    <option value="255" ${curRank === 255 ? "selected" : ""}>仅自己可见</option>
                  </select>
                </div>
                <div class="nsc-field nsc-editor-field">
                  ${this.buildModalTplBarHTML("nsc-edit-content", "edit")}
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;gap:8px;flex-wrap:wrap">
                    <div class="nsc-editor-mode-bar" role="group" aria-label="编辑模式">
                      <button type="button" class="nsc-editor-mode-btn ${mode === "edit" ? "active" : ""}" data-modal-action="modal-preview-mode" data-mode="edit">编辑</button>
                      <button type="button" class="nsc-editor-mode-btn ${mode === "preview" ? "active" : ""}" data-modal-action="modal-preview-mode" data-mode="preview">预览</button>
                      <button type="button" class="nsc-editor-mode-btn ${mode === "split" ? "active" : ""}" data-modal-action="modal-preview-mode" data-mode="split">对照</button>
                    </div>
                    <div style="display:flex;gap:4px">
                      ${mode !== "preview" ? `<button type="button" class="nsc-btn ghost sm" data-modal-action="modal-pick-image" data-target="nsc-edit-content">${I.image(13)}<span>上传图片</span></button><button type="button" class="nsc-btn ghost sm" data-modal-action="open-modal-sticker" data-popover-trigger="sticker-picker" data-target="nsc-edit-content">${I.smile(13)}<span>表情 / 贴图</span></button>` : `<span class="nsc-field-hint" style="margin:0">实时预览中</span>`}
                    </div>
                  </div>
                  ${editorBodyHTML}
                  ${!p.opMarkdown ? '<div class="nsc-field-hint">未提取到原始 Markdown，建议核对后再提交保存。</div>' : ""}
                </div>
              </div>
              <div class="nsc-modal-foot">
                <span class="nsc-field-hint" style="margin:0 auto 0 0">Ctrl+B 加粗 · Ctrl+I 斜体 · Ctrl+Enter 保存</span>
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="submit-edit-post">保存修改</button>
              </div>
            </div>
          </div>`;
        if (mode !== "edit") this.updateModalPreview("nsc-edit-preview", curContent);
        return;
      }

      if (m.type === "settings") {
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal">
              <div class="nsc-modal-head">
                <span>NodeSeek Desk 设置</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-field-row">
                  <div class="nsc-field">
                    <label>外观主题</label>
                    <select id="nsc-set-theme" class="nsc-select">
                      <option value="dark" ${this.prefs.theme === "dark" ? "selected" : ""}>深色 (Dark)</option>
                      <option value="light" ${this.prefs.theme === "light" ? "selected" : ""}>浅色 (Light)</option>
                      <option value="system" ${this.prefs.theme === "system" ? "selected" : ""}>跟随系统</option>
                    </select>
                  </div>
                  <div class="nsc-field">
                    <label>配色预设</label>
                    <select id="nsc-set-palette" class="nsc-select">
                      <option value="charcoal" ${!this.prefs.palette || this.prefs.palette === "charcoal" ? "selected" : ""}>Warm Charcoal（暖炭深）</option>
                      <option value="obsidian" ${this.prefs.palette === "obsidian" ? "selected" : ""}>Obsidian（极夜黑）</option>
                      <option value="paper" ${this.prefs.palette === "paper" ? "selected" : ""}>Warm Paper（暖纸浅）</option>
                      <option value="mist" ${this.prefs.palette === "mist" ? "selected" : ""}>Cool Mist（雾蓝浅）</option>
                    </select>
                  </div>
                </div>
                <div class="nsc-field">
                  <label>排版密度</label>
                  <select id="nsc-set-density" class="nsc-select">
                    <option value="compact" ${this.prefs.fontSize === "compact" ? "selected" : ""}>紧凑</option>
                    <option value="normal" ${!this.prefs.fontSize || this.prefs.fontSize === "normal" ? "selected" : ""}>标准</option>
                    <option value="relaxed" ${this.prefs.fontSize === "relaxed" ? "selected" : ""}>宽松</option>
                  </select>
                </div>
                <div class="nsc-field-row">
                  <div class="nsc-field">
                    <label>列表数据源</label>
                    <select id="nsc-set-source" class="nsc-select">
                      <option value="auto" ${this.prefs.sourceMode === "auto" ? "selected" : ""}>智能（网页优先，RSS 兜底）</option>
                      <option value="web" ${this.prefs.sourceMode === "web" ? "selected" : ""}>仅网页</option>
                      <option value="rss" ${this.prefs.sourceMode === "rss" ? "selected" : ""}>仅官方 RSS</option>
                    </select>
                  </div>
                  <div class="nsc-field">
                    <label>自动签到方式</label>
                    <select id="nsc-set-checkinmode" class="nsc-select">
                      <option value="fixed" ${this.prefs.autoCheckinMode !== "random" ? "selected" : ""}>固定 5 鸡腿（默认）</option>
                      <option value="random" ${this.prefs.autoCheckinMode === "random" ? "selected" : ""}>随机鸡腿</option>
                    </select>
                  </div>
                </div>
                <div class="nsc-switch-row">
                  <div>
                    <div style="font-size:13px;font-weight:500">每日后台自动签到</div>
                    <div class="nsc-field-hint" style="margin:2px 0 0">按北京时间每天自动执行一次，记录可在「签到日志」查看</div>
                  </div>
                  <input id="nsc-set-autocheckin" type="checkbox" ${this.prefs.autoCheckin !== false ? "checked" : ""}>
                </div>
                <div class="nsc-switch-row">
                  <div>
                    <div style="font-size:13px;font-weight:500">瀑布流无限加载（帖子 & 评论）</div>
                    <div class="nsc-field-hint" style="margin:2px 0 0">下滑到底部自动追加下一页</div>
                  </div>
                  <input id="nsc-set-autoload" type="checkbox" ${this.prefs.autoLoad !== false ? "checked" : ""}>
                </div>
                <div class="nsc-switch-row">
                  <div>
                    <div style="font-size:13px;font-weight:500">新标签页打开帖子</div>
                    <div class="nsc-field-hint" style="margin:2px 0 0">开启后点击列表帖子会在新标签页打开</div>
                  </div>
                  <input id="nsc-set-newtab" type="checkbox" ${this.prefs.openInNewTab ? "checked" : ""}>
                </div>
                <div style="display:flex;gap:8px">
                  <button type="button" class="nsc-btn" style="flex:1" data-modal-action="export-backup">📦 导出配置备份</button>
                  <button type="button" class="nsc-btn" style="flex:1" data-modal-action="import-backup">♻️ 还原配置备份</button>
                </div>
                <div class="nsc-field">
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;gap:8px">
                    <label style="margin:0">NodeImage 图床（粘贴 / 拖拽自动上传）</label>
                    <div style="display:flex;gap:6px;align-items:center">
                      <a href="https://www.nodeimage.com" target="_blank" rel="noopener" style="font-size:11.5px;color:var(--accent);text-decoration:none">打开 NodeImage</a>
                      <button type="button" class="nsc-btn sm" data-modal-action="fetch-nodeimage-key">自动获取 Key</button>
                    </div>
                  </div>
                  <input id="nsc-set-nodeimage" type="password" class="nsc-input" value="${esc(this.prefs.nodeImageKey || "")}" placeholder="留空时会自动尝试复用 nodeimage.com 登录态获取">
                  <div class="nsc-field-hint">支持在回复框、发帖框、编辑框直接 Ctrl+V 粘贴或拖入截图；若自动获取失败，请先登录 nodeimage.com 或手动填入 API Key。</div>
                </div>
                <div class="nsc-switch-row">
                  <div>
                    <div style="font-size:13px;font-weight:500">RSS 关键词蹲鸡通知</div>
                    <div class="nsc-field-hint" style="margin:2px 0 0">浏览器运行时每 2 分钟巡检官方 RSS 并弹出桌面通知</div>
                  </div>
                  <input id="nsc-set-watch-on" type="checkbox" ${this.prefs.watchEnabled ? "checked" : ""}>
                </div>
                <div class="nsc-field">
                  <label>蹲鸡关键词规则（逗号“或”，+“且”）</label>
                  <input id="nsc-set-watch-kw" class="nsc-input" value="${esc(this.prefs.watchKeywords || "")}" placeholder="例如：dmit+eb, 瓦工, rn+10刀">
                </div>
                <div style="border-top:1px solid var(--border);padding-top:10px;margin-top:4px">
                  <div style="font-size:12.5px;font-weight:600;margin-bottom:6px">扩展工具开关</div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">出 / 收鸡交易模板</div></div><input id="nsc-set-tpl" type="checkbox" ${this.prefs.enableTradeTemplates !== false ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">剩余价值 & 汇率计算器</div></div><input id="nsc-set-calc" type="checkbox" ${this.prefs.enableCalculator !== false ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">抽奖配置 & 开奖跟踪</div></div><input id="nsc-set-lucky" type="checkbox" ${this.prefs.enableLuckyTools !== false ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">呼叫管理（@admin 快捷菜单）</div></div><input id="nsc-set-admincall" type="checkbox" ${this.prefs.enableAdminCall !== false ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">交易状态一键切换（已出 / 已收）</div></div><input id="nsc-set-tradestatus" type="checkbox" ${this.prefs.enableTradeStatus !== false ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">我的回复标记 & 楼层直达</div></div><input id="nsc-set-replied" type="checkbox" ${this.prefs.enableRepliedBadge !== false ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">隐藏用户签名档</div><div class="nsc-field-hint" style="margin:2px 0 0">纯 CSS 即时切换，阅读更清爽</div></div><input id="nsc-set-hidesig" type="checkbox" ${this.prefs.hideSignatures ? "checked" : ""}></div>
                  <div class="nsc-switch-row"><div><div style="font-size:12.5px;font-weight:500">🛡 去 AFF 推广链接净化${ns.extras && ns.extras.getAffCleanedTotal() > 0 ? ` <span class="nsc-mono" style="color:var(--accent);font-size:11px">(${ns.extras.getAffCleanedTotal()})</span>` : ""}</div><div class="nsc-field-hint" style="margin:2px 0 0">改写常见 aff / ref / aff.php / refcode / utm / clickid / 推广短链，并附加已去AFF小标签</div></div><input id="nsc-set-cleanaff" type="checkbox" ${this.prefs.cleanAff ? "checked" : ""}></div>
                  <div class="nsc-field" style="margin:6px 0 2px">
                    <label style="font-size:11.5px;color:var(--fg-muted)">去 AFF 白名单域名（逗号分隔，留空表示全部净化）</label>
                    <input id="nsc-set-affwl" class="nsc-input" style="height:30px;font-size:12px" value="${esc(this.prefs.affWhitelist || "")}" placeholder="例如：example.com, friend.site">
                  </div>
                </div>
                <div style="border-top:1px solid var(--border);padding-top:10px;margin-top:4px">
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
                    <span style="font-size:12.5px;font-weight:600">左侧板块显隐与排序</span>
                    <button type="button" class="nsc-btn ghost sm" data-modal-action="cat-reset-order">恢复默认</button>
                  </div>
                  <div class="nsc-cat-mgr-list">
                    ${(ns.extras ? ns.extras.getOrderedCategories(m._catDraft || this.prefs, true) : ns.CATEGORIES.map((c) => Object.assign({}, c, { hidden: false }))).map((c, idx, arr) => `<div class="nsc-cat-mgr-row">
                      <span class="nsc-cat-mgr-left">
                        <input type="checkbox" data-modal-action="cat-toggle-hide" data-slug="${c.slug}" ${c.hidden ? "" : "checked"} ${c.slug === "all" ? "disabled" : ""} title="${c.slug === "all" ? "广场不可隐藏" : "显示/隐藏此板块"}">
                        <span style="color:${c.hidden ? "var(--fg-muted)" : "var(--fg)"}">${esc(c.name)}</span>
                      </span>
                      <span class="nsc-cat-mgr-btns">
                        <button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px" data-modal-action="cat-move-up" data-slug="${c.slug}" ${idx === 0 ? "disabled" : ""}>↑</button>
                        <button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px" data-modal-action="cat-move-down" data-slug="${c.slug}" ${idx === arr.length - 1 ? "disabled" : ""}>↓</button>
                      </span>
                    </div>`).join("")}
                  </div>
                </div>
                <div class="nsc-credit-box">
                  <div><strong>致谢与参考来源</strong></div>
                  <div>交易模板、价值计算器、交易状态切换、抽奖配置与跟踪、我的回复标记及呼叫管理功能参考并适配自开源项目 <a href="https://github.com/ruoqianfengshao/nodeseek-issue-template" target="_blank" rel="noopener noreferrer">ruoqianfengshao/nodeseek-issue-template</a>（作者 vico）。</div>
                  <div>部分交互与效率思路参考 <a href="https://greasyfork.org/zh-CN/scripts/567109-nodeseek-pro" target="_blank" rel="noopener noreferrer">Nodeseek Pro</a>、NodeSeek++、nodeseek-sou、NS Connect、Nodeseek Pro Max、NodeSeek 增强助手；图床粘贴上传接入 <a href="https://www.nodeimage.com" target="_blank" rel="noopener noreferrer">NodeImage</a>。</div>
                </div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="save-settings">保存设置</button>
              </div>
            </div>
          </div>`;
        return;
      }

      if (this.renderTradeToolModal(m)) return;
    }

    buildModalTplBarHTML(targetId, modeKind) {
      const btns = [];
      if (this.prefs.enableTradeTemplates !== false) {
        btns.push(`<button type="button" class="nsc-btn sm" data-modal-action="open-sell-tpl" data-target="${targetId}" data-mode-kind="${modeKind}">出🐔模板</button>`);
        btns.push(`<button type="button" class="nsc-btn sm" data-modal-action="open-buy-tpl" data-target="${targetId}" data-mode-kind="${modeKind}">收🐔模板</button>`);
      }
      if (this.prefs.enableLuckyTools !== false) {
        btns.push(`<button type="button" class="nsc-btn sm" data-modal-action="open-lucky-config" data-target="${targetId}" data-mode-kind="${modeKind}">🎁 抽奖</button>`);
      }
      if (this.prefs.enableCalculator !== false) {
        btns.push(`<button type="button" class="nsc-btn sm" data-modal-action="open-modal-calc" data-target="${targetId}">计算器</button>`);
      }
      if (this.prefs.enableAdminCall !== false) {
        btns.push(`<button type="button" class="nsc-btn ghost sm" data-modal-action="open-modal-admin-call" data-popover-trigger="admin-call" data-target="${targetId}">@管理</button>`);
      }
      return btns.length ? `<div class="nsc-tpl-bar">${btns.join("")}</div>` : "";
    }

    async handleMultiFetchFeed(count = 3) {
      if (this.state.feedMultiLoading || this.state.view !== "feed") return;
      this.state.feedMultiLoading = true;
      this.renderList(true);
      try {
        const res = await ns.api.fetchMultipleFeedPages(this.state.category, this.state.page + 1, count, this.prefs.sourceMode, this.prefs.feedTimeSort || "reply");
        const exist = new Set(this.state.items.map((i) => i.id));
        const added = (res.items || []).filter((i) => !exist.has(i.id));
        this.state.items = this.state.items.concat(added);
        this.state.page = Math.max(this.state.page, res.lastPage || this.state.page);
        this.state.hasMore = Boolean(res.hasMore);
        this.toast(`已追加 ${res.fetchedPages || count} 页，新增 ${added.length} 条`, "success");
      } catch (err) {
        this.toast(err.message || "多页拉取失败", "error");
      } finally {
        this.state.feedMultiLoading = false;
        this.renderList(false);
      }
    }

    async openDMWithUser(uid, name = "", forceRefresh = false) {
      const peerUID = Number(uid || 0);
      if (!peerUID) return;
      this.closePopover();
      const cached = (!forceRefresh && ns.api.getDMThread) ? ns.api.getDMThread(peerUID) : [];
      const latest = cached.length ? cached[cached.length - 1] : null;
      this.state.rightMode = "dm";
      this.state.activeDM = latest || {
        actor: name || `UID ${peerUID}`,
        peerUID,
        isSystem: false,
        contentHTML: "",
        excerpt: "",
        createdAt: ""
      };
      this.state.dmReplyDraft = "";
      this.state.dmLastError = "";
      this.state.dmLoadError = "";
      this.state.dmLoading = Boolean(ns.api.fetchDMThread);
      this.state.mobileDetail = true;
      this.renderDetail(false);
      // Focus DM reply box for instant typing
      setTimeout(() => {
        const ta = this.rootEl.querySelector("#nsc-dm-reply-input");
        if (ta) ta.focus();
      }, 40);
      // Always refresh real conversation history from GET /api/notification/message/with/<uid>
      if (ns.api.fetchDMThread) {
        const token = (this._dmFetchToken = (this._dmFetchToken || 0) + 1);
        try {
          const refreshed = await ns.api.fetchDMThread(peerUID, this.state.user.uid, name, this.state.user.username);
          if (this._dmFetchToken !== token) return;
          this.state.dmLoading = false;
          this.state.dmLoadError = "";
          if (this.state.rightMode === "dm" && this.state.activeDM && Number(this.state.activeDM.peerUID) === peerUID) {
            if (refreshed.length) {
              this.state.activeDM = Object.assign({}, this.state.activeDM, {
                actor: name || this.state.activeDM.actor || `UID ${peerUID}`,
                createdAt: refreshed[refreshed.length - 1].createdAt || this.state.activeDM.createdAt
              });
            }
            this.renderDetail(true);
            const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
            if (scroller) scroller.scrollTop = scroller.scrollHeight;
          }
        } catch (err) {
          if (this._dmFetchToken !== token) return;
          this.state.dmLoading = false;
          this.state.dmLoadError = (err && err.message) || "加载对话记录失败";
          if (this.state.rightMode === "dm" && this.state.activeDM && Number(this.state.activeDM.peerUID) === peerUID) {
            this.renderDetail(true);
          }
        }
      }
    }

    openDiscoverHub(tab = "hot") {
      this.closePopover();
      this.state.modal = { type: "discover-hub", tab, loading: true, data: null, error: "" };
      this.renderModal();
      this.loadDiscoverHubData(false);
    }

    async loadDiscoverHubData(force = false) {
      const m = this.state.modal;
      if (!m || m.type !== "discover-hub") return;
      m.loading = true;
      m.error = "";
      this.renderModal();
      try {
        const data = await ns.api.fetchDiscoverHub(force);
        if (this.state.modal && this.state.modal.type === "discover-hub") {
          this.state.modal.data = data;
        }
      } catch (err) {
        if (this.state.modal && this.state.modal.type === "discover-hub") {
          this.state.modal.error = err.message || "拉取热榜与速览失败";
        }
      } finally {
        if (this.state.modal && this.state.modal.type === "discover-hub") {
          this.state.modal.loading = false;
          this.renderModal();
        }
      }
    }

    async runModalUserSearch(rawQuery) {
      const m = this.state.modal;
      if (!m || m.type !== "search") return;
      const q = String(rawQuery || "").trim();
      const lq = q.toLowerCase();
      m.mode = "user";
      m.draft = q;
      m.userSearching = true;
      m.userError = "";
      m.userResults = [];
      this.renderModal();

      const byUid = new Map();
      const addCandidate = (uid, username, avatar = "", sourceLabel = "", extra = {}) => {
        const id = Number(uid || 0);
        const nm = String(username || "").trim();
        if (!id || !nm) return;
        if (!byUid.has(id)) {
          byUid.set(id, Object.assign({
            uid: id,
            username: nm,
            avatar: avatar || `${ns.BASE_URL}/avatar/${id}.png`,
            rank: null,
            sourceLabel
          }, extra));
        }
      };

      try {
        // Case 1: Pure numeric UID or "UID 12345"
        const uidMatch = q.match(/^(?:uid\s*)?(\d+)$/i);
        if (uidMatch) {
          const info = await ns.api.fetchUserInfo(Number(uidMatch[1]));
          if (info && info.uid) {
            addCandidate(info.uid, info.username, info.avatar, "UID 精确匹配", info);
          }
        } else {
          // Case 2: Match local caches (0ms) + /search?q=<name> author harvest
          for (const it of this.state.items || []) {
            if (it && it.authorUID && String(it.author || "").toLowerCase().includes(lq)) {
              addCandidate(it.authorUID, it.author, it.avatar, "当前列表");
            }
          }
          if (this.state.post) {
            if (this.state.post.authorUID && String(this.state.post.author || "").toLowerCase().includes(lq)) {
              addCandidate(this.state.post.authorUID, this.state.post.author, this.state.post.avatar, "当前帖");
            }
            for (const c of this.state.post.comments || []) {
              if (c && c.authorUID && String(c.author || "").toLowerCase().includes(lq)) {
                addCandidate(c.authorUID, c.author, c.avatar, "当前帖评论");
              }
            }
          }
          if (ns.api._userCache) {
            for (const entry of ns.api._userCache.values()) {
              const u = entry && entry.data;
              if (u && u.uid && String(u.username || "").toLowerCase().includes(lq)) {
                addCandidate(u.uid, u.username, u.avatar, "已浏览资料", u);
              }
            }
          }
          for (const f of this.prefs.friends || []) {
            if (f && f.uid && String(f.name || "").toLowerCase().includes(lq)) {
              addCandidate(f.uid, f.name, "", "特别关注");
            }
          }
          for (const b of this.prefs.blacklist || []) {
            if (b && b.uid && String(b.name || "").toLowerCase().includes(lq)) {
              addCandidate(b.uid, b.name, "", "拉黑列表");
            }
          }
          for (const h of getHistoryList()) {
            if (h && h.authorUID && String(h.author || "").toLowerCase().includes(lq)) {
              addCandidate(h.authorUID, h.author, h.avatar, "浏览历史");
            }
          }
          // Search forum posts by query to discover authors not in local cache
          try {
            const sres = await ns.api.search(q, 1);
            for (const it of (sres && sres.items) || []) {
              if (it && it.authorUID && String(it.author || "").toLowerCase().includes(lq)) {
                addCandidate(it.authorUID, it.author, it.avatar, "全站检索");
              }
            }
          } catch (_) {}
        }

        let results = Array.from(byUid.values());
        results.sort((a, b) => {
          const an = String(a.username || "").toLowerCase();
          const bn = String(b.username || "").toLowerCase();
          const as = an === lq ? 0 : an.startsWith(lq) ? 1 : 2;
          const bs = bn === lq ? 0 : bn.startsWith(lq) ? 1 : 2;
          return as - bs || a.uid - b.uid;
        });
        results = results.slice(0, 12);

        // Hydrate top 6 users missing rank/regDays
        const needInfo = results.filter((u) => u.rank === null || u.regDays === undefined).slice(0, 6);
        await Promise.allSettled(
          needInfo.map(async (u) => {
            const info = await ns.api.fetchUserInfo(u.uid);
            if (info) Object.assign(u, info);
          })
        );

        if (this.state.modal && this.state.modal.type === "search") {
          this.state.modal.userResults = results;
        }
      } catch (err) {
        if (this.state.modal && this.state.modal.type === "search") {
          this.state.modal.userError = err.message || "搜索用户失败";
        }
      } finally {
        if (this.state.modal && this.state.modal.type === "search") {
          this.state.modal.userSearching = false;
          this.renderModal();
        }
      }
    }

    async handleSendDMReply() {
      const dm = this.state.activeDM;
      if (!dm || !dm.peerUID || this.state.dmSending) return;
      const text = String(this.state.dmReplyDraft || "").trim();
      if (!text) {
        this.toast("请输入私信内容", "info");
        return;
      }
      this.state.dmSending = true;
      this.state.dmLastError = "";
      this.renderDetail(true);
      try {
        const res = await ns.api.sendDMMessage(dm.peerUID, text, true);
        if (res && res.ok === true) {
          this.state.dmReplyDraft = "";
          this.state.dmLastError = "";
          // Optimistically append bubble into local thread cache for 0ms feedback
          const peerID = Number(dm.peerUID);
          const curThread = ns.api.getDMThread ? ns.api.getDMThread(peerID).slice() : [];
          const dmInfo = ns.formatDMContent ? ns.formatDMContent(text) : { contentHTML: `<p>${esc(text)}</p>`, excerpt: text.slice(0, 120) };
          curThread.push({
            id: Date.now(),
            rawId: 0,
            kind: "message",
            actor: this.state.user.username || "我",
            actorUID: this.state.user.uid || 0,
            peerUID: peerID,
            isFromMe: true,
            isSystem: false,
            contentHTML: dmInfo.contentHTML,
            excerpt: dmInfo.excerpt,
            read: true,
            createdAt: ns.beijingNowText(),
            _ts: Date.now()
          });
          if (ns.api._dmThreads) ns.api._dmThreads.set(peerID, curThread);
          this.toast("私信已发送", "success");
          this.renderDetail(true);
          const scroller = this.rootEl.querySelector(".nsc-detail-scroll");
          if (scroller) scroller.scrollTop = scroller.scrollHeight;
          // Sync real server conversation history in background
          if (ns.api.fetchDMThread) {
            ns.api.fetchDMThread(peerID, this.state.user.uid, dm.actor)
              .then(() => {
                if (this.state.rightMode === "dm" && this.state.activeDM && Number(this.state.activeDM.peerUID) === peerID) {
                  this.renderDetail(true);
                }
              })
              .catch(() => {});
          }
          if (this.state.view === "notifications" && this.state.notifTab === "message") {
            this.loadList(false);
          }
        } else {
          if (navigator.clipboard) {
            try { await navigator.clipboard.writeText(text); } catch (_) {}
          }
          this.state.dmLastError = `私信发送未成功（${(res && res.error) || "请稍后重试"}）。草稿已自动复制到剪贴板，不会跳离工作台。`;
          this.toast(this.state.dmLastError, "error");
        }
      } catch (err) {
        this.state.dmLastError = err.message || "发送私信失败";
        this.toast(this.state.dmLastError, "error");
      } finally {
        this.state.dmSending = false;
        this.renderDetail(true);
        const ta = this.rootEl.querySelector("#nsc-dm-reply-input");
        if (ta && !this.state.dmLastError) ta.focus();
      }
    }

    stepLightbox(delta) {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox" || !Array.isArray(m.images) || m.images.length < 2) return;
      m.index = (Number(m.index || 0) + delta + m.images.length) % m.images.length;
      m.src = m.images[m.index].src;
      m.zoom = 1;
      m.tx = 0;
      m.ty = 0;
      this.renderModal();
    }

    zoomLightbox(delta) {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox") return;
      const next = Math.max(0.5, Math.min(4, Number((Number(m.zoom || 1) + delta).toFixed(2))));
      m.zoom = next;
      if (next <= 1) { m.tx = 0; m.ty = 0; }
      this.updateLightboxTransform();
    }

    resetLightboxZoom() {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox") return;
      m.zoom = 1;
      m.tx = 0;
      m.ty = 0;
      this.updateLightboxTransform();
    }

    updateLightboxTransform() {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox") return;
      const img = this.modalHost.querySelector("#nsc-lb-img");
      const stage = this.modalHost.querySelector(".nsc-lightbox-stage");
      const label = this.modalHost.querySelector("#nsc-lb-zoom-val");
      const z = Number(m.zoom || 1);
      if (img) img.style.transform = `translate(${Number(m.tx || 0)}px, ${Number(m.ty || 0)}px) scale(${z})`;
      if (stage) stage.classList.toggle("is-zoomed", z > 1.01);
      if (label) label.textContent = `${Math.round(z * 100)}%`;
    }

    handleLightboxWheel(e) {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox") return;
      e.preventDefault();
      this.zoomLightbox(e.deltaY < 0 ? 0.2 : -0.2);
    }

    handleLightboxPointerDown(e) {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox") return;
      if (e.target.id !== "nsc-lb-img" || Number(m.zoom || 1) <= 1.01) return;
      e.preventDefault();
      const stage = this.modalHost.querySelector(".nsc-lightbox-stage");
      if (stage) stage.classList.add("is-dragging");
      const sx = e.clientX, sy = e.clientY;
      const bx = Number(m.tx || 0), by = Number(m.ty || 0);
      const onMove = (ev) => {
        m.tx = bx + (ev.clientX - sx);
        m.ty = by + (ev.clientY - sy);
        this.updateLightboxTransform();
      };
      const onUp = () => {
        if (stage) stage.classList.remove("is-dragging");
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    }

    handleLightboxDblClick(e) {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox" || e.target.id !== "nsc-lb-img") return;
      if (Number(m.zoom || 1) > 1.05) this.resetLightboxZoom();
      else { m.zoom = 2; this.updateLightboxTransform(); }
    }

    downloadLightboxImage() {
      const m = this.state.modal;
      if (!m || m.type !== "lightbox") return;
      const imgs = Array.isArray(m.images) && m.images.length ? m.images : [{ src: m.src }];
      const cur = imgs[Math.max(0, Math.min(imgs.length - 1, Number(m.index || 0)))];
      if (!cur || !cur.src) return;
      const a = document.createElement("a");
      a.href = cur.src;
      const name = (cur.src.split("/").pop() || "image.png").split("?")[0] || "image.png";
      a.download = name;
      a.target = "_blank";
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
    }

    async handleSetTradeStatus(status, btn) {
      const p = this.state.post;
      const tt = ns.tradeTools;
      if (!p || !tt || !status) return;
      if (!String(p.opMarkdown || "").trim()) {
        this.toast("未能读取原帖 Markdown 正文，为避免清空内容已取消修改，请刷新帖子或去原站改标题", "error");
        return;
      }
      const nextTitle = tt.applyTradeStatusTitle(p.title, status);
      if (btn) btn.disabled = true;
      try {
        await ns.api.editDiscussion({
          postId: p.id,
          title: nextTitle,
          content: p.opMarkdown || "",
          rank: Number(p.rank || 0)
        });
        this.toast(`已标记为【${status}】`, "success");
        await this.loadPost(p.id, this.state.postPage || 1, false);
        this.loadList(true);
      } catch (err) {
        if (btn) btn.disabled = false;
        this.toast(err.message || "更新状态失败", "error");
      }
    }

    openCalculatorModal(targetId = "", parentModal = null) {
      this.closePopover();
      const tt = ns.tradeTools;
      if (!tt) return;
      if (!parentModal && this.state.floatCalc && this.state.floatCalc.open && !targetId) {
        this.state.floatCalc.open = false;
        this.renderFloatCalc();
        this.renderDetail(true);
        return;
      }
      const p = this.state.rightMode === "post" ? this.state.post : null;
      const parsed = p ? tt.parseTradeParamsFromPost(p) : { amount: "", currency: "USD 美元", cycle: "月付", expiryDate: "", askingPrice: "", matchedCount: 0 };
      const prev = this.state.floatCalc;
      const defX = Math.max(12, (window.innerWidth || 1280) - 384);
      const defY = 62;
      this.state.floatCalc = {
        open: true,
        x: prev && Number.isFinite(prev.x) ? Math.min(Math.max(10, prev.x), Math.max(10, (window.innerWidth || 1280) - 374)) : defX,
        y: prev && Number.isFinite(prev.y) ? Math.min(Math.max(10, prev.y), Math.max(10, (window.innerHeight || 800) - 180)) : defY,
        targetId: targetId || "nsc-reply-input",
        calc: {
          amount: parsed.amount || "",
          currency: parsed.currency || "USD 美元",
          cycle: parsed.cycle || "月付",
          expiryDate: parsed.expiryDate || "",
          tradeDate: tt.todayISO(),
          askingPrice: parsed.askingPrice || "",
          fxAmount: parsed.amount || "100",
          fxFrom: parsed.currency || "USD 美元"
        },
        matchedCount: parsed.matchedCount || 0,
        sourcePostId: p ? Number(p.id) : 0,
        rates: prev && prev.rates ? prev.rates : null,
        rateStatus: prev && prev.rates ? "已缓存实时汇率" : "正在加载实时汇率..."
      };
      this.renderFloatCalc();
      if (!this.state.floatCalc.rates) {
        tt.fetchExchangeRates("CNY")
          .then((rates) => {
            if (this.state.floatCalc && this.state.floatCalc.open) {
              this.state.floatCalc.rates = rates;
              this.state.floatCalc.rateStatus = "实时汇率已就绪";
              this.updateFloatCalcResult();
            }
          })
          .catch(() => {
            if (this.state.floatCalc && this.state.floatCalc.open) {
              this.state.floatCalc.rateStatus = "汇率暂不可达（仅算原币种）";
              this.updateFloatCalcResult();
            }
          });
      }
    }

    renderFloatCalc() {
      const fc = this.state.floatCalc;
      const tt = ns.tradeTools;
      if (!this.calcHost) return;
      if (!fc || !fc.open || !tt) {
        this.calcHost.innerHTML = "";
        return;
      }
      const c = fc.calc;
      const hint = fc.matchedCount > 0 ? `<span class="nsc-float-calc-badge">已读 ${fc.matchedCount} 项</span>` : "";
      this.calcHost.innerHTML = `
        <div class="nsc-float-calc" style="left:${Math.round(fc.x)}px;top:${Math.round(fc.y)}px">
          <div class="nsc-float-calc-head" data-fc-drag="1">
            <div class="nsc-float-calc-title">
              <span>价值计算器</span>
              ${hint}
            </div>
            <div style="display:flex;align-items:center;gap:3px">
              ${this.state.rightMode === "post" && this.state.post ? `<button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px;font-size:11px" data-fc-action="reread" title="重新从当前帖读取参数">重读</button>` : ""}
              <button type="button" class="nsc-btn ghost icon-only" style="width:24px;height:24px" data-fc-action="close" title="关闭">${I.close(13)}</button>
            </div>
          </div>
          <div class="nsc-float-calc-body nsc-scroll">
            <div class="nsc-float-calc-grid">
              <div class="nsc-field"><label>续费金额</label><input id="nsc-fc-amount" type="number" step="0.01" class="nsc-input" value="${esc(c.amount)}" placeholder="如 49.9"></div>
              <div class="nsc-field"><label>币种（32 种）</label><select id="nsc-fc-currency" class="nsc-select">${Object.keys(tt.CALC_CURRENCIES).map((k) => `<option ${c.currency === k ? "selected" : ""}>${k}</option>`).join("")}</select></div>
              <div class="nsc-field"><label>续费周期</label><select id="nsc-fc-cycle" class="nsc-select">${tt.OPTIONS.renewalCycle.map((k) => `<option ${c.cycle === k ? "selected" : ""}>${k}</option>`).join("")}</select></div>
              <div class="nsc-field"><label>到期日期</label><input id="nsc-fc-expiryDate" type="date" class="nsc-input" value="${esc(c.expiryDate)}"></div>
              <div class="nsc-field"><label>交易日</label><input id="nsc-fc-tradeDate" type="date" class="nsc-input" value="${esc(c.tradeDate)}"></div>
              <div class="nsc-field"><label>帖内报价（¥）</label><input id="nsc-fc-askingPrice" type="number" step="0.01" class="nsc-input" value="${esc(c.askingPrice)}" placeholder="对比溢价"></div>
            </div>
            <div class="nsc-float-calc-res" id="nsc-fc-res"></div>
            <div style="border-top:1px solid var(--border);padding-top:7px">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px">
                <span style="font-size:11px;font-weight:600;color:var(--fg-secondary)">汇率换算</span>
                <span id="nsc-fc-rstatus" style="font-size:10px;color:var(--fg-muted)">${esc(fc.rateStatus || "")}</span>
              </div>
              <div class="nsc-float-calc-grid" style="margin-bottom:5px">
                <input id="nsc-fc-fxAmount" type="number" step="0.01" class="nsc-input" style="height:28px;font-size:12px" value="${esc(c.fxAmount)}" placeholder="换算金额">
                <select id="nsc-fc-fxFrom" class="nsc-select" style="height:28px;font-size:12px">${Object.keys(tt.CALC_CURRENCIES).map((k) => `<option ${c.fxFrom === k ? "selected" : ""}>${k}</option>`).join("")}</select>
              </div>
              <div class="nsc-float-calc-fx" id="nsc-fc-fx"></div>
            </div>
            <div class="nsc-float-calc-foot">
              <span style="font-size:10.5px;color:var(--fg-muted)">按住顶栏可拖动</span>
              <div style="display:flex;gap:5px">
                <button type="button" class="nsc-btn sm" data-fc-action="copy">复制</button>
                <button type="button" class="nsc-btn primary sm" data-fc-action="insert">插入正文</button>
              </div>
            </div>
          </div>
        </div>
      `;
      this.updateFloatCalcResult();
    }

    updateFloatCalcResult() {
      const fc = this.state.floatCalc;
      const tt = ns.tradeTools;
      if (!fc || !fc.open || !tt || !this.calcHost) return;
      const resBox = this.calcHost.querySelector("#nsc-fc-res");
      const fxBox = this.calcHost.querySelector("#nsc-fc-fx");
      const rsBox = this.calcHost.querySelector("#nsc-fc-rstatus");
      if (rsBox) rsBox.textContent = fc.rateStatus || "";
      const c = fc.calc;
      const res = tt.calcRemainingValue({ renewalAmount: c.amount, renewalCycle: c.cycle, expiryDate: c.expiryDate, tradeDate: c.tradeDate });
      const code = tt.currencyCode(c.currency);
      const cny = res && fc.rates ? tt.convertCurrency(res.value, code, "CNY", fc.rates) : null;
      const ask = Number(c.askingPrice || 0);
      let diffHtml = "";
      if (ask > 0 && res) {
        const baseCny = code === "CNY" ? res.value : cny;
        if (baseCny !== null) {
          const diff = ask - baseCny;
          const cls = diff > 0.5 ? "is-prem" : diff < -0.5 ? "is-disc" : "";
          const label = diff > 0.5 ? `溢价 ≈ +¥${tt.fmtMoney(diff)}` : diff < -0.5 ? `折价 ≈ -¥${tt.fmtMoney(Math.abs(diff))}` : "基本平价";
          diffHtml = `<div class="nsc-float-calc-diff ${cls}">报价 ¥${tt.fmtMoney(ask)} · ${label}</div>`;
        }
      }
      if (resBox) {
        resBox.innerHTML = res
          ? `<div class="nsc-float-calc-val">${code} ${tt.fmtMoney(res.value)}${cny !== null && code !== "CNY" ? ` ≈ ¥${tt.fmtMoney(cny)}` : ""}</div>
             <div class="nsc-float-calc-sub">剩 ${res.daysLeft} 天 · ${res.cyclesLeft.toFixed(2)} 个周期</div>${diffHtml}`
          : `<div class="nsc-float-calc-sub">填写续费金额和到期日期后自动计算</div>`;
      }
      if (fxBox) {
        const fxAmt = Number(c.fxAmount || 0);
        const targets = ["CNY 人民币", "USD 美元", "EUR 欧元", "HKD 港元", "JPY 日元", "GBP 英镑"];
        fxBox.innerHTML = targets
          .map((lbl) => {
            const tc = tt.currencyCode(lbl);
            const v = fc.rates ? tt.convertCurrency(fxAmt, c.fxFrom, tc, fc.rates) : null;
            return `<div class="nsc-calc-rate-card"><small>${tc}</small>${v !== null ? tt.fmtMoney(v) : "--"}</div>`;
          })
          .join("");
      }
    }

    handleFloatCalcInput(e) {
      const fc = this.state.floatCalc;
      if (!fc || !e.target) return;
      const map = {
        "nsc-fc-amount": "amount",
        "nsc-fc-currency": "currency",
        "nsc-fc-cycle": "cycle",
        "nsc-fc-expiryDate": "expiryDate",
        "nsc-fc-tradeDate": "tradeDate",
        "nsc-fc-askingPrice": "askingPrice",
        "nsc-fc-fxAmount": "fxAmount",
        "nsc-fc-fxFrom": "fxFrom"
      };
      const k = map[e.target.id];
      if (!k) return;
      fc.calc[k] = e.target.value;
      this.updateFloatCalcResult();
    }

    handleFloatCalcClick(e) {
      const btn = e.target.closest("[data-fc-action]");
      if (!btn) return;
      const act = btn.dataset.fcAction;
      const fc = this.state.floatCalc;
      const tt = ns.tradeTools;
      if (!fc || !tt) return;
      if (act === "close") {
        fc.open = false;
        this.renderFloatCalc();
        return;
      }
      if (act === "reread") {
        const p = this.state.rightMode === "post" ? this.state.post : null;
        if (!p) { this.toast("请先打开一个帖子", "info"); return; }
        const parsed = tt.parseTradeParamsFromPost(p);
        fc.calc = Object.assign({}, fc.calc, {
          amount: parsed.amount || "",
          currency: parsed.currency || fc.calc.currency,
          cycle: parsed.cycle || fc.calc.cycle,
          expiryDate: parsed.expiryDate || "",
          askingPrice: parsed.askingPrice || "",
          fxAmount: parsed.amount || fc.calc.fxAmount,
          fxFrom: parsed.currency || fc.calc.fxFrom
        });
        fc.matchedCount = parsed.matchedCount;
        fc.sourcePostId = Number(p.id);
        this.renderFloatCalc();
        this.toast(parsed.matchedCount > 0 ? `已从当前帖读取 ${parsed.matchedCount} 项参数` : "未识别到续费或到期参数，可手动输入", parsed.matchedCount > 0 ? "success" : "info");
        return;
      }
      const c = fc.calc;
      const res = tt.calcRemainingValue({ renewalAmount: c.amount, renewalCycle: c.cycle, expiryDate: c.expiryDate, tradeDate: c.tradeDate });
      const code = tt.currencyCode(c.currency);
      const cny = res && fc.rates ? tt.convertCurrency(res.value, code, "CNY", fc.rates) : null;
      const summary = res
        ? `剩余价值计算：${code} ${tt.fmtMoney(c.amount)}/${c.cycle}，到期 ${c.expiryDate}，剩 ${res.daysLeft} 天（${res.cyclesLeft.toFixed(2)} 周期），剩余价值约 ${code} ${tt.fmtMoney(res.value)}${cny !== null && code !== "CNY" ? `（≈ ¥${tt.fmtMoney(cny)}）` : ""}`
        : "";
      if (!summary) { this.toast("请先填写续费金额和到期日期", "error"); return; }
      if (act === "copy") {
        navigator.clipboard.writeText(summary).then(() => this.toast("已复制计算结果", "success")).catch(() => {});
        return;
      }
      if (act === "insert") {
        const target = fc.targetId || "nsc-reply-input";
        const ta = this.modalHost.querySelector(`#${target}`) || this.shadow.getElementById(target);
        if (ta) {
          this.insertAtTextarea(ta, summary);
          this.toast("已插入计算结果", "success");
        } else if (this.state.rightMode === "post") {
          this.state.composerExpanded = true;
          this.renderComposerState();
          const fresh = this.shadow.getElementById("nsc-reply-input");
          if (fresh) { this.insertAtTextarea(fresh, summary); this.toast("已插入回复框", "success"); }
        } else {
          navigator.clipboard.writeText(summary).then(() => this.toast("无活动输入框，已复制到剪贴板", "info")).catch(() => {});
        }
      }
    }

    handleFloatCalcDragStart(e) {
      const head = e.target.closest("[data-fc-drag]");
      if (!head || e.target.closest("button")) return;
      const win = this.calcHost.querySelector(".nsc-float-calc");
      const fc = this.state.floatCalc;
      if (!win || !fc) return;
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = fc.x;
      const origY = fc.y;
      const onMove = (mv) => {
        const maxX = Math.max(8, (window.innerWidth || 1280) - win.offsetWidth - 8);
        const maxY = Math.max(8, (window.innerHeight || 800) - 48);
        fc.x = Math.min(maxX, Math.max(8, origX + (mv.clientX - startX)));
        fc.y = Math.min(maxY, Math.max(8, origY + (mv.clientY - startY)));
        win.style.left = `${Math.round(fc.x)}px`;
        win.style.top = `${Math.round(fc.y)}px`;
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    }

    openLuckyTrackerModal(tab = "host") {
      this.closePopover();
      this.state.modal = { type: "lucky-tracker", tab };
      this.renderModal();
    }

    openLuckyAnnounceModal() {
      const p = this.state.post;
      const tt = ns.tradeTools;
      if (!p || !tt) return;
      const draw = tt.parseLuckyLinkFromText(p.opMarkdown || p.contentHTML || "");
      if (!draw) {
        this.toast("未在主楼中找到官方抽奖链接", "error");
        return;
      }
      this.state.modal = {
        type: "lucky-announce",
        post: p,
        draw,
        luckyUrl: tt.buildLuckyLink(draw, p.id),
        winnersText: ""
      };
      this.renderModal();
    }

    handleTradeModalAction(act, btn) {
      const tt = ns.tradeTools;
      if (!tt) return false;
      const m = this.state.modal;

      if (act === "open-modal-admin-call") {
        this.openPopover({
          type: "admin-call",
          targetId: btn.dataset.target || "nsc-new-content",
          anchorRect: btn.getBoundingClientRect()
        });
        return true;
      }

      if (act === "open-modal-calc") {
        this.syncModalDraftFields();
        this.openCalculatorModal(btn.dataset.target || "nsc-new-content", m);
        return true;
      }

      if (act === "open-sell-tpl") {
        this.syncModalDraftFields();
        const savedDraft = tt.readLS(tt.STORAGE_KEYS.sellDraft, null);
        const savedTG = tt.readLS(tt.STORAGE_KEYS.tgContact, "");
        let machines = (savedDraft && Array.isArray(savedDraft.machines) && savedDraft.machines.length)
          ? savedDraft.machines
          : [tt.emptyMachine()];
        let tgContact = (savedDraft && savedDraft.tgContact) || savedTG || "";
        let postRemarks = (savedDraft && savedDraft.postRemarks) || "";
        // Auto-restore from existing markdown when editing an existing sell post
        if (m && m.type === "edit") {
          const parsed = tt.parseSellMarkdownToForm(m.editContent !== undefined ? m.editContent : (m.post && m.post.opMarkdown) || "");
          if (parsed) {
            machines = parsed.machines;
            if (parsed.tgContact) tgContact = parsed.tgContact;
            if (parsed.postRemarks) postRemarks = parsed.postRemarks;
          }
        }
        this.state.modal = {
          type: "sell-tpl",
          targetId: btn.dataset.target || "nsc-new-content",
          parentModal: m,
          machines,
          activeIdx: 0,
          format: (savedDraft && savedDraft.format) || "text",
          tgContact,
          postRemarks,
          titleFields: (savedDraft && savedDraft.titleFields) || tt.DEFAULT_SELL_TITLE_FIELDS.slice(),
          cardTheme: "emerald",
          cardDataUrl: "",
          rates: null
        };
        this.renderModal();
        tt.fetchExchangeRates("CNY").then((r) => {
          if (this.state.modal && this.state.modal.type === "sell-tpl") {
            this.state.modal.rates = r;
            this.renderModal();
          }
        }).catch(() => {});
        return true;
      }

      if (act === "open-buy-tpl") {
        this.syncModalDraftFields();
        const savedTG = tt.readLS(tt.STORAGE_KEYS.tgContact, "");
        const savedBuy = tt.readLS(tt.STORAGE_KEYS.buyDraft, null);
        this.state.modal = {
          type: "buy-tpl",
          targetId: btn.dataset.target || "nsc-new-content",
          parentModal: m,
          form: Object.assign({
            vendor: "", model: "", cpu: "", memory: "", disk: "", bandwidth: "", traffic: "",
            renewalAmount: "", renewalCycle: "年付", currency: "USD 美元",
            priceMode: "remainingValue", priceValue: "",
            tags: [], remarks: "", tgContact: savedTG || "",
            titleFields: tt.DEFAULT_BUY_TITLE_FIELDS.slice()
          }, savedBuy || {})
        };
        this.renderModal();
        return true;
      }

      if (act === "open-lucky-config") {
        this.syncModalDraftFields();
        this.state.modal = {
          type: "lucky-config",
          targetId: btn.dataset.target || "nsc-new-content",
          parentModal: m,
          cfg: {
            heading: tt.LUCKY_DEFAULT_HEADING,
            timeInput: tt.luckyDefaultTimeInput(),
            count: 1,
            start: 1,
            dedupe: true,
            reply: "any",
            replyText: "",
            requireLike: false,
            fallback: true,
            position: "end",
            show: { participation: true, time: true, count: true }
          }
        };
        this.renderModal();
        return true;
      }

      if (act === "tpl-back") {
        if (m && m.parentModal) {
          this.state.modal = m.parentModal;
          this.renderModal();
        } else {
          this.state.modal = null;
          this.renderModal();
        }
        return true;
      }

      // Sell template actions
      if (m && m.type === "sell-tpl") {
        if (act === "sell-sync") { this.syncSellTplFromDOM(); return true; }
        if (act === "sell-tab") { this.syncSellTplFromDOM(); m.activeIdx = Number(btn.dataset.idx || 0); m.cardDataUrl = ""; this.renderModal(); return true; }
        if (act === "sell-add-machine") { this.syncSellTplFromDOM(); m.machines.push(tt.emptyMachine()); m.activeIdx = m.machines.length - 1; m.cardDataUrl = ""; this.renderModal(); return true; }
        if (act === "sell-del-machine") {
          this.syncSellTplFromDOM();
          if (m.machines.length > 1) { m.machines.splice(m.activeIdx, 1); m.activeIdx = Math.max(0, m.activeIdx - 1); m.cardDataUrl = ""; this.renderModal(); }
          return true;
        }
        if (act === "sell-format") { this.syncSellTplFromDOM(); m.format = btn.dataset.fmt || "text"; this.renderModal(); return true; }
        if (act === "sell-toggle-tag") {
          this.syncSellTplFromDOM();
          const tag = btn.dataset.tag || "";
          const cur = m.machines[m.activeIdx];
          if (cur && tag) {
            cur.transferTags = Array.isArray(cur.transferTags) ? cur.transferTags.slice() : [];
            const idx = cur.transferTags.indexOf(tag);
            if (idx >= 0) cur.transferTags.splice(idx, 1);
            else {
              const grp = tt.SELL_TAG_GROUPS[tag];
              if (grp) cur.transferTags = cur.transferTags.filter((t) => tt.SELL_TAG_GROUPS[t] !== grp);
              cur.transferTags.push(tag);
            }
          }
          this.renderModal();
          return true;
        }
        if (act === "sell-gen-card") {
          this.syncSellTplFromDOM();
          const cur = m.machines[m.activeIdx];
          const calc = tt.calcRemainingValue(cur);
          if (!calc) { this.toast("请先填写续费金额、周期和到期日期", "error"); return true; }
          const cny = m.rates ? tt.convertCurrency(calc.value, tt.currencyCode(cur.currency), "CNY", m.rates) : null;
          tt.renderValueCardDataURL(cur, calc, m.cardTheme || "emerald", cny)
            .then((url) => { m.cardDataUrl = url; this.renderModal(); this.toast("已生成剩余价值卡片", "success"); })
            .catch(() => this.toast("生成卡片失败", "error"));
          return true;
        }
        if (act === "sell-theme") { this.syncSellTplFromDOM(); m.cardTheme = btn.dataset.theme || "emerald"; this.renderModal(); return true; }
        if (act === "sell-download-card" && m.cardDataUrl) {
          const a = document.createElement("a");
          a.href = m.cardDataUrl;
          a.download = `vps-value-${Date.now()}.png`;
          a.click();
          return true;
        }
        if (act === "sell-apply") {
          this.syncSellTplFromDOM();
          if (m.tgContact) tt.writeLS(tt.STORAGE_KEYS.tgContact, m.tgContact);
          tt.writeLS(tt.STORAGE_KEYS.sellDraft, {
            machines: m.machines, format: m.format, tgContact: m.tgContact, postRemarks: m.postRemarks, titleFields: m.titleFields
          });
          const title = tt.buildSellTitle(m.machines, { titleFields: m.titleFields });
          const applyWithCard = (cardMarkdown) => {
            const md = tt.buildSellMarkdown(m.machines, { format: m.format, tgContact: m.tgContact, postRemarks: m.postRemarks, cardMarkdown }, m.rates);
            const parent = m.parentModal;
            if (parent && parent.type === "new") {
              parent.title = title;
              parent.content = md;
              parent.category = "trade";
              this.state.modal = parent;
              this.renderModal();
              this.toast("已填入出🐔模板", "success");
            } else if (parent && parent.type === "edit") {
              parent.editTitle = title;
              parent.editContent = md;
              this.state.modal = parent;
              this.renderModal();
              this.toast("已回填出🐔模板", "success");
            } else {
              this.state.modal = null;
              this.renderModal();
            }
          };
          if (m.cardDataUrl && btn.dataset.uploadCard === "1") {
            fetch(m.cardDataUrl).then((r) => r.blob()).then((b) => this.uploadImageFile(new File([b], "value-card.png", { type: "image/png" })))
              .then((imgMd) => applyWithCard(imgMd || ""))
              .catch(() => { this.toast("卡片上传失败，已先填入文字内容", "error"); applyWithCard(""); });
          } else {
            applyWithCard("");
          }
          return true;
        }
      }

      // Buy template actions
      if (m && m.type === "buy-tpl") {
        if (act === "buy-toggle-tag") {
          this.syncBuyTplFromDOM();
          const tag = btn.dataset.tag || "";
          const f = m.form;
          f.tags = Array.isArray(f.tags) ? f.tags.slice() : [];
          const idx = f.tags.indexOf(tag);
          if (idx >= 0) f.tags.splice(idx, 1);
          else {
            const grp = tt.BUY_TAG_GROUPS[tag];
            if (grp) f.tags = f.tags.filter((t) => tt.BUY_TAG_GROUPS[t] !== grp);
            f.tags.push(tag);
          }
          this.renderModal();
          return true;
        }
        if (act === "buy-toggle-tfield") {
          this.syncBuyTplFromDOM();
          const key = btn.dataset.field || "";
          const f = m.form;
          f.titleFields = Array.isArray(f.titleFields) ? f.titleFields.slice() : tt.DEFAULT_BUY_TITLE_FIELDS.slice();
          const idx = f.titleFields.indexOf(key);
          if (idx >= 0) f.titleFields.splice(idx, 1);
          else f.titleFields.push(key);
          this.renderModal();
          return true;
        }
        if (act === "buy-apply") {
          this.syncBuyTplFromDOM();
          if (m.form.tgContact) tt.writeLS(tt.STORAGE_KEYS.tgContact, m.form.tgContact);
          tt.writeLS(tt.STORAGE_KEYS.buyDraft, m.form);
          const title = tt.buildBuyTitle(m.form);
          const md = tt.buildBuyMarkdown(m.form);
          const parent = m.parentModal;
          if (parent && parent.type === "new") {
            parent.title = title; parent.content = md; parent.category = "trade";
            this.state.modal = parent; this.renderModal(); this.toast("已填入收🐔模板", "success");
          } else if (parent && parent.type === "edit") {
            parent.editTitle = title; parent.editContent = md;
            this.state.modal = parent; this.renderModal(); this.toast("已回填收🐔模板", "success");
          } else {
            this.state.modal = null; this.renderModal();
          }
          return true;
        }
      }

      // Calculator actions
      if (m && m.type === "calculator") {
        if (act === "calc-refresh") {
          this.syncCalcFromDOM();
          const res = tt.calcRemainingValue({
            renewalAmount: m.calc.amount, renewalCycle: m.calc.cycle, expiryDate: m.calc.expiryDate, tradeDate: m.calc.tradeDate
          });
          m.lastResult = res;
          this.renderModal();
          return true;
        }
        if (act === "calc-copy" || act === "calc-insert") {
          this.syncCalcFromDOM();
          const res = tt.calcRemainingValue({
            renewalAmount: m.calc.amount, renewalCycle: m.calc.cycle, expiryDate: m.calc.expiryDate, tradeDate: m.calc.tradeDate
          });
          const code = tt.currencyCode(m.calc.currency);
          const cny = res && m.rates ? tt.convertCurrency(res.value, code, "CNY", m.rates) : null;
          const summary = res
            ? `剩余价值计算：${code} ${tt.fmtMoney(m.calc.amount)}/${m.calc.cycle}，到期 ${m.calc.expiryDate}，剩 ${res.daysLeft} 天（${res.cyclesLeft.toFixed(2)} 周期），剩余价值约 ${code} ${tt.fmtMoney(res.value)}${cny !== null && code !== "CNY" ? `（≈ ¥${tt.fmtMoney(cny)}）` : ""}`
            : "";
          if (!summary) { this.toast("请先填写续费金额和到期日期", "error"); return true; }
          if (act === "calc-copy") {
            navigator.clipboard.writeText(summary).then(() => this.toast("已复制计算结果", "success")).catch(() => {});
          } else if (m.parentModal && (m.parentModal.type === "new" || m.parentModal.type === "edit")) {
            if (m.parentModal.type === "new") m.parentModal.content = `${m.parentModal.content || ""}\n\n${summary}`.trim();
            else m.parentModal.editContent = `${m.parentModal.editContent || ""}\n\n${summary}`.trim();
            this.state.modal = m.parentModal; this.renderModal(); this.toast("已插入计算结果", "success");
          } else {
            this.state.modal = null; this.renderModal();
            const ta = this.shadow.getElementById(m.targetId || "nsc-reply-input");
            if (ta) { this.state.composerExpanded = true; this.renderComposerState(); const fresh = this.shadow.getElementById("nsc-reply-input"); if (fresh) this.insertAtTextarea(fresh, summary); }
            else navigator.clipboard.writeText(summary).catch(() => {});
            this.toast("已插入计算结果", "success");
          }
          return true;
        }
      }

      // Lucky config actions
      if (m && m.type === "lucky-config") {
        if (act === "lucky-refresh") { this.syncLuckyFromDOM(); this.renderModal(); return true; }
        if (act === "lucky-apply") {
          this.syncLuckyFromDOM();
          const ts = tt.luckyTimestampFromInput(m.cfg.timeInput);
          if (!ts || ts <= Date.now()) {
            this.toast("请选择一个晚于当前时间的开奖时间", "error");
            return true;
          }
          const cfgNorm = Object.assign({}, m.cfg, { time: ts });
          const pid = m.parentModal && m.parentModal.type === "edit" && m.parentModal.post ? m.parentModal.post.id : tt.LUCKY_PLACEHOLDER;
          const block = tt.buildLuckyMarkdown(cfgNorm, pid);
          const parent = m.parentModal;
          if (parent && (parent.type === "new" || parent.type === "edit")) {
            const key = parent.type === "new" ? "content" : "editContent";
            const old = String(parent[key] || "").trim();
            parent[key] = cfgNorm.position === "start" ? `${block}\n\n${old}`.trim() : `${old}\n\n${block}`.trim();
            if (parent.type === "edit" && parent.post && parent.post.id) {
              tt.upsertLuckyRecord({ postId: parent.post.id, title: parent.editTitle || parent.post.title, role: "host", time: ts, count: cfgNorm.count, start: cfgNorm.start, dedupe: cfgNorm.dedupe });
            }
            this.state.modal = parent;
            this.renderModal();
            this.toast(pid === tt.LUCKY_PLACEHOLDER ? "已插入抽奖模板（发帖后自动补全链接）" : "已插入抽奖模板", "success");
          }
          return true;
        }
      }

      // Lucky tracker actions
      if (m && m.type === "lucky-tracker") {
        if (act === "lucky-tab") { m.tab = btn.dataset.tab || "host"; m.filter = "all"; m.editingNoteKey = ""; m.confirmDelKey = ""; this.renderModal(); return true; }
        if (act === "lucky-filter") { m.filter = btn.dataset.filter || "all"; m.editingNoteKey = ""; m.confirmDelKey = ""; this.renderModal(); return true; }
        if (act === "lucky-open-hub") { this.openDiscoverHub("lucky"); return true; }
        if (act === "lucky-set-result") {
          const pid = Number(btn.dataset.postId || 0);
          const role = btn.dataset.role === "host" ? "host" : "participant";
          const resVal = btn.dataset.result || "";
          if (pid) {
            if (role === "host") {
              tt.setLuckyResult(pid, role, { announced: resVal === "announced", viewed: true });
              this.toast(resVal === "announced" ? "已标记为已公布" : "已恢复为待公布", "success");
            } else {
              tt.setLuckyResult(pid, role, { result: resVal, viewed: true });
              this.toast(resVal === "won" ? "恭喜！已记录中奖 🎉" : resVal === "lost" ? "已标记未中奖，下次好运" : "已清除结果标记", "success");
            }
            this.renderModal();
            this.renderSidebar();
          }
          return true;
        }
        if (act === "lucky-edit-note") {
          const pid = Number(btn.dataset.postId || 0);
          const role = btn.dataset.role === "host" ? "host" : "participant";
          const key = `${pid}:${role}`;
          m.editingNoteKey = m.editingNoteKey === key ? "" : key;
          m.confirmDelKey = "";
          this.renderModal();
          setTimeout(() => {
            const inp = this.modalHost.querySelector("#nsc-lk-note-inp");
            if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
          }, 0);
          return true;
        }
        if (act === "lucky-save-note") {
          const pid = Number(btn.dataset.postId || 0);
          const role = btn.dataset.role === "host" ? "host" : "participant";
          const inp = this.modalHost.querySelector("#nsc-lk-note-inp");
          const val = inp ? String(inp.value || "").trim().slice(0, 60) : "";
          tt.setLuckyResult(pid, role, { note: val });
          m.editingNoteKey = "";
          this.toast(val ? "已保存备注" : "已清除备注", "success");
          this.renderModal();
          return true;
        }
        if (act === "lucky-cancel-note") {
          m.editingNoteKey = "";
          this.renderModal();
          return true;
        }
        if (act === "lucky-sync-post") {
          const pid = Number(btn.dataset.postId || 0);
          const role = btn.dataset.role === "host" ? "host" : "participant";
          if (pid) {
            btn.disabled = true;
            btn.textContent = "同步中…";
            ns.api.fetchPost(pid, 1, true).then((post) => {
              const draw = tt.parseLuckyLinkFromText(post.opMarkdown || post.contentHTML || "");
              const patch = { title: post.title || `抽奖帖 #${pid}` };
              if (draw) {
                Object.assign(patch, {
                  rawUrl: draw.rawUrl || "",
                  time: draw.time || 0,
                  count: draw.count || 1,
                  start: draw.start || 1,
                  dedupe: draw.dedupe !== false
                });
              }
              tt.upsertLuckyRecord(Object.assign({ postId: pid, role }, patch), { manual: true });
              this.toast(draw ? "已同步帖子标题与开奖信息" : "已更新标题（未在主楼检测到 /lucky 链接）", draw ? "success" : "info");
              if (this.state.modal && this.state.modal.type === "lucky-tracker") this.renderModal();
              this.renderSidebar();
            }).catch((err) => {
              this.toast(`同步失败：${(err && err.message) || err}`, "error");
              if (this.state.modal && this.state.modal.type === "lucky-tracker") this.renderModal();
            });
          }
          return true;
        }
        if (act === "lucky-clear-finished") {
          const role = m.tab === "host" ? "host" : "participant";
          const removed = tt.clearFinishedLucky(role);
          this.toast(removed > 0 ? `已清理 ${removed} 条已结束记录` : "当前没有可清理的已结束记录", "info");
          this.renderModal();
          this.renderSidebar();
          return true;
        }
        if (act === "lucky-import-current") {
          const p = this.state.rightMode === "post" ? this.state.post : null;
          const draw = p ? tt.parseLuckyLinkFromText(p.opMarkdown || p.contentHTML || "") : null;
          if (!p || !draw) { this.toast("当前帖未检测到 /lucky 开奖链接", "error"); return true; }
          const isAuthor = this.state.user.signedIn && ((this.state.user.uid > 0 && this.state.user.uid === p.authorUID) || (this.state.user.username && this.state.user.username === p.author));
          tt.upsertLuckyRecord({
            postId: p.id, title: p.title, role: isAuthor ? "host" : (m.tab || "participant"),
            rawUrl: draw.rawUrl || "",
            time: draw.time, count: draw.count, start: draw.start, dedupe: draw.dedupe
          }, { manual: true });
          this.toast("已导入当前抽奖帖", "success");
          this.renderModal();
          this.renderSidebar();
          return true;
        }
        if (act === "lucky-import-manual") {
          const inp = this.modalHost.querySelector("#nsc-lk-import-inp");
          const parsed = tt.parseLuckyImportInput((inp && inp.value) || "");
          if (!parsed || !parsed.postId) { this.toast("请粘贴有效的 /lucky?... 链接或帖子 ID", "error"); return true; }
          const role = m.tab === "host" ? "host" : "participant";
          tt.upsertLuckyRecord({
            postId: parsed.postId,
            title: `抽奖帖 #${parsed.postId}`,
            role,
            rawUrl: parsed.rawUrl || "",
            time: parsed.time,
            count: parsed.count,
            start: parsed.start,
            dedupe: parsed.dedupe
          }, { manual: true });
          this.toast(`已加入跟踪：#${parsed.postId}，正在同步标题与开奖时间…`, "success");
          this.renderModal();
          this.renderSidebar();
          // Hydrate real title & /lucky params asynchronously
          ns.api.fetchPost(parsed.postId, 1).then((post) => {
            if (!post) return;
            const draw = tt.parseLuckyLinkFromText(post.opMarkdown || post.contentHTML || "");
            const isAuthor = this.state.user.signedIn && ((this.state.user.uid > 0 && this.state.user.uid === post.authorUID) || (this.state.user.username && this.state.user.username === post.author));
            const nextRole = isAuthor ? "host" : role;
            if (nextRole !== role) tt.removeLuckyRecord(parsed.postId, role);
            tt.upsertLuckyRecord({
              postId: parsed.postId,
              title: post.title || `抽奖帖 #${parsed.postId}`,
              role: nextRole,
              rawUrl: (draw && draw.rawUrl) || parsed.rawUrl || "",
              time: (draw && draw.time) || parsed.time || 0,
              count: (draw && draw.count) || parsed.count || 1,
              start: (draw && draw.start) || parsed.start || 1,
              dedupe: draw ? draw.dedupe : parsed.dedupe
            }, { manual: true });
            if (this.state.modal && this.state.modal.type === "lucky-tracker") this.renderModal();
            this.renderSidebar();
          }).catch(() => {});
          return true;
        }
        if (act === "lucky-open-post") {
          const pid = Number(btn.dataset.postId || 0);
          if (pid) { tt.markLuckyViewed(pid); this.state.modal = null; this.renderModal(); this.renderSidebar(); this.openPost(pid, 1); }
          return true;
        }
        if (act === "lucky-del") {
          const pid = Number(btn.dataset.postId || 0);
          const role = btn.dataset.role === "host" ? "host" : "participant";
          const key = `${pid}:${role}`;
          const rec = tt.getLuckyRecords().find((r) => Number(r.postId) === pid && (r.role === "host" ? "host" : "participant") === role);
          const isDueUnannounced = rec && rec.role === "host" && rec.time > 0 && Date.now() >= rec.time && !rec.announced;
          if (isDueUnannounced && m.confirmDelKey !== key) {
            m.confirmDelKey = key;
            this.toast("再次点击「确认删除」将从列表移除（不删原帖）", "info");
            this.renderModal();
            clearTimeout(this._luckyDelTimer);
            this._luckyDelTimer = setTimeout(() => {
              if (this.state.modal && this.state.modal.type === "lucky-tracker" && this.state.modal.confirmDelKey === key) {
                this.state.modal.confirmDelKey = "";
                this.renderModal();
              }
            }, 4000);
            return true;
          }
          m.confirmDelKey = "";
          tt.removeLuckyRecord(pid, role);
          this.toast("已从抽奖跟踪列表移除（不再自动加回）", "info");
          this.renderModal();
          this.renderSidebar();
          return true;
        }
      }

      // Lucky announce action
      if (m && m.type === "lucky-announce") {
        if (act === "lucky-submit-announce") {
          const ta = this.modalHost.querySelector("#nsc-lucky-winners");
          const rawLines = ((ta && ta.value) || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
          if (!rawLines.length) { this.toast("请至少填写一位中奖者", "error"); return true; }
          const winners = rawLines.map((line) => {
            const fm = line.match(/#?(\d+)/);
            const nm = line.replace(/^@/, "").replace(/\s*#?\d+.*$/, "").trim();
            return { name: nm || line.replace(/^@/, ""), floor: fm ? Number(fm[1]) : 0 };
          });
          if (!String(m.post.opMarkdown || "").trim()) {
            this.toast("未能读取原帖 Markdown 正文，为避免清空内容已取消修改，请刷新帖子或去原站公布", "error");
            return true;
          }
          const ann = tt.buildLuckyAnnounce(m.post.title, m.post.opMarkdown, winners, m.post.id);
          btn.disabled = true;
          ns.api.editDiscussion({ postId: m.post.id, title: ann.title, content: ann.content, rank: Number(m.post.rank || 0) })
            .then(() => {
              tt.upsertLuckyRecord({ postId: m.post.id, role: "host", announced: true, viewed: true });
              this.toast("已公布中奖名单并更新标题【已开奖】", "success");
              this.state.modal = null;
              this.renderModal();
              this.renderSidebar();
              this.loadPost(m.post.id, 1, false);
            })
            .catch((err) => { btn.disabled = false; this.toast(err.message || "公布失败", "error"); });
          return true;
        }
      }

      return false;
    }

    syncSellTplFromDOM() {
      const m = this.state.modal;
      if (!m || m.type !== "sell-tpl") return;
      const cur = m.machines[m.activeIdx];
      if (!cur) return;
      const q = (id) => { const el = this.modalHost.querySelector(`#${id}`); return el ? el.value.trim() : undefined; };
      ["vendor", "model", "cpu", "memory", "disk", "bandwidth", "traffic", "remainingTraffic", "renewalCycle", "renewalAmount", "currency", "expiryDate", "tradeDate", "nqUrl", "tqUrl", "askingPrice", "askingPremium", "remarks"].forEach((k) => {
        const v = q(`nsc-st-${k}`);
        if (v !== undefined) cur[k] = v;
      });
      const tg = q("nsc-st-tgContact"); if (tg !== undefined) m.tgContact = tg;
      const pr = q("nsc-st-postRemarks"); if (pr !== undefined) m.postRemarks = pr;
    }

    syncBuyTplFromDOM() {
      const m = this.state.modal;
      if (!m || m.type !== "buy-tpl") return;
      const q = (id) => { const el = this.modalHost.querySelector(`#${id}`); return el ? el.value.trim() : undefined; };
      ["vendor", "model", "cpu", "memory", "disk", "bandwidth", "traffic", "renewalAmount", "renewalCycle", "currency", "priceMode", "priceValue", "remarks", "tgContact"].forEach((k) => {
        const v = q(`nsc-bt-${k}`);
        if (v !== undefined) m.form[k] = v;
      });
    }

    syncCalcFromDOM() {
      const m = this.state.modal;
      if (!m || m.type !== "calculator") return;
      const q = (id) => { const el = this.modalHost.querySelector(`#${id}`); return el ? el.value.trim() : undefined; };
      ["amount", "currency", "cycle", "expiryDate", "tradeDate", "fxAmount", "fxFrom"].forEach((k) => {
        const v = q(`nsc-calc-${k}`);
        if (v !== undefined) m.calc[k] = v;
      });
    }

    syncLuckyFromDOM() {
      const m = this.state.modal;
      if (!m || m.type !== "lucky-config") return;
      const q = (id) => this.modalHost.querySelector(`#${id}`);
      const c = m.cfg;
      if (q("nsc-lk-heading")) c.heading = q("nsc-lk-heading").value;
      if (q("nsc-lk-time")) c.timeInput = q("nsc-lk-time").value;
      if (q("nsc-lk-count")) c.count = Math.max(1, Number(q("nsc-lk-count").value) || 1);
      if (q("nsc-lk-start")) c.start = Math.max(0, Number(q("nsc-lk-start").value) || 0);
      if (q("nsc-lk-dedupe")) c.dedupe = q("nsc-lk-dedupe").checked;
      if (q("nsc-lk-reply")) c.reply = q("nsc-lk-reply").value;
      if (q("nsc-lk-replyText")) c.replyText = q("nsc-lk-replyText").value.trim();
      if (q("nsc-lk-like")) c.requireLike = q("nsc-lk-like").checked;
      if (q("nsc-lk-fallback")) c.fallback = q("nsc-lk-fallback").checked;
      if (q("nsc-lk-position")) c.position = q("nsc-lk-position").value;
      c.show = c.show || {};
      if (q("nsc-lk-sp")) c.show.participation = q("nsc-lk-sp").checked;
      if (q("nsc-lk-st")) c.show.time = q("nsc-lk-st").checked;
      if (q("nsc-lk-sc")) c.show.count = q("nsc-lk-sc").checked;
    }

    renderTradeToolModal(m) {
      const tt = ns.tradeTools;
      if (!tt) return false;
      const dl = (id, arr) => `<datalist id="${id}">${arr.map((v) => `<option value="${esc(v)}">`).join("")}</datalist>`;

      if (m.type === "sell-tpl") {
        const cur = m.machines[m.activeIdx] || tt.emptyMachine();
        const calc = tt.calcRemainingValue(cur);
        const code = tt.currencyCode(cur.currency);
        const cnyVal = calc && m.rates ? tt.convertCurrency(calc.value, code, "CNY", m.rates) : null;
        const tabs = m.machines.map((mc, i) => `<button type="button" class="nsc-tpl-tab ${i === m.activeIdx ? "active" : ""}" data-modal-action="sell-tab" data-idx="${i}">#${i + 1} ${esc(mc.model || mc.vendor || "未命名")}</button>`).join("");
        const tagChips = tt.SELL_PRESET_TAGS.map((tg) => `<button type="button" class="nsc-tag-chip ${(cur.transferTags || []).includes(tg) ? "active" : ""}" data-modal-action="sell-toggle-tag" data-tag="${esc(tg)}">${esc(tg)}</button>`).join("");
        const themeBtns = Object.entries(tt.VALUE_CARD_THEMES).map(([k, v]) => `<button type="button" class="nsc-tag-chip ${(m.cardTheme || "emerald") === k ? "active" : ""}" data-modal-action="sell-theme" data-theme="${k}">${v.label}</button>`).join("");
        const previewTitle = tt.buildSellTitle(m.machines, { titleFields: m.titleFields });
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal wide" style="max-width:780px">
              <div class="nsc-modal-head">
                <span>出🐔模板（参考 NodeSeek Issue Templates）</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="tpl-back">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body nsc-scroll" style="max-height:72vh">
                <div class="nsc-tpl-tabs">
                  ${tabs}
                  <button type="button" class="nsc-btn sm" data-modal-action="sell-add-machine">+ 添加机器</button>
                  ${m.machines.length > 1 ? `<button type="button" class="nsc-btn ghost sm" data-modal-action="sell-del-machine">删除当前</button>` : ""}
                  <div style="margin-left:auto;display:flex;gap:4px">
                    <button type="button" class="nsc-btn sm ${m.format === "text" ? "active" : ""}" data-modal-action="sell-format" data-fmt="text">文本</button>
                    <button type="button" class="nsc-btn sm ${m.format === "table" ? "active" : ""}" data-modal-action="sell-format" data-fmt="table">表格</button>
                  </div>
                </div>
                ${dl("dl-vendors", tt.OPTIONS.vendors)}${dl("dl-cpu", tt.OPTIONS.cpu)}${dl("dl-mem", tt.OPTIONS.memory)}${dl("dl-disk", tt.OPTIONS.disk)}${dl("dl-bw", tt.OPTIONS.bandwidth)}${dl("dl-tr", tt.OPTIONS.traffic)}
                <div class="nsc-tpl-grid">
                  <div class="nsc-field"><label>厂商</label><input id="nsc-st-vendor" list="dl-vendors" class="nsc-input" value="${esc(cur.vendor)}" placeholder="DMIT / 搬瓦工..."></div>
                  <div class="nsc-field"><label>型号</label><input id="nsc-st-model" class="nsc-input" value="${esc(cur.model)}" placeholder="如 LAX.Pro"></div>
                  <div class="nsc-field"><label>CPU</label><input id="nsc-st-cpu" list="dl-cpu" class="nsc-input" value="${esc(cur.cpu)}" placeholder="1C"></div>
                  <div class="nsc-field"><label>内存</label><input id="nsc-st-memory" list="dl-mem" class="nsc-input" value="${esc(cur.memory)}" placeholder="1G"></div>
                  <div class="nsc-field"><label>硬盘</label><input id="nsc-st-disk" list="dl-disk" class="nsc-input" value="${esc(cur.disk)}" placeholder="20G"></div>
                  <div class="nsc-field"><label>带宽</label><input id="nsc-st-bandwidth" list="dl-bw" class="nsc-input" value="${esc(cur.bandwidth)}" placeholder="1G"></div>
                  <div class="nsc-field"><label>总流量</label><input id="nsc-st-traffic" list="dl-tr" class="nsc-input" value="${esc(cur.traffic)}" placeholder="1T"></div>
                  <div class="nsc-field"><label>剩余流量（可选）</label><input id="nsc-st-remainingTraffic" class="nsc-input" value="${esc(cur.remainingTraffic)}" placeholder="800G"></div>
                </div>
                <div class="nsc-tpl-grid">
                  <div class="nsc-field"><label>续费周期</label><select id="nsc-st-renewalCycle" class="nsc-select">${tt.OPTIONS.renewalCycle.map((c) => `<option ${cur.renewalCycle === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>续费金额</label><input id="nsc-st-renewalAmount" type="number" step="0.01" class="nsc-input" value="${esc(cur.renewalAmount)}" placeholder="0.00"></div>
                  <div class="nsc-field"><label>币种</label><select id="nsc-st-currency" class="nsc-select">${Object.keys(tt.SELL_CURRENCIES).map((c) => `<option ${cur.currency === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>到期日期</label><input id="nsc-st-expiryDate" type="date" class="nsc-input" value="${esc(cur.expiryDate)}"></div>
                  <div class="nsc-field"><label>交易日</label><input id="nsc-st-tradeDate" type="date" class="nsc-input" value="${esc(cur.tradeDate || tt.todayISO())}"></div>
                  <div class="nsc-field"><label>预出总价（¥）</label><input id="nsc-st-askingPrice" type="number" step="0.01" class="nsc-input" value="${esc(cur.askingPrice)}" placeholder="一口价"></div>
                  <div class="nsc-field"><label>或溢价（¥）</label><input id="nsc-st-askingPremium" type="number" step="0.01" class="nsc-input" value="${esc(cur.askingPremium)}" placeholder="溢价"></div>
                  <div class="nsc-field"><label>TG 联系（自动记忆）</label><input id="nsc-st-tgContact" class="nsc-input" value="${esc(m.tgContact)}" placeholder="@username"></div>
                </div>
                <div class="nsc-rv-banner">
                  <div>
                    <div style="font-size:11px;color:var(--fg-muted)">剩余价值预览（点击「生成卡片」可刷新计算）</div>
                    <div class="nsc-rv-val">${calc ? `${code} ${tt.fmtMoney(calc.value)}${cnyVal !== null && code !== "CNY" ? ` ≈ ¥${tt.fmtMoney(cnyVal)}` : ""}` : "填写续费与到期日自动计算"}</div>
                    ${calc ? `<div style="font-size:11px;color:var(--fg-muted)">剩 ${calc.daysLeft} 天 / ${calc.cyclesLeft.toFixed(2)} 周期</div>` : ""}
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    ${themeBtns}
                    <button type="button" class="nsc-btn sm" data-modal-action="sell-gen-card">生成价值卡片</button>
                    ${m.cardDataUrl ? `<button type="button" class="nsc-btn sm" data-modal-action="sell-download-card">下载 PNG</button>` : ""}
                  </div>
                </div>
                ${m.cardDataUrl ? `<img class="nsc-card-preview-img" src="${m.cardDataUrl}" alt="剩余价值卡片预览">` : ""}
                <div class="nsc-tpl-grid cols-2">
                  <div class="nsc-field"><label>NQ 地址（可选）</label><input id="nsc-st-nqUrl" type="url" class="nsc-input" value="${esc(cur.nqUrl)}" placeholder="https://..."></div>
                  <div class="nsc-field"><label>TQ 地址（可选）</label><input id="nsc-st-tqUrl" type="url" class="nsc-input" value="${esc(cur.tqUrl)}" placeholder="https://..."></div>
                </div>
                <div class="nsc-field"><label>交易标签</label><div class="nsc-tag-chips">${tagChips}</div></div>
                <div class="nsc-tpl-grid cols-2" style="margin-top:8px">
                  <div class="nsc-field"><label>单机备注</label><input id="nsc-st-remarks" class="nsc-input" value="${esc(cur.remarks)}" placeholder="如：IP 纯净"></div>
                  <div class="nsc-field"><label>整贴备注</label><input id="nsc-st-postRemarks" class="nsc-input" value="${esc(m.postRemarks)}" placeholder="适用于整帖说明"></div>
                </div>
                <div class="nsc-field-hint">标题预览：${esc(previewTitle)}</div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="tpl-back">返回编辑</button>
                ${m.cardDataUrl ? `<button type="button" class="nsc-btn" data-modal-action="sell-apply" data-upload-card="1">上传卡片并填入</button>` : ""}
                <button type="button" class="nsc-btn primary" data-modal-action="sell-apply">填入编辑器</button>
              </div>
            </div>
          </div>`;
        return true;
      }

      if (m.type === "buy-tpl") {
        const f = m.form;
        const tagChips = tt.BUY_PRESET_TAGS.map((tg) => `<button type="button" class="nsc-tag-chip ${(f.tags || []).includes(tg) ? "active" : ""}" data-modal-action="buy-toggle-tag" data-tag="${esc(tg)}">${esc(tg)}</button>`).join("");
        const tfieldChips = tt.BUY_TITLE_FIELD_OPTIONS.map(([k, lbl]) => `<button type="button" class="nsc-title-field-chip ${(f.titleFields || []).includes(k) ? "active" : ""}" data-modal-action="buy-toggle-tfield" data-field="${k}">${lbl}</button>`).join("");
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal wide" style="max-width:680px">
              <div class="nsc-modal-head">
                <span>收🐔模板</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="tpl-back">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body nsc-scroll" style="max-height:72vh">
                <div class="nsc-tpl-grid">
                  <div class="nsc-field"><label>厂商</label><input id="nsc-bt-vendor" class="nsc-input" value="${esc(f.vendor)}" placeholder="搬瓦工 / DMIT..."></div>
                  <div class="nsc-field"><label>型号</label><input id="nsc-bt-model" class="nsc-input" value="${esc(f.model)}" placeholder="如 Megabox"></div>
                  <div class="nsc-field"><label>CPU</label><input id="nsc-bt-cpu" class="nsc-input" value="${esc(f.cpu)}" placeholder="1C"></div>
                  <div class="nsc-field"><label>内存</label><input id="nsc-bt-memory" class="nsc-input" value="${esc(f.memory)}" placeholder="1G"></div>
                  <div class="nsc-field"><label>硬盘</label><input id="nsc-bt-disk" class="nsc-input" value="${esc(f.disk)}" placeholder="20G"></div>
                  <div class="nsc-field"><label>带宽</label><input id="nsc-bt-bandwidth" class="nsc-input" value="${esc(f.bandwidth)}" placeholder="1G"></div>
                  <div class="nsc-field"><label>流量</label><input id="nsc-bt-traffic" class="nsc-input" value="${esc(f.traffic)}" placeholder="1T"></div>
                  <div class="nsc-field"><label>TG 联系</label><input id="nsc-bt-tgContact" class="nsc-input" value="${esc(f.tgContact)}" placeholder="@username"></div>
                </div>
                <div class="nsc-tpl-grid">
                  <div class="nsc-field"><label>参考续费</label><input id="nsc-bt-renewalAmount" type="number" step="0.01" class="nsc-input" value="${esc(f.renewalAmount)}" placeholder="可选"></div>
                  <div class="nsc-field"><label>周期</label><select id="nsc-bt-renewalCycle" class="nsc-select">${tt.OPTIONS.renewalCycle.map((c) => `<option ${f.renewalCycle === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>币种</label><select id="nsc-bt-currency" class="nsc-select">${Object.keys(tt.SELL_CURRENCIES).map((c) => `<option ${f.currency === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>收购方式</label><select id="nsc-bt-priceMode" class="nsc-select">${tt.BUY_PRICE_MODES.map(([v, l]) => `<option value="${v}" ${f.priceMode === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
                </div>
                <div class="nsc-tpl-grid cols-2">
                  <div class="nsc-field"><label>金额 / 折数（按方式选填）</label><input id="nsc-bt-priceValue" type="number" step="0.1" class="nsc-input" value="${esc(f.priceValue)}" placeholder="如 8.5 折或 50 元"></div>
                  <div class="nsc-field"><label>备注</label><input id="nsc-bt-remarks" class="nsc-input" value="${esc(f.remarks)}" placeholder="其他说明"></div>
                </div>
                <div class="nsc-field"><label>交易要求</label><div class="nsc-tag-chips">${tagChips}</div></div>
                <div class="nsc-field" style="margin-top:8px"><label>标题包含字段</label><div class="nsc-title-field-chips">${tfieldChips}</div></div>
                <div class="nsc-field-hint">标题预览：${esc(tt.buildBuyTitle(f))}</div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="tpl-back">返回编辑</button>
                <button type="button" class="nsc-btn primary" data-modal-action="buy-apply">填入编辑器</button>
              </div>
            </div>
          </div>`;
        return true;
      }

      if (m.type === "calculator") {
        const c = m.calc;
        const res = tt.calcRemainingValue({ renewalAmount: c.amount, renewalCycle: c.cycle, expiryDate: c.expiryDate, tradeDate: c.tradeDate });
        const code = tt.currencyCode(c.currency);
        const cny = res && m.rates ? tt.convertCurrency(res.value, code, "CNY", m.rates) : null;
        const fxAmt = Number(c.fxAmount || 0);
        const fxTargets = ["CNY 人民币", "USD 美元", "EUR 欧元", "HKD 港元", "JPY 日元", "GBP 英镑", "SGD 新加坡元", "TWD 新台币", "CAD 加拿大元", "AUD 澳元", "KRW 韩元", "MYR 马来西亚林吉特"];
        const fxCards = fxTargets.map((lbl) => {
          const tc = tt.currencyCode(lbl);
          const v = m.rates ? tt.convertCurrency(fxAmt, c.fxFrom, tc, m.rates) : null;
          return `<div class="nsc-calc-rate-card"><small>${esc(lbl)}</small>${v !== null ? tt.fmtMoney(v) : "--"}</div>`;
        }).join("");
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal wide" style="max-width:640px">
              <div class="nsc-modal-head">
                <span>剩余价值 & 32 币种实时汇率计算器</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="tpl-back">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body nsc-scroll" style="max-height:74vh">
                <div class="nsc-tpl-grid">
                  <div class="nsc-field"><label>续费金额</label><input id="nsc-calc-amount" type="number" step="0.01" class="nsc-input" value="${esc(c.amount)}"></div>
                  <div class="nsc-field"><label>币种（32 种）</label><select id="nsc-calc-currency" class="nsc-select">${Object.keys(tt.CALC_CURRENCIES).map((k) => `<option ${c.currency === k ? "selected" : ""}>${k}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>续费周期</label><select id="nsc-calc-cycle" class="nsc-select">${tt.OPTIONS.renewalCycle.map((k) => `<option ${c.cycle === k ? "selected" : ""}>${k}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>到期日期</label><input id="nsc-calc-expiryDate" type="date" class="nsc-input" value="${esc(c.expiryDate)}"></div>
                  <div class="nsc-field"><label>交易日期</label><input id="nsc-calc-tradeDate" type="date" class="nsc-input" value="${esc(c.tradeDate)}"></div>
                  <div class="nsc-field" style="display:flex;align-items:flex-end"><button type="button" class="nsc-btn primary" style="width:100%" data-modal-action="calc-refresh">立即计算</button></div>
                </div>
                <div class="nsc-rv-banner">
                  <div>
                    <div class="nsc-rv-val">${res ? `${code} ${tt.fmtMoney(res.value)}${cny !== null && code !== "CNY" ? ` ≈ ¥${tt.fmtMoney(cny)}` : ""}` : "请输入到期日期后点击计算"}</div>
                    <div style="font-size:11px;color:var(--fg-muted)">${res ? `剩余 ${res.daysLeft} 天 · ${res.cyclesLeft.toFixed(2)} 个周期` : esc(m.rateStatus || "")}</div>
                  </div>
                  <div style="display:flex;gap:6px">
                    <button type="button" class="nsc-btn sm" data-modal-action="calc-copy">复制结果</button>
                    <button type="button" class="nsc-btn primary sm" data-modal-action="calc-insert">插入正文</button>
                  </div>
                </div>
                <div style="border-top:1px solid var(--border);padding-top:10px;margin-top:6px">
                  <div style="font-size:12px;font-weight:600;margin-bottom:6px">快捷汇率换算（${esc(m.rateStatus || "")}）</div>
                  <div class="nsc-tpl-grid cols-2">
                    <input id="nsc-calc-fxAmount" type="number" step="0.01" class="nsc-input" value="${esc(c.fxAmount)}" placeholder="输入金额">
                    <select id="nsc-calc-fxFrom" class="nsc-select">${Object.keys(tt.CALC_CURRENCIES).map((k) => `<option ${c.fxFrom === k ? "selected" : ""}>${k}</option>`).join("")}</select>
                  </div>
                  <div class="nsc-calc-rate-grid">${fxCards}</div>
                </div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="tpl-back">关闭</button>
              </div>
            </div>
          </div>`;
        return true;
      }

      if (m.type === "lucky-config") {
        const c = m.cfg;
        const ts = tt.luckyTimestampFromInput(c.timeInput);
        const remainMs = ts - Date.now();
        const remainText = remainMs > 0 ? `约 ${Math.floor(remainMs / 3600000)} 小时 ${Math.floor((remainMs % 3600000) / 60000)} 分后开奖` : "请选择未来时间";
        const preview = tt.buildLuckyMarkdown(Object.assign({}, c, { time: ts || Date.now() + 86400000 }), tt.LUCKY_PLACEHOLDER);
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal wide" style="max-width:600px">
              <div class="nsc-modal-head">
                <span>🎁 抽奖配置（官方开奖程序）</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="tpl-back">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body nsc-scroll" style="max-height:74vh">
                <div class="nsc-tpl-grid cols-2">
                  <div class="nsc-field"><label>区块标题（留空不写）</label><input id="nsc-lk-heading" class="nsc-input" value="${esc(c.heading)}"></div>
                  <div class="nsc-field"><label>开奖时间（${remainText}）</label><input id="nsc-lk-time" type="datetime-local" class="nsc-input" value="${esc(c.timeInput)}"></div>
                  <div class="nsc-field"><label>中奖人数</label><input id="nsc-lk-count" type="number" min="1" class="nsc-input" value="${esc(c.count)}"></div>
                  <div class="nsc-field"><label>起始楼层</label><input id="nsc-lk-start" type="number" min="0" class="nsc-input" value="${esc(c.start)}"></div>
                  <div class="nsc-field"><label>参与回复规则</label><select id="nsc-lk-reply" class="nsc-select">${tt.LUCKY_REPLY_OPTIONS.map(([v, l]) => `<option value="${v}" ${c.reply === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
                  <div class="nsc-field"><label>关键词 / 固定文案</label><input id="nsc-lk-replyText" class="nsc-input" value="${esc(c.replyText)}" placeholder="包含/固定回复时填写"></div>
                  <div class="nsc-field"><label>插入位置</label><select id="nsc-lk-position" class="nsc-select"><option value="end" ${c.position === "end" ? "selected" : ""}>正文末尾</option><option value="start" ${c.position === "start" ? "selected" : ""}>正文开头</option></select></div>
                  <div class="nsc-field" style="display:flex;align-items:flex-end"><button type="button" class="nsc-btn" style="width:100%" data-modal-action="lucky-refresh">刷新预览</button></div>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:14px;font-size:12px;margin:8px 0">
                  <label style="display:flex;align-items:center;gap:5px"><input id="nsc-lk-dedupe" type="checkbox" ${c.dedupe ? "checked" : ""}> 楼层去重</label>
                  <label style="display:flex;align-items:center;gap:5px"><input id="nsc-lk-like" type="checkbox" ${c.requireLike ? "checked" : ""}> 要求点赞</label>
                  <label style="display:flex;align-items:center;gap:5px"><input id="nsc-lk-fallback" type="checkbox" ${c.fallback ? "checked" : ""}> 不满足顺延</label>
                  <label style="display:flex;align-items:center;gap:5px"><input id="nsc-lk-sp" type="checkbox" ${c.show.participation ? "checked" : ""}> 展示参与方式</label>
                  <label style="display:flex;align-items:center;gap:5px"><input id="nsc-lk-st" type="checkbox" ${c.show.time ? "checked" : ""}> 展示时间</label>
                  <label style="display:flex;align-items:center;gap:5px"><input id="nsc-lk-sc" type="checkbox" ${c.show.count ? "checked" : ""}> 展示人数</label>
                </div>
                <div class="nsc-field"><label>将插入正文的 Markdown 预览（发布后自动替换 __POST_ID__）</label><pre class="nsc-textarea" style="min-height:110px;white-space:pre-wrap;font-size:12px">${esc(preview)}</pre></div>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="tpl-back">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="lucky-apply">插入抽奖模板</button>
              </div>
            </div>
          </div>`;
        return true;
      }

      if (m.type === "lucky-tracker") {
        const tab = m.tab || "host";
        const filter = m.filter || "all";
        const now = Date.now();
        const all = tt.getLuckyRecords();
        const stats = tt.getLuckyStats(all, now);
        const roleRows = all.filter((r) => (tab === "host" ? r.role === "host" : r.role !== "host"));
        const rows = roleRows.filter((r) => {
          if (filter === "all") return true;
          const due = r.time > 0 && now >= r.time;
          if (filter === "upcoming") return !due && !r.announced && !r.result;
          if (filter === "pending") return due && (r.role === "host" ? !r.announced : !r.result);
          if (filter === "won") return r.result === "won";
          if (filter === "lost") return r.result === "lost";
          if (filter === "announced") return Boolean(r.announced);
          return true;
        });
        const curPost = this.state.rightMode === "post" ? this.state.post : null;
        const curHasLucky = Boolean(curPost && tt.parseLuckyLinkFromText(curPost.opMarkdown || curPost.contentHTML || ""));
        const filterChips = tab === "host"
          ? [
              ["all", "全部"],
              ["upcoming", "未开奖"],
              ["pending", "待公布"],
              ["announced", "已公布"]
            ]
          : [
              ["all", "全部"],
              ["upcoming", "未开奖"],
              ["pending", "待查看"],
              ["won", "已中奖"],
              ["lost", "未中奖"]
            ];
        const listHTML = rows.length
          ? rows.map((r) => {
              const due = r.time > 0 && now >= r.time;
              let status = "未开奖";
              let cardCls = "";
              if (r.role === "host") {
                status = r.announced ? "已公布" : due ? "待公布" : "未开奖";
                if (due && !r.announced) cardCls = "is-due";
              } else {
                if (r.result === "won") { status = "🎉 已中奖"; cardCls = "is-won"; }
                else if (r.result === "lost") { status = "未中奖"; cardCls = "is-lost"; }
                else if (due) { status = "已开奖"; cardCls = "is-due"; }
              }
              const countdown = tt.formatLuckyCountdown(r.time, now);
              const roleNorm = r.role === "host" ? "host" : "participant";
              const rowKey = `${r.postId}:${roleNorm}`;
              const url = tt.buildLuckyLink(r, r.postId, false);
              const isEditingNote = m.editingNoteKey === rowKey;
              const isConfirmDel = m.confirmDelKey === rowKey;
              const needsSync = !r.time || /^抽奖帖 #\d+$/.test(String(r.title || ""));
              const resultBtns = roleNorm === "host"
                ? `<button type="button" class="nsc-btn ${r.announced ? "is-won" : "ghost"} sm" style="height:22px;padding:0 6px;font-size:11px" data-modal-action="lucky-set-result" data-post-id="${r.postId}" data-role="${roleNorm}" data-result="${r.announced ? "pending" : "announced"}">${r.announced ? "已公布" : "标已公布"}</button>`
                : `<button type="button" class="nsc-btn ${r.result === "won" ? "is-won" : "ghost"} sm" style="height:22px;padding:0 6px;font-size:11px" data-modal-action="lucky-set-result" data-post-id="${r.postId}" data-role="${roleNorm}" data-result="${r.result === "won" ? "" : "won"}">中奖</button>
                   <button type="button" class="nsc-btn ${r.result === "lost" ? "is-lost" : "ghost"} sm" style="height:22px;padding:0 6px;font-size:11px" data-modal-action="lucky-set-result" data-post-id="${r.postId}" data-role="${roleNorm}" data-result="${r.result === "lost" ? "" : "lost"}">未中</button>`;
              const noteEditorHTML = isEditingNote
                ? `<div class="nsc-lucky-note-edit">
                    <input id="nsc-lk-note-inp" class="nsc-input" maxlength="60" value="${esc(r.note || "")}" placeholder="填写奖品或备注（留空清除）">
                    <button type="button" class="nsc-btn primary sm" style="height:26px;padding:0 9px;font-size:11px" data-modal-action="lucky-save-note" data-post-id="${r.postId}" data-role="${roleNorm}">保存</button>
                    <button type="button" class="nsc-btn sm" style="height:26px;padding:0 8px;font-size:11px" data-modal-action="lucky-cancel-note">取消</button>
                  </div>`
                : "";
              const luckyLinkHTML = url
                ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="nsc-btn ghost sm" style="height:22px;padding:0 6px;font-size:11px" title="打开原站开奖结果页（已自动放行原站）">开奖页</a>`
                : `<button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px;font-size:11px" data-modal-action="lucky-sync-post" data-post-id="${r.postId}" data-role="${roleNorm}" title="从原帖重新解析开奖链接与时间">解析开奖</button>`;
              return `<div class="nsc-lucky-card ${cardCls}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                  <button type="button" class="nsc-list-author-btn" style="font-size:13px;font-weight:600;text-align:left;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" data-modal-action="lucky-open-post" data-post-id="${r.postId}">${esc(r.title || `抽奖帖 #${r.postId}`)}</button>
                  <span class="nsc-replied-pill" style="flex-shrink:0">${status}</span>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:11.5px;color:var(--fg-muted)">
                  <span>#${r.postId} · ${r.count} 名 · ${esc(countdown)}${r.note ? ` · <span class="nsc-lucky-note">${esc(r.note)}</span>` : ""}</span>
                  <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap">
                    ${resultBtns}
                    <button type="button" class="nsc-btn ${isEditingNote ? "active" : "ghost"} sm" style="height:22px;padding:0 6px;font-size:11px" data-modal-action="lucky-edit-note" data-post-id="${r.postId}" data-role="${roleNorm}" title="记录奖品或备注">备注</button>
                    ${needsSync && url ? `<button type="button" class="nsc-btn ghost sm" style="height:22px;padding:0 6px;font-size:11px" data-modal-action="lucky-sync-post" data-post-id="${r.postId}" data-role="${roleNorm}">同步</button>` : ""}
                    ${luckyLinkHTML}
                    <button type="button" class="nsc-btn ${isConfirmDel ? "danger is-confirm-del" : "ghost"} sm" style="height:22px;padding:0 6px;font-size:11px;color:${isConfirmDel ? "" : "var(--danger)"}" data-modal-action="lucky-del" data-post-id="${r.postId}" data-role="${roleNorm}" title="从跟踪列表删除（不会删除原帖）">${isConfirmDel ? "确认?" : "删除"}</button>
                  </div>
                </div>
                ${noteEditorHTML}
              </div>`;
            }).join("")
          : `<div class="nsc-empty" style="height:110px"><p style="margin:0;font-size:12.5px">${filter !== "all" ? "当前筛选下暂无记录" : tab === "host" ? "暂无我发起的抽奖记录" : "暂无参与的抽奖记录"}</p></div>`;
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal" style="max-width:600px">
              <div class="nsc-modal-head">
                <span>🎁 抽奖统计与跟踪</span>
                <div style="display:flex;align-items:center;gap:6px">
                  <button type="button" class="nsc-btn sm" data-modal-action="lucky-open-hub">最新抽奖速览</button>
                  <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
                </div>
              </div>
              <div class="nsc-center-tabs">
                <button type="button" class="nsc-center-tab ${tab === "host" ? "active" : ""}" data-modal-action="lucky-tab" data-tab="host">我发起的 (${stats.hostTotal})</button>
                <button type="button" class="nsc-center-tab ${tab === "participant" ? "active" : ""}" data-modal-action="lucky-tab" data-tab="participant">我参与的 (${stats.partTotal})</button>
              </div>
              <div class="nsc-modal-body nsc-scroll" style="max-height:66vh">
                <div class="nsc-lucky-stats">
                  <div class="nsc-lucky-stat"><div class="val">${stats.total}</div><div class="lbl">总记录</div></div>
                  <div class="nsc-lucky-stat"><div class="val">${stats.upcoming}</div><div class="lbl">未开奖</div></div>
                  <div class="nsc-lucky-stat"><div class="val ${stats.pendingAction > 0 ? "amber" : ""}">${stats.pendingAction}</div><div class="lbl">待处理</div></div>
                  <div class="nsc-lucky-stat"><div class="val ${stats.won > 0 ? "accent" : ""}">${stats.won}${stats.winRate !== null ? ` (${stats.winRate}%)` : ""}</div><div class="lbl">已中奖${stats.winRate !== null ? "·胜率" : ""}</div></div>
                </div>
                <div class="nsc-lucky-import-row">
                  <input id="nsc-lk-import-inp" class="nsc-input" placeholder="粘贴 /lucky?post=... 开奖链接或帖子 ID">
                  <button type="button" class="nsc-btn sm" data-modal-action="lucky-import-manual">添加跟踪</button>
                  ${curHasLucky ? `<button type="button" class="nsc-btn primary sm" data-modal-action="lucky-import-current">导入当前帖</button>` : ""}
                </div>
                <div class="nsc-lucky-filters">
                  ${filterChips.map(([k, lbl]) => `<button type="button" class="nsc-ff-chip ${filter === k ? "active" : ""}" data-modal-action="lucky-filter" data-filter="${k}">${lbl}</button>`).join("")}
                  ${roleRows.length ? `<button type="button" class="nsc-ff-chip" data-modal-action="lucky-clear-finished" style="margin-left:auto" title="清理已结束或已标记结果的记录，保留未开奖">清理已结束</button>` : ""}
                </div>
                ${listHTML}
                <div class="nsc-lucky-help" style="margin-top:10px;margin-bottom:0">
                  <strong>小贴士：</strong>发帖时用「🎁 抽奖」生成的帖子与回复过的 <code>/lucky?...</code> 抽奖帖会自动加入统计；开奖后可点「中奖 / 未中」记录结果以自动计算中奖率，也可以点「备注」记下奖品。
                </div>
              </div>
            </div>
          </div>`;
        return true;
      }

      if (m.type === "lucky-announce") {
        this.modalHost.innerHTML = `
          <div class="nsc-backdrop">
            <div class="nsc-modal" style="max-width:540px">
              <div class="nsc-modal-head">
                <span>🎁 公布中奖名单 · #${m.post.id}</span>
                <button type="button" class="nsc-btn ghost icon-only" data-modal-action="close">${I.close(15)}</button>
              </div>
              <div class="nsc-modal-body">
                <div class="nsc-field-hint" style="margin:0 0 8px">
                  请先打开 <a href="${esc(m.luckyUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);text-decoration:underline">NodeSeek 官方开奖页</a> 查看并核对中奖人，粘贴到下方（每行一位，如 <code>张三 #12</code> 或 <code>@张三</code>）。
                </div>
                <textarea id="nsc-lucky-winners" class="nsc-textarea" style="min-height:140px" placeholder="例如：\n张三 #12\n李四 #25"></textarea>
              </div>
              <div class="nsc-modal-foot">
                <button type="button" class="nsc-btn" data-modal-action="close">取消</button>
                <button type="button" class="nsc-btn primary" data-modal-action="lucky-submit-announce">改标题并追加名单</button>
              </div>
            </div>
          </div>`;
        return true;
      }

      return false;
    }
  }

  ns.CodexApp = CodexApp;
})();
