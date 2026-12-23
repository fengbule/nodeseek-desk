# NodeSeek Desk

[![Version](https://img.shields.io/badge/version-2.10.2-10a37f?style=flat-square)](https://github.com/fengbule/nodeseek-desk)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./LICENSE)
[![Greasy Fork](https://img.shields.io/badge/Greasy%20Fork-安装脚本-670000?style=flat-square)](https://greasyfork.org/zh-CN/scripts/612031-nodeseek-desk)

将 **NodeSeek** (`https://www.nodeseek.com`) 升级为极简、流畅、无干扰的三栏工作台。  
支持 **油猴脚本（Tampermonkey / Violentmonkey）**、**Chrome MV3 扩展**、**Firefox MV3 扩展**，并可随时一键切回原站。

---

## 一键安装

### 油猴脚本（推荐）

先安装 [Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)，然后任选其一安装：

- **Greasy Fork（国内推荐，自动更新）**：[前往安装 NodeSeek Desk](https://greasyfork.org/zh-CN/scripts/612031-nodeseek-desk)
- **GitHub Raw 直链**：[点击一键导入 `nodeseek-desk.user.js`](https://raw.githubusercontent.com/fengbule/nodeseek-desk/main/dist/nodeseek-desk.user.js)

### 浏览器扩展（MV3）

- **Chrome**：下载仓库 → 打开 `chrome://extensions/` → 开启「开发者模式」→ 「加载已解压的扩展程序」→ 选择 `dist/chrome/`。
- **Firefox**：打开 `about:debugging#/runtime/this-firefox` → 「临时载入附加组件」→ 选择 `dist/firefox/manifest.json`。

---

## 核心功能

### 界面与阅读体验
- **极简三栏工作台**：可折叠侧边栏 + 可折叠/拖拽调宽的帖子列表（双击重置）+ 无边框沉浸阅读流；支持 `Warm Charcoal` / `Obsidian` / `Warm Paper` / `Cool Mist` 四套配色与紧凑/标准/宽松密度。
- **无缝加载**：`document-start` 同步注入同色遮罩，刷新不闪原站；自动跳过登录、注册、2FA、`/jump` 外链跳转页与 Cloudflare 验证页面。
- **全板块 & 自定义排序**：完整覆盖 `广场 / 日常 / 技术 / 情报 / 测评 / 交易 / 拼车 / 推广 / 生活 / Dev / 贴图 / 曝光 / 内版 / 沙盒`；设置内可隐藏或上下排序板块（广场不可隐藏）。
- **多页拉取 & 筛选排序**：中栏顶部自带 **`新评 | 新帖`** 一键切换，展开工具条支持 `+3页 / +5页` 追加拉取、按 `默认 / 浏览↓ / 评论↓` 排序，以及阅读等级上限与 `1 / 3 / 7 / 30 天内` 过滤。
- **清爽阅读**：纯 CSS 即时开关**隐藏用户签名档**；帖子内支持搜楼层与快速跳页；浏览历史新增 **「最近关闭」** 一键恢复（最多 25 条）。
- **多图缩放灯箱**：自动收集同帖图片，支持 `← / →` 切换、滚轮缩放（`0.5×–4×`）、拖拽平移、双击重置、打开原图与下载。
- **智能图床防盗链**：仅对已知拦截来源的 CDN 使用 `no-referrer`，个人图床与防盗链图床默认使用 `origin`，加载失败自动切换策略重试一次。
- **NQ / 评测报告渲染**：16/256/TrueColor ANSI 彩色合并渲染、一键折叠与轻量代码高亮。

### 互动、搜索与私信
- **应用内私信直发 & 完整对话**：
  - 点击任意用户头像浮窗里的 **「给 TA 发私信」**、个人主页 **「私信」** 或搜索用户结果卡 **「私信」**，直接在工作台右侧打开会话面板；
  - 对接原站实测接口（`POST /api/notification/message/send` 与 `GET /api/notification/message/with/<uid>`），支持 Markdown、`Ctrl+Enter` 快捷发送与即时气泡回显，全程不跳原站；
  - 通知中心（回复 / `@我` / 私信）支持未读角标同步、系统通知逐条保留，以及 Markdown 链接一键跳转原帖指定楼层。
- **搜索切换（帖子 / 个人）**：`Ctrl+K` 搜索面板支持切换 **「搜索帖子」** 与 **「搜索个人 / UID」**——输入数字 UID 可精准查询资料，输入用户名自动聚合本地已知用户与全站检索，结果卡支持一键进主页或发私信。
- **用户浮窗 & 参考分**：点击任意头像/昵称弹出资料浮窗，直达 TA 的主题、评论、独立简介（支持 GFM 表格）；展示本地计算的 `0–100` 信誉活跃参考分（非官方信用）及打赏/转账快捷入口；个人主页与自身浮窗新增 **「编辑简介 / 原站设置」** 快捷面板（直达资料、签名、偏好、安全 2FA 与鸡腿账单）。
- **完整原站互动**：主楼 `#0` 与所有评论均支持加鸡腿、赞同、反对、计数回显、复制直链、引用回复；支持官方收藏同步与标题/正文双模式搜索。
- **内嵌交互式投票**：自动将 `nsapp://vote?id=...` 渲染为可交互投票卡片（对齐原站 `vote_item_id` 与 `x-dynamic-sign` 契约）。

### 写作与社区工具
- **Markdown 编辑器增强**：编辑 / 预览 / 分栏实时预览 + 全屏写作 + 实时字数；16 项工具栏（加粗、斜体、删除线、标题、列表、引用、Callout、链接、代码、表格、分割线、80 步撤销重做、清除格式）。
- **NodeImage 自动传图**：回复/发帖/编辑框直接 `Ctrl+V` 粘贴或拖入图片即可上传，自动复用登录态获取 API Key（也可手动填写）。
- **原站原生表情**：支持 `:ac01:` / `:xhj003:` / `:yct001:` 原生短代码及 Emoji、颜文字、自定义贴图，预览与原站一致。
- **交易与抽奖工具（均可在设置中单独开关）**：
  - **出🐔模板**：单机/多机、文本/表格双格式、剩余价值 + 实时汇率换算、交易标签、TG 记忆、重新编辑还原、本地 Canvas 剩余价值卡片（可下载 PNG 或上传图床）；
  - **收🐔模板**：轻量收购帖表单、6 种收购方式、标签与标题字段自选；
  - **悬浮价值计算器**：右上角打开可拖动小窗口，自动解析当前帖参数并支持手动修改，内置 **32 币种实时汇率**（`open.er-api.com`，6 小时缓存）；
  - **交易状态切换**：自己的交易帖 `#0` 楼旁一键标记「已出 / 不出了 / 已收 / 不收了」（带正文空值保护，防止误清空内容）；
  - **🎁 抽奖统计与跟踪**：发帖插入官方模板并自动回填开奖链接；面板提供 **4 格统计（总记录 / 未开奖 / 待处理 / 中奖率）**、Tab 计数、状态筛选、倒计时、「中奖 / 未中 / 备注」快捷标记、清理已结束、到点一键 `【已开奖】` 公布名单；
  - **热榜与速览**：侧边栏按需打开 **「NS 热榜 / 最新交易 / 最新抽奖」**（90 秒缓存，零后台轮询）；
  - **我的回复标记 & 呼叫管理**：列表标记「已回」、帖子内显示自己的回复楼层直达；编辑器内置 `@admin` 快捷下拉菜单。

### 自动化与管理
- **每日自动签到**：支持 **「固定 +5」/「随机」** 双模式切换与签到日志记录。
- **过滤与备份**：关键词屏蔽（永久 + **定时屏蔽**，支持小时/天与到期自动解除，折叠/隐藏）、关键词高亮、用户拉黑、特别关注备注、**去 AFF 推广链接净化**（默认关闭，开启后自动改写 `aff / ref / aff.php / refcode / utm / clickid / m.do.co / refer.hetzner.cloud` 等并支持域名白名单、累计净化计数）、RSS 关键词蹲鸡桌面通知、配置 JSON 导入/导出备份。

---

## 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl+K` | 搜索（帖子 / 个人 UID）与命令面板（编辑器内为插入链接） |
| `Alt+L` | 收起 / 展开中间列表 |
| `Alt+N` | 新建主题 |
| `Alt+O` | 切回原站 / 返回工作台 |
| `J` / `K` | 下一帖 / 上一帖 |
| `[` / `]` | 列表上一页 / 下一页 |
| `G` / `Shift+G` | 回到顶部 / 跳到底部 |
| `R` | 刷新当前列表与帖子 |
| `Ctrl+B` / `Ctrl+I` / `Ctrl+Shift+X` | 加粗 / 斜体 / 删除线 |
| `Ctrl+Z` / `Ctrl+Y` | 编辑器撤销 / 重做 |
| `Ctrl+Enter` | 发送回复 / 发送私信 / 发布主题 / 保存修改 |
| `←` / `→` / `滚轮` / `0` | 灯箱切换图片 / 缩放 / 重置比例 |

---

## 本地构建

需要 Node.js 18+，无第三方依赖：

```bash
node scripts/build.mjs
```

构建产物位于 `dist/`：
- `dist/nodeseek-desk.user.js`（油猴脚本）
- `dist/chrome/`（Chrome MV3 解压扩展）
- `dist/firefox/`（Firefox MV3 扩展）

---

## 致谢与参考来源

- **[ruoqianfengshao/nodeseek-issue-template](https://github.com/ruoqianfengshao/nodeseek-issue-template)**（作者：`vico`）  
  参考并适配：出🐔模板、收🐔模板、剩余价值与 32 币种汇率计算器、交易状态一键切换、抽奖配置与跟踪、我的回复标记、呼叫管理。（未接入其外部共享配置 Worker 接口）
- **[Nodeseek Pro](https://greasyfork.org/zh-CN/scripts/567109-nodeseek-pro)**  
  参考思路：快捷回复、等级标记、浏览历史、Callout 等。
- **NodeSeek++ / nodeseek-sou / NS Connect / Nodeseek Pro Max / NodeSeek 增强助手**  
  参考思路：多页筛选排序、多图缩放灯箱、应用内私信视图、板块自定义排序、签名档开关、用户参考分、热榜与交易/抽奖速览、最近关闭恢复。
- **[NodeImage](https://www.nodeimage.com)**  
  粘贴 / 拖拽图片自动上传服务。

---

## 隐私与安全

- 仅在 `https://www.nodeseek.com/*` 生效，所有偏好、草稿、黑名单、备注、历史、抽奖/回复记录及可选的 NodeImage API Key 均保存在本地浏览器。
- 源码无混淆、无压缩、无远程脚本加载；仅在触发对应功能时请求 `rss.nodeseek.com`、`api.nodeimage.com`、`www.nodeimage.com` 与 `open.er-api.com`（汇率）。
- 不会绕过登录、权限校验或 Cloudflare 验证。

---

## 开源协议

[MIT License](./LICENSE)
