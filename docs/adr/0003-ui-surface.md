# ADR-0003：面板挂载面与前后端通信方式

| 项 | 内容 |
| --- | --- |
| 状态 | **已接受** |
| 日期 | 2026-12-03 |
| 决策者 | 用户 |
| 影响 | `DESIGN-v1.md` §10、§11；PRD 场景 A |

---

## 1. 背景

PRD 场景 A 要求"侧栏出现 RSS 面板入口，面板显示条目列表"。在 DSH 里,"侧栏入口"和"页面内容"是**两个不同的 slot**，选错就要重做样式与交互。

同时必须先确定：浏览器里的面板怎么拿到 Host 侧的条目数据？

---

## 2. 事实基础（读安装版本的源码得到，非猜测）

| 事实 | 出处 |
| --- | --- |
| 侧栏入口是 `sidebar.panellist`（list slot，注册项 `{ id, order, label }`，组件收到 `{ size }` 画图标） | `dsh-client-ui-sidebar/src/client/index.ts` |
| 全页内容挂在 `main` slot，用 `key` 区分 | `dsh-rss/lib/client.js` 的 `register()`：`ctx.slots.register({ name: 'main', key: id }, component)` |
| 客户端模块格式是 `window.__ModuleLoader__.load({ id, factory(require) })`，React 由宿主模块表提供（`require('react')`） | `templates/decoration/client.js` |
| 页面可以用普通同源 `fetch` 调已鉴权路由，靠 cookie 认证 | `dsh-rss/lib/client.js`：`fetch('api/dsh-rss/subscriptions', { credentials: 'same-origin' })` |
| Host 侧注册已鉴权路由：`ctx.inject(['connection'], h => h.connection.fetch.register({ path, methods, requestBody, fetch }))` | `dsh-rss/lib/web.js` |
| 另有 `webServer.register({ kind: 'exact', path, handler })` 可注册**非连接**的裸 HTTP 路由 | 同上（dsh-rss 用它做独立设置页） |

---

## 3. 决策

### 3.1 UI 挂载面

- **全页面板**：`ctx.slots.register({ name: 'main', key: 'dsh-rss-lite' }, RssPanel)`
- **侧栏入口**：`ctx.slots.register({ name: 'sidebar.panellist', id: 'dsh-rss-lite', order: 60, label }, RssIcon)`
- **v1 不做独立设置页**，也不注册裸 HTTP 路由。订阅管理在面板内完成。

### 3.2 前后端通信

- **只注册一条已鉴权路由** `/api/rss-lite/rss`，`GET` 取快照、`POST` 发动作。
- 客户端用**相对路径 + `credentials: 'same-origin'`** 调用，不额外造 token 机制。
- **不使用** `ctx.remote`（typert RPC）——它是给跨端强类型调用用的，为一个 RSS 面板引入 descriptor 生成是过度设计。

### 3.3 客户端构建

- 手写 `window.__ModuleLoader__.load` 外壳，`esbuild` 打包 TSX，**`react` 声明为 external**。

---

## 4. 理由

### 4.1 为什么是 `main` 而不是"侧栏内嵌小列表"

`main` slot 是 DSH 唯一给出**完整内容区**的座位，天然带主题、滚动与自适应宽度。塞进侧栏（约 260 px）会导致：标题要截断、摘要放不下、`跳转` 与 `标记已读` 抢位置——场景 A 的"一眼可读"直接失效。

`dsh-rss` 的 434 KB 画报 UI 也证明了这条路可行，但我们只用它的**挂载方式**，不用它的视觉方案。

### 4.2 为什么走 `connection.fetch` 而不是 `webServer`

| | `connection.fetch.register` | `webServer.register` |
| --- | --- | --- |
| 鉴权 | **已鉴权**（走连接层，校验来源） | 裸 HTTP，需自己写 `requestGuard` |
| 用途 | 客户端与 Host 通信 | 独立页面、外部工具、非连接访问 |
| v1 需要 | ✅ | ❌ |

v1 没有独立设置页，也没有外部调用者，所以**不注册裸路由**——少一个攻击面，也少一段要自己维护的守卫代码。P4/P5 若确实要给外部工具用，再按需加。

### 4.3 为什么不用 `ctx.remote`

`dsh-api-gateway` 的 `remote` 面是为**强类型、跨端、可流式**的调用设计的：要生成 descriptor、注册 namespace、处理 codec。我们的接口只有"一个快照 + 若干个动作"，两个 HTTP 方法就能表达完。用 RPC 会把简单问题复杂化，并且给 P1 增加一个必须先搞懂的子系统。

### 4.4 为什么 `react` 必须 external

`ui-plugin.md` 明确：React 来自浏览器模块表，**不要**装第二份 React。打进来会导致 hooks 报 "Invalid hook call"——而且症状会指向错误的地方。

---

## 5. 后果

**正面**

- 面板拿到完整内容区，样式与交互空间充足。
- 通信面最小：1 条路由、2 个方法、1 个 `revision` 字段。
- 客户端构建只需 30 行脚本，无框架、无 dev server。

**负面 / 需承担**

- 需要自己写 esbuild 外壳脚本（一次性，约 30 行）。
- 没有独立设置页 → 用户改代理/超时等**配置项仍需编辑 `cordis.patch.yml`**。这是 v1 的已知取舍：v1 的配置项不超过 10 个，且不常改。
- `sidebar.panellist` 的 list slot 语义要求提供 `id` 与 `order`；`order: 60` 是暂定值，可能与用户已装插件的顺序打架，P1 装好后要肉眼确认一次。
- 面板的"打开即刷新"会让首次打开有一次网络往返；需要在 UI 上区分"加载中"与"没有更新"。

---

## 6. 考虑过的替代方案

| 方案 | 否决理由 |
| --- | --- |
| 只做 `sidebar.panellist` 内嵌小列表 | 宽度不足，场景 A 的"一眼可读"无法达成 |
| 做成 conversations 里的 Chat row | 场景 A 是"扫一眼更新"，不是对话；语义与生命周期都不对 |
| 用 `ctx.remote` 做 RPC | 强类型与流式能力用不上，引入 descriptor 生成的复杂度 |
| 注册 `webServer` 裸路由给前端用 | 要自己维护鉴权守卫，v1 无此必要 |
| 在 Host 侧渲染 HTML 用 iframe 嵌入 | `practices.md` 明确禁止：iframe 拿不到主题 token、明暗切换与 locale |

---

## 7. 复审条件

1. 需要在 DSH 设置页里提供图形化配置编辑（那时加 `webServer` 路由 + 设置页）。
2. 面板需要流式更新（如"抓取进度"逐条推送），HTTP 快照模型不够用——那时评估 `ctx.remote` 的 stream 面。
3. `sidebar.panellist` 的注册契约变化（安装版本升级后需重新核对）。
