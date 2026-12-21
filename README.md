# NodeSeek Desk

将 NodeSeek (`https://www.nodeseek.com`) 升级为极简、流畅、无干扰的三栏工作台界面，支持 **油猴脚本（Tampermonkey / Violentmonkey）**、**Chrome MV3 扩展**、**Firefox MV3 扩展**，并可随时一键切回原站。

## 一键安装

### 油猴脚本（推荐）
先安装 [Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)，然后点击下方直链即可一键导入：

- **[点击一键安装 `nodeseek-desk.user.js`](https://raw.githubusercontent.com/fengbule/nodeseek-desk/main/dist/nodeseek-desk.user.js)**

### 浏览器扩展（MV3）
- **Chrome**：下载仓库后打开 `chrome://extensions/` → 开启「开发者模式」→ 「加载已解压的扩展程序」→ 选择 `dist/chrome/`。
- **Firefox**：打开 `about:debugging#/runtime/this-firefox` → 「临时载入附加组件」→ 选择 `dist/firefox/manifest.json`。

## 主要功能

- **极简三栏布局**：可折叠侧边栏 + 可折叠/拖拽调宽的帖子列表（双击重置宽度）+ 无边框沉浸阅读流；支持 `Warm Charcoal` / `Obsidian` / `Warm Paper` / `Cool Mist` 四套配色与紧凑/标准/宽松排版密度。
- **无缝加载**：`document-start` 同步注入同色遮罩，刷新不闪原站；自动跳过登录、注册、2FA 与 Cloudflare 验证页面。
- **完整原站板块**：`广场 / 日常 / 技术 / 情报 / 测评 / 交易 / 拼车 / 推广 / 生活 / Dev / 贴图 / 曝光 / 内版 / 沙盒`。
- **发帖 / 编辑 / 回复增强**：
  - 编辑 / 预览 / 分栏对照实时预览 + 全屏写作 + 实时字数统计；
  - 16 项 Markdown 工具栏（加粗、斜体、删除线、标题循环、无序/有序列表、引用、Callout、超链接、行内代码、代码块、表格、分割线、撤销、重做、清除格式），支持选中包裹/二次取消及独立 80 步撤销重做栈；
  - 支持 **NodeImage 免配置自动粘贴 / 拖拽传图**（复用登录态自动获取 API Key，也可在设置中手动填写）；
  - 支持 **原站原生表情短代码**（`:ac01:` / `:xhj003:` / `:yct001:`）及 Emoji、颜文字、自定义贴图，预览与原站一致。
- **互动与个人中心**：
  - 主楼 `#0` 与所有评论均支持加鸡腿、赞同、反对、计数回显、复制直链、引用回复；支持收藏人数显示与同步；
  - 列表项与详情页展示浏览量（小眼睛）、评论数与时间；帖子内支持搜本帖与快捷跳页；
  - 列表/评论/通知点击作者即可弹出资料浮窗，点击主题/评论数字卡直达TA的主页（主题、评论、独立简介 Tab 支持 GFM 表格）；
  - 通知中心（回复 / `@我` / 私信）已读同步与未读徽章；
  - 官方收藏支持标题/正文搜索与本地缓存。
- **自动化与效率工具**：
  - 每日后台自动签到（双段切换：`固定 +5` / `随机`）+ 签到日志；
  - 关键词屏蔽（折叠/隐藏）、高亮、用户拉黑、特别关注备注、浏览历史、配置 JSON 导入/导出；
  - **交易与社区工具**（可按需在设置中单独开关）：
    - **出🐔模板**：单机/多机表单、文本/表格双格式、剩余价值 + 实时汇率换算、交易标签、TG 记忆、重新编辑自动还原、本地 Canvas 剩余价值卡片（支持下载 PNG 或上传至 NodeImage）；
    - **收🐔模板**：轻量收购帖表单、6 种收购方式、交易标签与标题字段自选；
    - **价值计算器**：独立剩余价值 & 32 币种实时汇率换算（`open.er-api.com`，6 小时本地缓存）；
    - **交易状态切换**：自己发布的交易帖 `#0` 楼旁一键标记「已出 / 不出了 / 已收 / 不收了」；
    - **抽奖配置 & 跟踪**：发帖插入官方开奖模板并自动补全开奖链接、跟踪发起/参与的抽奖、到点一键改标题 `【已开奖】` 并 `@` 中奖人；
    - **我的回复标记**：列表页标记「已回」，帖子页显示自己的回复楼层直达；
    - **呼叫管理**：编辑器内快捷 `@admin` 下拉菜单；
  - **智能图床防盗链**：仅对已知拦截来源的 CDN 使用 `no-referrer`，个人图床与防盗链图床默认使用 `origin`，加载失败自动切换策略重试一次；
  - 内嵌 `nsapp://vote?id=...` 交互式投票卡片（对齐原站 `vote_item_id` 与 `x-dynamic-sign` 契约）；
  - 私信/系统通知 Markdown 链接渲染与一键跳转原帖楼层；
  - 自动解包 `/jump?to=...` 外链并跳过 `/jump` 页面接管；
  - NQ / 评测报告 16/256/TrueColor ANSI 彩色合并渲染与折叠 + 轻量代码高亮；
  - RSS 关键词蹲鸡桌面通知。

## 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl+K` | 全局搜索/命令（编辑器聚焦时为插入链接） |
| `Alt+L` | 收起 / 展开中间列表 |
| `Alt+N` | 新建主题 |
| `Alt+O` | 切回原站 / 返回工作台 |
| `J` / `K` | 切换下一帖 / 上一帖 |
| `[` / `]` | 列表上一页 / 下一页 |
| `G` / `Shift+G` | 回到顶部 / 跳到底部 |
| `R` | 刷新当前列表与帖子 |
| `Ctrl+B` / `Ctrl+I` / `Ctrl+Shift+X` | 加粗 / 斜体 / 删除线 |
| `Ctrl+Z` / `Ctrl+Y` | 编辑器撤销 / 重做 |
| `Ctrl+Enter` | 发送回复 / 发布主题 / 保存修改 |

## 构建

需要 Node.js 18+，无第三方依赖：

```bash
node scripts/build.mjs
```

构建产物位于 `dist/`：
- `dist/nodeseek-desk.user.js`（油猴脚本）
- `dist/chrome/`（Chrome MV3 解压扩展）
- `dist/firefox/`（Firefox MV3 扩展）

## 致谢与参考来源

- **[ruoqianfengshao/nodeseek-issue-template](https://github.com/ruoqianfengshao/nodeseek-issue-template)**（作者：`vico`）
  - 本项目参考并适配了其中的：出🐔模板、收🐔模板、剩余价值与 32 币种实时汇率计算器、交易状态一键切换、抽奖配置与跟踪、我的回复标记及呼叫管理功能。未接入其外部共享配置 Worker 接口（`nsit-machine-catalog`）。
- **[Nodeseek Pro](https://greasyfork.org/zh-CN/scripts/567109-nodeseek-pro)**
  - 部分论坛交互增强思路（快捷回复、等级标记、阅读历史、Callout 等）参考自此脚本。
- **[NodeImage](https://www.nodeimage.com)**
  - 粘贴/拖拽图片自动上传服务接入。

## 隐私与安全声明

- 仅在 `https://www.nodeseek.com/*` 生效，所有偏好、草稿、黑名单、备注、历史记录、抽奖/回复记录及可选的 NodeImage API Key 均保存在用户浏览器本地。
- 脚本源码无混淆、无压缩、无远程脚本加载；仅在用户主动触发相关功能时请求 `rss.nodeseek.com`、`api.nodeimage.com`、`www.nodeimage.com` 及 `open.er-api.com`（汇率换算）。
- 不会绕过登录、权限校验或 Cloudflare 验证。

## 开源协议

[MIT License](./LICENSE)
