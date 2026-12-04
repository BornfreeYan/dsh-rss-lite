# 轻量 RSS（dsh-rss-lite）

在 DSH 里订阅 RSS / Atom / JSON Feed、YouTube、X、B 站，**在一个三栏面板里读完、按需总结**，视频和交互内容交给浏览器。

## 它解决什么

`dsh-rss` 在本机订阅 YouTube 会失败，开 Clash 的 TUN 模式才恢复。根因不是没配代理，而是它把本地 DNS 解析出的 **IP 钉进了代理隧道**——本机 DNS 被污染、返回假 IP，代理于是去连一个不存在的地址。

本插件的网络层只做一件事：**CONNECT 只发域名，永不 pin IP。** DNS 污染、Fake-IP、IPv6 偏好这一整类问题因此同时消失，不需要 TUN。

## 怎么用

侧栏点 **RSS-lite** 打开面板，三栏：

```
导航（视图 + 分类 + 来源）│ 条目列表 │ 详情（摘要 + 正文）
```

- **视图**：全部 / 未读 / 已读 / 收藏。已读 = 手动标的 + 点开自动标的。
- **点开即已读**：点开的条目会钉在列表顶部（灰掉），不会因为「隐藏已读」而消失。
- **中间栏可拖**：拖第二、三栏之间的分隔线，宽度 196–1200，松手才写库，刷新后保留。
- **标题栏自动收起**：往下滚动时标题栏滑出视野，往上滚回来再出现，多出约 70px 阅读面积。
- **跳转**：用系统浏览器打开原文，URL 已去掉 `utm_*`、`fbclid`、`spm` 等跟踪参数。

## 订阅

### 普通 RSS / Atom / JSON Feed

直接粘地址。

### YouTube

| 粘这个 | 效果 |
| --- | --- |
| `https://www.youtube.com/@mkbhd` | 解析出频道 ID 与真频道名，再推导订阅地址 |
| `https://www.youtube.com/channel/UC…` | 直接推导；为了取名字抓一次频道页 |
| `https://www.youtube.com/feeds/videos.xml?channel_id=UC…` | 自动换成 `UULF` 版本，滤掉 Shorts 与直播回放 |
| `https://www.youtube.com/feeds/videos.xml?playlist_id=UULF…` | 原样使用 |

- 手写时**不要保留 `UC` 前缀**，否则 YouTube 返回 404 且看不出原因。
- 订阅名来自频道页，因为 UULF 播放列表的标题永远只是 `Videos`。

### X

支持 `https://x.com/<handle>`、`https://twitter.com/<handle>`、`@handle`。

**先在「设置 → RSSHub」里填一个实例**，X 就会被当成普通 RSS 订阅（`<实例>/twitter/user/<handle>`），完全不碰 X 的限流。

没配实例才退回 X 的公开 syndication 端点：**30 次 / 15 分钟 / 出口 IP**。命中限流时保留旧内容、标成「降级」，不会清空。

### B 站

需要你自己的 RSSHub 实例且开启了 bilibili 路由。填好实例后粘 `https://space.bilibili.com/<uid>` 即可。没配实例会直接说清两条路，而不是猜一个公共实例。

> 匿名请求拿不到 B 站字幕（实测 `player/v2`、`player/wbi/v2` 都返回空数组），所以 B 站视频的摘要**基于视频简介**，输出里会标注。

### 批量导入导出

- `rsslite_opml_export` 导出 OPML 2.0（按分类分组），可导入 Feedly / Inoreader / NetNewsWire。
- `rsslite_opml_import` 传入 OPML 正文批量导入。**不联网校验**：只落库，条目等第一次刷新再抓。

## 阅读

正文在第三栏内联阅读：

- **图片自动加载**：滚动到才请求（`lazy`），不传 referrer；坏图换成占位条。想改回「点击加载」就设 `reading.autoLoadImages: false`。
- **目录**：正文里有两个以上标题时出现「目录」按钮，点击跳转。
- **表格、图注**：正常渲染。
- **只剩图注的空图表**：显示一条说明 + 「打开原文」，而不是让你以为图加载失败。
- **内嵌视频**（YouTube / B 站 / `<video>`）：换成「缩略图 + 去原页面观看」的块。**不内嵌播放器。**
- **交互内容**（`<script>` / `<style>`，例如笔记里的小组件）：不执行，显示提示条 + 「打开原文」。
- **纯文本正文**：自动改用 Markdown 渲染，避免整篇被折叠成一段。

### 推文卡片

X 的帖子在第三栏显示成卡片，而不是「抽不到正文」：

- 作者、时间、全文
- 图片（自动加载）
- **视频**：封面 + 时长 + 「在 X 上观看视频」
- **引用推文**：内嵌小卡片，整块可点，跳到原推
- **转推**：顶部标注「转推自 @某人」
- **长文（Article）**：**不在本界面展示**，直接给出「打开原文」

## 按需总结

条目上点「总结」才会抓正文/字幕并调模型。

| 内容 | 素材 | 备注 |
| --- | --- | --- |
| 文章 | defuddle 抽正文 | `tldr` + 要点 + 逐字金句 |
| YouTube | InnerTube 字幕（零付费 API） | 金句带时间戳 |
| 推文 | X 公开接口的推文正文（含引用） | 无金句时为空 |
| B 站 | 视频简介 | 标注「基于视频简介」 |

- **不许编造 URL**，**金句必须逐字**，否则丢弃。
- 模型不可用会退回本地抽取式摘要，输出首行标 `[DEGRADED:local]`，条目不会消失。
- **摘要默认不缓存**：每次点都重新生成。想省钱设 `summarize.cache: true`，同一内容在 `cacheTtlHours`（默认 24 小时）内第二次点不再调模型；失败的降级结果永远不缓存。

## 设置

面板右上 ⚙，三段：

**显示**：不显示已读文章；自动刷新（关 / 1 小时 / 6 小时 / 12 小时 / 1 天）。

**摘要**：Provider / 模型（留空 = 跟随 DSH 当前模型）、摘要语言、思考强度、全局提示词。

**RSSHub**：实例地址，**可填多个**（英文逗号分隔），按顺序尝试；旁边有官方实例列表链接。

## 配置文件（可选）

面板里能改的都存数据库；下面这些只能写进 profile 的 `cordis.patch.yml`：

```yaml
- id: rss-lite
  name: 'dsh-rss-lite'
  config:
    network:
      mode: system            # off | system | manual
      timeoutMs: 20000
      maxBodyBytes: 5242880
    items:
      excerptMaxChars: 120    # L0 摘要截断长度（20–600）
      retentionDays: 30       # 0 = 不清理
      pageSize: 100
    summarize:
      cache: false
      cacheTtlHours: 24
      instructions: |
        只输出中文，要点最多 3 条。
    reading:
      autoLoadImages: true    # false 则退回「点击加载图片」
    schedule:
      enabled: false          # 初始值；面板改过之后以数据库为准
      intervalMinutes: 1440
```

`mode: system` 读 Windows 系统代理（注册表 `Internet Settings`）；没有系统代理时回退到 `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY` 环境变量。

## 自动刷新

- 默认**关闭**，主路径是「打开面板时按需刷新」。
- 面板里开，四档：关 / 1 小时 / 6 小时 / 12 小时 / 1 天。
- 后台是常驻 60 秒探针，每次读数据库里的设置，**改完即时生效**，不用重载插件。
- 只抓「到期」的源：失败次数越多等得越久（5 分钟起，封顶 2 小时）。

## 订阅管理

右上「管理」里可以：

- **停用 / 启用**：停用的源不参与刷新，条目保留可读。
- **删除**：两步确认，**会一并删掉它的条目和摘要**（外键级联）。
- 查看每个源的上次检查、上次成功与上次失败原因。

## 数据与保留策略

- 数据在 `$DSH_HOME/storages/rss-lite/rss.db`（单个 SQLite 文件，用 Node 内置 `node:sqlite`，零原生依赖，schema v7）。
- 只存标题、链接、时间、来源自带摘要（L0）、已读/收藏状态。**正文不落库**，只在内存里缓存。
- 默认保留最近 30 天（`items.retentionDays` 可调，`0` 表示不清理）；**收藏的条目不会被清理**。
- 约 140 KB / 100 条目。

## 工具（10 个，带 `rsslite_` 前缀）

| 工具 | 作用 |
| --- | --- |
| `rsslite_list` | 列出订阅源 |
| `rsslite_add` | 添加订阅（先抓取校验） |
| `rsslite_remove` | 删除订阅（级联删条目） |
| `rsslite_check` | 只校验，不写入 |
| `rsslite_fetch` | 抓某源条目（每行带 `id` 与总数） |
| `rsslite_health` | 自检，**不发网络请求** |
| `rsslite_opml_import` | 批量导入 OPML（不联网校验） |
| `rsslite_opml_export` | 导出 OPML 2.0 |
| `rsslite_summarize` | 单条摘要（L1 正文 / L2 字幕） |
| `rsslite_inbox` | 列本地未读条目（含 L0 摘要，不联网） |

> 工具名带 `rsslite_` 前缀，是因为 `dsh-rss` 已占用 `rss_*`，DSH 不允许重名。两个插件的数据互不相通，可以并存。

## 已知限制

- **X 刷新延迟取决于你的 RSSHub 实例**：公共实例的缓存不受我们控制。刷新提示里的「上游最新一条」就是判断依据。
- **X 长文不在本界面展示**：外部接口只给半截。
- **B 站字幕拿不到**：需要 `SESSDATA`，当前不做。
- **内联 SVG 图表可能丢失**：抽取器会丢弃 SVG，只剩图注时显示说明条。
- **文章里的交互内容不运行**：`<script>` / `<style>` 一律不执行。
- 不支持需要登录 / Cookie 的源（会明确报「需要登录」）。
- 需要 Node ^22.19 或 >=24（`node:sqlite`）。**已验证 web profile；Desktop（Electron）未验证。**

## 开发

```bash
npm install
npm run build      # 只在改了 src/client/** 之后需要
npm test           # 离线单测（不联网）
npm run verify     # 真网络端到端（会真的抓几个公开源）
node scripts/smoke-host.mjs --net   # 假 ctx 装配 + 工具形状
node scripts/smoke-client.mjs       # 客户端产物装载契约
node scripts/check-encoding.mjs     # 编码守卫
```

改完代码若要重装：`plugin_manager` 的 `remove_bundle` → `install_bundle`（link 方式安装，模块有缓存，直接重装会 `already-installed`）。

> ⚠️ **不要用 shell 管道做中文文件的原位替换。** 本机 PowerShell 的 `Get-Content` 会按本地代码页读 UTF-8 文件，读回再写就会把整份中文变成乱码，而代码仍然「语法正确」。用编辑工具改文件，并在提交前跑 `check-encoding.mjs`。

## 许可

MIT
