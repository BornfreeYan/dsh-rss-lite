# PRD：dsh-rss-lite —— DSH 轻量 RSS 订阅插件

| 项 | 内容 |
| --- | --- |
| 版本 | v0.3（确定定位：订阅与消化解耦，改名 `dsh-rss-lite`） |
| 日期 | 2026-12-02 |
| 状态 | 方案基本成型，待细化后交给开发 agent |
| 作者 | 用户 × lead agent |
| 目标运行环境 | DSH 0.2.2-rc.5 / Windows 10-11 / Node 22+ |

> 本文件是**方案草案**，用于跨会话对齐。开发将在独立目录另开 agent 进行。
>
> **v0.3 变更**：确立「订阅与消化解耦」为地基（§2.1）；明确**不在 DSH 内做播放/字幕跳转**，交给浏览器扩展；摘要改为 **L0/L1/L2 三级按需**；插件定名 **`dsh-rss-lite`**；里程碑重排为「订阅线 → 消化线 → 归档线」。
>
> **v0.2 变更**：核实并纳入 `obsidian-clipper` / `defuddle` / `subcast` 三个参考；新增 §1.5（字幕获取方案，**可零成本**）；修正 FR-5、§5.3.1、§7、§8、附录 B/C。

---

## 1. 背景与问题

### 1.1 现状

用户已安装 `dsh-rss@0.12.2`（官方生态插件），目标是订阅博客、YouTube、X 的内容更新。实测遇到硬性阻断：

- **YouTube 频道订阅失败**，报错 `抓取失败：fetch failed`，提示「检查网络与代理连接；也可在 dsh-rss 配置中指定 proxyUrl」。
- 开启 Clash Verge 的 **TUN 模式**后恢复正常，可以看到更新、可以点击最近几篇视频链接。
- 但用户**不希望长期开 TUN**（会接管全局网络、影响其他软件、增加排障成本）。

同时，`dsh-rss` 的能力边界也不满足需求：它只是一个**订阅阅读器**，没有摘要、没有字幕提取、没有知识库沉淀。

### 1.2 已完成的根因诊断（关键，直接决定架构）

这不是「没配代理」的问题。实测证据：

**实验一：同一代理下，按域名 vs 按固定 IP 建隧道**

| 测试 | 做法 | 结果 |
| --- | --- | --- |
| A | `ProxyAgent` 按**域名**发 CONNECT，让代理自己解析 | ✅ HTTP 200，26652 字节 |
| B | 把系统 DNS 解析出的 IP 钉进 CONNECT 隧道（dsh-rss 当前做法） | ❌ `UND_ERR_CONNECT_TIMEOUT` |

**实验二：DNS 污染验证**

| 解析途径 | `youtube.com` 返回 |
| --- | --- |
| 路由器 `192.168.0.1` | `185.45.5.35` ❌ |
| 阿里 `223.5.5.5` | `104.244.42.197` ❌（Twitter 的 IP） |
| 腾讯 `119.29.29.29` | `31.13.92.37` ❌（Facebook 的 IP） |
| 明文 `8.8.8.8` | `185.45.5.35` ❌ |
| Cloudflare DoH（走代理查询） | `142.251.210.142` ✅ **真实地址** |

**实验三：把真实 IP 喂给同样的隧道**

```
真实IP 142.251.210.142 => 200 长度 26652   ✅
```

**实验四：模拟 Fake-IP（TUN 模式的 DNS 表现）跑完整插件流程**

```
fake-ip 模拟成功！XML 长度: 26652 | 含 <entry>: true   ✅
```

**结论**：
1. 代理本身完全正常，问题在于**本机 DNS 被污染**，返回了假 IP。
2. `dsh-rss` 的设计是「先本地解析 → 校验是公网地址 → 把这个 IP 钉进代理隧道」。假 IP 也是「公网地址」，通过了校验，于是代理被要求去连一个错误 IP，必然超时。
3. 因此**在这个场景下配 `proxyUrl` 毫无作用**（实验 B 用的就是显式代理）。错误提示具有误导性。
4. TUN 之所以能修好，是因为 TUN 让系统 DNS 返回 `198.18.x` 的 Fake-IP，触发了 `dsh-rss` 的 DoH 回退分支。
5. `dsh-rss` 对**未被污染的站点完全正常**（实测 Cloudflare Blog：`订阅源可用，共 20 条`）。

**由此得到本产品的第一条核心设计原则**：

> **走代理时，CONNECT 只发域名，永远不把本地解析的 IP 钉进隧道。让代理去解析。**
>
> 这样 DNS 污染、Fake-IP、IPv6 偏好等一整类问题会同时消失，也不需要 TUN。

这也是 MrRSS 能「设个端口、不开 TUN 就能看 YouTube」的原因——它是 Go + `net/http`，代理走的是标准的域名 CONNECT。

### 1.3 参考产品的取舍

| 产品 | 强项 | 缺口 |
| --- | --- | --- |
| `dsh-rss` | 订阅管理 / OPML / 解析器 / 画报 UI 成熟 | 网络层钉 IP；无摘要；无字幕；无知识库 |
| `dsh-daily-brief` | **X 支持扎实**（syndication + GraphQL UserTweets + 官方博客兜底）；YouTube/B站/博客采集器齐全 | 新闻被折叠成纯文本要点，**故意不挂链接**；只有一张弹窗卡片；AI 润色靠 headless CLI 很脆 |
| MrRSS | 代理模式正确；支持 XPath/脚本/newsletter 自定义源；带 AI 翻译摘要；有本地 REST API | 独立 Go 桌面应用，不是 DSH 插件，无法直接联动知识库 |
| youtube-digest | 字幕 → 双语 → 章节概览 + 时间戳金句 + 划词解释的**提示词范式** | Chrome 扩展；字幕依赖 Supadata 第三方 API（付费、有配额） |
| bilibili-digest | B 站官方字幕接口；**长视频分块 + 重叠上下文**的概览生成；时间戳章节 | Chrome 扩展；只管 B 站 |
| **obsidian-clipper** | 浏览器一键剪藏网页/YouTube 到 Markdown；**内嵌 defuddle 提取正文与字幕** | MIT；是浏览器扩展，靠人工点，不能自动订阅 |
| **defuddle** | **纯 JS 的正文抽取 + YouTube/B站字幕提取**（详见 §1.5） | 只是库，不含订阅/调度/摘要 |
| **subcast** | YouTube/播客订阅 + **官方字幕（InnerTube 移动端多客户端回退）** + AI 导读/问答 + 时间戳 | AGPL-3.0（**不可抄代码**）；Tauri 桌面应用；本机 ASR 不在本次范围 |

**本产品的定位**：取 `dsh-rss` 的骨架与 UI、`dsh-daily-brief` 的 X 采集、MrRSS 的代理正确性、`defuddle` 的正文/字幕提取、两个 digest 的摘要范式与 subcast 的导读结构，补上**知识库沉淀**这一 DSH 独有能力。

### 1.4 字幕获取：本轮最重要的技术发现

用户原猜测「obsidian-clipper 能存字幕也许和我本地有 defuddle 有关」——**方向完全正确**，但机制要说准：

- 起作用的是 **`defuddle` 这个库本身**（kepano 维护，**MIT**，npm `defuddle@0.19.13`），不是本地那个 defuddle skill/CLI。Web Clipper 把 defuddle 打包进了扩展，所以点一下就能拿到字幕。
- defuddle 内有 `src/extractors/youtube.ts` 与 `src/utils/transcript.ts`，且 `TRANSCRIPT_SITES = ['bilibili', 'youtube']`——**YouTube 与 B 站都支持**。

**具体做法：两条并行路径，谁先成功用谁**

1. **内联路径**：从已拿到的页面 HTML 里直接读 `playerResponse.captions.playerCaptionsTracklistRenderer.captionTracks`，取 `baseUrl` 抓字幕 XML。**不需要任何 API**。
2. **InnerTube 路径**：POST `https://www.youtube.com/youtubei/v1/player?prettyPrint=false`，带 **Android 客户端上下文**（`clientName: ANDROID`、`clientVersion: 20.10.38`、`androidSdkVersion: 34`），拿到新鲜的 captionTracks，再抓 `baseUrl`。

要点：

- **不需要 API Key、不需要付费、不需要登录 Cookie**。
- 选轨逻辑：优先默认音轨对应的轨；**人工字幕优先于 ASR**（`kind !== 'asr'`）；支持语言偏好。
- 字幕 XML 解析成 `{ start, text }` 段落，再按章节信息插入小标题。
- 超时很短（4 秒），失败静默返回 undefined——**「字幕拿不到不阻断整条内容」**这个降级设计值得直接抄。

**subcast 用的是同一套思路**，但更进一步。它的源码开头注释写得很直白：

> *"YouTube captions without the viewer's cookies: ask InnerTube's player endpoint as a mobile client (the same route as youtube-transcript-api and yt-dlp, ported from qiaomu-clipper), then fetch the chosen track."*

值得借鉴的两个工程细节：

- **多客户端回退**：`ANDROID (20.10.38)` → `IOS (20.10.3)` → `ANDROID_VR (1.60.19)`，一个被封就换下一个。
- **客户端列表可远程覆盖**（`set_clients`）：Google 改版本号时不必发新版本，下发一个 JSON 就能救活。
- 明确跳过需要 token 的字幕轨：*"Token-gated tracks need the web player's proof; skip them."*

**对方案的影响（重要）**

| 原计划 | 修正后 |
| --- | --- |
| YouTube 字幕：innertube → yt-dlp → Supadata | **InnerTube 移动端多客户端** 为主；yt-dlp 为兜底；Supadata 降为「可选、需自备 Key」 |
| B 站字幕需单独实现 | defuddle 已支持，顺带解决 |
| 可能要为字幕付费 | **默认零成本** |

用户对 youtube-digest 的记忆也准确：它确实依赖 **Supadata** 这个第三方服务，bring-your-own-key、不含赠送额度，属于**付费且有配额**的方案。

**顺带一个订阅细节**：subcast 的 YouTube 频道订阅不用 `channel_id=`，而是

```
https://www.youtube.com/feeds/videos.xml?playlist_id=UULF{channel_id 去掉 "UC" 前缀}
```

`UULF` 是该频道的「上传」播放列表，只含长视频，**能过滤掉 Shorts 与直播回放**。建议作为默认，`channel_id=` 作为备选。

---

## 2. 产品定位与设计原则

### 2.1 核心原则：订阅与消化解耦（v0.3，本项目的地基）

一句话：

> **DSH 负责「知道有更新」和「把内容整理进知识库」；「读」与「看」交给浏览器和已有的浏览器扩展。**

这不是偷懒，是分工正确：

| 环节 | 谁最擅长 | 取舍 |
| --- | --- | --- |
| 抓订阅、去重、增量、定时 | DSH（本地常驻、可调度、有工具） | ✅ 自己做，且做稳 |
| 视频播放、字幕滚动、时间戳跳转、划词解释 | 浏览器扩展（youtube-digest / bilibili-digest 已成熟） | ❌ **不在 DSH 重造** |
| 全文精读、双语对照、长文排版 | 浏览器（阅读体验天然更好） | ❌ **不在 DSH 重造** |
| 摘要、按你的规范归档、给 agent 用 | DSH（能调模型、能写文件、懂你的库） | ✅ 自己做，这才是差异化 |

**推论一：v1 不抓字幕，也不抓正文。**
订阅层只消费 RSS/Atom 自带的标题、摘要、时间、链接。零额外请求、零解析风险、零模型成本。这让 v1 又快又稳。

**推论二：消化是「按需」的，不是「每次抓取都做」。**
用户点「总结」或「归档」时才去抓正文/字幕。**抓取频率与摘要频率解耦**，成本和失败面都小。

**推论三：`url` 是产品契约的枢纽。**
订阅层唯一的硬承诺是「给出一个正确、干净、能直接打开的 URL」。剩下的事由用户或浏览器扩展接走。因此 URL 规范化（去跟踪参数、canonical 化）是**一级需求**，不是打磨项。

### 2.2 三条产品线，按顺序落地

| 线 | 内容 | 优先级 |
| --- | --- | --- |
| **订阅线** | 抓得到、去得重、跳得对、不炸 | v1（必须稳） |
| **消化线** | 想总结时才抓正文/字幕，产出结构化摘要 | v2（按需） |
| **归档线** | 按目录下的 `AGENTS.md` 或用户提示词整理进知识库 | v3 |

三条线通过一个稳定的 `Item` 契约连接，**可以独立开发、独立验收、独立放弃**。

### 2.3 目标（必须达成）

| 编号 | 目标 | 验收方式 |
| --- | --- | --- |
| G1 | **不开 TUN** 也能稳定抓取 YouTube / X / 个人博客 | 关闭 TUN、仅开系统代理，抓取成功 |
| G2 | 每条条目有**可点击跳转原文**的入口，URL 干净可直开 | 点击在系统浏览器打开正确 URL，无跟踪参数 |
| G3 | 条目列表**一眼可读**：标题 + 时间 + 来源 + 一句摘要 | 摘要来自订阅源自带摘要，**不额外抓取** |
| G4 | 能对单条内容**按需**生成摘要（文章取正文，视频取字幕） | 点「总结」后产出结构化摘要 |
| G5 | 一键**沉淀到知识库**指定目录，遵循目录既有格式 | 生成 .md，首行 URL|
| G6 | 与 DSH **Agent 联动**：agent 可调用工具 | 工具可在对话中被调用成功 |

### 2.4 明确不做（非目标）

- ❌ **不在 DSH 内做视频播放器、字幕滚动同步、时间戳跳转。** 这些交给浏览器与已有扩展（理由见 §2.1）。
- ❌ **不在 DSH 内做全文阅读页 / 双语对照排版。** 点开浏览器读，体验更好。
- ❌ **v1 不做字幕抓取、不做正文抓取、不做任何 LLM 调用。**
- ❌ 暂时不做手机端、不做多端同步。
- ❌ 不替代 RSSHub、不内置 RSSHub 实例（只把 RSSHub 生成的地址当普通源）。
- ❌ 不做全文离线归档（只存摘要与元数据，正文按需抓取）。
- ❌ 不修改知识库的 `state` / `date` / `publish` 字段，不写任务清单。

### 2.5 分阶段目标

- **v1（订阅线）**：G1 + G2 + G3 + G6 基础工具 —— **只做订阅，且做稳**
- **v2（消化线）**：G4（按需摘要，文章优先，视频其次）
- **v3（归档线）**：G5 + 通知 + B 站

### 2.6 如果对浏览器扩展不满意怎么办（配套路线）

用户提出：**「youtube-digest 字幕要钱，那直接改造它再打包自用」**——这是对的方向，但它是**独立项目**，不并入本插件：

| 做法 | 说明 |
| --- | --- |
| fork `youtube-digest`（MIT） | 把 Supadata 换成本地拿字幕的方案（见 §1.5 的 InnerTube 移动端），成本归零 |
| fork `bilibili-digest`（MIT） | 已用 B 站官方接口，通常无需改 |
| 二者都可自打包为 Chrome/Edge 未打包扩展 | 自用足够 |

**边界**：本插件负责「把 URL 递出去」，扩展负责「把 URL 变成可读内容」。两者通过 URL 解耦，互不依赖，也互不阻塞。

---

## 3. 用户场景

### 场景 A：早晨扫一遍更新（v1 主路径，最高频）

1. 打开 DSH，侧栏面板显示「自上次查看以来」的条目列表。
2. 每条一行：来源图标 · 标题 · 时间 · **一句摘要（L0，来自订阅源）** · `跳转` 按钮。
3. 点 `跳转` → **系统浏览器**打开原文/视频。
4. 不感兴趣的直接「标记已读」。

> 这是 v1 的唯一必须体验。它不调用任何模型，也不额外抓网页——所以快、稳、免费。

### 场景 B：视频要「看」，不要「在 DSH 里看」（v1）

1. 订阅的 YouTube 频道更新，列表出现新条目。
2. 点 `跳转` → 浏览器打开视频页。
3. 想双语字幕/时间戳/划词解释 → 用已装的 **youtube-digest** 扩展（或自建的改造版）。
4. DSH **不参与**播放、不参与字幕同步。

### 场景 C：这篇文章想留个总结（v2，按需）

1. 在条目上点 `总结`。
2. 插件这时才抓正文 → defuddle 抽取 → LLM 产出 `tldr + 要点 + 金句`。
3. 结果缓存在本地，下次打开不再重复生成。
4. 不满意就点 `跳转` 自己读原文——**总结是锦上添花，不是替代**。

### 场景 D：把这个视频总结一下（v2，按需）

1. 在视频条目上点 `总结`。
2. 插件这时才去拿字幕（InnerTube，零成本）→ 分块 → 产出「章节 + 金句」。
3. 概览是**纯文本**，没有播放器、没有进度条、没有点击跳时间点——想跳时间点请去浏览器扩展。

### 场景 E：把一篇好文章存进知识库（v3）

1. 在条目上点 `沉淀`。
2. 插件按配置的目录模板写到 `6 Info/60 Raw/RSS-archive/<来源名>/<标题>.md`，首行 URL，正文是摘要。
3. 若目标目录有 `AGENTS.md`，按其中规范整理；也支持用户临时输入提示词。
4. 默认不写 frontmatter（`N0 Raw` 规则）。
5. DSH 里弹一条提示：「已沉淀：《标题》→ 路径」。

### 场景 F：让 agent 干活（v2/v3）

用户：「把今天更新的三篇都总结一下，然后按 61 目录的 AGENTS.md 沉淀进去」
→ agent 调 `rss_digest` 取条目 → 调 `rss_summarize` 逐条 → 调 `kb_ingest` 写入。

---

## 4. 功能需求

### FR-1 订阅管理（v1）

- 支持添加/删除/启停订阅，字段：`url`、`name`、`category`、`enabled`、`sourceType`（自动识别或手动指定）。
- OPML 导入/导出。
- 添加前先抓取校验，失败给出**具体原因**（不复用「检查网络与代理」这种误导性文案）。
- 重复 URL 去重。

### FR-2 网络层（v1，核心）

四种模式，**全局默认 + 每源覆盖**：

| 模式 | 行为 |
| --- | --- |
| `off` | 直连；保留「解析结果必须是公网地址」的安全校验 |
| `system` | 读 Windows 手动代理（注册表），**CONNECT 只发域名** |
| `manual` | 用配置的 `proxyUrl`，**CONNECT 只发域名** |
| `direct-per-source` | 特定源强制直连（如国内 RSSHub 实例） |

要求：

- **禁止把本地 DNS 结果钉进代理隧道**（这是本项目要修的核心缺陷）。
- 直连模式下若检测到 Fake-IP（`198.18.0.0/15`），提示改代理或走 DoH，而不是直接失败。
- 超时、重定向、UA、响应体积上限均可配。
- 错误信息分级：DNS 污染 / 代理拒绝 / TLS / 目标返回非 XML / 需登录，**分别给不同文案和修复建议**。

### FR-3 条目与跳转（v1）

- 条目字段：`id`、`feedId`、`title`、`url`、`publishedAt`、`author`、`excerpt`（订阅源自带）、`content`（可选，按需）、`summary`（可选，分级）、`read`、`archived`。
- **`url` 必须始终保留并渲染为可点击链接**，任何折叠/摘要逻辑都不得丢掉它。
- **URL 规范化（一级需求）**：去掉 `utm_*`、`fbclid`、`gclid`、`ref`、`spm` 等跟踪参数；优先用 RSS 的 `<link>` 或 `<guid isPermaLink="true">`；YouTube 统一成 `youtube.com/watch?v=<id>` 或 `youtu.be/<id>`。
- **点击行为**：用系统默认浏览器打开（`shell.openExternal` 语义），不在 DSH 内嵌；打开后条目标记「已打开/已读」（可配置是否自动标记）。
- 支持「标记已读 / 未读 / 收藏」。
- 增量抓取：用条目 guid/id 去重，游标持久化。

### FR-4 摘要：三级递进，越往后越贵（v1 只做 L0）

**这是「订阅与消化解耦」落到功能上的具体形态。**

| 级别 | 触发时机 | 数据来源 | 成本 | 阶段 |
| --- | --- | --- | --- | --- |
| **L0 摘要** | 抓取时自动 | **订阅源自带的 `description`/`summary`**，可能截断 | 零请求、零模型 | **v1** |
| **L1 正文摘要** | 用户点「总结」 | 抓网页 → 正文抽取（defuddle）→ LLM | 1 请求 + 1 次模型 | v2 |
| **L2 字幕摘要** | 用户点「总结」（视频） | 抓字幕（见 FR-5）→ 分块 → LLM | 1~3 请求 + 多次模型 | v2 |

要点：

- **L0 是 v1 的默认体验**：列表里每行一句，来自 RSS 自带摘要，不做任何额外抓取。很多博客的 RSS 本来就带全文，这一句往往已经够用。
- L0 必须**标明来源与是否被截断**（如 `来自订阅摘要 · 已截断`），不能让人误以为是全文摘要。
- L1/L2 是**显式动作**：点按钮或让 agent 调工具才发生，绝不自动批量跑。
- 摘要产物结构化：`tldr`（≤60 字）、`points`（3–7 条）、`quotes`（可选）、`tags`（可选）。
- 长文/长字幕分块 + **重叠上下文**（借鉴 bilibili-digest）。
- 摘要失败要「部分可用」：保留标题与链接，摘要位置显示原因，不整条丢失。
- **摘要不得编造 URL**。
- 可选：双语摘要（原文语言 + 中文）。

### FR-5 字幕：只为「按需总结」服务，不做播放（v2）

**明确边界：字幕不在 v1，也不用于播放/跳转，只用于 L2 摘要。**

字幕获取默认零成本、零 Key，方案见 §1.5。

- **YouTube（主路径）**：InnerTube `player` 端点 + 移动端客户端上下文，多客户端回退 `ANDROID → IOS → ANDROID_VR`；同时尝试从页面内联 `playerResponse` 直读字幕轨。**不依赖任何付费 API**。
- **YouTube（兜底）**：本地 `yt-dlp`（若检测到）。
- **YouTube（可选）**：Supadata API Key（用户自备时才启用，默认关闭）。
- **Bilibili**：复用 defuddle 的字幕提取能力；需 Cookie 时提示补填。
- 输出：带时间戳的段落数组 `[{ start, text }]`，可选章节 `[{ title, start }]`。
- 选轨规则：人工字幕优先于 ASR；尊重语言偏好；**跳过需要 token 的字幕轨**。
- 概览产出「章节 + 起始时间戳 + 金句」——**纯文本，不嵌入播放器、不绑定播放进度**。
- 无字幕时明确告知「该视频无字幕」，降级为「仅用标题+描述摘要」，**不阻断条目本身**。
- 客户端版本号与 UA **必须可配置**（Google 改版时可下发新值而不发版）。

### FR-6 知识库沉淀（v3，本产品差异化）

配置项：

- `kbRoot`：知识库根目录（默认 `D:\KnowledgeBase`）
- `targetDir`：目标目录模板，支持变量 `{feed}`、`{category}`、`{year}`、`{month}`
- `filenameTemplate`：默认 `{date}-{title}`，对非法字符做安全化
- `frontmatter`：可选模板（默认**空**；`N0 Raw` 类目录按知识库规则不写 frontmatter）
- `bodyTemplate`：默认「首行 URL + 空行 + 摘要」
- `prompt` / `agentsMdPath`：可选，指向一个 `AGENTS.md` 或提示词文件，作为整理规范注入
- `mode`：`manual`（手动点沉淀）/ `auto`（抓取后自动沉淀）/ `auto-if`（满足条件才自动）

行为要求：

- **幂等**：同一 URL 只写一次；用账本（ledger，JSON）记录已沉淀的 `url → path`。
- **冲突处理**：目标文件已存在且内容不同 → 默认新建 `-2` 后缀，不覆盖；可配置为跳过或覆盖。
- **不碰受保护字段**：绝不写/改 `state`、`date`、`publish`。
- 写入前校验路径在 `kbRoot` 之内（防路径穿越）。
- 写入后回传绝对路径，供 DSH 提示与后续链接。

### FR-7 通知（v3）

- 抓取完成 / 沉淀完成时，通过 DSH 会话消息提示（优先），可选桌面 toast。
- 支持「每日一次汇总」而不是每条都响。

### FR-8 Agent 工具（v1 起）

命名沿用 `dsh-rss` 的习惯，降低迁移成本：

| 工具 | 作用 | 阶段 |
| --- | --- | --- |
| `rss_list` | 列出订阅 | v1 |
| `rss_add` | 添加订阅（先校验） | v1 |
| `rss_remove` | 删除订阅 | v1 |
| `rss_check` | 校验地址是否为有效源 | v1 |
| `rss_fetch` | 抓取某源条目 | v1 |
| `rss_search` | 跨源搜索 | v2 |
| `rss_health` | 自检（不发网络请求） | v1 |
| `rss_summarize` | 对单条/URL 按需生成摘要（L1/L2） | v2 |
| `rss_digest` | 生成一段时间内的聚合摘要（L0 拼接） | v1 简版 / v2 智能版 |
| `kb_ingest` | 把条目写入知识库 | v3 |

---

## 5. 技术方案

### 5.1 形态

DSH **bundle 插件**：Host 侧（抓取 + 工具 + 调度）+ Client 侧（侧栏面板）。不引入独立进程、不依赖 headless CLI。

- 配置：profile 的 `cordis.patch.yml` 中 `- id: rss-lite` 行
- 数据：`$DSH_HOME/storages/rss-lite/`（订阅、游标、账本、摘要缓存）
- 密钥：不落明文配置（Cookie / API Key 单独加密存储）

### 5.2 网络层（决定产品成败）

```
选择代理(mode)  ──► 有代理：CONNECT hostname:443（绝不 pin IP）
                └─► 无代理：本地解析 + 公网校验 + 直连
```

- 用 undici 的 `ProxyAgent`，但**不要传 `addresses` 覆盖 connect**。
- 不做 DoH 回退——因为域名 CONNECT 让代理解析后，Fake-IP 问题自然消失，逻辑更简单。
- 保留一个可选的 `network.pinDns`（默认 false），只给确实需要「锁定解析结果」的极端场景。

**关键实现片段（伪代码）**：

```js
const dispatcher = proxyUrl
  ? new ProxyAgent({ uri: proxyUrl, proxyTunnel: true })   // 域名交给代理
  : new Agent({ connect: buildConnector({ lookup: validatedLookup }) });
```

### 5.3 采集器适配器（借鉴 dsh-daily-brief 的 `collect/` 分层）

统一接口：

```ts
interface Collector {
  type: string;
  collect(source: Source, ctx: CollectCtx): Promise<Result>;
}
// Result: { status: 'ok'|'degraded'|'error'|'auth', items: Item[], note?: string }
```

| 适配器 | 说明 | 来源 |
| --- | --- | --- |
| `rss` / `atom` / `json` | 标准解析，复用成熟解析器 | dsh-rss |
| `page` | 普通网页，CSS/XPath 选择器提取列表或单篇 | MrRSS + dsh-daily-brief |
| `youtube` | 频道 `feeds/videos.xml`（无需登录），默认用 `UULF` 上传播放列表 | 原生 + subcast 细节 |
| `x` | syndication 时间线 → GraphQL UserTweets → 官方博客兜底 | **移植 dsh-daily-brief `collect/x.js`** |
| `rsshub` | 本质是 `rss`，仅做地址识别与提示 | 设计 |
| `bilibili` | 空间/视频/榜单 | dsh-daily-brief（v3） |

**X 注意事项**（移植时必须保留）：
- syndication 端点限流约 15 分钟内 30 次/出口 IP，关注账号多时会耗尽。
- 需实现多级回退 + 磁盘缓存 + 「官方博客 RSS」兜底，并在 UI 上标明数据来源与陈旧程度。
- GraphQL 的 `operationId` 会失效，需可配置或从页面动态提取。

#### 5.3.1 内容抽取：直接依赖 `defuddle`

**这是本方案相对其他 RSS 插件最大的省力点。**

`defuddle`（MIT，npm `defuddle`，当前 `0.19.13`）同时提供：

| 能力 | 对应导出/模块 | 用途 |
| --- | --- | --- |
| 正文抽取 + 转 Markdown | `defuddle` / `defuddle/node` | 博客文章正文、去导航去广告 |
| YouTube 字幕 | `src/extractors/youtube.ts` | 视频字幕（InnerTube 移动端） |
| B 站字幕 | 同库，`TRANSCRIPT_SITES` 含 `bilibili` | B 站字幕 |
| 章节信息 | `fetchChapters` | 概览的时间戳章节 |

**结论：不要自己写正文抽取器和 YouTube 字幕抓取器。** 直接 `npm i defuddle`，用它的 `parse()`；只有它拿不到时才走自研兜底。

需要我们自己补的只有：
1. **把 defuddle 的 `fetch` 换成走代理域名 CONNECT 的实现**（§5.2）——它内部用标准 `fetch`，注入即可。
2. **把它的段落输出接到 LLM 摘要流水线**。

> 注意：本地 `6 Info/.agents/skills/defuddle` 是同一项目的 **CLI/skill**，能力同源；插件里用 **npm 库**形态，不调 CLI（避免进程开销与路径依赖）。

### 5.4 摘要流水线（分级、按需）

**L0（v1，抓取时顺手做，零成本）**

```
Feed XML ─► 取 <description>/<summary> ─► 去 HTML 标签 ─► 截断到 120 字 ─► 存 excerpt
```

不做请求、不调模型。UI 上标注「来自订阅摘要」。

**L1/L2（v2，用户显式触发才跑）**

```
Item ─► 正文/字幕获取 ─► 规范化(去导航/去广告) ─► 分块(带重叠)
     ─► LLM(结构化 JSON schema) ─► 校验(禁 URL 编造) ─► 缓存
```

- **只有点了「总结」或 agent 调用工具时才执行**，绝不随抓取自动跑。
- 结果按 `url + contentHash` 缓存，同一内容不重复生成。
- LLM 通过 **DSH 的 LLM 服务**调用（不是 headless CLI），失败时降级为「抽取式摘要」（取前 N 段/标题），并在 UI 标注「本地摘要」。
- 提示词范式借鉴 youtube-digest / bilibili-digest：
  - 章节化：每章一个短标题 + 起始时间戳
  - 金句：必须逐字来自原文/字幕，并带时间戳
  - 禁止编造；素材不足时明确说「素材不足」
- 成本控制：摘要结果持久缓存（按 URL + 内容 hash），默认不重复生成；超长内容只送检索命中片段。

### 5.5 知识库写入

```
item + summary ─► 模板渲染 ─► 路径安全化 ─► 冲突检测 ─► 写文件 ─► 账本记录 ─► 回传路径
```

模板示例：

```markdown
{url}

## {title}

> {tldr}

{points}

<!-- 来源：{feedName} · 抓取于 {ingestedAt} -->
```

可选 frontmatter（用户为某些目录开启时）：

```yaml
---
title: {title}
date: {date}          # 注意：只在用户明确允许时写
categories: [{category}]
tags: [{tags}]
---
```

> 知识库规则提示：`state` / `date` / `publish` 由用户手动维护，插件默认**不写**这三个字段。

### 5.6 数据结构（草案）

```ts
type Source = {
  id: string;
  url: string;
  name: string;
  category?: string;
  sourceType: 'rss'|'atom'|'json'|'page'|'youtube'|'x'|'bilibili';
  enabled: boolean;
  network?: { mode?: 'off'|'system'|'manual'; proxyUrl?: string };
  options?: Record<string, unknown>;
};

type Item = {
  id: string;            // guid 或 url 的 hash
  sourceId: string;
  title: string;
  url: string;           // 必须保留
  publishedAt?: string;  // ISO
  author?: string;
  excerpt?: string;
  content?: string;
  summary?: Summary;
  read: boolean;
  archived: boolean;
};

type Summary = {
  tldr: string;
  points: string[];
  quotes?: { text: string; at?: string }[];
  tags?: string[];
  lang?: string;
  model?: string;
  generatedAt: string;
  degraded?: 'local'|'no-transcript'|'error';
};

type IngestRecord = {
  url: string;
  path: string;       // 相对 kbRoot
  at: string;
  contentHash: string;
};
```

### 5.7 错误分类（替代误导性提示）

| 现象 | 判定 | 给用户的建议 |
| --- | --- | --- |
| 域名解析到私网/保留地址 | DNS 异常 | 直连模式拒绝；提示改代理 |
| 解析到 `198.18.x` | Fake-IP | 提示「当前 DNS 由代理接管，建议用代理模式（域名 CONNECT）」 |
| CONNECT 超时 | 代理不通 | 检查代理端口/规则 |
| 目标返回 HTML | 不是订阅源 | 「这是网页不是 RSS，YouTube 请用 `feeds/videos.xml?channel_id=`」 |
| HTTP 401/403 | 需登录 | 提示补 Cookie |

---

## 6. 配置示例

```yaml
- id: rss-lite
  name: dsh-rss-lite
  config:
    network:
      mode: system              # off | system | manual
      # proxyUrl: http://127.0.0.1:7890
      pinDns: false             # 核心：默认不 pin
      timeoutMs: 20000
      maxBodyBytes: 5242880

    summarize:
      enabled: true
      provider: inherit         # 复用 DSH 当前模型
      maxInputChars: 60000
      chunkOverlap: 800
      cache: true

    video:
      transcriptOrder: [innertube, yt-dlp]   # supadata 为可选，默认不启用
      innertubeClients:         # 可远程覆盖；Google 改版时改这里
        - { name: ANDROID,     version: "20.10.38", sdk: 34 }
        - { name: IOS,         version: "20.10.3" }
        - { name: ANDROID_VR,  version: "1.60.19", sdk: 32 }
      # supadataKey: 存密钥库，不写这里

    knowledgeBase:
      kbRoot: D:/KnowledgeBase
      targetDir: "6 Info/60 Raw/RSS-archive/{feed}"
      filenameTemplate: "{date}-{title}"
      bodyTemplate: default     # 首行 URL + 摘要
      frontmatter: none         # none | template
      mode: manual              # manual | auto | auto-if
      agentsMdPath: ""          # 可选：整理规范
```

---

## 7. 里程碑

**v1 只有一个目标：让订阅稳。** 稳了之后，其余都是加法。

### 阶段一：订阅线（v1，唯一必须完成）

| 阶段 | 内容 | 产出 |
| --- | --- | --- |
| **M0 骨架** | bundle 脚手架、host/client 跑通、配置解析、`rss_health` | 能看到空面板 |
| **M1 网络 + RSS** | 域名 CONNECT 代理层、RSS/Atom/JSON 解析、订阅增删、条目列表、**跳转按钮**、L0 摘要 | **关闭 TUN 能订阅博客** |
| **M2 YouTube + X** | 频道适配器（UULF）、X 三级回退、URL 规范化 | **关闭 TUN 能订阅 YouTube / X** |
| **M3 稳定性** | 增量游标、错误分类文案、重试与退避、OPML 导入 | **能连续跑一周不炸** |

> M2 结束即可日常使用；M3 是「从能用到敢用」的分界。

### 阶段二：消化线（v2，按需，可独立放弃）

| 阶段 | 内容 | 产出 |
| --- | --- | --- |
| **M4 文章摘要** | 接入 `defuddle` 做正文抽取、分块、LLM 摘要、缓存、降级 | 点「总结」出 L1 摘要 |
| **M5 字幕摘要** | InnerTube 多客户端、defuddle 字幕、分块概览 | 点「总结」出 L2 摘要（零成本） |

### 阶段三：归档线（v3）

| 阶段 | 内容 | 产出 |
| --- | --- | --- |
| **M6 知识库** | 模板渲染、幂等账本、冲突处理、路径安全、`AGENTS.md` 注入 | 一键沉淀 |
| **M7 打磨** | 通知、搜索、B 站 | 可日常使用 |

**关键判断**：v1 完成前，任何 v2/v3 的功能都不应该动工。否则会重演 `dsh-daily-brief` 那种「功能很全但核心链路不稳」的问题。

---

## 8. 风险与对策

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| X 限流严格（15 分钟 30 次） | X 内容经常缺 | 移植三级回退 + 缓存 + UI 标注数据来源；建议 X 优先走 RSSHub |
| InnerTube 客户端版本被 Google 作废 | 视频字幕抓不到 | **多客户端回退** + **客户端列表可远程覆盖**（不发版即可修）；兜底 yt-dlp；再兜底「仅标题摘要」 |
| 依赖 `defuddle` 上游变更 | 抽取/字幕能力退化 | 锁版本；关键路径（字幕）保留自研兜底；只用其公开 API |
| 上游许可风险 | 法律问题 | 只**依赖** MIT 的 defuddle；**不复制** AGPL-3.0 的 subcast 与 GPLv3 的 MrRSS 代码 |
| LLM 成本与延迟 | 摘要慢/贵 | 内容 hash 缓存、只送命中片段、可关 |
| 知识库写入破坏用户文件 | 数据事故 | 幂等账本、绝不覆盖、路径白名单、写前校验、可配置 dry-run |
| DSH 版本演进导致 API 变化 | 插件失效 | 锁定 `engines.dsh`，跟随 rc 版本验证 |
| 与 `dsh-rss` 功能重叠 | 维护成本 | 见「待决问题」的 fork / 新建选择 |

---

## 9. 验收标准

### v1（订阅线，必须全过）

1. **关闭 Clash TUN、仅开系统代理**，添加一个 YouTube 频道 `feeds/videos.xml?playlist_id=UULF...`，能成功拉到条目。
2. 同条件下能订阅一个 X 账号并拿到条目。
3. 同条件下能订阅一个普通博客 RSS。
4. 每个条目都有 `跳转` 按钮，点击在系统默认浏览器打开**正确**的原文 URL，且 URL 不含 `utm_*` 等跟踪参数。
5. 条目列表每行都有一句非空摘要（L0，来自订阅源），且标注了来源。
6. **v1 全程不调用任何模型**（可以用网络抓包或日志验证）。
7. 连续运行 7 天，重复抓取不产生重复条目，进程不崩。
8. `rss_health` 在无网络时仍能返回订阅数量与配置有效性。

### v2（消化线）

9. 点「总结」后，文章产出 L1 摘要，且不含编造 URL。
10. 对一个有字幕的 YouTube 视频，**在无任何付费 API Key 的情况下**产出 L2 摘要。
11. 同一内容第二次点「总结」命中缓存，不重复调用模型。
12. 摘要失败时条目本身仍可见、可跳转。

### v3（归档线）

13. 对同一条目连续点两次「沉淀」，知识库只出现 1 个文件。
14. 沉淀出的文件首行为原文 URL。
15. 目标目录有 `AGENTS.md` 时，产出格式遵从其规范。

---

## 10. 待决问题（需用户拍板）

1. **fork `dsh-rss` 还是从零新建？**
   - fork 优点：解析器、UI、OPML、订阅管理直接复用，省 60% 工作量；MIT 许可允许。
   - fork 缺点：需要长期追上游合并，网络层改动与上游冲突概率高。
   - 建议：**fork 作为起点**，把网络层与摘要作为新增模块，减少对上游文件的侵入式修改。
2. ~~**插件正式名**~~ → **已定：`dsh-rss-lite`**（v0.3 用户拍板）。含义：轻量订阅器，不做阅读器。
3. **X 是否强制走 RSSHub**？还是保留内置 syndication 作为默认？
4. **知识库自动沉淀的默认开关**：`manual`（推荐）还是 `auto`？
5. **是否要 B 站**（v3）？还是只做 YouTube？（注：defuddle 已支持 B 站字幕，成本比原先低）
6. **摘要语言**：中文 / 原文 / 双语？
7. **是否直接依赖 `defuddle` 作为抽取层**？（建议是；见 §5.3.1）
8. ~~**是否要做 subcast 式的「AI 问答」**~~ → **v1/v2 不做**，理由见 §2.1：问答属于「阅读」体验，交给浏览器扩展。若以后要做，属于独立项目。
9. **是否要自建配套浏览器扩展**？（fork youtube-digest + 换掉 Supadata）—— 独立项目，见 §2.6，不阻塞本插件。
10. **L0 摘要的截断长度**：120 字（建议）/ 更长？

---

## 附录 A：给开发 agent 的环境事实

- DSH 版本：`0.2.2-rc.5`；Node：`v26.13.1`；插件装在 `C:\Users\ybf32\.dsh\profiles\web\node_modules\`
- 代理：Clash Verge（`verge-mihomo`），端口 `7890`，**当前 TUN 关闭**，系统代理开启（注册表 `ProxyEnable=1`，`ProxyServer=127.0.0.1:7890`）
- 本机 DNS：`192.168.0.1`（路由器），对境外站点返回污染结果
- 知识库根：`D:\KnowledgeBase`；信息目录：`D:\KnowledgeBase\6 Info`
- 已有归档约定：`6 Info/60 Raw/RSS-archive/<来源>/<标题>.md`，首行 URL + 摘要，能用户自定义格式最好。
- 知识库规则：`N0 Raw/` 内不写 frontmatter；`state`/`date`/`publish` 不代改

## 附录 B：参考资料

- dsh-rss：`https://github.com/STARDUSTLC666/dsh-rss`（MIT）
- dsh-daily-brief：`https://github.com/MosesMuxiXie/dsh-daily-brief`
- MrRSS：`https://github.com/DevXDojo/MrRSS`（GPLv3，注意：**不要直接抄代码**，只借鉴设计）
- youtube-digest：`https://github.com/zarazhangrui/youtube-digest`（MIT）
- bilibili-digest：`https://github.com/biuworks/bilibili-digest`（MIT）
- obsidian-clipper：`https://github.com/obsidianmd/obsidian-clipper`（MIT，商标与营销素材除外）
- defuddle：`https://github.com/kepano/defuddle`（**MIT**，npm `defuddle`）—— 正文抽取 + YouTube/B站字幕
- subcast：`https://github.com/joeseesun/subcast`（**AGPL-3.0**）

**许可对照（决定能不能直接抄）**

| 项目 | 许可 | 能做什么 |
| --- | --- | --- |
| defuddle | MIT | ✅ 可直接 `npm i` 依赖，也可参考实现 |
| obsidian-clipper | MIT | ✅ 可参考其剪藏模板设计 |
| dsh-rss | MIT | ✅ 可 fork |
| youtube-digest / bilibili-digest | MIT | ✅ 可参考提示词 |
| MrRSS | GPLv3 | ⚠️ 只借鉴**思路**，不复制代码 |
| subcast | AGPL-3.0 | ⚠️ 只借鉴**思路**，不复制代码；做成网络服务时传染性更强 |

> 关键区别：**defuddle 是 MIT 的库，可以直接依赖**——这让我们不用重写正文抽取和 YouTube 字幕抓取。而 subcast 的 Rust 实现虽然思路更好，但只能读、不能抄。

## 附录 C：本次诊断留下的可复现脚本思路

```js
// 验证代理是否按域名工作（不 pin IP）
const agent = new ProxyAgent({ uri: 'http://127.0.0.1:7890', proxyTunnel: true });
const r = await undiciFetch('https://www.youtube.com/feeds/videos.xml?playlist_id=UULF...', { dispatcher: agent });
// 预期 200；若这里失败，才说明代理本身有问题
```

```js
// 验证 InnerTube 移动端能否拿到字幕轨（无 Key）
const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'user-agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)',
  },
  body: JSON.stringify({
    videoId: 'VIDEO_ID',
    context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 34, hl: 'en' } },
  }),
});
const tracks = (await res.json())?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
// tracks[].baseUrl 即字幕 XML 地址；kind === 'asr' 表示自动生成
```

## 附录D

开发的时候commit要以用户（https://github.com/BornfreeYan）为署名