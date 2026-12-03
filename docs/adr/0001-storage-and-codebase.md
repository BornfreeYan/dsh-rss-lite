# ADR-0001：存储介质与代码起点

| 项 | 内容 |
| --- | --- |
| 状态 | **已接受** |
| 日期 | 2026-12-03 |
| 决策者 | 用户 |
| 影响 | `docs/DESIGN-v1.md` §3、§12；PRD FR-3 |

---

## 1. 背景

两个相关问题必须一起回答，因为它们互相约束：

**(a) 条目（items）存哪里？** PRD 场景 A 要求"自上次查看以来"，FR-3 要求已读标记与增量去重——必须有持久化。但 `dsh-rss@0.12.2` 的做法是**根本不存 items**：每次 `rss_fetch` 现抓现解析，只把订阅列表塞进 settings 的 YAML。它简单，是因为它不存。

**(b) 新仓库是 fork `dsh-rss` 还是从零写？** PRD §10 把它列为待决，理由是 fork 能省 60% 工作量。

---

## 2. 决策

### 2.1 存储：单文件 SQLite，用 Node 内置 `node:sqlite`

- 文件位置：`$DSH_HOME/storages/rss-lite/rss.db`
- 驱动：`node:sqlite` 的 `DatabaseSync`，**零第三方依赖**
- 不用 `ctx.storageDomain`，也不自己写 JSON 文件

### 2.2 代码起点：从零新建

- 新仓库独立实现，**不 fork**
- 允许**阅读并借鉴** `dsh-rss`（MIT）的网络层、解析器、OPML 思路；不复制文件

---

## 3. 理由

### 3.1 为什么不是 `ctx.storageDomain`

DSH 确实提供 `ctx.storageDomain`（`defineDomain` + zod 表 + 后端路由），是一等公民。但对这一票数据它不合适：

| 限制（来自 `dsh-storage-domain` 与 `dsh-storage-json` 的 README） | 对 items 的后果 |
| --- | --- |
| KV 语义，无索引、无查询、无跨表事务 | `WHERE read=0 ORDER BY time DESC LIMIT 50` 要在内存里做 |
| `json` backend 的 `single` 布局**每次写入重发布整个单元文件** | 每标记一条已读就要重写整个 items 文件 |
| `per-record` 布局开域时 `loadAll` + 逐条 zod 校验 | 万级 items 时打开面板会明显卡顿 |
| 本 profile **只装了 `dsh-storage-json`**，`dsh-storage-sqlite` 未安装 | 想用 SQL 后端就得改用户的 profile 组成 |

而这三件事恰恰是 items 的日常操作：按时间倒序取未读、按 `dedupe_key` 去重、按日期修剪。

### 3.2 为什么不是自己写 JSON 文件

每次读要全量 `JSON.parse`；并发写没有原子保证；同样没有查询能力。在几百条以内可行，在万级条目上必然退化——而滚动窗口意味着条目数会稳定在万级。

### 3.3 为什么 `node:sqlite` 是可靠的，而不是"用了个实验 API"

**决定性的证据：DSH 自己就是这么用的。**

`@deepseek-ai/dsh-session-query-sqlite` 的实现里：

```js
const { DatabaseSync } = await import("node:sqlite");
const db = new DatabaseSync(actual);
```

也就是说这不是野路子，而是这套代码库自己走的路径。另外在本机实测（Node v26.13.1）：

```
require('node:sqlite') → OK，导出 Database、DatabaseSync、Statement、
                                StatementSync、Session、constants、backup
```

零依赖这一点很关键：插件要装进用户的 profile，每多一个原生模块就多一份 prebuild/编译失败的风险。

### 3.4 为什么从零新建，而不是 fork

不是因为"重写更快"，而是因为 **fork 能省的那 60% 恰好不是我们要的**：

| 上游资产 | 对我们的价值 |
| --- | --- |
| `lib/client.js` — **434 KB 单文件**，内嵌 13 套主题 + 8 套字体 + 画报布局 | ❌ 我们要的是"一眼可读的一行一条"，不是画报。这 434 KB 是纯负担 |
| 订阅管理 / OPML | ⚠️ 有参考价值，但也是**最容易被重写干净**的部分（~200 行） |
| `lib/parser.js` 12 KB | ✅ 值得读，但 `fast-xml-parser` 的用法本身不难 |
| `lib/network.js` 11 KB + `public-dns.js` | ❌ **这正是我们要修的东西**，留着是负资产 |
| settings 存订阅的机制 | ❌ 与我们"订阅是数据，不是配置"的判断冲突 |

更要紧的是**长期成本**：fork 之后，网络层（我们的核心改动）与上游同文件，每次追上游合并都要处理冲突，而冲突又恰好在最敏感的代码里。

MIT + 可读 = 读它的实现、写我们自己的文件，是成本最低且没有法务风险的路。

---

## 4. 后果

**正面**

- 索引、去重、修剪、搜索一次解决，不用为每个查询再想一遍。
- 单文件、可 `cp` 备份，和 DSH 其他数据同在 `storages/`。
- 依赖只有 3 个纯 JS 包（`fast-xml-parser`、`undici`、`schemastery`），安装风险低。
- 不追上游，网络层可以按自己的判断改。

**负面 / 需承担**

- 要自己写 schema 与迁移框架（P1 一次性成本，约半天）。
- `DatabaseSync` 是**同步 API**：长查询会阻塞事件循环。缓解：所有列表查询强制 `LIMIT`；禁止全表扫描式读取（已写入 DESIGN §4.2）。
- `node:sqlite` 的可用性随 Node 版本变化（22.x 早期需要 `--experimental-sqlite`，之后去掉 flag）。本项目以 `engines: ^22.19.0 || >=24.0.0` 声明，并在加载时**探测**：不可用就明确报错，不让用户遇到"库里没数据但也不报错"。
- **Desktop（Electron）profile 未验证**——已在 PRD §6 风险表登记。
- 放弃上游已有的 OPML / 订阅管理 UI，P3 要自己做一遍。

---

## 5. 考虑过的替代方案

| 方案 | 否决理由 |
| --- | --- |
| `ctx.storageDomain` + json backend | 无索引；`single` 布局每次写重写整单元；万级 items 退化 |
| `ctx.storageDomain` + 加装 sqlite backend | 要改用户 profile 组成；即便装上，domain 层仍是 KV 语义，索引与查询照样做不了 |
| 自己写 JSON/JSONL 文件 | 全量 parse、无查询、并发写无保护 |
| fork `dsh-rss` 再改造 | 434 KB client + 13 套主题是负担；网络层改动与上游冲突；追合并成本长期高于重写 |
| 先 fork 做实验分支再决定 | 多花 1–2 天，结论大概率仍是"新建"；本次分析已给出足够证据 |

---

## 6. 复审条件

出现以下任一情况时，本 ADR 需要重新评估：

1. `dsh-storage-sqlite` 成为 profile 默认后端，且 domain API 增加索引/查询能力。
2. Desktop profile 确认不支持 `node:sqlite`，且必须支持 Desktop。
3. items 规模突破百万级，同步 API 成为瓶颈（那时再考虑异步驱动）。
