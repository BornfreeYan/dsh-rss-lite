# DESIGN v1：dsh-rss-lite 技术方案

| 项 | 内容 |
| --- | --- |
| 版本 | v1.0 |
| 日期 | 2026-12-03 |
| 范围 | **只覆盖 P1（订阅线）**，P1.5 及以后各节只给接口预留，不给实现 |
| 上游 | [PRD.md](./PRD.md)、[ROADMAP.md](./ROADMAP.md) |
| 已定案 | [ADR-0001 存储与代码起点](./adr/0001-storage-and-codebase.md)、[ADR-0002 网络层](./adr/0002-network-layer.md)、[ADR-0003 UI 挂载面](./adr/0003-ui-surface.md) |

> 本文件是**可改的**。改动不需要动 PRD；但**改变已定案的架构方向**（存储介质、代理策略、UI 挂载面）必须新开 ADR。

---

## 1. 形态与边界

DSH **bundle 插件**，两半：

```
dsh-rss-lite (bundle)
├── Host 侧（Node，跑在 DSH 进程内）
│   ├── 网络层（undici + ProxyAgent）
│   ├── 采集器（rss/atom/json → 统一 Item）
│   ├── 存储层（node:sqlite）
│   ├── 工具（ctx.tools.register × 6）
│   └── API 路由（connection.fetch.register）
└── Client 侧（浏览器，React）
    ├── main slot 全页面板
    └── sidebar.panellist 入口图标
```

**硬边界**（来自 PRD §2.1）：

- 不引入独立进程、不依赖 headless CLI。
- Host 侧**不发任何 LLM 请求**（P1 的可验证约束，PRD §5.1-5）。
- Client 侧不写 DOM、不 append `document.body`、不 require 任何 `@deepseek-ai/dsh-client-ui-*` 包。

---

## 2. 仓库结构

> 下面是 **P1 实际落地的结构**（纯 ESM JavaScript，见 [ADR-0004](./adr/0004-plain-esm-host.md)），不是最初的 TS 草图。

```
dsh-rss-lite/
├── package.json              # dsh.bundle.patch + dsh.client
├── cordis.patch.yml          # 插入 - id: rss-lite 行
├── docs/                     # PRD / ROADMAP / DESIGN / adr / DETAIL.md
├── locale/
│   ├── zh.json               # meta.title / meta.description + UI 文案（客户端构建时内联）
│   └── en.json
├── icon.svg
├── src/
│   ├── index.js              # 入口：apply(ctx, config)，只做装配
│   ├── config.js             # 手工解析配置（不导出 schemastery Config）
│   ├── service.js            # 抓取编排：refresh / addSubscription / checkUrl
│   ├── errors.js             # RssError + 错误分类（ErrorCode 以此为准）
│   ├── url.js                # 规范化 + YouTube 归一 + feedUrlFor
│   ├── tools.js              # 6 个工具（裸 JSON Schema）
│   ├── api.js                # GET 快照 / POST 动作 + connection.fetch 注册
│   ├── db/
│   │   ├── open.js           # 打开 / PRAGMA / 迁移 / node:sqlite 探测
│   │   ├── schema.js         # DDL + 迁移表
│   │   └── store.js          # 仓储：所有 SQL 只在这里
│   ├── net/
│   │   ├── dispatcher.js     # 4 种模式 → undici Dispatcher + 调度器缓存
│   │   ├── system-proxy.js   # 读 Windows 注册表 + 环境变量兜底
│   │   └── fetch.js          # 超时 / 体积上限 / 条件请求 / charset
│   ├── collect/
│   │   └── parse.js          # RSS / Atom / JSON Feed + L0 摘要
│   └── client/
│       └── index.jsx         # 面板（React，JSX，esbuild 打包）
├── scripts/
│   ├── build-client.mjs      # esbuild + 模块外壳
│   ├── verify.mjs            # 真网络端到端
│   ├── smoke-host.mjs        # 假 ctx 装配冒烟
│   ├── smoke-client.mjs      # 产物装载契约冒烟
│   └── check-encoding.mjs    # 编码守卫（BOM / U+FFFD / 乱码 / JSON 合法性）
├── dist/client.js            # 已提交：install_bundle 是 link，不跑构建
└── test/
    ├── url.test.mjs
    ├── parse.test.mjs
    └── store.test.mjs
```

构建口径：**Host 侧没有构建步骤**（Node 直接跑 ESM）；只有 Client 侧过 `esbuild`，产物提交进仓库。

---

## 3. 数据模型

**一个 SQLite 文件**：`$DSH_HOME/storages/rss-lite/rss.db`（默认 `C:\Users\<用户>\.dsh\storages\rss-lite\rss.db`）。

选择 `storages/` 是因为 `dsh-storage-json` 的 `root` 就是 `dshHomePath('storages')`——备份、排查、迁移时和其他 DSH 数据在同一个地方。

### 3.1 DDL（v1，`schema_version = 1`）

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS sources (
  id              TEXT PRIMARY KEY,              -- crypto.randomUUID()
  url             TEXT NOT NULL UNIQUE,          -- 用户输入的原始地址
  name            TEXT NOT NULL,
  category        TEXT,
  source_type     TEXT NOT NULL DEFAULT 'auto'
                  CHECK (source_type IN ('auto','rss','atom','json','youtube','page')),
  enabled         INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  network_mode    TEXT CHECK (network_mode IN ('inherit','off','system','manual','direct')),
  -- 条件请求：省带宽、省限流额度
  etag            TEXT,
  last_modified   TEXT,
  last_checked_at TEXT,                          -- ISO-8601 UTC
  last_status     TEXT CHECK (last_status IN ('ok','degraded','error','auth')),
  last_error_code TEXT,
  last_error_text TEXT,
  created_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sources_due
  ON sources(enabled, last_checked_at);

CREATE TABLE IF NOT EXISTS items (
  id           TEXT PRIMARY KEY,                 -- sha1(source_id || '\0' || dedupe_key)
  source_id    TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  dedupe_key   TEXT NOT NULL,                    -- guid ?? 规范化 url
  title        TEXT NOT NULL,
  url          TEXT NOT NULL,                    -- 规范化后的 URL，永不丢弃
  author       TEXT,
  published_at TEXT,                             -- ISO-8601 UTC，可空
  excerpt      TEXT,                             -- L0 摘要
  excerpt_cut  INTEGER NOT NULL DEFAULT 0 CHECK (excerpt_cut IN (0,1)),
  read         INTEGER NOT NULL DEFAULT 0 CHECK (read IN (0,1)),
  starred      INTEGER NOT NULL DEFAULT 0 CHECK (starred IN (0,1)),
  fetched_at   TEXT NOT NULL
);

-- 同源内按 dedupe_key 去重：重复抓取不产生重复条目
CREATE UNIQUE INDEX IF NOT EXISTS idx_items_dedupe
  ON items(source_id, dedupe_key);

-- 时间线：published_at 缺失时回落到 fetched_at（PRD 决策 D-03）
CREATE INDEX IF NOT EXISTS idx_items_timeline
  ON items(COALESCE(published_at, fetched_at) DESC);

CREATE INDEX IF NOT EXISTS idx_items_unread
  ON items(read, COALESCE(published_at, fetched_at) DESC);
```

### 3.2 设计说明

| 决策 | 理由 |
| --- | --- |
| `dedupe_key` 是**普通列**而不是表达式索引 | 表达式索引在 SQLite 可用，但把"取 guid 还是 url"的决策留在 JS 里，解析器一改就全部可控，也便于调试时肉眼核对 |
| `id = sha1(source_id + '\0' + dedupe_key)` | 稳定、可复算。不再额外存"这次抓到了哪些"——增量靠 `INSERT … ON CONFLICT DO NOTHING` 的 `changes` 值 |
| `COALESCE(published_at, fetched_at)` 建索引 | 有些 Atom 源没有 `published`，只有 `updated`，甚至都没有。排序统一到"有一个时间" |
| `etag` / `last_modified` 落在 `sources` | 条件请求能显著降低被限流概率（对 P2 的 X 尤其重要），现在建好字段，P1 就用上 |
| `excerpt_cut` 独立成列 | PRD §5.1-4 要求"截断时必须可见标记"，用布尔列而不是猜文本长度 |
| 不做 items 的软删除 | 滚动窗口直接 `DELETE`；已沉淀的记录在 P5 的账本里（另一个表），不依赖 items 行存在 |

### 3.3 写入策略

```ts
// 一次抓取的写入是单个事务：源状态 + 条目一起成功或一起失败
db.exec('BEGIN IMMEDIATE')
try {
  for (const raw of result.items) {
    stmtInsert.run(id, sourceId, dedupeKey, title, url, ...)
  }
  updateSourceStatus.run(status, etag, lastModified, now, sourceId)
  db.exec('COMMIT')
} catch (e) {
  db.exec('ROLLBACK'); throw e
}
```

`INSERT OR IGNORE` 的 `changes` 之和就是"新增条数"，直接用于 UI 的"3 条新内容"。

> **实现修正（P1 实测发现）**：只在写入后 `prune` 是不够的。窗口外的条目会「插入 → 被 prune → 下次刷新再插入」，导致每次刷新都虚报「N 条新增」，还白写一遍盘。实测一次 YouTube 刷新虚报 8 条。
>
> 现在的做法是**两条一起**：写入前先算 cutoff，比 cutoff 老的条目**根本不插**（计入 `skippedOld` 并在 `rsslite_add` 的 note 里说明）；写入后再跑一次 `prune` 清理历史遗留。`prune` 的 `WHERE` 带 `starred = 0`，收藏的条目永不被清理。

### 3.4 滚动窗口（PRD FR-3 最后一条）

```sql
DELETE FROM items
WHERE starred = 0
  AND COALESCE(published_at, fetched_at)
    < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?);
```

- 阈值用 `strftime` 生成 **ISO-8601** 字符串，而不是 `datetime('now')`（后者是 `YYYY-MM-DD HH:MM:SS`，带空格，和带 `T` 的 ISO 串做字符串比较在**同一天**会判错）。
- 清理时机：每次刷新成功后跑一次，不额外起定时器。
- 配置项 `retentionDays`，`0` 表示不清理。

### 3.5 迁移

`meta.schema_version` 存整数。迁移是 `Array<{ to: number, up(db) }>`，启动时按序跑，每步一个事务。P1 只有 v1，但**框架第一天就要有**——加字段是迟早的事。

---

## 4. 模块划分

### 4.1 依赖方向（单向，不允许回指）

```
index.js
 ├─ config.js                （无依赖，纯函数）
 ├─ db/store.js ──► db/schema.js ──► db/open.js ──► node:sqlite
 ├─ service.js ──► collect/parse.js
 │              └─► net/fetch.js ──► net/dispatcher.js ──► net/system-proxy.js
 │                                   └─► errors.js
 ├─ url.js                   （无依赖，纯函数）
 ├─ tools.js ──► db/store.js, service.js, errors.js
 ├─ api.js   ──► db/store.js, service.js
 └─ client/                  （独立，只能通过 api.js 的 HTTP 路由拿数据）
```

`url.js`、`errors.js`、`collect/parse.js` 不允许 import 任何 db 或 net 模块——它们要能被单测直接跑（`parse.js` 只依赖 `url.js` 与 `errors.js`）。`db/*` 不许 import `net/*`。

### 4.2 `apply()` 的形状

```ts
export const name = 'rss-lite'
export const inject = ['tools', 'connection']
export const Config = RssLiteConfig

export function apply(ctx: Context, config: Config) {
  const store = openStore(config.storage.dbPath)   // 同步，node:sqlite 是同步 API
  ctx.effect(() => () => store.close(), 'rss-lite: close db')

  for (const def of buildTools(store, config)) {
    ctx.effect(() => ctx.tools.register(def), `rss-lite: tool ${def.name}`)
  }
  installApi(ctx, store, config)
}
```

两点值得记住：

- **`node:sqlite` 是同步 API**（`DatabaseSync`）。这对"抓取后批量写入"反而是优点：事务里没有 await，不会和别的写入交错。**代价**是长查询会阻塞事件循环——所以 v1 所有查询都带 `LIMIT`，禁止全表扫描式列表。
- 每个注册都必须包在 `ctx.effect()` 里，插件卸载时自动收回（`practices.md` 的硬要求）。

---

## 5. 网络层

### 5.1 定案（ADR-0002）

```
有代理 → CONNECT hostname:port，由代理解析域名
无代理 → 本地解析 + 直连
```

**实现约束**：给 `ProxyAgent` **只传 `uri` 和 `proxyTunnel`，绝不传 `connect` / `lookup` / `addresses`**。任何"锁定解析结果"的写法都会把 §1.2 的病重新引入。

```ts
import { ProxyAgent, Agent, fetch } from 'undici'

function dispatcherFor(mode: NetworkMode, cfg: ResolvedConfig): Dispatcher {
  if (mode === 'off' || mode === 'direct') return new Agent({ connect: { timeout: cfg.timeoutMs } })
  const uri = mode === 'manual' ? cfg.proxyUrl : readWindowsSystemProxy()
  if (!uri) return new Agent()
  // ✅ 只给 uri。不要传 addresses / lookup / connect.  ← 本项目要修的核心缺陷
  return new ProxyAgent({ uri, proxyTunnel: true })
}
```

### 5.2 Windows 系统代理

读注册表 `HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings`：

- `ProxyEnable`（DWORD）：`1` 才启用
- `ProxyServer`（字符串）：`127.0.0.1:7890` 或分协议形式 `http=host:port;https=host:port`

已核实本机值：`ProxyEnable=1`、`ProxyServer=127.0.0.1:7890`。

`ProxyOverride`（`<local>` 等）在 v1 **不解析**——代理是全局的，直连需求用 `network_mode: 'direct'` 显式覆盖，比猜绕过列表可靠。

### 5.3 抓取封装

```ts
async function fetchText(url: string, opts: FetchOptions): Promise<FetchResult>
// 负责：超时（AbortSignal.timeout）、UA、响应体积上限（边读边算，超了 abort）、
//       条件请求（If-None-Match / If-Modified-Since）、304 短路、
//       把 undici 的异常翻译成 ErrorCode
```

体积上限默认 5 MiB（PRD §5.3 原值）。超限直接 abort 而不是读完再判——有些坏源会返回几百 MB。

### 5.4 一个必须写进代码注释的事实

> **`UND_ERR_CONNECT_TIMEOUT` 与 HTTP 404 的区别，就是"网络层坏了"与"网络层通了但地址错"的区别。**

2026-12-03 实测：YouTube feed 走代理返回 **404**（我用了错误频道 ID），直连同一地址是 `UND_ERR_CONNECT_TIMEOUT`。所以：

- 拿到 404 / 非 XML → **网络层是好的**，问题在 URL 或源本身。
- 拿到连接超时 → 才是网络层问题，才去提示代理。

`rss_add` 的错误文案必须按这个分叉，否则又会复现 `dsh-rss` 那种"检查网络与代理"的误导。

### 5.5 调度器生命周期（PRD §5.1-8 的实现点）

「关掉代理再打开，不需要重启 DSH 就能恢复抓取」这条验收，落在调度器的复用与失效上：

```ts
class DispatcherCache {
  private key = ''            // `${mode}|${uri}`
  private dispatcher?: Dispatcher

  get(mode: NetworkMode, uri?: string): Dispatcher {
    const key = `${mode}|${uri ?? ''}`
    if (key !== this.key) {
      void this.dispatcher?.close()   // 必须关，否则连接池泄漏
      this.dispatcher = createDispatcher(mode, uri)
      this.key = key
    }
    return this.dispatcher
  }
  close() { void this.dispatcher?.close() }
}
```

三条纪律：

1. **不要每次请求 `new ProxyAgent()`** — 每次都建新连接池，抓 50 个源就是 50 个池，必然泄漏。
2. **系统代理值每个刷新周期重读一次**（不是每次请求），`uri` 变了就换调度器——这样用户在 Clash 里开关代理后，下一次刷新自动生效，无需重启 DSH。
3. `ctx.effect(() => () => cache.close())`，插件卸载时关闭。

---

## 6. 错误分类（PRD FR-2 最后一条）

| `code` | 判定依据 | 给用户的话（要点） |
| --- | --- | --- |
| `proxy-refused` | `ECONNREFUSED` 且配了代理 | 代理没开或端口不对，检查 `127.0.0.1:7890` |
| `proxy-timeout` | `UND_ERR_CONNECT_TIMEOUT` 且走了代理 | 代理连不上目标；确认规则／换节点 |
| `dns-timeout` | `UND_ERR_CONNECT_TIMEOUT` 且直连 | 直连超时，**很可能是 DNS 污染**；建议改用代理模式 |
| `dns-fail` | `ENOTFOUND` / `EAI_AGAIN`，或直连时 `ECONNREFUSED` | 域名解析失败或连接被拒；检查地址拼写 |
| `fake-ip` | 解析结果落在 `198.18.0.0/15` | 「当前 DNS 被代理接管，请用代理模式（域名 CONNECT），不要直连」 |
| `dns-private` | 解析到私网/保留地址 | 直连模式拒绝；提示改代理 |
| `tls` | `ERR_TLS_*` / `CERT_*` | 证书或中间人问题 |
| `socket` | `UND_ERR_SOCKET` | 连接中途被关闭，重试通常能解决 |
| `not-feed` | 返回 HTML 且解析不出 feed | 「这是网页不是订阅源；YouTube 请用 `feeds/videos.xml?playlist_id=`」 |
| `auth` | 401 / 403 | 需要登录；v1 不支持需 Cookie 的源 |
| `http-404` | 404 | **地址不存在（说明网络是通的）**——把 §5.4 的判据直接写进文案 |
| `http-4xx` | 其它 4xx | 请求被拒绝；检查是否需要额外参数 |
| `http-5xx` | 5xx | 源站故障，稍后重试 |
| `rate-limited` | 429（X 的 syndication 常见） | 限流：30 次/15 分钟/出口 IP；等一会儿或改用 RSSHub |
| `x-structure` | X 页面里找不到 `__NEXT_DATA__` | X 可能改版；改用 RSSHub 源 |
| `too-large` | 超过 `maxBodyBytes` | 响应过大已中止 |
| `timeout` | 总超时 | 抓取超时 |
| `parse` | XML/JSON 结构损坏 | 源格式异常 |
| `empty` | 解析成功但 0 条目 | 该源暂无内容（**不是错误**，`status: 'degraded'`） |
| `internal` | 其它异常 | 未归类；附原文反馈 |

`empty` 单独成一类很重要：不少订阅源会间歇性返回 0 条，不能报成失败。

> 这张表是**实现里真实存在的全集**（`src/errors.js` 的 `ErrorCode`）。改代码时同步这张表；ROADMAP 的 P3 出口以它为准。

---

## 7. URL 规范化（PRD §2.7 的落地）

```ts
function normalizeUrl(raw: string, base?: string): string
```

按序执行：

1. 用 `base` 解析相对地址；非法直接返回空串（**禁止猜 URL**）。
2. 协议小写；去掉 fragment。
3. 去掉跟踪参数（大小写不敏感）：
   `utm_*`、`fbclid`、`gclid`、`gclsrc`、`mc_cid`、`mc_eid`、`yclid`、`igshid`、`ref`、`ref_src`、`spm`、`si`、`_hsenc`、`_hsmi`。
4. **保留其余 query**（不能一刀切删 query，很多站点靠 query 区分文章）。
5. YouTube 归一：

   | 输入 | 输出 |
   | --- | --- |
   | `youtube.com/watch?v=ID&t=30s` | `https://www.youtube.com/watch?v=ID` |
   | `youtu.be/ID?t=30` | `https://www.youtube.com/watch?v=ID` |
   | `youtube.com/shorts/ID` | `https://www.youtube.com/watch?v=ID` |
   | `m.youtube.com/...`、`music.youtube.com/...` | 主机统一为 `www.youtube.com` |

6. 主机小写；去掉默认端口（`:80` / `:443`）。
7. **不**去掉路径末尾斜杠（会改变服务器语义）。

单测覆盖：PRD §5.1-3 的验收直接用 `url.test.mjs` 的用例表断言。

---

## 8. 采集器

```ts
export interface CollectResult {
  status: 'ok' | 'degraded' | 'error' | 'auth'
  source?: { title?: string; etag?: string; lastModified?: string }
  items: RawItem[]
  note?: string
  error?: { code: ErrorCode; message: string; hint: string }
}

export interface Collector {
  type: SourceType
  /** 返回 0~1 的置信度；0 表示不接这个源 */
  detect(url: string, contentType: string, body: string): number
  collect(src: Source, ctx: CollectCtx): Promise<CollectResult>
}
```

P1 只有三个采集器：

| type | 识别 | 说明 |
| --- | --- | --- |
| `rss` | `<rss>` / `<channel><item>` | 含 RSS 1.0 (RDF) 的常见变体 |
| `atom` | `<feed xmlns="…Atom">` / `<entry>` | `link[rel=alternate]` 优先 |
| `jsonfeed` | `content-type: application/json` 且 `{version, items}` | JSON Feed 1.x |

**注意：P1 不做 `youtube` 专用采集器。** YouTube 的 `feeds/videos.xml` 本身就是 Atom，走 `atom` 采集器就能拿到条目（实测 15 条）。P1.5 才加专用采集器，目的是补频道名/头像与 URL 归一，而不是"才能抓到"。

解析器：`fast-xml-parser`（MIT，`dsh-rss` 同款）。必须开 `ignoreAttributes: false`、`activeSubscriptions` 之类不适用；对 HTML 实体与 CDATA 要显式处理——RSS 的 `<description>` 经常夹 HTML。

### 8.1 L0 摘要生成（PRD FR-4 L0）

```ts
function makeExcerpt(html: string | undefined, max = 120) {
  const text = stripTags(html ?? '').replace(/\s+/g, ' ').trim()
  if (text.length <= max) return { excerpt: text, cut: false }
  // 优先在句末截断，避免把句子劈成两半
  const slice = text.slice(0, max)
  const punc = Math.max(slice.lastIndexOf('。'), slice.lastIndexOf('. '), slice.lastIndexOf('！'), slice.lastIndexOf('? '))
  const body = punc >= max * 0.5 ? slice.slice(0, punc + 1) : slice
  return { excerpt: body, cut: true }
}
```

- **零请求、零模型**（PRD §5.1-5 可验证）。
- `cut` 落库为 `excerpt_cut`，UI 显示「来自订阅摘要 · 已截断」。

---

## 9. Agent 工具（P1：6 个）

一律用 `dsh-tools` 的 `defineTool`：

```ts
import { defineTool } from '@deepseek-ai/dsh-tools'

ctx.tools.register(defineTool({
  name: 'rss_list',
  description: '列出已订阅的 RSS/Atom/JSON 源。返回每个订阅的 url、name、category、启用状态与最近抓取结果。',
  parameters: {},
  async execute(args, exec) { return { feeds: store.listSources() } },
}))
```

| 工具 | 参数 | 返回（要点） |
| --- | --- | --- |
| `rsslite_list` | — | `feeds[]`、`total` |
| `rsslite_add` | `url` 必填，`name?`、`category?` | 先抓取校验；成功返回 `{ ok, created, itemCount, note, feed }`，失败返回带 `code` 的分类错误 |
| `rsslite_remove` | `id` 或 `url` 或 `name`，三者至少一个 | 归一化后删除；同名全删并报告数量 |
| `rsslite_check` | `url` | 不发写操作；返回 `{ ok, kind, title, itemCount, sample }` |
| `rsslite_fetch` | `id` 或 `url` 或 `name`；`limit?`（1–100，默认 20） | 抓取并**落库**，返回 `items[]`（含 `url`） |
| `rsslite_health` | — | **不发网络请求**：订阅数、库文件路径与大小、schema 版本、网络策略、配置有效性 |

三条纪律：

1. **`rsslite_health` 绝不发网络请求**（PRD §5.1-7）。它要能在断网时回答"我坏了没有"。
2. **错误必须是中文 + 可执行建议**，且带 `code`，与 §6 的表格一致。
3. **工具的输出是给模型看的**，所以 `rsslite_fetch` 返回里每条必须带 `url`——否则 agent 无法把内容递给浏览器。

> **工具定义用裸 JSON Schema，不用 `defineTool`。** 实测 `@deepseek-ai/dsh-tools` 在 profile 的解析路径上不可达，而 registry 直接接受 `{ name, description, parameters, output: { schema, render }, execute }` 形状的裸定义（同生态 `dsh-rss` 即为裸定义）。`parameters` 是标准 JSON Schema（`{ type: 'object', properties, required }`），不是 DSH 的 schema DSL。详见 [ADR-0004](./adr/0004-plain-esm-host.md)。

---

## 10. API 路由

**只注册一条已鉴权路由**（客户端同源 cookie 访问）：

```ts
ctx.inject(['connection'], (host) => {
  host.effect(() => host.connection.fetch.register({
    path: '/api/rss-lite/rss',
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: (request) => handleRssApi(request, store, config),
  }), 'rss-lite: api route')
})
```

| 方法 | 语义 |
| --- | --- |
| `GET` | 快照：`{ revision, sources[], items[], counts, config: { excerptMaxChars, retentionDays } }` |
| `POST` | 动作：`{ action, ...args }` |

动作清单（P1）：

| `action` | 参数 | 说明 |
| --- | --- | --- |
| `refresh` | `sourceId?`（缺省=全部启用的源） | 并发 3，返回新增条数 |
| `add` | `url`, `name?`, `category?` | 内部复用 `rss_add` 的逻辑 |
| `remove` | `id` | |
| `toggle` | `id`, `enabled` | |
| `markRead` | `ids[]` 或 `all: true` | |
| `star` | `id`, `starred` | |

约定：

- `revision` 用一个自增整数（存在 `meta`），每次写操作 +1。客户端用它判断"是否需要重取"。
- **不引入 `webServer.register` 的裸路由**：v1 没有独立设置页，少一条带非连接鉴权的入口，攻击面更小。P4/P5 若要给外部工具用再加。
- 请求体大小上限 64 KiB；`ids` 数组上限 500。

---

## 11. 客户端

### 11.1 模块外壳（`dist/client.js` 的开头与结尾）

```js
window.__ModuleLoader__.load({
  id: 'dsh-rss-lite',
  factory(require) {
    const React = require('react')
    // …esbuild 打进来的组件代码…
    return { inject: ['slots', 'locale'], apply(ctx) { /* 注册 slot */ } }
  },
})
```

`react` 必须 **external**，从宿主模块表取；绝不能打进 bundle 里（会出两份 React）。

### 11.2 挂载点（ADR-0003）

```ts
apply(ctx) {
  ctx.slots.inject('main', () =>
    ctx.slots.register({ name: 'main', key: 'dsh-rss-lite' }, RssPanel))

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      { name: 'sidebar.panellist', id: 'dsh-rss-lite', order: 60, label: () => t('title') },
      RssIcon,
    ))
}
```

### 11.3 面板行为（对应 PRD 场景 A）

- 打开即 `GET` 快照；若 `sources` 为空，显示引导（"用 `rss_add` 添加第一个订阅"）。
- 顶栏：`刷新`、`全部已读`、未读数。
- 每行：来源名 · 标题 · 相对时间 · **一句 L0 摘要** · `跳转`。
- `跳转` → 不能直接 `window.open` 就算完（会被弹窗拦截），要 `window.open(url, '_blank', 'noopener')` 并在失败时降级为显示可复制链接；打开后按配置标记已读。
- 摘要被截断时显示 `· 已截断`。
- 空状态、加载中、错误三态都要有，且样式走 `--dsw-alias-*` 主题变量。

### 11.4 样式

- 只用 `--dsw-alias-*` 主题 token，不写死颜色（`practices.md` 要求）。
- CSS 类名统一 `dsh-rss-lite-` 前缀。
- 在组件内以 `<style>` 元素渲染（卸载即移除），不往 `document.head` 插全局样式。

---

## 12. 构建与安装

### 12.1 `package.json` 关键字段（实际值）

```json
{
  "name": "dsh-rss-lite",
  "version": "0.1.0",
  "type": "module",
  "main": "src/index.js",
  "exports": {
    ".": "./src/index.js",
    "./client": "./dist/client.js",
    "./cordis.patch.yml": "./cordis.patch.yml",
    "./locale/*.json": "./locale/*.json",
    "./icon": "./icon.svg"
  },
  "files": ["src", "dist", "cordis.patch.yml", "locale/*.json", "docs", "icon.svg", "README.md"],
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "immediately": true,
      "inject": ["@deepseek-ai/dsh-client-ui-layout", "@deepseek-ai/dsh-client-ui-sidebar"]
    }
  },
  "engines": { "node": "^22.19.0 || >=24.0.0", "dsh": ">=0.2.2-rc.5" },
  "dependencies": { "fast-xml-parser": "^5.12.1", "undici": "^8.14.0" },
  "devDependencies": { "esbuild": "^0.28.2" }
}
```

`dependencies` 只有 **2 个**包，全部 MIT、全部零原生依赖。`node:sqlite` 是 Node 内置，不进依赖；`schemastery` 已移除（不导出 `Config`，见 §12.4）。

`dsh.client.inject` 只用来**排序激活**：`main` slot 由 layout 提供，`sidebar.panellist` 由 sidebar 提供。

### 12.2 构建

```json
"scripts": {
  "build": "node scripts/build-client.mjs",
  "test": "node --test test/",
  "verify": "node scripts/verify.mjs"
}
```

`scripts/build-client.mjs`：`esbuild` 打 `src/client/index.jsx` → CJS bundle（`external: ['react']`，`jsx: transform` + `jsxFactory: React.createElement`）→ 前后拼 `window.__ModuleLoader__.load` 外壳 → 写 `dist/client.js`（约 25 KB）。

**Host 侧没有构建**：Node 直接跑 ESM。代价是没有类型检查，所以用三重保险替代：单测（`node --test`）、假 ctx 装配冒烟（`scripts/smoke-host.mjs`）、产物装载契约冒烟（`scripts/smoke-client.mjs`）。

### 12.4 为什么不导出 `Config`（schemastery）

DSH 允许插件导出 `Config` 在激活时校验配置。本插件**故意不导出**，改用手工解析（`src/config.js`），理由：

1. schema 校验失败只会给一句泛泛的类型错误；手工解析能给「`network.proxyUrl` 必须是 http(s) 地址；SOCKS 代理不被支持」这种**可执行**的中文提示。
2. 少一个依赖，少一处与 DSH 版本的耦合（`schemastery` 在宿主和插件里各有一份，版本漂移时行为不一定一致）。
3. 同生态的 `dsh-rss` 也是手工解析，路径已验证。

代价：配置项在插件详情页没有图形化表单（本来 v1 也没有设置页，见 [ADR-0003](./adr/0003-ui-surface.md)）。

### 12.3 加载期自检（模块顶层，早于 `apply`）

```ts
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
try {
  require('node:sqlite')
} catch {
  throw new Error(
    `dsh-rss-lite 依赖内置模块 node:sqlite，当前 Node ${process.version} 不支持。` +
    `请使用 Node ^22.19.0 或 >=24.0.0（见 package.json 的 engines）。`,
  )
}
```

放在模块顶层而不是 `apply` 里：这样插件行会直接变成 `failed` 并带上这条消息，用户一眼能看到原因；若放进 `apply`，容易被构造成"插件加载了但没有功能"。

宁可**明确失败**，也不要让用户遇到一个"库里没数据但也不报错"的插件。

### 12.4 安装

用 `plugin_manager` 的 `install_bundle`，`target` 传包目录绝对路径。装完在 **Plugins** 页确认行状态，然后**新开一个会话**验证（当前会话拿不到新工具）。

---

## 13. 已实测的坑（Do not re-discover）

以下四条都是 2026-12-03 在本机跑出来的，**不是从文档抄的**。写代码前先读这节。

### 13.1 代理：域名 CONNECT 的确是对的

| 测试 | 结果 |
| --- | --- |
| YouTube feed 经 `ProxyAgent` 域名 CONNECT | 出现 404 / 200，**都不超时** |
| 同一 URL 直连 | `UND_ERR_CONNECT_TIMEOUT`（10.2 s） |
| Cloudflare Blog 经代理 / 直连 | 都是 200、20 条（未污染域名两条路都通） |

→ 网络层设计成立。**判据即 §5.4：404 ≠ 网络坏。**

### 13.2 YouTube 频道：`UULF` 必须剥掉 `UC`

| URL 形式 | 结果 |
| --- | --- |
| `playlist_id=UULF{去掉 UC}` | **200，15 条** |
| `playlist_id=UULFUC…`（保留前缀） | **404** |
| `channel_id={UC…}` | 200，15 条（含 Shorts／直播，与上一行首条不同） |

→ 默认用 UULF（PRD 决策 D-05），差一个前缀就 404，且报错看不出原因。

### 13.3 InnerTube 零成本字幕：成立

`POST youtubei/v1/player` + `ANDROID 20.10.38` 上下文 → **200，6 条轨，manual 排在 asr 前面**。无 Key、无 Cookie、无登录，走代理即可。

### 13.4 ⚠️ 字幕响应是 `timedtext format="3"`，不是 `srv1`

```
<timedtext format="3"><body><p t="2587" d="1974">All right, welcome to the new…</p>
```

不是 `<text start="…" dur="…">`。而且 **`&fmt=json3` / `&fmt=srv1` 完全无效**——三种 fmt 请求返回**逐字节相同**的 format 3（签名参数里 `sparams` 已经固定了格式）。

后果：按 youtube-transcript-api 那套 srv1 写法实现的解析器，会**拿到 0 条字幕且不抛错**，被当成"该视频无字幕"静默降级。

**两条硬要求**（写进 P4 的验收）：

1. 解析 `<p t d>`，并把内部可能出现的 `<s>`（卡拉 OK 词级标签）剥掉后再拼接。
2. **字幕数组为空必须抛错**，不许静默降级——否则这种 bug 永远发现不了。

---

### 13.5 YouTube 的频道名不在订阅源里

UULF 播放列表 feed 的 `<title>` 永远只是 `Videos`（有时是 `Uploads`）。直接用它当订阅名，结果是**所有 YouTube 订阅都叫同一个名字**，面板分不出来。

所以 P1.5 的做法是：

1. 从输入推导 `channelId`（`@handle` 抓页面解析；`/channel/UC…` 直接取；`UULF{rest}` 反推 `UC{rest}`）。
2. 需要名字时抓一次 `https://www.youtube.com/channel/<id>`，取 `<meta property="og:title">`。
3. 命名优先级：**用户显式给的 > 频道页真名 > feed 标题 > 地址**。

实测：`@mkbhd` 解析出「Marques Brownlee」，而不是 `Videos`。

抓 HTML 时换用浏览器 UA（`Mozilla/5.0 … Chrome/131…`）：YouTube 对非浏览器 UA 可能返回不含频道信息的降级页。feed 请求仍用插件自己的 UA。

### 13.6 不要把「新窗口是否被拦截」建立在 `window.open` 的返回值上

`window.open(url, '_blank', 'noopener,noreferrer')` 在带 `noopener` 特性时**按规范返回 `null`**，即使窗口正常打开。用它判断拦截必然误报——用户实测到「新窗口开了，但面板提示『浏览器拦截了新窗口，请手动打开』」。

最终做法：跳转交给原生 `<a href target="_blank" rel="noopener noreferrer">`，JS 只负责标记已读。顺带免费拿到中键点击与右键复制链接。

### 13.7 X 只剩一条直连路径（三条都实测过）

| 路径 | 实测结果 | 结论 |
| --- | --- | --- |
| syndication `srv/timeline-profile` | 200 时可用（曾拿到 401 KB 含 `__NEXT_DATA__`）；但高频 429，本次持续 25 分钟不恢复 | **唯一可用**，但硬限额 30 次/15 分钟/出口 IP |
| GraphQL `UserTweets` / `UserByScreenName` | `guest/activate.json` 200 拿到 token，业务端点一律 **403 空响应** | 不可用：X 现在要浏览器生成的 `x-client-transaction-id` |
| `api.fxtwitter.com/<handle>` | 200，**只有用户资料，没有时间线** | 只用来做存在性校验与命名 |

所以 `collect/x.js` 的分工是：fxtwitter 判「账号在不在 + 叫什么」，syndication 取条目，限流则 `degraded` 并保留旧条目。

**解析要留后路**：主路径是 `props.pageProps.timeline.entries[].content.tweet`，但 X 改版会让它失效。所以再退一层——**结构无关的深搜**：递归找同时带 `id_str`、`full_text`、`created_at` 的对象。两者都拿不到才报 `x-structure`。

### 13.8 改 CHECK 约束要重建表，且必须临时关外键

`source_type` 的白名单在 v1 里写死了 `('auto','rss','atom','json','youtube','page')`，加 X 就是加一个枚举值——但 **SQLite 改不了 CHECK 约束**，只能建新表 → 拷数据 → 删旧表 → 改名（迁移 v3）。

这里有个会静默毁数据的坑：`items.source_id` 是 `REFERENCES sources(id) ON DELETE CASCADE`，`DROP TABLE sources` 会**级联删掉所有条目**。而 `PRAGMA foreign_keys` 在事务内不生效，所以必须在 `migrate()` 外面切换：

```js
db.exec('PRAGMA foreign_keys = OFF')
try { version = migrate(db) } finally { db.exec('PRAGMA foreign_keys = ON') }
```

实测：v1 库（2 订阅 / 28 条目）升到 v3 后数据无损、外键恢复。

### 13.9 插件自己发模型请求必须带 `sessionId`

`opencode` / `opencode-go` 这类 provider 要求每个请求带 `x-opencode-session` 路由头，否则上游直接 **400 `MissingSessionID`**：

```json
{"type":"MissingSessionID","message":"Request is missing x-opencode-session and cannot be routed efficiently."}
```

这个头**不是配置项**，而是 pi-ai SDK 从 `sessionId` 自动生成的：

```js
// @earendil-works/pi-ai/dist/providers/opencode-headers.js
const OPENCODE_SESSION_HEADER = "x-opencode-session";
// "Adds OpenCode's required per-conversation routing header before API dispatch."
if (!options?.sessionId || hasHeader(...)) return options;
return { ...options, headers: { ...options.headers, [HEADER]: options.sessionId } };
```

而 DSH 的 pi-ai 适配器只在 `GenerateOptions.sessionId !== undefined` 时才把它往下传。**agent loop 每次都会传；插件发起的调用必须自己补**：

- 工具路径：`exec.agent.session.id`
- 面板 / CLI 路径：没有真实会话，用一个稳定的插件级 id（本实现用 `rss-lite`）

漏了它，报错看起来像「模型不可用」或「INVALID_REQUEST」，很容易被误判成凭据问题或采样参数问题。

---

## 14. 本设计明确不做

- ❌ 不做 FTS 全文索引（P3 的 `rss_search` 用 `LIKE` 就够，先不引入 FTS 的复杂度）
- ❌ 不做数据库连接池／异步封装（`DatabaseSync` 就是同步的，别包一层假的异步）
- ❌ 不做多进程写保护（DSH 单进程；WAL + `busy_timeout` 已经够）
- ❌ 不做 items 的全文缓存（PRD §2.4 已列为非目标）
- ❌ 不做 Service Worker、离线 PWA、IndexedDB 缓存
- ❌ 不在 Host 侧做任何 HTML 渲染或 feed 样式化
