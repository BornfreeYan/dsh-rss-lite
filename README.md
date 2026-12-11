# dsh-rss-lite

DSH（DeepSeek Harness）的**轻量 RSS 阅读工作台**：订阅、读、按需总结，都在一个三栏面板里完成。

![三栏布局：导航 / 条目 / 详情](docs/assets/layout.png)

> **状态：P12，功能闭环。** 已装进 `web` profile，与 `dsh-rss` 并存运行。单测 138 项全绿。

## 它解决什么

`dsh-rss@0.12.2` 在本机订阅 YouTube 必然失败，开 Clash TUN 才恢复。根因不是代理没配，而是它把本地 DNS 解析出的 **IP 钉进了代理隧道**——本机 DNS 被污染，返回假 IP，代理于是去连一个不存在的地址。

本插件的网络层只做一件事：**CONNECT 只发域名，永不 pin IP。** 于是 DNS 污染、Fake-IP、IPv6 偏好这一整类问题同时消失，不需要 TUN。

实测证据与复现命令见 [docs/adr/0002-network-layer.md](docs/adr/0002-network-layer.md)。

## 现在能做什么

| 能力 | 说明 |
| --- | --- |
| **订阅** | RSS / Atom / JSON Feed、YouTube、X、B 站（需自备 RSSHub 实例） |
| **三栏界面** | 导航（视图 + 分类 + 来源）/ 条目列表 / 详情；中间栏宽度可拖 |
| **四种视图** | 全部 / 未读 / 已读 / 收藏；已读 = 手动标的 + 点开自动标的 |
| **正文阅读** | 内联读全文，自动加载图片，目录跳转，空图表/内嵌视频有占位说明 |
| **推文卡片** | 全文、图片、视频封面、引用推文、转推标注；长文一律回原文 |
| **按需总结** | 点「总结」才抓正文/字幕并调模型，不点不花钱；可按源追加提示词 |
| **给 agent 的工具** | 10 个 `rsslite_*`，含「读未读清单」 |
| **自动刷新** | 面板四档（关 / 1 小时 / 6 小时 / 12 小时 / 1 天），默认关 |

### 不做什么

| 不做 | 原因 |
| --- | --- |
| 视频播放器、字幕滚动、时间戳跳转 | 交给浏览器；X 视频只给 HLS，内嵌播放不值得引播放器 |
| 执行文章里的 `<script>` / `<style>` | 阅读器不承担运行第三方代码的责任（`note-diagrams` 这类交互图只提示去原文） |
| 知识库沉淀（v1.3 取消） | 「取摘要 + 写文件」agent 本来就能做，插件再包一层只会往真实知识库里写脏数据 |
| X 长文内联阅读 | 外部接口只给半截，宁可不展示也不让你读到半句话 |
| 多端同步、打包发布 | 单机自用 |

一句话：**DSH 负责「知道有更新」和「整理」，浏览器负责「看视频」和「看交互内容」。**

## 界面

```
┌──────────┬──────────────┬─────────────────────────┐
│ 视图      │ 条目列表      │ 标题 / 操作              │
│ 全部 109  │ · 标题        │ ─────────────────────── │
│ 未读  95  │   来源 · 时间  │ 摘要块（未生成时是按钮）    │
│ 已读  14  │ · 标题        │ ─────────────────────── │
│ 收藏   0  │   来源 · 时间  │ 正文（图片自动加载）       │
│          │              │                         │
│ 分类      │              │                         │
│ 所有来源  │              │                         │
│ AI       │              │                         │
│          │              │                         │
│ 来源      │              │                         │
│ 我的博客  │              │                         │
└──────────┴──────────────┴─────────────────────────┘
```

几个细节：

- **中间栏可拖**：拖动第二栏与第三栏之间的分隔线，宽度 196–1200，松手才写库，刷新后保留。
- **标题栏自动收起**：往下滚动时标题栏滑出视野，往上滚回来时再出现——多出约 70px 阅读面积。
- **点开即已读**：点开的条目会钉在列表顶部（灰色），不会因为「隐藏已读」而消失。
- **阅读区图片自动加载**：滚动到才请求（`lazy`），不传 referrer；坏图换成占位条而不是留白。

## 快速开始

```bash
npm install
npm run build      # 仅改了 src/client/** 之后需要
npm test           # 离线单测，不联网
```

装进 DSH：用 `plugin_manager` 的 `install_bundle`，目标指向本目录绝对路径。重装需要先 `remove_bundle`（link 方式安装、模块有缓存）。

## 订阅各种源

### 普通 RSS / Atom / JSON Feed

直接粘地址即可。

### YouTube：三种地址都能用

| 你粘什么 | 会发生什么 |
| --- | --- |
| `https://www.youtube.com/@mkbhd` | 抓频道页解析出频道 ID 与**真频道名**，再推导订阅地址（多一次页面请求） |
| `https://www.youtube.com/channel/UCBJycsmduvYEL83R_U4JriQ` | ID 就在地址里，直接推导；只为取名字抓一次页面 |
| `https://www.youtube.com/feeds/videos.xml?channel_id=UC…` | 自动换成 `UULF` 版本 |

统一落到 `…?playlist_id=UULF<频道ID去掉UC前缀>`。两点要知道：

- **手写时不要保留 `UC` 前缀**，否则 YouTube 返回 404，而错误信息里看不出原因。
- **订阅名来自频道页，不是订阅源**：UULF 播放列表的 `<title>` 永远只是 `Videos`。

### X：优先走 RSSHub

支持 `https://x.com/<handle>`、`https://twitter.com/<handle>`、`@handle` 三种写法。**建议先在「设置 → RSSHub」里填一个实例**，这样 X 会被当成普通 RSS 订阅：

```
你粘 x.com/AcboxLiu
  → 拼成 https://你的实例/twitter/user/AcboxLiu
  → 按普通 RSS 抓取，不碰 X 的限流
```

没配实例（或实例全失败）才退回 X 的公开 syndication 端点，它有 **30 次 / 15 分钟 / 出口 IP** 的硬限流；命中限流时保留旧内容、状态标成 `degraded`，不会清空。

> **X 刷新慢是上游的锅，不是本插件。** 公共 RSSHub 实例有自己的缓存（实测响应头 `cache-control: max-age=300`，但实际可能远超），刚发的帖子可能十几分钟都拿不到。刷新提示里的「上游最新一条：X 分钟前」就是给你判断用的——它显示的是**上游这次到底给了什么**。

### B 站：需要你自己的 RSSHub 实例

匿名请求拿不到字幕（实测 `player/v2` 与 `player/wbi/v2` 对多个视频都返回空数组），所以 B 站视频的摘要**基于视频简介**，结果里会标注「基于视频简介」。

订阅 UP 主需要实例开启了 bilibili 路由：设置里填好实例后，粘 `https://space.bilibili.com/<uid>` 即可自动转换。没配实例会直接告诉你两条路，而不是偷偷猜一个公共实例。

### 订阅管理

点右上「管理」可以：

- **停用 / 启用**：停用的源不参与刷新，条目保留可读
- **删除**：两步确认，**会一并删掉它的条目和摘要**（外键级联，实测无孤儿数据）
- 看到每个源的上次检查时间、上次成功时间、上次失败原因

## 按需总结

条目上点 **「总结」** 才会真的抓正文/字幕并调模型——抓取与摘要彻底解耦，不点就不花钱。

| 内容类型 | 素材 | 产出 |
| --- | --- | --- |
| 文章 | defuddle 抽正文（去导航/广告） | `tldr` + 3–7 条要点 + 逐字金句 |
| YouTube 视频 | InnerTube 移动端客户端取字幕（零付费 API） | 同上，金句可带时间戳 |
| 推文 | X 公开接口的推文正文（含引用内容） | 同上，没有金句时为空 |
| B 站视频 | 视频简介（匿名拿不到字幕） | 同上，标注「基于视频简介」 |

三条保证：

- **不许编造 URL**：输出里的链接必须能在素材里找到，否则记警告。
- **金句必须逐字**：不是原句的直接丢弃。
- **失败也部分可用**：模型不可用就退回本地抽取式摘要，并在输出首行标 `[DEGRADED:local]`，条目本身不丢。

## 设置

面板右上 ⚙ 打开，三段：

**显示**

- 不显示已读文章（隐藏已读，列表更短）
- 自动刷新：关闭 / 每 1 小时 / 每 6 小时 / 每 12 小时 / 每 1 天

**摘要**

- Provider / 模型（留空 = 跟随 DSH 当前模型）
- 摘要语言（中文 tldr + 原文金句 / 跟随原文 / 双语）
- 思考强度（low / medium / high）
- 全局提示词（拼进系统提示末尾，优先级最高）

**RSSHub**

- 实例地址，**可填多个**（英文逗号分隔），按顺序尝试
- 官方实例列表链接

> 摘要缓存默认关闭。想「同一内容不重复调模型」得在配置里显式开（见下）。

## 配置文件（可选）

面板里能改的都存数据库；下面这些只能写进 profile 的 `cordis.patch.yml`：

```yaml
- id: rss-lite
  name: 'dsh-rss-lite'
  config:
    items:
      retentionDays: 30        # 保留天数；收藏的条目不删
    summarize:
      cache: false             # 摘要缓存，默认关
      cacheTtlHours: 24        # 开了缓存后的有效期，0 = 永不过期
      chunkChars: 8000         # 分块粒度
      maxChunks: 8             # 最多处理几块
      instructions: |
        只输出中文，要点最多 3 条，每条不超过 40 字。
    reading:
      autoLoadImages: true     # 正文图片自动加载；设 false 退回「点击加载」
    schedule:
      enabled: false           # 初始值；面板里改过之后以数据库为准
      intervalMinutes: 1440
```

`schedule` 的两个值现在只是**首次安装时的初始值**——面板上的设置写数据库，优先级更高。

## 自动刷新

- **默认关**：主路径是「打开面板时按需刷新」。
- 面板里开：设置 → 显示 → 自动刷新，四档可选。
- 后台实现是常驻 60 秒探针：每次读数据库里的开关和间隔，决定要不要抓。改设置**即时生效**，不用重载插件。
- 只抓「到期」的源：失败次数越多等得越久（5 分钟起，封顶 2 小时），不会对着挂掉的源每轮都打。

## 工具（10 个，带 `rsslite_` 前缀）

| 工具 | 作用 | 联网 | 调模型 |
| --- | --- | --- | --- |
| `rsslite_list` | 列出订阅源（含启用状态、上次结果） | — | — |
| `rsslite_add` | 添加订阅（先抓取校验） | ✅ | — |
| `rsslite_remove` | 删除订阅（级联删条目） | — | — |
| `rsslite_check` | 只校验地址，不写库 | ✅ | — |
| `rsslite_fetch` | 抓某源条目（每行带 `id`，首行注明总数） | ✅ | — |
| `rsslite_health` | 自检：订阅数、条目数、库路径、网络策略 | ❌ | — |
| `rsslite_opml_import` | 批量导入 OPML（不联网校验） | — | — |
| `rsslite_opml_export` | 导出 OPML 2.0（按分类分组） | — | — |
| `rsslite_summarize` | 单条摘要（L1 正文 / L2 字幕） | ✅ | ✅ |
| `rsslite_inbox` | 列本地未读条目（含 L0 摘要与 `hasExcerpt`） | ❌ | — |

典型用法：直接跟 agent 说「帮我把未读的都讲讲」，它先调 `rsslite_inbox` 拿 L0 摘要（零成本），需要细节时再对具体条目调 `rsslite_summarize`。

前缀是硬约束：`dsh-rss` 已占用 `rss_*`，DSH 不允许同名工具，两者要共存就只能区分前缀（见 [PRD v1.1 变更记录](docs/PRD.md)）。

## 数据与存储

| 项 | 位置 / 数值 |
| --- | --- |
| 数据库 | `~/.dsh/storages/rss-lite/rss.db`（SQLite，schema v7） |
| 体积 | 约 140 KB / 100 条目（**不存正文**） |
| 正文 | 按需抓取，只放内存缓存，不落库 |
| 摘要 | 只在开启缓存时落库；降级结果永不缓存 |
| 保留 | 默认 30 天；`starred = 1` 的条目永不被清理 |

## 已知限制

- **X 刷新延迟取决于你的 RSSHub 实例**：公共实例的缓存策略不受我们控制。
- **X 长文（Article）不在本界面展示**：外部接口只给半截，直接引导去原文。
- **B 站字幕拿不到**：需要 `SESSDATA`，当前不做。
- **内联 SVG 图表可能丢失**：defuddle 会丢弃内联 SVG，只剩图注时我们显示说明条。
- **文章里的交互内容不运行**：`<script>` / `<style>` 一律不执行，只提示去原文。
- **Desktop profile 未验证**：只在 `web` profile 上跑过。

## 文档

| 文件 | 内容 |
| --- | --- |
| [docs/PRD.md](docs/PRD.md) | 需求：定位、场景、功能需求、验收标准（**已冻结**，v1.7） |
| [docs/ROADMAP.md](docs/ROADMAP.md) | 阶段划分、决策门、未决问题、验收证据 |
| [docs/DESIGN-v1.md](docs/DESIGN-v1.md) | 技术方案：SQLite schema、模块划分、API、已实测的坑 |
| [docs/DETAIL.md](docs/DETAIL.md) | 插件详情页文档（用户视角：怎么用、限制、配置） |
| [docs/adr/0001](docs/adr/0001-storage-and-codebase.md) | 存储用 `node:sqlite`；不从 `dsh-rss` fork |
| [docs/adr/0002](docs/adr/0002-network-layer.md) | 网络层：域名 CONNECT，不做 DoH 回退 |
| [docs/adr/0003](docs/adr/0003-ui-surface.md) | 面板挂 `main` slot；通信走一条已鉴权路由 |
| [docs/adr/0004](docs/adr/0004-plain-esm-host.md) | Host 侧纯 ESM JS；工具用裸 JSON Schema |
| [docs/archive/PRD-v0.3.md](docs/archive/PRD-v0.3.md) | 历史方案（含完整根因诊断与字幕调研） |
| [docs/proposals/links-library.md](docs/proposals/links-library.md) | **提案，未采纳**：链接库（导航 + 稍后读），含评审意见与待裁决项 |

## 里程碑

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| P0 | 方案冻结 | ✅ 2026-12-03 |
| P1 / P1.5 | 订阅线 + YouTube 适配 | ✅ |
| P2 | X 线（syndication + 限流降级） | ✅ |
| P3 | 稳定性加固（退避、OPML、错误分类） | ✅ |
| P4 | 消化线（按需摘要、缓存、降级） | ✅ |
| P5 | ~~归档线（知识库沉淀）~~ | ❌ v1.3 取消 |
| P6a | 三栏 UI + 正文内联阅读 | ✅ |
| P6i | `rsslite_inbox`：agent 能读未读清单 | ✅ |
| P7 | 图片自动加载、恢复表格、交互内容提示 | ✅ |
| P8 | X 走 RSSHub 实例；自动刷新进面板 | ✅ |
| P9 | 推文卡片（图片 / 引用）+ 刷新可见 | ✅ |
| P9b | 修黑屏（`formatTime`）+ 错误边界 | ✅ |
| P10 | 提示条可关闭；侧边栏改名 | ✅ |
| P11 | 视频卡、转推标注、内嵌媒体占位、长文拦截 | ✅ |
| P12 | 标题栏滚动收起；文档统一 | ✅ |

## 技术栈

- Host：纯 ESM JavaScript，`undici`（网络）、`fast-xml-parser`（解析）、`node:sqlite`（存储，Node 内置零依赖）
- Client：React + JSX，esbuild 打成单文件挂进 `window.__ModuleLoader__`
- 运行环境：DSH ≥ 0.2.2-rc.5 / Node ^22.19 || >=24 / Windows 10-11（web profile 已验证；Desktop 未验证）

## 开发检查

```bash
npm run verify                     # 真网络端到端
node scripts/smoke-host.mjs --net  # 假 ctx 装配 + 工具形状
node scripts/smoke-client.mjs      # 客户端产物装载契约
node scripts/check-encoding.mjs    # 编码守卫
```

> ⚠️ **不要用 shell 管道做中文文件的原位替换。** 本机 PowerShell 按本地代码页读 UTF-8，读回再写会把整份中文变成乱码，而代码仍然「语法正确」。用编辑工具改文件，提交前跑编码守卫。

## 许可

MIT
