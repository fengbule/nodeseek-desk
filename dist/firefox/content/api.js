/* Same-origin NodeSeek API client + SSR HTML / RSS / temp-script parsers */
(() => {
  const ns = (globalThis.NSCodex = globalThis.NSCodex || {});

  const CSRF_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

  function generateCSRFToken(len = 16) {
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    let out = "";
    for (let i = 0; i < len; i++) {
      out += CSRF_CHARS[arr[i] % CSRF_CHARS.length];
    }
    return out;
  }

  function decodeBase64UTF8(b64) {
    try {
      const clean = String(b64 || "").trim();
      if (!clean) return null;
      const bin = atob(clean);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder("utf-8").decode(bytes);
    } catch (_) {
      return null;
    }
  }

  function parseTempScript(doc) {
    const el = doc.querySelector("script#temp-script");
    if (!el || !el.textContent) return null;
    const raw = decodeBase64UTF8(el.textContent);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function formatTimeCN(raw) {
    if (!raw) return "";
    let res = String(raw).trim();
    const lower = res.toLowerCase();
    if (lower.includes("just now")) return "刚刚";
    let prefix = "";
    if (lower.startsWith("edited")) {
      prefix = "编辑于 ";
      res = res.substring(6).trim();
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(res)) return prefix + res.slice(0, 16).replace("T", " ");
    const out = res
      .replace(/(\d+)\s*y(ears?)?/gi, "$1年")
      .replace(/(\d+)\s*mo(nths?)?/gi, "$1月")
      .replace(/(\d+)\s*d(ays?)?/gi, "$1天")
      .replace(/(\d+)\s*h(ours?)?/gi, "$1小时")
      .replace(/(\d+)\s*min(utes?)?/gi, "$1分钟")
      .replace(/(\d+)\s*m(?!o)/gi, "$1分钟")
      .replace(/(\d+)\s*s(econds?)?(?!\w)/gi, "$1秒")
      .replace(/ago/gi, "前")
      .replace(/\s+/g, "");
    return prefix + out;
  }
  ns.formatTimeCN = formatTimeCN;

  function extractUserFromDoc(doc) {
    const data = parseTempScript(doc);
    if (data && data.user) {
      const u = data.user;
      const uid = Number(u.member_id || u.uid || u.id || 0);
      const name = String(u.member_name || u.username || u.name || "").trim();
      const uv = u.unViewedCount || null;
      if (uid || name) {
        return {
          signedIn: true,
          uid,
          username: name || `UID ${uid}`,
          avatar: uid ? `${ns.BASE_URL}/avatar/${uid}.png` : "",
          rank: Number(u.rank || 0),
          coin: Number(u.coin || 0),
          unViewedCount: uv
        };
      }
    }
    // Fallback check from header DOM (strictly ignoring .nsk-new-member-board)
    const links = doc.querySelectorAll('.user-head a[href*="/space/"], #nsk-right-panel-container .user-card a[href*="/space/"], header a[href*="/space/"]');
    for (const spaceLink of links) {
      if (spaceLink.closest(".nsk-new-member-board")) continue;
      const m = (spaceLink.getAttribute("href") || "").match(/\/space\/(\d+)/);
      const uid = m ? Number(m[1]) : 0;
      const name = (spaceLink.textContent || "").trim();
      if (uid) {
        return {
          signedIn: true,
          uid,
          username: name || `UID ${uid}`,
          avatar: `${ns.BASE_URL}/avatar/${uid}.png`,
          rank: null,
          coin: 0
        };
      }
    }
    return { signedIn: false, uid: 0, username: "", avatar: "", rank: null, coin: 0 };
  }

  function resolveURL(raw) {
    const v = String(raw || "").trim();
    if (!v) return "";
    if (v.startsWith("http://") || v.startsWith("https://")) return v;
    if (v.startsWith("//")) return "https:" + v;
    if (v.startsWith("/")) return ns.BASE_URL + v;
    return `${ns.BASE_URL}/${v}`;
  }

  function extractInt(text) {
    const m = String(text || "").replace(/,/g, "").match(/\d+/);
    return m ? Number(m[0]) : 0;
  }

  function extractPostID(href) {
    const m = String(href || "").match(/\/post-(\d+)/);
    return m ? Number(m[1]) : 0;
  }

  function extractAuthor(container) {
    let uid = 0;
    let name = "";
    const selectors = [".info-author a", ".author-name", 'a[href*="/space/"]'];
    for (const sel of selectors) {
      const links = container.querySelectorAll(sel);
      for (const link of links) {
        const href = link.getAttribute("href") || "";
        const m = href.match(/\/space\/(\d+)/);
        if (m && !uid) uid = Number(m[1]);
        const t = (link.textContent || "").trim();
        if (t) {
          name = t;
          if (m) uid = Number(m[1]);
          break;
        }
      }
      if (name) break;
    }
    return { name: name || "坛友", uid };
  }

  function parseFeedDocument(doc, defaultCat = "all") {
    const items = [];
    const seen = new Set();
    doc.querySelectorAll("ul.post-list:not(.topic-carousel-panel) > li, .post-list-item").forEach((el) => {
      if (el.closest(".topic-carousel-panel")) return;
      const titleLink = el.querySelector('.post-title a, a[href*="/post-"]');
      if (!titleLink) return;
      const href = titleLink.getAttribute("href") || "";
      const id = extractPostID(href);
      if (!id || seen.has(id)) return;
      const title = (titleLink.textContent || "").trim();
      if (!title) return;
      seen.add(id);

      const author = extractAuthor(el);
      const avatarEl = el.querySelector("img.avatar-normal, .avatar img, img");
      const avatar = resolveURL((avatarEl && avatarEl.getAttribute("src")) || "");

      let cat = defaultCat;
      const catEl = el.querySelector('.post-category, a[href*="/categories/"]');
      if (catEl) {
        const catHref = catEl.getAttribute("href") || "";
        const cm = catHref.match(/\/categories\/([a-zA-Z0-9_-]+)/);
        if (cm) cat = ns.normalizeCategory(cm[1]);
        else if ((catEl.textContent || "").trim()) cat = ns.normalizeCategory(catEl.textContent);
      }

      const readMetric = (selectors, iconSel, titleSel) => {
        const direct = el.querySelector(selectors);
        if (direct) {
          const n = extractInt(direct.textContent);
          if (n > 0 || /^\s*0\s*$/.test(direct.textContent || "")) return n;
        }
        const useEl = el.querySelector(iconSel);
        if (useEl) {
          const wrap = useEl.closest(".info-item, span, a");
          if (wrap) return extractInt(wrap.textContent);
        }
        const tEl = el.querySelector(titleSel);
        if (tEl) return extractInt(tEl.textContent);
        return 0;
      };
      const viewsCount = readMetric(
        ".info-views-count, .info-views, .views-count, .post-views",
        'use[href="#preview-open"], use[href="#eyes"], use[href="#eye"], use[xlink\\:href="#preview-open"], use[xlink\\:href="#eyes"]',
        '[title*="浏览"], [title*="view" i]'
      );
      const repliesCount = readMetric(
        ".info-comments-count, .info-comments, .comments-count, .post-comments",
        'use[href="#comments"], use[href="#comment"], use[xlink\\:href="#comments"], use[xlink\\:href="#comment"]',
        '[title*="评论"], [title*="回复"], [title*="comment" i]'
      );
      const timeEl = el.querySelector("time");
      const timeRaw = timeEl
        ? (timeEl.textContent || timeEl.getAttribute("title") || timeEl.getAttribute("datetime") || "").trim()
        : "";
      const timeText = formatTimeCN(timeRaw);
      const timeTitle = timeEl
        ? (timeEl.getAttribute("title") || timeEl.getAttribute("datetime") || timeRaw).trim()
        : "";

      // Detect required reading level via #lock icon (from Nodeseek Pro)
      let reqRank = 0;
      const lockUse = el.querySelector('use[href="#lock"], use[xlink\\:href="#lock"]');
      if (lockUse) {
        const span = lockUse.closest("span");
        const m = span && (span.textContent || "").match(/\d+/);
        reqRank = m ? Number(m[0]) : 1;
      }

      const isPinned = Boolean(el.querySelector('.sticky, .pinned, [title*="置顶"]'));
      const isFeatured = Boolean(el.querySelector('.featured, .digest, [title*="加精"]'));

      items.push({
        id,
        title,
        category: cat,
        categoryName: ns.categoryName(cat),
        author: author.name,
        authorUID: author.uid,
        avatar,
        views: viewsCount,
        replies: repliesCount,
        timeText,
        timeTitle,
        reqRank,
        isPinned,
        isFeatured,
        url: resolveURL(href),
        source: "web"
      });
    });

    const hasMore = Boolean(doc.querySelector('.nsk-pager a.pager-next:not(.disabled), a.pager-next:not(.disabled), a[rel="next"]'));
    const user = extractUserFromDoc(doc);
    return { items, hasMore, user, source: "web" };
  }

  function findOPContainer(doc, page) {
    for (const sel of [".content-item.op", ".nsk-post > .content-item", ".post-main"]) {
      const el = doc.querySelector(sel);
      if (el && !el.closest(".comments, ul.comments")) return el;
    }
    if (page > 1) return null;
    const all = doc.querySelectorAll(".nsk-post-wrapper .content-item, .content-item");
    for (const el of all) {
      if (!el.closest(".comments, ul.comments") && !el.classList.contains("comment-item")) {
        return el;
      }
    }
    return null;
  }

  function parsePostDocument(doc, postID, page = 1) {
    const scriptData = parseTempScript(doc);
    const postData = (scriptData && scriptData.postData) || null;

    let title = "";
    const h1 = doc.querySelector("h1.post-title, .nsk-post h1, article h1");
    if (h1) title = (h1.textContent || "").trim();
    if (!title && postData && postData.title) title = String(postData.title).trim();
    if (!title) title = (doc.title || "").replace(/\s*-\s*NodeSeek\s*$/i, "").trim();

    let category = "all";
    const catEl = doc.querySelector('.post-category, a[href*="/categories/"]');
    if (catEl) {
      const cm = (catEl.getAttribute("href") || "").match(/\/categories\/([a-zA-Z0-9_-]+)/);
      if (cm) category = ns.normalizeCategory(cm[1]);
    }

    const opEl = findOPContainer(doc, page);
    let opAuthor = "";
    let opUID = 0;
    let opAvatar = "";
    let opTime = "";
    let contentHTML = "";
    if (opEl) {
      const a = extractAuthor(opEl);
      opAuthor = a.name;
      opUID = a.uid;
      const av = opEl.querySelector("img.avatar-normal, img");
      opAvatar = resolveURL((av && av.getAttribute("src")) || "");
      const tm = opEl.querySelector("time");
      opTime = tm ? (tm.getAttribute("title") || tm.textContent || "").trim() : "";
      const body = opEl.querySelector("article.post-content, .post-content");
      contentHTML = ns.sanitizeElementToHTML(body);
    }
    // Ensure OP author/uid stay populated on page 2+ (where opEl is absent)
    if (postData && postData.op) {
      if (!opUID) opUID = Number(postData.op.uid || postData.op.member_id || postData.op.id || 0);
      if (!opAuthor) opAuthor = String(postData.op.name || postData.op.member_name || postData.op.username || "").trim();
    }

    let opMarkdown = "";
    const commentIdByFloor = new Map();
    const commentMetaByFloor = new Map();
    let opCommentId = Number(
      (postData && (
        postData.opCommentId ||
        postData.comment_id ||
        postData.commentId ||
        (postData.op && (postData.op.comment_id || postData.op.commentId))
      )) || 0
    );
    let opVotes = { likes: 0, upvotes: 0, dislikes: 0 };

    if (postData && Array.isArray(postData.comments)) {
      for (const pc of postData.comments) {
        const cid = Number(pc.comment_id || pc.commentId || pc.id || 0);
        const rawFloor =
          pc.floorIndex !== undefined
            ? pc.floorIndex
            : pc.floor_id !== undefined
            ? pc.floor_id
            : pc.floor;
        const fidx = rawFloor !== undefined && rawFloor !== null && rawFloor !== "" ? Number(rawFloor) : NaN;
        const numVote = (...vals) => {
          for (const v of vals) {
            if (v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v))) return Math.max(0, Number(v));
          }
          return 0;
        };
        const votes = {
          likes: numVote(pc.like, pc.likes, pc.likeCount, pc.like_count, pc.nLike, pc.n_like, pc.chicken),
          upvotes: numVote(pc.upvote, pc.upvotes, pc.upvoteCount, pc.upvote_count, pc.nUpvote, pc.n_upvote),
          dislikes: numVote(pc.dislike, pc.dislikes, pc.dislikeCount, pc.dislike_count, pc.nDislike, pc.n_dislike, pc.downvote, pc.downvotes, pc.downvoteCount, pc.down_count, pc.nDownvote, pc.opp, pc.opposition)
        };
        if (fidx === 0) {
          if (cid > 0 && !opCommentId) opCommentId = cid;
          if (!opMarkdown && pc.markdown) opMarkdown = pc.markdown;
          opVotes = votes;
        } else if (!Number.isNaN(fidx) && fidx > 0) {
          if (cid > 0) commentIdByFloor.set(fidx, cid);
          commentMetaByFloor.set(fidx, votes);
        }
      }
      if (!opMarkdown && postData.comments[0] && postData.comments[0].markdown && !commentIdByFloor.has(0)) {
        const firstF = postData.comments[0].floorIndex;
        if (firstF === undefined || Number(firstF) === 0) opMarkdown = postData.comments[0].markdown;
      }
    }

    // Fallback: extract OP (#0) comment ID directly from DOM data attributes (never use floor DOM id)
    if (!opCommentId && opEl) {
      const attrId = Number(opEl.getAttribute("data-comment-id") || 0);
      const innerCidEl = opEl.querySelector("[data-comment-id]");
      const innerCid = innerCidEl ? Number(innerCidEl.getAttribute("data-comment-id") || 0) : 0;
      opCommentId = attrId || innerCid || 0;
    }
    if (!opCommentId && page === 1) {
      const domCidEl = doc.querySelector(".nsk-post .content-item[data-comment-id], .nsk-post [data-comment-id]");
      if (domCidEl && !domCidEl.closest(".comments, ul.comments")) {
        opCommentId = Number(domCidEl.getAttribute("data-comment-id") || 0);
      }
    }
    if (!opCommentId && postData && Array.isArray(postData.comments) && postData.comments.length > 0 && page === 1) {
      const c0 = postData.comments[0];
      const f0 = c0.floorIndex !== undefined ? Number(c0.floorIndex) : 0;
      if (f0 === 0) opCommentId = Number(c0.comment_id || c0.commentId || c0.id || 0);
    }

    const comments = [];
    const seed = (page - 1) * 10;
    const commentEls = doc.querySelectorAll(".comments .content-item, ul.comments > li, .comment-item");
    commentEls.forEach((el, idx) => {
      const body = el.querySelector("article.post-content, .post-content, .comment-content");
      const html = ns.sanitizeElementToHTML(body);
      if (!html) return;
      const a = extractAuthor(el);
      const av = el.querySelector("img.avatar-normal, img");
      const avatar = resolveURL((av && av.getAttribute("src")) || "");
      const tm = el.querySelector("time");
      const createdAt = tm ? (tm.getAttribute("title") || tm.textContent || "").trim() : "";
      const timeShort = tm ? formatTimeCN(tm.textContent || createdAt) : "";

      let floor = seed + idx + 1;
      const flEl = el.querySelector(".floor-link, .floor");
      if (flEl) {
        const fm = (flEl.textContent || "").match(/(\d+)/);
        if (fm) floor = Number(fm[1]) || floor;
      }

      const commentId =
        Number(el.getAttribute("data-comment-id") || 0) ||
        commentIdByFloor.get(floor) ||
        0;

      const isOP =
        Boolean(el.querySelector('.op-badge, .is-op, [title*="楼主"]')) ||
        (opUID > 0 && a.uid === opUID) ||
        (opAuthor && opAuthor !== "坛友" && a.name === opAuthor);

      const readDomVote = (selList, iconSel) => {
        for (const s of selList) {
          const hit = el.querySelector(s);
          if (hit) {
            const n = extractInt(hit.textContent);
            if (n > 0) return n;
          }
        }
        const ico = el.querySelector(iconSel);
        if (ico) {
          const wrap = ico.closest("button, span, a, .menu-item");
          if (wrap) {
            const n = extractInt(wrap.textContent);
            if (n > 0) return n;
          }
        }
        return 0;
      };
      const baseMeta = commentMetaByFloor.get(floor) || { likes: 0, upvotes: 0, dislikes: 0 };
      const meta = {
        likes: baseMeta.likes || readDomVote([".like-count", ".chicken-count"], 'use[href*="drumstick"], use[href*="chicken"], use[href*="like"]'),
        upvotes: baseMeta.upvotes || readDomVote([".upvote-count"], 'use[href*="thumbs-up"], use[href*="upvote"]'),
        dislikes: baseMeta.dislikes || readDomVote([".dislike-count", ".downvote-count", '[data-vote="dislike"]'], 'use[href*="thumbs-down"], use[href*="dislike"], use[href*="downvote"]')
      };
      comments.push({
        id: el.id || `floor-${floor}`,
        commentId,
        floor,
        author: a.name,
        authorUID: a.uid,
        avatar,
        isOP,
        likes: meta.likes,
        upvotes: meta.upvotes,
        dislikes: meta.dislikes,
        contentHTML: html,
        createdAt,
        timeShort
      });
    });

    let totalPages = page;
    doc.querySelectorAll(".nsk-pager a, .pager-pos, .pagination a").forEach((el) => {
      const n = extractInt(el.textContent);
      if (n > totalPages && n < 5000) totalPages = n;
    });

    const collected = Boolean(
      (postData && postData.collected) ||
        doc.querySelector(".collection-btn.collected, .collected")
    );

    const user = extractUserFromDoc(doc);
    return {
      id: Number(postID),
      opCommentId,
      opVotes,
      title,
      category,
      categoryName: ns.categoryName(category),
      author: opAuthor,
      authorUID: opUID,
      avatar: opAvatar,
      publishedAt: formatTimeCN(opTime),
      contentHTML,
      opMarkdown,
      rank: Number((postData && postData.rank) || 0),
      collected,
      collectionCount: Number((postData && postData.collectionCount) || 0),
      views: Math.max(
        extractInt((doc.querySelector(".info-views-count, .info-views, .views-count, .post-views") || {}).textContent),
        Number((postData && (postData.views || postData.viewCount)) || 0)
      ),
      replies: Math.max(
        extractInt((doc.querySelector(".info-comments-count, .info-comments, .comments-count, .post-comments") || {}).textContent),
        Number((postData && (postData.commentsCount || postData.replyCount)) || 0),
        comments.length
      ),
      page,
      totalPages,
      comments,
      source: "web",
      url: `${ns.BASE_URL}/post-${postID}-${page}`,
      user
    };
  }

  function parseRSSXML(xml) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, "text/xml");
    const items = [];
    const contents = {};
    doc.querySelectorAll("item").forEach((el) => {
      const title = (el.querySelector("title") && el.querySelector("title").textContent || "").trim();
      const link = (el.querySelector("link") && el.querySelector("link").textContent || "").trim();
      const id = extractPostID(link);
      if (!id || !title) return;
      const catRaw = (el.querySelector("category") && el.querySelector("category").textContent || "").trim();
      const cat = ns.normalizeCategory(catRaw);
      const author =
        (el.getElementsByTagName("dc:creator")[0] && el.getElementsByTagName("dc:creator")[0].textContent) ||
        (el.querySelector("author") && el.querySelector("author").textContent) ||
        "坛友";
      const pubDate = (el.querySelector("pubDate") && el.querySelector("pubDate").textContent || "").trim();
      const desc = (el.querySelector("description") && el.querySelector("description").textContent || "").trim();
      let shortTime = pubDate;
      try {
        if (pubDate) {
          const d = new Date(pubDate);
          if (!isNaN(d.getTime())) {
            shortTime = `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
          }
        }
      } catch (_) {}
      items.push({
        id,
        title,
        category: cat,
        categoryName: ns.categoryName(cat),
        author: author.trim(),
        authorUID: 0,
        avatar: "",
        views: 0,
        replies: 0,
        timeText: shortTime,
        timeTitle: pubDate,
        isPinned: false,
        isFeatured: false,
        url: link || `${ns.BASE_URL}/post-${id}-1`,
        source: "rss"
      });
      if (desc) contents[id] = desc;
    });
    return { items, contents };
  }

  function isChallengeHTML(status, html) {
    if (status !== 403 && status !== 503) return false;
    const s = String(html || "").slice(0, 2048).toLowerCase();
    return s.includes("just a moment") || s.includes("cf-browser-verification") || s.includes("challenges.cloudflare.com");
  }

  async function fetchHTML(path) {
    const resp = await fetch(`${ns.BASE_URL}${path}`, {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "text/html,application/xhtml+xml" }
    });
    const text = await resp.text();
    if (isChallengeHTML(resp.status, text)) {
      const err = new Error("触发 Cloudflare 验证，已自动切换/降级");
      err.code = "CHALLENGE";
      throw err;
    }
    if (!resp.ok) {
      throw new Error(`请求失败 (HTTP ${resp.status})`);
    }
    return new DOMParser().parseFromString(text, "text/html");
  }

  async function postJSON(path, body, withCSRF = false) {
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/plain, */*",
      "X-Requested-With": "XMLHttpRequest"
    };
    if (withCSRF) headers["csrf-token"] = generateCSRFToken(16);
    const resp = await fetch(`${ns.BASE_URL}${path}`, {
      method: "POST",
      credentials: "same-origin",
      headers,
      body: JSON.stringify(body || {})
    });
    const text = await resp.text();
    let json = {};
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error(`上游返回非 JSON 响应 (HTTP ${resp.status})`);
    }
    if (!resp.ok) {
      throw new Error(json.message || `请求失败 (HTTP ${resp.status})`);
    }
    return json;
  }

  async function getJSON(path) {
    const resp = await fetch(`${ns.BASE_URL}${path}`, {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json, text/plain, */*" }
    });
    const text = await resp.text();
    let json = {};
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error(`上游返回非 JSON 响应 (HTTP ${resp.status})`);
    }
    if (!resp.ok) {
      throw new Error(json.message || `请求失败 (HTTP ${resp.status})`);
    }
    return json;
  }

  const rssCache = { at: 0, data: null };
  const voteCache = new Map();
  const voteInflight = new Map();
  const optimisticVotes = new Map();

  async function computeDynamicSign(method, urlStr, bodyStr = "") {
    try {
      if (!globalThis.crypto || !crypto.subtle || typeof TextEncoder === "undefined") {
        return "a".repeat(40);
      }
      const payload = [
        String(method || "GET").toUpperCase(),
        urlStr,
        (globalThis.navigator && navigator.userAgent) || "",
        bodyStr || ""
      ].join("\n\n");
      const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(payload));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch (_) {
      return "a".repeat(40);
    }
  }

  function extractVotedIdSet(src, top) {
    const set = new Set();
    const candidates = [
      src.votedItemIds, src.voted_item_ids, src.votedIds, src.voted_ids,
      src.myVote, src.my_vote, src.myVotes, src.my_votes,
      src.userVote, src.user_vote, src.userVotes, src.user_votes,
      src.selected, src.selectedIds, src.selected_ids,
      src.myChoice, src.my_choice, src.userChoices, src.user_choices,
      src.voted,
      top && top.votedItemIds, top && top.voted_item_ids, top && top.votedIds, top && top.voted_ids,
      top && top.myVote, top && top.my_vote, top && top.myVotes, top && top.my_votes,
      top && top.userVote, top && top.user_vote, top && top.selected, top && top.selectedIds
    ];
    for (const c of candidates) {
      if (c === null || c === undefined || typeof c === "boolean") continue;
      if (typeof c === "number" && c > 0) set.add(c);
      else if (typeof c === "string" && /^\d+$/.test(c.trim())) set.add(Number(c.trim()));
      else if (Array.isArray(c)) {
        for (const v of c) {
          if (typeof v === "number" && v > 0) set.add(v);
          else if (typeof v === "string" && /^\d+$/.test(v.trim())) set.add(Number(v.trim()));
          else if (v && typeof v === "object") {
            const vid = Number(v.id ?? v.item_id ?? v.itemId ?? v.option_id ?? v.optionId ?? 0);
            if (vid > 0) set.add(vid);
          }
        }
      }
    }
    return set;
  }

  function extractCountsMap(src, top) {
    const map = new Map();
    const sources = [
      src.counts, src.result, src.results, src.stats, src.stat, src.voteCounts, src.vote_counts,
      top && top.counts, top && top.result, top && top.results, top && top.stats
    ];
    for (const s of sources) {
      if (!s) continue;
      if (Array.isArray(s)) {
        for (const entry of s) {
          if (entry && typeof entry === "object") {
            const id = Number(entry.id ?? entry.item_id ?? entry.itemId ?? entry.option_id ?? entry.optionId ?? 0);
            const cnt = entry.count ?? entry.votes ?? entry.vote_count ?? entry.voteCount ?? entry.num ?? entry.total;
            if (id > 0 && cnt !== null && cnt !== undefined && cnt !== "" && Number.isFinite(Number(cnt))) {
              map.set(id, Number(cnt));
            }
          }
        }
      } else if (typeof s === "object") {
        for (const [k, v] of Object.entries(s)) {
          if (/^\d+$/.test(k) && v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v))) {
            map.set(Number(k), Number(v));
          }
        }
      }
    }
    return map;
  }

  function normalizeVoteInfo(voteId, raw) {
    const top = raw && typeof raw === "object" ? raw : {};
    const src = (top.data && typeof top.data === "object" ? top.data : null) ||
      (top.vote && typeof top.vote === "object" ? top.vote : null) ||
      (top.info && typeof top.info === "object" ? top.info : null) ||
      top;
    const rawItems = Array.isArray(src.items)
      ? src.items
      : Array.isArray(src.options)
      ? src.options
      : Array.isArray(src.choices)
      ? src.choices
      : [];
    const votedIdSet = extractVotedIdSet(src, top);
    const countsMap = extractCountsMap(src, top);
    const items = rawItems.map((it, idx) => {
      const id = Number(
        it.vote_item_id ?? it.voteItemId ?? it.item_id ?? it.itemId ?? it.id ??
        it.option_id ?? it.optionId ?? idx + 1
      );
      const rawCount =
        it.count ?? it.votes ?? it.vote_count ?? it.voteCount ?? it.num ?? it.vote_num ?? it.voteNum ?? it.total ?? it.c;
      const mapCount = countsMap.has(id) ? countsMap.get(id) : undefined;
      const countVal = rawCount !== null && rawCount !== undefined && rawCount !== "" ? Number(rawCount) : mapCount;
      const count = countVal === undefined || !Number.isFinite(Number(countVal)) ? -1 : Number(countVal);
      const itemVoted = Boolean(
        it.voted || it.isVoted || it.is_voted || it.selected || it.my_vote || it.myVote || votedIdSet.has(id)
      );
      return {
        id: Number.isFinite(id) ? id : idx + 1,
        text: String(it.text ?? it.title ?? it.content ?? it.label ?? it.name ?? `选项 ${idx + 1}`).trim(),
        count,
        voted: itemVoted
      };
    });
    const maxChoicesRaw = Number(src.max_choices ?? src.maxChoices ?? top.max_choices ?? top.maxChoices ?? 0);
    const multiple = Boolean(
      src.multiple || src.isMultiple || src.is_multiple || src.multi ||
      top.multiple || top.isMultiple || maxChoicesRaw > 1
    );
    const locked = Boolean(
      src.locked || src.isLocked || src.is_locked || src.closed || src.ended ||
      src.status === "locked" || src.status === "closed" ||
      top.locked || top.closed
    );
    const boolFlag = (v) => v === true || v === 1 || v === "1" || v === "true";
    let hasVoted = Boolean(
      boolFlag(src.hasVoted) || boolFlag(src.has_voted) ||
      boolFlag(src.userVoted) || boolFlag(src.user_voted) ||
      boolFlag(src.isVoted) || boolFlag(src.is_voted) ||
      src.voted === true || src.voted === 1 ||
      boolFlag(top.hasVoted) || boolFlag(top.has_voted) ||
      boolFlag(top.userVoted) || boolFlag(top.user_voted) ||
      top.voted === true || top.voted === 1 ||
      votedIdSet.size > 0 ||
      items.some((it) => it.voted)
    );
    const opt = optimisticVotes.get(Number(voteId));
    let pendingSync = false;
    if (hasVoted) {
      if (opt && Date.now() - opt.at < 300000) optimisticVotes.delete(Number(voteId));
    } else if (opt && Date.now() - opt.at < 120000) {
      hasVoted = true;
      pendingSync = true;
      const optSet = new Set(opt.ids);
      items.forEach((it) => {
        if (optSet.has(it.id)) it.voted = true;
      });
    }
    const hasCounts = items.some((it) => it.count >= 0);
    const totalFromItems = hasCounts ? items.reduce((s, it) => s + Math.max(0, it.count), 0) : -1;
    const rawTotal = src.totalVotes ?? src.total_votes ?? src.total ?? top.totalVotes ?? top.total;
    const totalVotes =
      rawTotal !== null && rawTotal !== undefined && rawTotal !== "" && Number.isFinite(Number(rawTotal))
        ? Number(rawTotal)
        : totalFromItems;
    const voterCount = Number(src.voterCount ?? src.voter_count ?? src.voters_count ?? src.participants ?? 0) || 0;
    const rawPublic = src.isPublic ?? src.is_public ?? src.public;
    return {
      id: Number(src.id ?? src.voteId ?? src.vote_id ?? voteId),
      title: String(src.title ?? src.topic ?? src.question ?? src.name ?? `投票 #${voteId}`).trim(),
      items,
      multiple,
      maxChoices: maxChoicesRaw > 0 ? maxChoicesRaw : multiple ? items.length || 1 : 1,
      isPublic: rawPublic === undefined ? null : Boolean(rawPublic),
      locked,
      hasVoted,
      pendingSync: Boolean(pendingSync && !hasCounts),
      showResults: Boolean(hasCounts || locked),
      totalVotes,
      voterCount,
      deadline: String(src.expired_at || src.expiredAt || src.end_time || src.endTime || src.deadline || "").trim(),
      _rawKeys: Object.keys(src).slice(0, 14).join(","),
      _itemKeys: rawItems[0] && typeof rawItems[0] === "object" ? Object.keys(rawItems[0]).slice(0, 10).join(",") : ""
    };
  }

  async function signedVoteFetch(method, path, bodyObj = null) {
    const fullUrl = `${ns.BASE_URL}${path}`;
    const bodyStr = bodyObj !== null ? JSON.stringify(bodyObj) : "";
    const headers = {
      Accept: "application/json, text/plain, */*"
    };
    if (bodyObj !== null) headers["Content-Type"] = "application/json";
    headers["x-dynamic-sign"] = await computeDynamicSign(method, fullUrl, bodyStr);
    const resp = await fetch(fullUrl, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers,
      body: bodyObj !== null ? bodyStr : undefined
    });
    const text = await resp.text();
    let json = {};
    try {
      json = JSON.parse(text);
    } catch (_) {
      const err = new Error(
        isChallengeHTML(resp.status, text)
          ? "触发 Cloudflare 验证，请在原站完成投票"
          : `投票接口返回非 JSON (HTTP ${resp.status})`
      );
      err.status = resp.status;
      err.isChallenge = isChallengeHTML(resp.status, text);
      throw err;
    }
    const errMsg = String((json && (json.message || json.msg || json.error)) || "");
    if (!resp.ok) {
      const err = new Error(errMsg || `投票请求失败 (HTTP ${resp.status})`);
      err.status = resp.status;
      throw err;
    }
    if (json && (json.success === false || json.ok === false)) {
      const err = new Error(errMsg || "提交投票失败");
      err.status = resp.status;
      throw err;
    }
    return json;
  }

  function warmPollsFromPost(post) {
    if (!post) return;
    const found = new Set();
    const scan = (str) => {
      if (!str || found.size >= 5) return;
      const re = /nsapp:\/\/vote\?id=(\d+)/gi;
      let m;
      while ((m = re.exec(str)) !== null) {
        found.add(Number(m[1]));
        if (found.size >= 5) return;
      }
    };
    scan(post.contentHTML || "");
    if (Array.isArray(post.comments)) {
      for (const c of post.comments) {
        scan(c.contentHTML || "");
        if (found.size >= 5) break;
      }
    }
    for (const vid of found) {
      ns.api.fetchVoteInfo(vid, false).catch(() => {});
    }
  }

  function formatDMContent(rawContent) {
    const raw = String(rawContent || "");
    // Extract primary post/floor target and linked user from raw Markdown or HTML
    const pm = raw.match(/(?:https?:\/\/www\.nodeseek\.com)?\/post-(\d+)(?:-(\d+))?(?:#(\d+))?/i);
    const postId = pm ? Number(pm[1]) : 0;
    const floor = pm && pm[3] ? Number(pm[3]) : 0;
    const page = pm && pm[2] ? Number(pm[2]) : floor > 0 ? Math.floor((floor - 1) / 10) + 1 : 1;

    const smMd = raw.match(/\[([^\]]+)\]\((?:https?:\/\/www\.nodeseek\.com)?\/space\/(\d+)\)/i);
    const smRaw = raw.match(/(?:https?:\/\/www\.nodeseek\.com)?\/space\/(\d+)/i);
    const linkedUserUID = smMd ? Number(smMd[2]) : smRaw ? Number(smRaw[1]) : 0;
    const linkedUserName = smMd ? smMd[1].trim() : linkedUserUID ? `UID ${linkedUserUID}` : "";

    // Convert Markdown links [label](url) safely into <a> tags before sanitizing
    const isSafeHref = (u) => /^(https?:\/\/|\/)/i.test(String(u || "").trim());
    let prepared = raw.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (full, label, url) => {
      const u = String(url || "").trim();
      if (!isSafeHref(u)) return label;
      const escLabel = ns.escapeHTML ? ns.escapeHTML(label) : label;
      const escUrl = ns.escapeHTML ? ns.escapeHTML(u) : u;
      return `<a href="${escUrl}">${escLabel}</a>`;
    });
    // Auto-link bare internal NodeSeek URLs not already inside an href attribute or tag
    prepared = prepared.replace(
      /(^|[\s(>])(https?:\/\/www\.nodeseek\.com\/(?:post-\d+(?:-\d+)?(?:#\d+)?|space\/\d+))/gi,
      (_, lead, url) => {
        const escUrl = ns.escapeHTML ? ns.escapeHTML(url) : url;
        return `${lead}<a href="${escUrl}">${escUrl}</a>`;
      }
    );
    // Preserve line breaks for plain-text DMs without HTML block tags
    if (!/<(p|div|br|ul|ol|li|pre|blockquote)\b/i.test(prepared)) {
      prepared = prepared.replace(/\r?\n/g, "<br>");
    }

    const frag = ns.sanitizeHTMLToFragment(prepared);
    const box = document.createElement("div");
    box.appendChild(frag);
    const excerpt = (box.textContent || "").replace(/\s+/g, " ").trim().slice(0, 140);
    return {
      contentHTML: box.innerHTML,
      excerpt,
      postId,
      floor,
      page,
      linkedUserUID,
      linkedUserName
    };
  }
  ns.formatDMContent = formatDMContent;

  ns.api = {
    extractUserFromDoc,
    parseFeedDocument,
    parsePostDocument,
    normalizeVoteInfo,
    formatDMContent,

    getCachedVote(voteId) {
      const cached = voteCache.get(Number(voteId || 0));
      if (cached && Date.now() - cached.at < 60000) return cached.data;
      return null;
    },

    invalidateVote(voteId) {
      if (voteId === undefined || voteId === null) voteCache.clear();
      else voteCache.delete(Number(voteId));
    },

    async fetchVoteInfo(voteId, force = false) {
      const id = Number(voteId || 0);
      if (!id) throw new Error("无效的投票 ID");
      if (!force) {
        const cached = this.getCachedVote(id);
        if (cached) return cached;
        if (voteInflight.has(id)) return await voteInflight.get(id);
      }
      const task = (async () => {
        const raw = await signedVoteFetch("GET", `/api/vote/info/${id}`, null);
        const data = normalizeVoteInfo(id, raw);
        if (voteCache.size > 60) {
          const firstKey = voteCache.keys().next().value;
          voteCache.delete(firstKey);
        }
        voteCache.set(id, { at: Date.now(), data });
        return data;
      })();
      if (!force) {
        voteInflight.set(id, task);
        task.finally(() => voteInflight.delete(id));
      }
      return await task;
    },

    async submitVote(voteId, itemIds) {
      const id = Number(voteId || 0);
      const ids = (Array.isArray(itemIds) ? itemIds : [itemIds])
        .map(Number)
        .filter((n) => Number.isFinite(n) && n >= 0);
      if (!id || !ids.length) throw new Error("请先选择投票选项");

      // Exact official NodeSeek contract (from vote bundle):
      // POST /api/vote/voteforitem with JSON body { ids: [vote_item_id, ...] } and x-dynamic-sign
      const raw = await signedVoteFetch("POST", "/api/vote/voteforitem", { ids });
      optimisticVotes.set(id, { ids, at: Date.now() });
      voteCache.delete(id);

      // Fast path if POST ever includes updated items with counts
      const direct = normalizeVoteInfo(id, raw);
      if (direct.items.length && direct.showResults) {
        voteCache.set(id, { at: Date.now(), data: direct });
        return direct;
      }

      // Official flow: refresh GET /api/vote/info/<voteId>
      try {
        return await this.fetchVoteInfo(id, true);
      } catch (_) {
        return direct.items.length ? direct : null;
      }
    },

    async fetchRSS() {
      if (rssCache.data && Date.now() - rssCache.at < 20000) return rssCache.data;
      const res = await ns.sendMessage({ type: "NSC_FETCH_RSS" });
      if (!res || !res.ok) throw new Error((res && res.error) || "RSS 拉取失败");
      const parsed = parseRSSXML(res.xml);
      rssCache.at = Date.now();
      rssCache.data = parsed;
      return parsed;
    },

    _feedCache: new Map(),
    _feedInflight: new Map(),

    _feedKey(category = "all", page = 1, sourceMode = "auto", timeSort = "reply") {
      return `${ns.normalizeCategory(category)}:${Math.max(1, Number(page) || 1)}:${sourceMode || "auto"}:${timeSort || "reply"}`;
    },

    seedFeedCache(category, page, sourceMode, timeSort, data) {
      if (!data || !Array.isArray(data.items) || !data.items.length) return;
      const key = this._feedKey(category, page, sourceMode, timeSort);
      if (this._feedCache.size > 16) {
        const first = this._feedCache.keys().next().value;
        this._feedCache.delete(first);
      }
      this._feedCache.set(key, { at: Date.now(), data });
    },

    invalidateFeed() {
      this._feedCache.clear();
    },

    prefetchFeed(category = "all", page = 1, sourceMode = "auto", timeSort = "reply") {
      if (sourceMode === "rss") return;
      const key = this._feedKey(category, page, sourceMode, timeSort);
      const hit = this._feedCache.get(key);
      if (hit && Date.now() - hit.at < 30000) return;
      if (this._feedInflight.has(key)) return;
      this.fetchFeed(category, page, sourceMode, timeSort, false).catch(() => {});
    },

    async fetchFeed(category = "all", page = 1, sourceMode = "auto", timeSort = "reply", bypassCache = false) {
      const cat = ns.normalizeCategory(category);
      if (sourceMode === "rss") {
        const rss = await this.fetchRSS();
        const items = cat === "all" ? rss.items : rss.items.filter((i) => i.category === cat);
        return { items, hasMore: false, source: "rss", user: null };
      }
      const key = this._feedKey(cat, page, sourceMode, timeSort);
      if (!bypassCache) {
        const hit = this._feedCache.get(key);
        if (hit && Date.now() - hit.at < 30000) return hit.data;
        if (this._feedInflight.has(key)) return await this._feedInflight.get(key);
      }
      const basePath =
        cat === "all"
          ? page <= 1
            ? "/"
            : `/page-${page}`
          : page <= 1
          ? `/categories/${cat}`
          : `/categories/${cat}/page-${page}`;
      const path = timeSort === "post" ? `${basePath}?sortBy=postTime` : basePath;
      const task = (async () => {
        try {
          const doc = await fetchHTML(path);
          const parsed = parseFeedDocument(doc, cat);
          if (timeSort === "post" && Array.isArray(parsed.items) && parsed.items.length > 1) {
            // Ensure newest-created posts appear first even if server ignores sortBy param
            const pinned = parsed.items.filter((it) => it.isPinned);
            const normal = parsed.items.filter((it) => !it.isPinned).sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
            parsed.items = pinned.concat(normal);
          }
          this.seedFeedCache(cat, page, sourceMode, timeSort, parsed);
          return parsed;
        } catch (err) {
          if (sourceMode === "auto") {
            const rss = await this.fetchRSS();
            const items = cat === "all" ? rss.items : rss.items.filter((i) => i.category === cat);
            return {
              items,
              hasMore: false,
              source: "rss",
              fallbackNotice: err.message || "网页端暂不可达，已切换至官方 RSS",
              user: null
            };
          }
          throw err;
        } finally {
          this._feedInflight.delete(key);
        }
      })();
      this._feedInflight.set(key, task);
      return await task;
    },

    async fetchMultipleFeedPages(category = "all", startPage = 1, count = 3, sourceMode = "auto", timeSort = "reply") {
      const safeCount = Math.max(1, Math.min(5, Number(count) || 3));
      const base = Math.max(1, Number(startPage) || 1);
      const pages = [];
      for (let i = 0; i < safeCount; i++) pages.push(base + i);
      const settled = await Promise.allSettled(
        pages.map((p) => this.fetchFeed(category, p, sourceMode === "rss" ? "rss" : "web", timeSort))
      );
      const seen = new Set();
      const merged = [];
      let lastHasMore = false;
      let lastPage = base;
      let source = "web";
      let user = null;
      let okCount = 0;
      for (let i = 0; i < settled.length; i++) {
        const s = settled[i];
        if (s.status !== "fulfilled" || !s.value) continue;
        okCount += 1;
        const r = s.value;
        lastPage = Math.max(lastPage, pages[i]);
        lastHasMore = Boolean(r.hasMore);
        if (r.source) source = r.source;
        if (r.user && r.user.signedIn && !user) user = r.user;
        for (const it of r.items || []) {
          if (!it || !it.id || seen.has(it.id)) continue;
          seen.add(it.id);
          merged.push(it);
        }
        if (r.source === "rss") break;
      }
      if (!okCount) {
        return await this.fetchFeed(category, base, sourceMode);
      }
      return { items: merged, hasMore: lastHasMore, lastPage, fetchedPages: okCount, source, user };
    },

    _discoverCache: null,

    async fetchDiscoverHub(force = false) {
      if (!force && this._discoverCache && Date.now() - this._discoverCache.at < 90000) {
        return this._discoverCache.data;
      }
      const [p1Res, p2Res, tradeRes] = await Promise.allSettled([
        this.fetchFeed("all", 1, "web"),
        this.fetchFeed("all", 2, "web"),
        this.fetchFeed("trade", 1, "web")
      ]);
      let allItems = [];
      let source = "web";
      for (const r of [p1Res, p2Res]) {
        if (r.status === "fulfilled" && r.value && Array.isArray(r.value.items)) {
          allItems = allItems.concat(r.value.items);
        }
      }
      let tradeItems =
        tradeRes.status === "fulfilled" && tradeRes.value && Array.isArray(tradeRes.value.items)
          ? tradeRes.value.items.slice(0, 30)
          : [];
      if (!allItems.length) {
        const rss = await this.fetchRSS();
        allItems = rss.items || [];
        source = "rss";
        if (!tradeItems.length) tradeItems = allItems.filter((i) => i.category === "trade").slice(0, 30);
      }
      const seen = new Set();
      const deduped = [];
      for (const it of allItems) {
        if (!it || !it.id || seen.has(it.id)) continue;
        seen.add(it.id);
        deduped.push(it);
      }
      const hot = ns.extras ? ns.extras.computeHotRank(deduped) : deduped.slice(0, 25);
      const lucky = ns.extras
        ? deduped.filter((it) => ns.extras.isLuckyPostTitle(it.title)).slice(0, 25)
        : deduped.filter((it) => /抽奖|开奖|lucky/i.test(it.title || "")).slice(0, 25);
      const data = { hot, trade: tradeItems, lucky, source, updatedAt: Date.now() };
      this._discoverCache = { at: Date.now(), data };
      return data;
    },

    async search(query, page = 1) {
      const q = String(query || "").trim();
      if (!q) return { items: [], hasMore: false, source: "web" };
      try {
        const doc = await fetchHTML(`/search?q=${encodeURIComponent(q)}&page=${page}`);
        const res = parseFeedDocument(doc, "all");
        if (res.items.length > 0) return res;
      } catch (_) {}
      const rss = await this.fetchRSS();
      const lq = q.toLowerCase();
      return {
        items: rss.items.filter(
          (i) => i.title.toLowerCase().includes(lq) || i.author.toLowerCase().includes(lq)
        ),
        hasMore: false,
        source: "rss",
        fallbackNotice: "当前展示来自官方 RSS 的关键词匹配结果"
      };
    },

    _postCache: new Map(),
    _postInflight: new Map(),

    seedPostCache(post, page = 1) {
      if (!post || !post.id) return;
      const key = `${Number(post.id)}:${Number(page) || 1}`;
      if (this._postCache.size > 25) {
        const first = this._postCache.keys().next().value;
        this._postCache.delete(first);
      }
      this._postCache.set(key, { at: Date.now(), data: post });
      warmPollsFromPost(post);
    },

    prefetchPost(postID, page = 1) {
      const key = `${Number(postID)}:${Number(page) || 1}`;
      const hit = this._postCache.get(key);
      if (hit && Date.now() - hit.at < 60000) return;
      if (this._postInflight.has(key)) return;
      this.fetchPost(postID, page, false).catch(() => {});
    },

    invalidatePost(postID) {
      const prefix = `${Number(postID)}:`;
      for (const k of this._postCache.keys()) {
        if (k.startsWith(prefix)) this._postCache.delete(k);
      }
    },

    async fetchPost(postID, page = 1, bypassCache = false) {
      const key = `${Number(postID)}:${Number(page) || 1}`;
      if (!bypassCache) {
        const hit = this._postCache.get(key);
        if (hit && Date.now() - hit.at < 60000) return hit.data;
        if (this._postInflight.has(key)) return await this._postInflight.get(key);
      }

      const task = (async () => {
        try {
          const doc = await fetchHTML(`/post-${postID}-${page}`);
          const parsed = parsePostDocument(doc, postID, page);
          if (this._postCache.size > 25) {
            const first = this._postCache.keys().next().value;
            this._postCache.delete(first);
          }
          this._postCache.set(key, { at: Date.now(), data: parsed });
          warmPollsFromPost(parsed);
          return parsed;
        } catch (err) {
          const rss = await this.fetchRSS();
          const found = rss.items.find((i) => i.id === Number(postID));
          if (found) {
            return {
              id: found.id,
              title: found.title,
              category: found.category,
              categoryName: found.categoryName,
              author: found.author,
              authorUID: 0,
              avatar: "",
              publishedAt: found.timeTitle || found.timeText,
              contentHTML: (() => {
                const frag = ns.sanitizeHTMLToFragment(rss.contents[found.id] || "");
                const box = document.createElement("div");
                box.appendChild(frag);
                return box.innerHTML;
              })(),
              opMarkdown: "",
              rank: 0,
              collected: false,
              views: 0,
              replies: 0,
              page: 1,
              totalPages: 1,
              comments: [],
              source: "rss",
              fallbackNotice: "当前正文来自官方 RSS，楼层暂不可用",
              url: found.url
            };
          }
          throw err;
        } finally {
          this._postInflight.delete(key);
        }
      })();
      this._postInflight.set(key, task);
      return await task;
    },

    async createComment(postID, content) {
      const res = await postJSON(
        "/api/content/new-comment",
        { postId: Number(postID), content: String(content || "").trim(), mode: "new-comment" },
        true
      );
      if (res.success === false) throw new Error(res.message || "回复发送失败");
      this.invalidatePost(postID);
      return res;
    },

    async createDiscussion({ title, content, category, rank = 0 }) {
      const cat = ns.normalizeCategory(category);
      const res = await postJSON(
        "/api/content/new-discussion",
        {
          title: String(title || "").trim(),
          content: String(content || "").trim(),
          category: cat === "all" ? "daily" : cat,
          rank: Number(rank) || 0,
          mode: "new-discussion"
        },
        true
      );
      if (res.success === false) throw new Error(res.message || "发帖失败");
      this.invalidateFeed();
      return res;
    },

    async editDiscussion({ postId, title, content, rank = 0 }) {
      const res = await postJSON(
        "/api/content/edit-discussion",
        {
          postId: Number(postId),
          title: String(title || "").trim(),
          content: String(content || "").trim(),
          rank: Number(rank) || 0,
          mode: "edit-discussion"
        },
        true
      );
      if (res.success === false) throw new Error(res.message || "编辑失败");
      this.invalidatePost(postId);
      return res;
    },

    async checkIn(random = true) {
      return await postJSON(`/api/attendance?random=${random ? "true" : "false"}`, {}, false);
    },

    async voteComment(kind, commentId, add = true, postId = 0) {
      // kind: "like" (加鸡腿) | "upvote" (免费赞) | "dislike" (踩)
      const map = {
        like: "/api/statistics/like",
        upvote: "/api/statistics/upvote",
        dislike: "/api/statistics/dislike"
      };
      const path = map[kind];
      if (!path) throw new Error("未知投票类型");
      const cid = Number(commentId || 0);
      const pid = Number(postId || 0);
      if (!cid && !pid) throw new Error("缺少楼层或帖子 ID");
      const body = cid > 0
        ? { commentId: cid, action: add ? "add" : "remove" }
        : { postId: pid, action: add ? "add" : "remove" };
      const res = await postJSON(path, body, false);
      if (res && res.success === false) throw new Error(res.message || "操作失败");
      return res;
    },

    async toggleCollection(postID, add) {
      const res = await postJSON(
        "/api/statistics/collection",
        { postId: Number(postID), action: add ? "add" : "remove" },
        false
      );
      if (res.success === false) throw new Error(res.message || "收藏操作失败");
      return res;
    },

    async fetchCollections(page = 1) {
      const raw = await getJSON(`/api/statistics/list-collection?page=${page}`);
      if (raw.success === false) throw new Error(raw.message || "获取收藏失败（请先登录）");
      const list = raw.collections || raw.data || [];
      const items = list
        .map((m) => ({
          id: Number(m.post_id || m.postId || m.id || 0),
          title: String(m.title || `主题 #${m.post_id || m.postId || m.id}`).trim(),
          category: ns.normalizeCategory(m.category || "all"),
          categoryName: ns.categoryName(m.category || "all"),
          author: String(m.member_name || m.author || "坛友").trim(),
          authorUID: 0,
          avatar: "",
          views: 0,
          replies: 0,
          timeText: String(m.created_at || m.updated_at || "").slice(0, 10),
          timeTitle: String(m.created_at || ""),
          isPinned: false,
          isFeatured: false,
          url: `${ns.BASE_URL}/post-${m.post_id || m.postId || m.id}-1`,
          source: "web"
        }))
        .filter((i) => i.id > 0);
      const hasMore = raw.nPage ? page < Number(raw.nPage) : items.length >= 20;
      return { items, hasMore, source: "web" };
    },

    async fetchUnreadCount() {
      try {
        const raw = await getJSON("/api/notification/unread-count");
        const u = raw.unreadCount;
        if (u && typeof u === "object") {
          const reply = Number(u.reply || 0);
          const at = Number(u.atMe || u.at || 0);
          const message = Number(u.message || 0);
          const all = Number(u.all || 0);
          return { reply, at, message, total: Math.max(all, reply + at + message) };
        }
        return { reply: 0, at: 0, message: 0, total: Number(u || 0) };
      } catch (_) {
        return { reply: 0, at: 0, message: 0, total: 0 };
      }
    },

    _dmThreads: new Map(),
    _dmFullLoaded: new Set(),
    _dmDiag: new Map(),

    getDMThread(peerUID) {
      const id = Number(peerUID || 0);
      if (!id) return [];
      const arr = this._dmThreads.get(id);
      return Array.isArray(arr) ? arr : [];
    },

    getDMDiag(peerUID) {
      return this._dmDiag.get(Number(peerUID || 0)) || "";
    },

    async fetchNotifications(kind = "reply", meUID = 0) {
      const map = {
        reply: "/api/notification/reply-to-me/list",
        at: "/api/notification/at-me/list",
        message: "/api/notification/message/list"
      };
      const raw = await getJSON(map[kind] || map.reply);
      if (raw.success === false) throw new Error(raw.message || "获取通知失败（请先登录）");
      const list = kind === "message" ? raw.msgArray || raw.messages || raw.data || raw.list || [] : raw.data || raw.list || raw.msgArray || [];

      if (kind === "message") {
        const seenPeer = new Set();
        const threadBuckets = new Map();
        const out = [];
        for (let idx = 0; idx < list.length; idx++) {
          const m = list[idx];
          const talkToObj = m && typeof m.talkTo === "object" && m.talkTo ? m.talkTo : null;
          const senderID = Number(m.sender_id ?? m.senderId ?? m.from_member_id ?? m.from_uid ?? 0);
          const receiverID = Number(m.receiver_id ?? m.receiverId ?? m.receiverUid ?? m.to_member_id ?? m.to_uid ?? 0);
          const talkToUID = Number((talkToObj && (talkToObj.member_id || talkToObj.uid || talkToObj.id)) || 0);
          const isFromMe = meUID > 0 && senderID === Number(meUID);
          const peerUID = talkToUID || (isFromMe ? receiverID : (senderID || receiverID));
          const peerName =
            (talkToObj && (talkToObj.member_name || talkToObj.name || talkToObj.username)) ||
            (isFromMe ? (m.receiver_name || m.receiverName || m.to_name || "私信会话") : (m.sender_name || m.senderName || m.from_name || "私信会话"));
          const isSystem = peerUID === 5230 || /系统通知/.test(peerName);
          const rawId = Number(m.max_id ?? m.id ?? m.msg_id ?? m.notification_id ?? 0);
          const dmInfo = formatDMContent(m.content || m.message || m.msg || m.body || m.text || "");
          const entry = {
            id: rawId || idx + 1,
            rawId,
            kind: "message",
            actor: peerName,
            actorUID: peerUID,
            peerUID,
            isFromMe,
            isSystem,
            postId: dmInfo.postId,
            floor: dmInfo.floor,
            page: dmInfo.page,
            linkedUserUID: dmInfo.linkedUserUID,
            linkedUserName: dmInfo.linkedUserName,
            title: isSystem ? "系统通知" : "站内私信",
            excerpt: dmInfo.excerpt,
            contentHTML: dmInfo.contentHTML,
            read: isFromMe || Boolean(m.viewed || m.read),
            createdAt: String(m.created_at || m.createdAt || "").slice(0, 16).replace("T", " ")
          };
          if (peerUID > 0 && !isSystem) {
            if (!threadBuckets.has(peerUID)) threadBuckets.set(peerUID, []);
            threadBuckets.get(peerUID).push(entry);
          }
          // Deduplicate non-system peer threads in list; keep every system notification visible
          if (peerUID > 0 && !isSystem) {
            if (seenPeer.has(peerUID)) continue;
            seenPeer.add(peerUID);
          }
          out.push(entry);
        }
        for (const [puid, arr] of threadBuckets.entries()) {
          arr.reverse(); // chronological order for chat bubbles
          // Never overwrite a full thread already fetched from /api/notification/message/with/<uid>
          const existing = this._dmThreads.get(puid);
          if (!this._dmFullLoaded.has(puid) && (!existing || existing.length <= arr.length)) {
            this._dmThreads.set(puid, arr);
          }
        }
        return out;
      }

      return list.map((m, idx) => {
        const rawId = Number(m.id ?? m.notification_id ?? m.reply_id ?? m.at_id ?? m.msg_id ?? m.max_id ?? 0);
        const postId = Number(m.post_id ?? m.postId ?? 0);
        const floor = Number(m.floor_id ?? m.floorId ?? m.floor ?? 0);
        const page = floor > 0 ? Math.floor((floor - 1) / 10) + 1 : 1;
        const actorUID = Number(m.commenter_id ?? m.from_member_id ?? m.sender_id ?? m.member_id ?? 0);
        const parsedExcerpt = new DOMParser().parseFromString(
          `<div>${String(m.content || m.message || "")}</div>`,
          "text/html"
        );
        const excerpt = ((parsedExcerpt.body.firstChild && parsedExcerpt.body.firstChild.textContent) || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 140);
        return {
          id: rawId || idx + 1,
          rawId,
          kind,
          actor: m.commenter_name || m.from_member_name || m.sender_name || m.sender || "坛友",
          actorUID,
          peerUID: 0,
          postId,
          floor,
          page,
          title: m.title || m.post_title || (postId ? `帖子 #${postId}` : "通知"),
          excerpt,
          read: Boolean(m.viewed || m.read),
          createdAt: String(m.created_at || m.createdAt || "").slice(0, 16).replace("T", " ")
        };
      });
    },

    async markNotificationsRead(kind = "reply", ids = [], all = false) {
      let path = "/api/notification/reply-to-me/markViewed";
      let bodyKey = "replys";
      if (kind === "at") {
        path = "/api/notification/at-me/markViewed";
        bodyKey = "atMe";
      } else if (kind === "message") {
        path = "/api/notification/message/markViewed";
        bodyKey = "";
      }
      const cleanIds = Array.isArray(ids) ? ids.map(Number).filter((n) => n > 0) : [];
      if (all === true) {
        return await postJSON(`${path}?all=true`, {}, false);
      }
      // Never auto-escalate single-item markRead to ?all=true (avoids wiping other unread red dots!)
      if (!cleanIds.length) {
        return { success: false, skipped: true };
      }
      if (kind === "message") {
        return await postJSON(path, { ids: cleanIds }, false);
      }
      return await postJSON(path, { [bodyKey]: cleanIds }, false);
    },

    async fetchDMThread(peerUID, meUID = 0, peerName = "", meName = "") {
      const id = Number(peerUID || 0);
      if (!id) return [];
      const resp = await fetch(`${ns.BASE_URL}/api/notification/message/with/${id}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          Accept: "application/json, text/plain, */*"
        }
      });
      const text = await resp.text();
      let raw = {};
      try {
        raw = JSON.parse(text);
      } catch (_) {
        throw new Error(isChallengeHTML(resp.status, text) ? "触发 Cloudflare 验证，请稍后重试" : `获取私信记录失败 (HTTP ${resp.status})`);
      }
      if (!resp.ok || (raw && raw.success === false)) {
        throw new Error((raw && (raw.message || raw.msg)) || `获取私信记录失败 (HTTP ${resp.status})`);
      }

      // Smart recursive extractor for NodeSeek DM array shapes (depth 1-2)
      const ARRAY_KEYS = ["msgArray", "messages", "msgList", "talkArray", "talkList", "talk", "conversation", "records", "rows", "items", "list", "data", "result", "msgs"];
      const findArray = (obj, depth = 0) => {
        if (Array.isArray(obj)) return obj;
        if (!obj || typeof obj !== "object" || depth > 2) return null;
        for (const k of ARRAY_KEYS) {
          if (Array.isArray(obj[k])) return obj[k];
        }
        for (const k of ["data", "result", "talk", "conversation"]) {
          if (obj[k] && typeof obj[k] === "object") {
            const inner = findArray(obj[k], depth + 1);
            if (Array.isArray(inner)) return inner;
          }
        }
        return null;
      };
      const list = findArray(raw) || [];
      if (!list.length && raw && typeof raw === "object") {
        this._dmDiag.set(id, Object.keys(raw).slice(0, 10).join(", "));
      } else {
        this._dmDiag.delete(id);
      }

      const peerObjName =
        (raw.talkTo && (raw.talkTo.member_name || raw.talkTo.name || raw.talkTo.username)) ||
        (raw.user && (raw.user.member_name || raw.user.name || raw.user.username)) ||
        (raw.peer && (raw.peer.member_name || raw.peer.name)) ||
        peerName ||
        `UID ${id}`;
      const me = Number(meUID || 0);
      const myNameLower = String(meName || "").trim().toLowerCase();
      const parsed = list.map((m, idx) => {
        const senderObj = m && typeof m.sender === "object" && m.sender ? m.sender : null;
        const recvObj = m && typeof m.receiver === "object" && m.receiver ? m.receiver : null;
        const senderID = Number(
          m.sender_id ?? m.senderId ?? m.from_id ?? m.from_member_id ?? m.fromUid ?? m.senderUid ??
          (typeof m.from === "number" || /^\d+$/.test(String(m.from || "")) ? m.from : 0) ??
          (senderObj && (senderObj.member_id || senderObj.uid || senderObj.id)) ??
          0
        );
        const receiverID = Number(
          m.receiver_id ?? m.receiverId ?? m.to_id ?? m.to_member_id ?? m.receiverUid ??
          (typeof m.to === "number" || /^\d+$/.test(String(m.to || "")) ? m.to : 0) ??
          (recvObj && (recvObj.member_id || recvObj.uid || recvObj.id)) ??
          0
        );
        const senderName = String(
          m.sender_name ?? m.senderName ?? m.from_name ??
          (senderObj && (senderObj.member_name || senderObj.name || senderObj.username)) ??
          ""
        ).trim();
        let isFromMe = false;
        if (typeof m.isFromMe === "boolean") isFromMe = m.isFromMe;
        else if (typeof m.isSelf === "boolean") isFromMe = m.isSelf;
        else if (typeof m.is_me === "boolean") isFromMe = m.is_me;
        else if (m.direction === "out" || m.direction === "sent") isFromMe = true;
        else if (m.direction === "in" || m.direction === "received") isFromMe = false;
        else if (senderID > 0 && me > 0) isFromMe = senderID === me;
        else if (senderID > 0) isFromMe = senderID !== id;
        else if (receiverID > 0) isFromMe = receiverID === id;
        else if (myNameLower && senderName) isFromMe = senderName.toLowerCase() === myNameLower;

        const rawContent = String(m.content ?? m.message ?? m.text ?? m.markdown ?? m.body ?? m.msg ?? "");
        const dmInfo = formatDMContent(rawContent);
        const rawId = Number(m.id ?? m.msg_id ?? m.message_id ?? m.max_id ?? 0);
        const rawTime = String(m.created_at ?? m.createdAt ?? m.time ?? m.send_time ?? m.updated_at ?? "");
        const ts = Date.parse(rawTime) || 0;
        return {
          id: rawId || idx + 1,
          rawId,
          kind: "message",
          actor: isFromMe ? (senderName || meName || "我") : (senderName || peerObjName),
          actorUID: senderID || (isFromMe ? me : id),
          peerUID: id,
          isFromMe,
          isSystem: id === 5230 || /系统通知/.test(peerObjName),
          postId: dmInfo.postId,
          floor: dmInfo.floor,
          page: dmInfo.page,
          linkedUserUID: dmInfo.linkedUserUID,
          linkedUserName: dmInfo.linkedUserName,
          title: "站内私信",
          excerpt: dmInfo.excerpt,
          contentHTML: dmInfo.contentHTML,
          read: true,
          createdAt: rawTime ? rawTime.slice(0, 16).replace("T", " ") : "",
          _ts: ts
        };
      });
      parsed.sort((a, b) => {
        if (a._ts && b._ts && a._ts !== b._ts) return a._ts - b._ts;
        return (a.rawId || a.id) - (b.rawId || b.id);
      });
      this._dmThreads.set(id, parsed);
      this._dmFullLoaded.add(id);
      return parsed;
    },

    async sendDMMessage(peerUID, content, markdown = true) {
      const receiverUid = Number(peerUID || 0);
      const text = String(content || "").trim();
      const fallbackURL = receiverUid ? `/notification#/message?mode=talk&to=${receiverUid}` : `/notification#/message?mode=list`;
      if (!receiverUid || !text) throw new Error("收信人或内容不能为空");
      try {
        // Verified live NodeSeek contract (from Chrome DevTools):
        // POST /api/notification/message/send { receiverUid, content, markdown: true } (no csrf-token, no x-dynamic-sign)
        const resp = await fetch(`${ns.BASE_URL}/api/notification/message/send`, {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/plain, */*"
          },
          body: JSON.stringify({ receiverUid, content: text, markdown: Boolean(markdown) })
        });
        const respText = await resp.text();
        let res = {};
        try {
          res = JSON.parse(respText);
        } catch (_) {
          if (isChallengeHTML(resp.status, respText)) {
            return { ok: false, error: "触发 Cloudflare 验证，请稍后重试", fallbackURL };
          }
          return { ok: false, error: `发送响应异常 (HTTP ${resp.status})`, fallbackURL };
        }
        if (resp.ok && (!res || res.success !== false)) {
          return { ok: true, res, fallbackURL };
        }
        return { ok: false, error: (res && (res.message || res.msg || res.error)) || `发送失败 (HTTP ${resp.status})`, fallbackURL };
      } catch (err) {
        return { ok: false, error: err.message || "网络异常，私信发送失败", fallbackURL };
      }
    },

    _userCache: new Map(),

    async fetchUserInfo(uid) {
      const id = Number(uid);
      if (!id) return null;
      const hit = this._userCache.get(id);
      if (hit && Date.now() - hit.at < 300000) return hit.data;
      try {
        const raw = await getJSON(`/api/account/getInfo/${id}?readme=1`);
        const d = (raw && (raw.detail || raw.data || raw.user || raw)) || {};
        const joinedAt = String(d.created_at || d.createdAt || "").trim();
        const info = {
          uid: Number(d.member_id || id),
          username: String(d.member_name || d.username || d.name || `UID ${id}`).trim(),
          avatar: `${ns.BASE_URL}/avatar/${Number(d.member_id || id)}.png`,
          rank: Number(d.rank || 0),
          coin: Number(d.coin || 0),
          nPost: Number(d.nPost || d.postCount || d.posts || 0),
          nComment: Number(d.nComment || d.commentCount || d.comments || 0),
          bio: String(d.bio || d.signature || "").trim(),
          readme: String(d.readme || "").trim(),
          joinedAt,
          joinedDate: joinedAt ? joinedAt.slice(0, 10) : "",
          regDays: ns.calcRegDays(joinedAt)
        };
        this._userCache.set(id, { at: Date.now(), data: info });
        return info;
      } catch (_) {
        return null;
      }
    },

    async fetchUserDiscussions(uid, page = 1) {
      const id = Number(uid);
      if (!id) return { items: [], hasMore: false, page: 1 };
      const resp = await fetch(`${ns.BASE_URL}/api/content/list-discussions?uid=${id}&page=${page}`, {
        method: "GET",
        credentials: "same-origin",
        headers: {
          Accept: "application/json, text/plain, */*",
          Referer: `${ns.BASE_URL}/space/${id}#discussions`
        }
      });
      const raw = await resp.json().catch(() => ({}));
      if (raw && raw.success === false) {
        throw new Error(raw.message || "获取用户主题失败");
      }
      const list = raw.discussions || raw.data || raw.list || [];
      const items = list
        .map((m) => {
          const postId = Number(m.post_id || m.postId || m.id || 0);
          if (!postId) return null;
          const cat = ns.normalizeCategory(m.category || "all");
          return {
            id: postId,
            title: String(m.title || `主题 #${postId}`).trim(),
            category: cat,
            categoryName: ns.categoryName(cat),
            rank: Number(m.rank || 0),
            createdAt: m.created_at ? String(m.created_at).slice(0, 16).replace("T", " ") : "",
            timeText: m.created_at ? String(m.created_at).slice(0, 10) : ""
          };
        })
        .filter(Boolean);
      const hasMore = raw.nPage ? page < Number(raw.nPage) : items.length >= 15;
      return { items, hasMore, page, totalPages: Number(raw.nPage || 0) };
    },

    async fetchUserComments(uid, page = 1) {
      const id = Number(uid);
      if (!id) return { items: [], hasMore: false, page: 1 };
      const resp = await fetch(`${ns.BASE_URL}/api/content/list-comments?uid=${id}&page=${page}`, {
        method: "GET",
        credentials: "same-origin",
        headers: {
          Accept: "application/json, text/plain, */*",
          Referer: `${ns.BASE_URL}/space/${id}#comments`
        }
      });
      const raw = await resp.json().catch(() => ({}));
      if (raw && raw.success === false) {
        throw new Error(raw.message || "获取用户评论失败");
      }
      const list = raw.comments || raw.data || raw.list || [];
      const items = list
        .map((m) => {
          const postId = Number(m.post_id || m.postId || 0);
          if (!postId) return null;
          const floor = Number(m.floor_id || m.floor || m.floorIndex || 0);
          const commentPage = floor > 10 ? Math.floor((floor - 1) / 10) + 1 : 1;
          const excerptRaw = String(m.text || m.content || m.markdown || "").replace(/\s+/g, " ").trim();
          return {
            postId,
            title: String(m.title || `主题 #${postId}`).trim(),
            rank: Number(m.rank || 0),
            floor,
            page: commentPage,
            excerpt: excerptRaw.slice(0, 160),
            createdAt: m.created_at ? String(m.created_at).slice(0, 16).replace("T", " ") : ""
          };
        })
        .filter(Boolean);
      const hasMore = raw.nPage ? page < Number(raw.nPage) : items.length >= 15;
      return { items, hasMore, page, totalPages: Number(raw.nPage || 0) };
    }
  };
})();
