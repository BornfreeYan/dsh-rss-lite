# ROADMAP：dsh-rss-lite

| 项 | 内容 |
| --- | --- |
| 版本 | v1.0 |
| 日期 | 2026-12-03 |
| 状态 | 生效中 |
| 上游 | [PRD.md](./PRD.md)（需求，已冻结）、[DESIGN-v1.md](./DESIGN-v1.md)（技术方案） |

> **本文件是唯一允许出现「待定」的地方。**
>
> 规则：任何未决问题都必须有编号（`D-xx`）、标明**阻塞哪个阶段**、**最晚何时必须答**，并给出一条建议默认值。
> 答案一旦落定，就写进 ADR 或 DESIGN，然后从下表移除——不留"已解决的历史包袱"。

---

## 1. 阶段总览

| 阶段 | 名字 | 交付 | 进场门 | 出口标准 |
| --- | --- | --- | --- | --- |
| **P0** | 方案冻结 | PRD v1.0 + ROADMAP + DESIGN-v1 + ADR×3 | — | 三份文档互不矛盾，无"待定"；已决项有 ADR |
| **P1** | 订阅线骨架 | bundle 脚手架、网络层、RSS/Atom/JSON 解析、SQLite 存储、工具栏（6 个）、面板（列表+跳转+已读） | D-01 ~ D-04 | PRD §5.1 全 9 条 |
| **P1.5** | YouTube | `@handle`/频道地址/feed 地址三种输入统一解析、真频道名、UULF 推导 | D-05、D-06 | PRD §5.2 全 2 条 |
| **P2** | X 线 | fxtwitter 校验 → syndication 取条目 → 限流降级；RSSHub 作为稳定路径 | D-07、D-18 ✅ | PRD §5.3 全 2 条 |
| **P3** | 稳定性加固 | 后台定时（默认关）+ 指数退避、OPML 导入导出、错误分类对齐 | D-08 ✅ | PRD §5.1-6「7 天不重复不崩」仍需真实时间 |
| **P4** | 消化线 | 正文抽取（defuddle）、字幕（InnerTube 多客户端）、分块+重叠、结构化摘要、缓存、降级 | D-09 ~ D-11 ✅ | PRD §5.4：14/15/17 已脚本验证，16（缓存）有实现待页面确认 |
| **P5** | 归档线 | **提示词驱动**的知识库沉淀（手动触发）、幂等账本、通知；B 站与 `rss_search` 作收尾 | D-12/13/14 ✅ | PRD §5.5 全 3 条 + 新增：**无提示词必须拒绝沉淀** |

**阶段的硬规则**

1. **前一阶段出口未全过，不进下一阶段。** 不并行开两条线。
2. **P1 出口即是 v1 发布线。** P1 一过就能日常使用；P1.5 只是让"能订阅的东西更多"。
3. **任何阶段都可以「砍」，不可以「半成」。** 若某阶段做不动，就把对应 FR 整体移回 ROADMAP 未排期，不要留一个半坏的功能在里面。

---

## 2. 已决决策（P0 决策门）

| 编号 | 问题 | 结论 | 依据 |
| --- | --- | --- | --- |
| ~~D-00a~~ | X 是否在 v1 | **移出 v1**，独立为 P2 | X 是全项目风险最高一块（限流 15min/30 次、`operationId` 会失效），与「v1 只求稳」冲突。已写入 PRD v1.0 变更记录 |
| ~~D-00b~~ | 数据存哪里 | **单文件 SQLite，用 Node 内置 `node:sqlite`** | [ADR-0001](./adr/0001-storage-and-codebase.md)：零依赖、DSH 自身即用此法、items 需要索引与修剪 |
| ~~D-00c~~ | fork `dsh-rss` 还是新建 | **从零新建**，借其网络层/解析器思路 | [ADR-0001](./adr/0001-storage-and-codebase.md)：其 `client.js` 单文件 434 KB + 13 套主题，与我们的核心诉求（存储、摘要）几乎无可复用价值；fork 还要长期追上游 |
| ~~D-00d~~ | 抓取触发模型 | **打开面板按需刷新 + 可选后台定时（默认关）** | 符合「订阅与消化解耦」；v1 不依赖调度器 |
| ~~D-00e~~ | 网络层怎么走代理 | **CONNECT 只发域名，永不 pin IP** | [ADR-0002](./adr/0002-network-layer.md)，2026-12-03 实测复核通过 |
| ~~D-00f~~ | 面板挂在哪里 | **`main` slot 全页 + `sidebar.panellist` 入口** | [ADR-0003](./adr/0003-ui-surface.md) |
| ~~D-00g~~ | 工具叫什么名字 | **全部带 `rsslite_` 前缀** | **硬约束**：DSH 拒绝重复工具名，`dsh-rss` 已占用 `rss_*`。2026-12-03 在 `install_bundle` 阶段实测被拒，非偏好问题。已写入 [PRD v1.1](./PRD.md#变更记录) |
| ~~D-00h~~ | Host 侧用 TypeScript 还是纯 JavaScript | **纯 ESM JavaScript + JSDoc** | [ADR-0004](./adr/0004-plain-esm-host.md)：`@deepseek-ai/*` 的类型包在 profile 里不可达，TS 只会得到 `any` 上下文；省掉 tsc 构建步骤 |
| ~~D-18~~（原 P2 进场门） | `dsh-daily-brief` 的许可证 | **MIT，Copyright (c) 2026 Mo_XI** | 已核到 [LICENSE 正文](https://github.com/MosesMuxiXie/dsh-daily-brief/blob/main/LICENSE)（1062 B）。可以读、可以借鉴；本次仍按其**契约**（端点与 JSON 路径）自己实现，未复制代码 |
| ~~D-07~~（原 P2 进场门） | X 是否强制走 RSSHub | **默认引导走 RSSHub，内置 syndication 作为「尽力而为」** | 实测结论见下：X 的两种直连路径在当前环境都不可用 |
| ~~D-09~~（P4 进场门） | 是否依赖 `defuddle` | **依赖，正文与字幕都走它** | [ADR-0005](./adr/0005-defuddle-for-extraction.md)：2.83 MB、2 个纯 JS 依赖；用户明确接受体积，换取「正文 + YouTube/B 站字幕」一次覆盖 |
| ~~D-10~~（P4 进场门） | 摘要语言 | **默认「中文 tldr + 原文要点/金句」，且必须可由用户覆盖** | 实现为 `summarize.language` + **`summarize.instructions`**（任意附加要求，拼进系统提示末尾、优先级最高）。用户要的就是「一个默认模式，但细节上能自主控制」 |
| ~~D-11~~（P4 进场门） | 分块粒度 | **2000 字 / 块，重叠 200 字，最多 12 块** | 全部可配（`chunkChars` / `chunkOverlap` / `maxChunks`）；短素材单块直出，长素材逐块摘要再合并 |
| ~~D-12b~~（P4 追加） | 摘要缓存默认值 | **默认关**（用户决定） | 摘要被定位为「看一眼简介」，默认不落库。**注意**：PRD §5.4-16「第二次点命中缓存」因此需要显式 `summarize.cache: true` 才成立；失败/降级结果永不缓存 |

---

## 3. 未决决策（决策门）

### 3.1 D-01 ~ D-04：P1 进场前必须回答

| 编号 | 问题 | 建议默认值 | 最晚 | 阻塞 |
| --- | --- | --- | --- | --- |
| **D-01** | L0 摘要截断长度 | **120 字**，且做成配置项 `excerptMaxChars` | P1 第 1 天 | 面板样式与行高 |
| **D-02** | L0 是否显示「已截断」标记 | **是**。PRD §5.1-4 已把它写成验收项 | P1 第 1 天 | 无（已由 PRD 约束） |
| **D-03** | `publishedAt` 缺失时如何排序 | 用 `fetchedAt` 兜底，并在 UI 上标「时间未知」 | P1 第 1 天 | 列表排序 |
| **D-04** | 面板默认视图 | **全部未读，按时间倒序**；不做分类树（P3 再说） | P1 第 1 天 | 面板首屏 |

### 3.2 D-05 ~ D-06：P1.5 进场前

| 编号 | 问题 | 建议默认值 | 最晚 | 阻塞 |
| --- | --- | --- | --- | --- |
| **D-05** | YouTube 订阅形式 | 默认 `playlist_id=UULF{id 去掉 UC}`，配置可切成 `channel_id=` | P1.5 第 1 天 | 适配器 |
| **D-06** | 单源并发与退避 | 并发 3；指数退避 30s → 30min 封顶；失败不重试超过 5 次 | P1.5 第 1 天 | 抓取队列 |

### 3.3 D-07：P2 进场前

| 编号 | 问题 | 建议默认值 | 最晚 | 阻塞 |
| --- | --- | --- | --- | --- |
| **D-07** | X 是否强制走 RSSHub | **内置 syndication 优先，RSSHub 作为可选源**（用户自己贴地址） | P2 第 1 天 | X 适配器形态 |
| **D-18** | `dsh-daily-brief` 的**许可证**是什么 | 先核实。若是 copyleft，则 P2 **只读思路、不移植代码** | P2 第 1 天 | X 适配器能否复用其 `collect/x.js` |

### 3.4 D-08：P3 进场前

| 编号 | 问题 | 建议默认值 | 最晚 | 阻塞 |
| --- | --- | --- | --- | --- |
| **D-08** | 后台定时的默认值 | **默认关**；开启后 30 分钟一次，仅在 DSH 运行时 | P3 第 1 天 | 调度实现 |

### 3.5 D-09 ~ D-11：P4 进场前

| 编号 | 问题 | 建议默认值 | 最晚 | 阻塞 |
| --- | --- | --- | --- | --- |
| **D-09** | 是否直接依赖 `defuddle` | **是**，锁版本；只在它拿不到时才走自研兜底 | P4 第 1 天 | 正文/字幕抽取 |
| **D-10** | 摘要语言 | **中文 `tldr` + 原文要点**；双语作为开关，默认关 | P4 第 1 天 | 提示词设计 |
| **D-11** | 字幕分块粒度 | 按 ~2000 字 / 块，重叠 200 字；超长只取命中片段 | P4 第 1 天 | L2 流水线 |

### 3.6 D-12 ~ D-14：P5 进场门（已由用户拍板，2026-12-03）

| 编号 | 问题 | 结论 |
| --- | --- | --- |
| ~~D-12~~ | 自动沉淀开关 | **只手动**。并且：**沉淀由提示词驱动**——全局提示词规定整理方式与目标目录；**每个订阅源可有自己的提示词，优先级高于全局**；**没有提示词就不允许进知识库** |
| ~~D-13~~ | 是否做 B 站 | **先做 P5 主体，B 站作为收尾项** |
| ~~D-14~~ | 默认目标目录 | **撤销这个问题**：路径由提示词决定，不预设默认目录。"别人有不同分类标准"不是靠一个默认值能解决的，靠提示词表达 |

**D-12 的修订改变了 P5 的形态**，原来的「目录模板 + frontmatter 模板 + 渲染」设计作废：

- 不再有 `targetDir` / `filenameTemplate` / `frontmatter` 这类模板配置；
- 改为：模型按提示词产出一份 Markdown **以及它的相对路径**，插件只负责校验与落盘；
- 校验必须兜住：路径必须在 `kb.root` 之内（防穿越）、必须以 `.md` 结尾、同名文件不覆盖；
- 因为"没有提示词不许沉淀"，提示词本身成了必需的前置条件，UI 上要有引导。

### 3.6.1 P5 实现细节（我按可辩护默认值定，用户未逐条拍板，可随时推翻）

| 项 | 结论 | 理由 |
| --- | --- | --- |
| 沉淀写什么内容 | **摘要 + 原文全文** | 知识库的价值是「以后能直接读」，只存摘要等于存书评；代价只是多抓一次正文（正文已有抽取路径） |
| 无提示词时 | **硬拒绝**，并在错误里给出「去配提示词」的具体位置 | 用户明确要求「进知识库必须有提示词」，不能偷偷用一个默认提示词绕过 |
| 每源提示词存哪 | **数据库**（`sources.ingest_prompt`，schema v7） | 每源不同、会边用边调；写配置文件意味着每次改动都要重载插件 |
| 知识库根 | 默认 `D:\KnowledgeBase`，**写前校验目录存在**；不存在就报错不写 | 兼顾「开箱能用」与「绝不误建目录」；所有写入再用 realpath 前缀校验确保不越界 |

配套硬约束（实现时必须满足）：

1. 路径由模型按提示词给出，插件校验：相对路径、不含 `..`、以 `.md` 结尾、realpath 必须在 `kbRoot` 内。
2. **幂等**：`ingests` 账本记录 `itemId → path`，同一 URL 只写一次。
3. **不覆盖**：目标文件已存在且内容不同 → 加 `-2` 后缀。
4. **不碰受保护字段**：绝不写/改 `state`、`date`、`publish`。
5. 默认**不写 frontmatter**（`N0 Raw` 规则），除非提示词要求。

### 3.7 X 的实测结论（2026-12-03，决定 P2 形态）

| 路径 | 结果 | 说明 |
| --- | --- | --- |
| syndication `srv/timeline-profile` | **429 Rate limit exceeded** | 同一出口 IP 上持续 25 分钟不恢复；换账号、加 cache-bust 参数都无效。硬限额是 **30 次 / 15 分钟 / 出口 IP** |
| GraphQL `UserTweets` / `UserByScreenName`（带 guest token） | **403 空响应** | `POST /1.1/guest/activate.json` 能拿到 guest_token（200），但业务端点一律 403：X 现在要求浏览器生成的 `x-client-transaction-id`，Node 侧无法稳定伪造 |
| `api.fxtwitter.com/<handle>` | **200，只有用户资料** | 没有时间线接口，不能代替 syndication；但**足够确认账号存在并拿到显示名** |

**因此 P2 的实际形态**：fxtwitter 做存在性校验与命名 → syndication 取条目 → 命中限流则保留旧条目并标 `degraded`（不判死、不清空）。想要稳定刷 X，只能配 RSSHub 地址（它按普通 RSS 源处理，不受这个限流影响）。

### 3.8 阻塞项

| 编号 | 阻塞什么 | 现状 |
| --- | --- | --- |
| ~~B-01~~ | PRD §5.3-12「能订阅一个 X 账号**并拿到条目**」 | **已解除**。切开代理节点后直连仍 429（不是单节点偶发），改用 RSSHub：5 个公共实例中 3 个可用，`rsshub.isrss.com` 最快（0.8 s / 5 条）。已端到端验证：`https://rsshub.isrss.com/twitter/user/mkbhd` → 4 条，URL 为 `x.com/…/status/…`。用户已同意把该口径写进 [PRD v1.2](./PRD.md#变更记录) |

**可用 RSSHub 实例（2026-12-03 实测 `/twitter/user/mkbhd`）**

| 实例 | 结果 |
| --- | --- |
| `rsshub.isrss.com` | ✅ 200，5 条，0.8 s（**推荐**） |
| `rsshub-balancer.virworks.moe` | ✅ 200，5 条，19 s（慢） |
| `rsshub.rss.tips` | ✅ 200，5 条，8 s |
| `rsshub.rssforever.com` | ❌ 503 |
| `hub.slarker.me` | ❌ 超时 |

### 3.9 不阻塞任何阶段

| 编号 | 问题 | 状态 |
| --- | --- | --- |
| **D-15** | 是否自建配套浏览器扩展（fork youtube-digest + 换掉 Supadata） | **独立项目**，见 PRD §2.6，不阻塞本插件 |
| **D-16** | 是否做 subcast 式 AI 问答 | **已决：v1/v2 不做**。问答属于「阅读」体验，交给浏览器扩展 |
| **D-17** | 是否支持多端同步 | **已决：不做**（PRD §2.4） |

---

## 4. 阶段细节

### P0 方案冻结（已完成 2026-12-03）

产出：

- `docs/PRD.md` v1.0（冻结）
- `docs/ROADMAP.md`（本文件）
- `docs/DESIGN-v1.md`
- `docs/adr/0001-storage-and-codebase.md`、`0002-network-layer.md`、`0003-ui-surface.md`
- `docs/archive/PRD-v0.3.md`（历史留档）

**P0 出口**：三份文档互不矛盾；无未编号的"待定"；所有已决项都有 ADR 或明确依据。✅

### P1 订阅线骨架

范围（严格）：

- bundle 脚手架 + `cordis.patch.yml` + locale + icon
- 网络层（4 模式、错误分类）
- RSS / Atom / JSON 解析器
- SQLite 存储（schema、迁移、滚动窗口）
- 6 个工具：`rss_list`、`rss_add`、`rss_remove`、`rss_check`、`rss_fetch`、`rss_health`
- API 路由（GET 快照 / POST 动作）
- 面板：列表、L0 摘要、跳转、已读、收藏、刷新

**明确不在 P1**：定时、OPML、搜索、X、YouTube 适配器（YouTube 走通用 rss 解析即可拿到 feed）、任何 LLM、任何知识库写入。

**P1 出口**：PRD §5.1 的 9 条全过。其中第 5 条（全程不调用模型）与第 6 条（7 天不重复）是**最容易被跳过、也最不该跳过**的两条。

### P1.5 YouTube

- 频道适配器（UULF 默认，可切 `channel_id=`）
- `yt:videoId` → 规范 URL
- 频道名/头像的获取降级（拿不到就用用户填的名字）

**出口**：PRD §5.2。

### P2 X 线

- 移植 `dsh-daily-brief` 的三级回退思路（**不复制代码**，其许可证需先确认，见 D-18）
- 磁盘缓存 + UI 标注来源与陈旧程度
- `rss_digest` 简版（L0 拼接）

**出口**：PRD §5.3。

> **新发现的待决项 D-18**：`dsh-daily-brief` 的仓库许可证尚未核实。若为 copyleft，则 P2 只能读思路、不能移植代码——**这是 P2 进场前必须补的一条**。

### P3 稳定性加固

- 后台定时（默认关）+ 退避
- 错误分类文案（5 类，见 DESIGN §6）
- OPML 导入/导出
- `rss_search`（优先 SQL `LIKE`，不上 FTS）

**出口**：连续 7 天零重复、零崩溃；5 类错误都能给出不同文案。

### P4 消化线

- 正文抽取（`defuddle`）
- 字幕获取（InnerTube 多客户端 + `defuddle` 的 B 站能力）
- 分块 + 重叠 + LLM 摘要 + 校验（禁编造 URL）
- 缓存（按 URL + contentHash）
- 降级（抽取式摘要，标注「本地摘要」）

**出口**：PRD §5.4。

### P5 归档线

- 模板渲染、路径安全、幂等账本、冲突处理
- `AGENTS.md` 注入
- 通知
- B 站适配

**出口**：PRD §5.5。

---

## 5. 验收记录

| 阶段 | 验收日期 | 结果 | 备注 |
| --- | --- | --- | --- |
| P0 | 2026-12-03 | ✅ | 文档三件套 + 3 份 ADR + 归档 v0.3 |
| P1 | 2026-12-03 | 🟡 **主体完成，待人工验收** | 网络层/解析/SQLite/6 工具/面板/API 全部跑通；`install_bundle` → `application: applied`；§5.1 的 1~5、7~9 已由脚本验证；**第 6 条（7 天不重复）用浸泡测试部分替代**（见下）；第 3 条（浏览器里点跳转）已由用户确认可用 |
| P1.5 | 2026-12-03 | ✅ **完成** | `@handle` / `/channel/UC…` / `feeds/videos.xml` 三种输入统一解析；订阅名取自频道页（不再是 `Videos`）；PRD §5.2 两条均满足 |
| P2 | 2026-12-03 | ✅ **完成** | §5.3-13（降级标注）实测通过；§5.3-12 经 RSSHub 路径实测通过（4 条），口径已写入 PRD v1.2 |
| P3 | 2026-12-03 | 🟡 **功能完成，长期稳定性待观察** | 后台定时（默认关）+ 指数退避 + OPML 导入导出已落地并测试；「连续 7 天不重复不崩」需要真实时间 |
| P4 | 2026-12-03 | 🟡 **代码完成，模型调用链待你在页面验证** | 正文抽取（defuddle 实测 6309 字 / 427 ms）、字幕（InnerTube 实测 **798 段人工字幕**）、分块、校验、缓存、降级全部跑通；**「真实调模型」只能在 DSH 进程内验证**——本会话拿不到 `ctx.llm` |
| P2 | — | — | |
| P3 | — | — | |
| P4 | — | — | |
| P5 | — | — | |

### P1 验收证据（可复跑）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 离线单测（URL/解析/存储） | `npm test` | 33 项全过 |
| 真网络端到端 | `npm run verify` | YouTube 15 条（7 条在窗口内）、Cloudflare 20 条 |
| Host 装配与工具形状 | `node scripts/smoke-host.mjs --net` | 6 个工具注册成功，`rsslite_fetch` 每条都带 url |
| 客户端装载契约 | `node scripts/smoke-client.mjs` | `main` + `sidebar.panellist` 注册成功，标签跟随语言 |
| 编码守卫 | `node scripts/check-encoding.mjs` | 42 个文件无 BOM / 无乱码 |
| 插件激活 | `plugin_manager install_bundle` | `application: applied`，无 warnings |
| 插件真的在跑 | 检查数据库文件 | `$DSH_HOME/storages/rss-lite/rss.db` 由 apply 创建（45 KB） |
| **去重幂等（§5.1-6 的替代证据）** | `node scripts/soak.mjs --url <你的博客> --cycles 15` | 15 轮刷新，21 条，首轮之后每轮新增恒为 0 |
| YouTube 三种输入 | `node scripts/verify.mjs --url <三种地址>` | `@handle` →「Marques Brownlee」7 条；`/channel/UC…` 同；原始 `playlist_id` 不退化 |
| **X 降级路径（§5.3-13）** | `npm run verify -- --url https://x.com/mkbhd` | 账号校验通过（「Marques Brownlee」）、订阅建立（`source_type=x`）；syndication 429 → 状态 `degraded`、提示「30 次/15 分钟/出口 IP」，**旧条目未被清空** |
| **X 条目（§5.3-12，RSSHub 路径）** | `npm run verify -- --url https://rsshub.isrss.com/twitter/user/mkbhd` | 4 条，URL 为 `x.com/…/status/…`，摘要有值 |
| **迁移 v1 → v3** | 手工造一个含数据的 v1 库再打开 | 28 条目 / 2 订阅无损；`last_success_at` 可用；可插入 `x` 类型；外键在迁移后已恢复（删除源会级联） |
| 单测 | `npm test` | **68 项**全过（新增 X 适配器 11 项、OPML 6 项、退避 3 项、迁移断言 1 项） |
| **OPML 往返** | `node scripts/smoke-host.mjs` | 导出合法 OPML 2.0；导入 2 条 → 重复导入新增 0 / 已存在 2；再导出 count=2 |
| **退避真实生效** | `npm test`（退避用例）+ 迁移检查 | 失败 1 次后 `listDueSources` 不再返回该源；成功后清零并立刻可抓 |
| **迁移 v3 → v4** | 实测库开库后检查 | `schema_version=4`、`failures` 列存在、2 订阅 / 28 条目无损 |
| 后台定时默认关 | `resolveConfig({})` | `{ enabled: false, intervalMinutes: 30 }`；越界值报中文错误 |
| **正文抽取（§5.4-14）** | `service.fetchArticle('https://blog.cloudflare.com/pq-is-still-safe/')` | 291 KB HTML → **6 309 字 Markdown**，标题与站点正确，**427 ms** |
| **视频字幕（§5.4-15）** | `service.fetchVideoTranscript('https://www.youtube.com/watch?v=ZvqYNSnsIDY')` | **798 段**，语言 en，客户端 `ANDROID`，**人工字幕**（`auto=false`），随后 `parsed 0 段即报错` 的守卫有单测 |
| **降级（§5.4-17）** | `rsslite_summarize`（无 LLM 的假 ctx） | 不抛错：`degraded='local'`，给出本地抽取式摘要 + 明确警告 |
| 结构化校验 | `npm test`（digest 用例） | 非逐字金句被丢弃并记警告；编造链接被识别；`language` / `instructions` 进入系统提示 |
| 工具数 | `node scripts/smoke-host.mjs` | **9 个**，全部 `rsslite_` 前缀 |
| 单测 | `npm test` | **86 项**全过（新增分块 4、字幕 4、摘要校验 11） |
| 工具总数与命名 | `node scripts/smoke-host.mjs` | 6 个，全部 `rsslite_` 前缀 |

> **§5.1-6「连续 7 天不重复」的处理方式**：这是时间维度的验收，当前无法压缩。
> 用 `scripts/soak.mjs` 以「次数换时间」（15 轮连续刷新，新增恒为 0）证明**去重与窗口过滤是幂等的**，
> 剩下的是「进程长期运行不崩」，需要真实时间。该条保持**未关闭**，不冒充通过。
