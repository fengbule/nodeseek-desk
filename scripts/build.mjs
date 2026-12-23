import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "src");
const DIST = path.join(ROOT, "dist");
const CHECK_ONLY = process.argv.includes("--check");

const CONTENT_JS_ORDER = [
  "shared/compat.js",
  "shared/constants.js",
  "shared/storage.js",
  "content/icons.js",
  "content/stickers.js",
  "content/sanitize.js",
  "content/api.js",
  "content/trade-tools.js",
  "content/extras.js",
  "content/styles.js",
  "content/app.js",
  "content/content.js"
];

const BG_JS_ORDER = [
  "shared/compat.js",
  "shared/constants.js",
  "shared/storage.js",
  "background/background.js"
];

const USERSCRIPT_JS_ORDER = [
  "userscript/compat-gm.js",
  "shared/constants.js",
  "shared/storage.js",
  "content/icons.js",
  "content/stickers.js",
  "content/sanitize.js",
  "content/api.js",
  "content/trade-tools.js",
  "content/extras.js",
  "content/styles.js",
  "content/app.js",
  "content/content.js"
];

// Minimal pure-Node PNG generator for crisp Codex terminal icons
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const t = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function renderCodexIconPNG(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const r = size * 0.22;
  const pad = size * 0.06;

  function insideRoundedRect(x, y) {
    const cx = Math.max(pad + r, Math.min(size - pad - r, x));
    const cy = Math.max(pad + r, Math.min(size - pad - r, y));
    return Math.hypot(x - cx, y - cy) <= r;
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  const stroke = Math.max(1.2, size * 0.085);
  for (let y = 0; y < size; y++) {
    const rowOff = y * (size * 4 + 1);
    raw[rowOff] = 0; // filter None
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const idx = rowOff + 1 + x * 4;
      if (!insideRoundedRect(px, py)) {
        raw[idx] = raw[idx + 1] = raw[idx + 2] = raw[idx + 3] = 0;
        continue;
      }
      // Subtle border glow
      let col = [20, 20, 22, 255];
      const onChevron =
        distToSegment(px, py, size * 0.3, size * 0.34, size * 0.48, size * 0.5) <= stroke * 0.55 ||
        distToSegment(px, py, size * 0.48, size * 0.5, size * 0.3, size * 0.66) <= stroke * 0.55;
      const onCursor =
        distToSegment(px, py, size * 0.54, size * 0.66, size * 0.72, size * 0.66) <= stroke * 0.55;
      if (onChevron) {
        col = [244, 244, 245, 255];
      } else if (onCursor) {
        col = [16, 163, 127, 255]; // Signature emerald accent
      }
      raw[idx] = col[0];
      raw[idx + 1] = col[1];
      raw[idx + 2] = col[2];
      raw[idx + 3] = col[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

function listJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (entry.name.endsWith(".js")) out.push(full);
  }
  return out;
}

function validateAllJS() {
  const files = listJsFiles(SRC);
  for (const f of files) {
    execFileSync(process.execPath, ["--check", f], { stdio: "inherit" });
  }
  console.log(`Syntax check passed for ${files.length} JS files.`);
}

function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const s = path.join(from, entry.name);
    const d = path.join(to, entry.name);
    if (entry.isDirectory()) copyTree(s, d);
    else fs.copyFileSync(s, d);
  }
}

function writeIcons(targetDir) {
  const iconDir = path.join(targetDir, "icons");
  fs.mkdirSync(iconDir, { recursive: true });
  for (const size of [16, 48, 128]) {
    fs.writeFileSync(path.join(iconDir, `icon${size}.png`), renderCodexIconPNG(size));
  }
}

function baseManifest() {
  return {
    manifest_version: 3,
    name: "NodeSeek Desk",
    version: "2.10.0",
    description: "NodeSeek Desk — 将 NodeSeek 升级为极简三栏工作台，仅在 nodeseek.com 生效，支持一键切回原站。",
    icons: {
      16: "icons/icon16.png",
      48: "icons/icon48.png",
      128: "icons/icon128.png"
    },
    action: {
      default_title: "NodeSeek Desk",
      default_popup: "popup/popup.html",
      default_icon: {
        16: "icons/icon16.png",
        48: "icons/icon48.png"
      }
    },
    permissions: ["storage", "alarms", "notifications"],
    host_permissions: [
      "https://www.nodeseek.com/*",
      "https://rss.nodeseek.com/*",
      "https://api.nodeimage.com/*",
      "https://www.nodeimage.com/*"
    ],
    content_scripts: [
      {
        matches: ["https://www.nodeseek.com/*"],
        js: CONTENT_JS_ORDER,
        run_at: "document_start"
      }
    ]
  };
}

function buildTarget(target) {
  const out = path.join(DIST, target);
  fs.rmSync(out, { recursive: true, force: true });
  copyTree(SRC, out);
  writeIcons(out);

  const manifest = baseManifest();
  if (target === "chrome") {
    const swBody = BG_JS_ORDER.map((rel) => fs.readFileSync(path.join(SRC, rel), "utf8")).join("\n\n");
    fs.writeFileSync(path.join(out, "background/service-worker.js"), swBody, "utf8");
    fs.rmSync(path.join(out, "background/background.js"), { force: true });
    manifest.background = {
      service_worker: "background/service-worker.js"
    };
  } else {
    manifest.background = {
      scripts: BG_JS_ORDER
    };
    manifest.browser_specific_settings = {
      gecko: {
        id: "nodeseek-desk@local.extension",
        strict_min_version: "109.0"
      }
    };
  }

  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(`Built ${target} extension -> ${out}`);
}

function buildUserscript() {
  fs.mkdirSync(DIST, { recursive: true });
  const header = `// ==UserScript==
// @name         NodeSeek Desk
// @namespace    https://github.com/fengbule/nodeseek-desk
// @version      2.10.0
// @description  NodeSeek Desk — 极简三栏工作台：新帖/新评排序、应用内直发私信与完整对话、定时屏蔽关键词、去 AFF 推广链接净化、NS 热榜与交易抽奖速览、多页筛选排序、搜索个人/UID、多图缩放灯箱、板块自定义排序、信任参考分、签名档开关、最近关闭恢复、出/收鸡模板、悬浮价值计算器、抽奖统计与跟踪、交易状态、投票卡片、NodeImage 自动传图、原站资料设置快捷中心与自动签到。
// @author       fengbule
// @license      MIT
// @homepageURL  https://github.com/fengbule/nodeseek-desk
// @supportURL   https://github.com/fengbule/nodeseek-desk/issues
// @match        https://www.nodeseek.com/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_notification
// @connect      rss.nodeseek.com
// @connect      api.nodeimage.com
// @connect      www.nodeimage.com
// ==/UserScript==
/*
 * Credits / 致谢与参考来源:
 * - NodeSeek Issue Templates (by vico): https://github.com/ruoqianfengshao/nodeseek-issue-template
 *   (参考融入：出/收鸡模板、剩余价值与汇率计算器、交易状态切换、抽奖配置与跟踪、我的回复标记、呼叫管理)
 * - Nodeseek Pro: https://greasyfork.org/scripts/567109
 * - NodeSeek++ / nodeseek-sou / NS Connect / Nodeseek Pro Max / NodeSeek 增强助手 (功能与交互灵感参考)
 * - NodeImage: https://www.nodeimage.com
 */
`;
  const parts = USERSCRIPT_JS_ORDER.map((rel) => {
    const src = fs.readFileSync(path.join(SRC, rel), "utf8");
    return `/* --- ${rel} --- */\n${src.replaceAll("globalThis.NSCodex", "__nsc_scope")}`;
  });
  const bundle = `${header}\n(() => {\n  "use strict";\n  let __nsc_scope = {};\n\n${parts.join("\n\n")}\n})();\n`;
  const outFile = path.join(DIST, "nodeseek-desk.user.js");
  fs.writeFileSync(outFile, bundle, "utf8");
  execFileSync(process.execPath, ["--check", outFile], { stdio: "inherit" });
  console.log(`Built userscript -> ${outFile}`);
}

validateAllJS();
if (!CHECK_ONLY) {
  buildTarget("chrome");
  buildTarget("firefox");
  buildUserscript();
}
