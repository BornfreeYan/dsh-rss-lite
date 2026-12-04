# dsh-rss-lite

DSH（DeepSeek Harness）的**轻量 RSS 订阅插件**：只负责「知道有更新」和「把内容整理进知识库」，阅读与观看交给浏览器和已有扩展。

> **状态：P1（订阅线）主体完成，已装进 `web` profile 并与 `dsh-rss` 并存运行。** 待人工确认面板外观与点击跳转。

## 它解决什么

`dsh-rss@0.12.2` 在本机订阅 YouTube 必然失败，开 Clash TUN 才恢复。根因不是代理没配，而是它把本地 DNS 解析出的 **IP 钉进了代理隧道**——本机 DNS 被污染，返回假 IP，代理于是去连一个不存在的地址。

本插件的网络层只做一件事：**CONNECT 只发域名，永不 pin IP。** 于是 DNS 污染、Fake-IP、IPv6 偏好这一整类问题同时消失，不需要 TUN。

实测证据与复现命令见 [docs/adr/0002-network-layer.md](docs/adr/0002-network-layer.md)。

## 边界

| 做什么 | 不做什么 |
| --- | --- |
| 抓订阅、去重、增量、已读、跳转 | ❌ 不做视频播放器、字幕滚动、时间戳跳转 |
| L0 摘要（订阅源自带，零请求零模型） | ❌ 不做全文阅读页、双语对照排版 |
| 给 agent 用的 10 个工具（含「读未读清单」） | ❌ 不做多端同步、不做 RSSHub 实例 |
| 按需 L1/L2 摘要（点「总结」才抓正文/字幕） | ❌ **不做知识库沉淀**（v1.3 取消，见下） |

> **为什么不做知识库沉淀。** 沉淀的目录、命名、分类、frontmatter 高度依赖个人约定，固化成模板必然众口难调；而「拿摘要 + 写文件」这两步 **agent 本来就能做**（`rsslite_summarize` 取结构化摘要，再用 agent 自己的文件工具落盘）。插件再包一层写入器，收益低、还可能往真实知识库里写脏数据。
>
> 等价用法：直接跟 agent 说「把这篇总结一下，按 61 目录的 AGENTS.md 存进去」。

一句话：**DSH 负责「知道有更新」和「整理」，浏览器负责「读」和「看」。**

## 快速开始

```bash
npm install
npm run build      # 仅在改了 src/client/** 之后需要
npm test           # 离线单测，不联网
```

装进 DSH：用 `plugin_manager` 的 `install_bundle`，目标指向本目录绝对路径。重装需要先 `remove_bundle`（link 方式安装、模块有缓存）。

## 订阅 YouTube：三种地址都能用

| 你粘什么 | 会发生什么 |
| --- | --- |
| `https://www.youtube.com/@mkbhd` | 抓频道页解析出频道 ID 与**真频道名**，再推导订阅地址（多一次页面请求） |
| `https://www.youtube.com/channel/UCBJycsmduvYEL83R_U4JriQ` | ID 就在地址里，直接推导；只为取名字抓一次页面 |
| `https://www.youtube.com/feeds/videos.xml?playlist_id=UULF…` | 原样使用；能从 `UULF` 反推频道去取名字 |
| `https://www.youtube.com/feeds/videos.xml?channel_id=UC…` | 自动换成 `UULF` 版本 |

统一落到 `…?playlist_id=UULF<频道ID去掉UC前缀>`。三点要知道：

- **手写时不要保留 `UC` 前缀**，否则 YouTube 返回 404，而错误信息里看不出原因。
- **订阅名来自频道页，不是订阅源**：UULF 播放列表的 `<title>` 永远只是 `Videos`。
- `@handle` 需要多抓一次频道页，抓不到时会明确提示改用 `/channel/UC…`。

## 订阅 X（受限，建议走 RSSHub）

支持 `https://x.com/<handle>`、`https://twitter.com/<handle>`、`@handle` 三种写法。**但 X 现在只剩一条直连路径，且限流很紧**：

| 路径 | 实测 | 用不用 |
| --- | --- | --- |
| x.com GraphQL（guest token） | `guest/activate` 200，`UserTweets` **403**（X 要浏览器生成的 `x-client-transaction-id`） | ❌ 用不了 |
| `api.fxtwitter.com` | 只返回用户资料，**没有时间线** | ✅ 只用来校验账号与取名字 |
| syndication `srv/timeline-profile` | 能用，但 **30 次 / 15 分钟 / 出口 IP** | ✅ 取条目，命中限流就降级 |

所以行为是：**账号校验通过就允许订阅；条目取不到时保留旧内容、状态标成 `degraded` 并说明是限流**，不会清空也不会判死。

> 要稳定刷 X，请用 **RSSHub** 生成的地址，它按普通 RSS 源处理，完全不受这个限流影响：
>
> ```
> https://rsshub.isrss.com/twitter/user/<handle>
> ```
>
> 实测可用的公共实例（2026-12-03，`/twitter/user/mkbhd`）：
>
> | 实例 | 结果 |
> | --- | --- |
> | `rsshub.isrss.com` | ✅ 0.8 s / 5 条（**推荐**） |
> | `rsshub.rss.tips` | ✅ 8 s / 5 条 |
> | `rsshub-balancer.virworks.moe` | ✅ 19 s / 5 条（慢） |
> | `rsshub.rssforever.com` | ❌ 503 |
> | `hub.slarker.me` | ❌ 超时 |
>
> 公共实例随时可能挂或封 X 路由，建议自建一份。

## 订阅管理

点面板右上「管理」可以：

- **删除**订阅（两步确认，会一并删掉它的条目）
- **停用 / 启用**订阅（停用的源不参与刷新）
- 看到每个源的上次检查时间、上次成功时间、上次失败原因

## 后台定时（默认关）

v1 的主路径是「打开面板时按需刷新」，所以后台定时默认**关闭**。要开就在 profile 配置里加：

```yaml
- id: rss-lite
  name: 'dsh-rss-lite'
  config:
    schedule:
      enabled: true
      intervalMinutes: 30     # 5–1440
```

开启后每轮只抓**到期**的源：失败次数越多等得越久（5 分钟起，封顶 2 小时），不会对着挂掉的源每轮都打。

## 按需总结（P4）

条目上点 **「总结」** 才会真的抓正文/字幕并调模型——抓取与摘要彻底解耦，不点就不花钱。

| 内容类型 | 素材 | 产出 |
| --- | --- | --- |
| 文章 | defuddle 抽正文（去导航/广告） | `tldr` + 3–7 条要点 + 逐字金句 |
| YouTube 视频 | InnerTube 移动端客户端取字幕（零付费 API） | 同上，金句可带时间戳 |

三条保证：

- **不许编造 URL**：输出里的链接必须能在素材里找到，否则记警告。
- **金句必须逐字**：不是原句的直接丢弃。
- **失败也部分可用**：模型不可用就退回本地抽取式摘要并标注，条目本身不丢。

**摘要语言与风格可调**——默认「中文 tldr + 原文要点/金句」，但你可以把它改成任何样子：

```yaml
- id: rss-lite
  name: 'dsh-rss-lite'
  config:
    summarize:
      language: zh          # zh | source（跟随原文）| both
      instructions: |
        只输出中文，不要出现英文句子。
        要点最多 3 条，每条不超过 40 字。
        金句最多 2 条。
      chunkChars: 8000      # 分块粒度（8000 字以内一次调用搞定）
      chunkOverlap: 300     # 相邻块重叠
      maxChunks: 8          # 最多处理几块（8×8000 = 覆盖 64k 字）
      cache: false          # 默认不缓存摘要；设 true 则同一内容在 TTL 内第二次点不花钱
      cacheTtlHours: 24     # 缓存有效期（小时），0 = 永不过期
```

> **摘要缓存默认关闭。** 摘要是「看一眼简介」，默认不落库；想要「同一内容不重复调模型」就显式设 `cache: true`。缓存只保存**成功**结果——模型失败的降级摘要永远不缓存，否则一次临时故障会被永久钉住。

`instructions` 会被拼进系统提示**末尾**，优先级最高——这是你控制摘要细节的唯一入口。

## 装完之后怎么测

1. 刷新 <http://127.0.0.1:3080>，侧栏点「更新」。
2. 点「添加」，分别试这四条，每条都应能加进来并显示条目：
   - `https://bornfreeyan.github.io/Blog/rss.xml`（普通 RSS）
   - `https://blog.cloudflare.com/rss/`（普通 RSS）
   - `https://www.youtube.com/@mkbhd`（`@handle`）
   - `https://www.youtube.com/channel/UCBJycsmduvYEL83R_U4JriQ`（频道地址）
3. 看三处：**订阅名是不是真频道名**（不该是 `Videos`）、**条目 URL 是不是 `watch?v=…`**、**点「跳转」是否在新标签页打开且没有多余的 `utm_` 参数**。
4. 让 agent 跑一遍：`rsslite_health`（不发网络）、`rsslite_check <地址>`、`rsslite_fetch name=<订阅名>`。

## 工具（带 `rsslite_` 前缀）

| 工具 | 作用 |
| --- | --- |
| `rsslite_list` | 列出订阅 |
| `rsslite_add` | 添加订阅（先抓取校验） |
| `rsslite_remove` | 删除订阅 |
| `rsslite_check` | 只校验，不写入 |
| `rsslite_fetch` | 抓取某源条目（每条都带可直开的 url） |
| `rsslite_health` | 自检，**不发网络请求** |
| `rsslite_opml_import` | 批量导入 OPML（**不联网校验**，只落库） |
| `rsslite_opml_export` | 导出 OPML 2.0（按分类分组） |

前缀是硬约束：`dsh-rss` 已占用 `rss_*`，DSH 不允许同名工具，两者要共存就只能区分前缀（见 [PRD v1.1 变更记录](docs/PRD.md)）。

## 文档

| 文件 | 内容 |
| --- | --- |
| [docs/PRD.md](docs/PRD.md) | 需求：定位、场景、功能需求、验收标准（**已冻结**，v1.1） |
| [docs/ROADMAP.md](docs/ROADMAP.md) | 阶段划分、决策门、未决问题、**P1 验收证据** |
| [docs/DESIGN-v1.md](docs/DESIGN-v1.md) | 技术方案：SQLite schema、模块划分、API、已实测的坑 |
| [docs/DETAIL.md](docs/DETAIL.md) | 插件详情页文档（用户视角：怎么用、限制、配置） |
| [docs/adr/0001](docs/adr/0001-storage-and-codebase.md) | 存储用 `node:sqlite`；不从 `dsh-rss` fork |
| [docs/adr/0002](docs/adr/0002-network-layer.md) | 网络层：域名 CONNECT，不做 DoH 回退 |
| [docs/adr/0003](docs/adr/0003-ui-surface.md) | 面板挂 `main` slot；通信走一条已鉴权路由 |
| [docs/adr/0004](docs/adr/0004-plain-esm-host.md) | Host 侧纯 ESM JS；工具用裸 JSON Schema |
| [docs/archive/PRD-v0.3.md](docs/archive/PRD-v0.3.md) | 历史方案（含完整根因诊断与字幕调研） |

## 里程碑

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| P0 | 方案冻结 | ✅ 2026-12-03 |
| P1 | 订阅线（RSS/Atom/JSON + 面板 + 6 工具） | 🟡 主体完成，待人工验收 |
| P1.5 | YouTube 适配（`@handle` 解析、真频道名、UULF 推导） | ✅ 2026-12-03 |
| P2 | X 线 + `rsslite_digest` | ✅ 2026-12-03 |
| P3 | 稳定性加固（定时、退避、OPML） | 🟡 功能完成，7 天稳定性待观察 |
| P4 | 消化线（按需摘要） | ✅ 2026-12-03 |
| ~~P5~~ | ~~归档线（知识库沉淀）~~ | ❌ v1.3 取消 |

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
