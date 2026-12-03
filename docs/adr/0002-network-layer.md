# ADR-0002：网络层走代理的方式

| 项 | 内容 |
| --- | --- |
| 状态 | **已接受** |
| 日期 | 2026-12-03（结论源自 2026-12-02 的四组对照实验，2026-12-03 复核） |
| 决策者 | 用户 |
| 影响 | `DESIGN-v1.md` §5、§6；PRD FR-2、G1 |

---

## 1. 背景

`dsh-rss@0.12.2` 在本机订阅 YouTube 频道必然失败（`fetch failed`），开 Clash TUN 模式才恢复。用户不接受长期开 TUN。

**根因**（四组实验，详见 `docs/archive/PRD-v0.3.md` §1.2）：本机 DNS 被污染，返回假 IP；`dsh-rss` 的设计是"本地解析 → 校验是公网地址 → 把该 IP 钉进代理隧道"。假 IP 也是公网地址，通过了校验，于是代理被要求去连一个错误 IP，必然超时。

---

## 2. 决策

> **走代理时，CONNECT 只发域名，永远不把本地解析的 IP 钉进隧道。让代理去解析。**

实现约束（写进代码评审 checklist）：

1. `ProxyAgent` **只传 `uri` 和 `proxyTunnel`**。
2. **禁止**传 `connect` / `lookup` / `addresses` 任何一项来"覆盖解析结果"。
3. **不做 DoH 回退**——域名 CONNECT 之后 Fake-IP 问题自动消失，加了纯属多余分支。
4. 保留一个 `network.pinDns`（默认 `false`），**只为**确有"锁定解析结果"需求的极端场景存在，默认路径上永不启用。

四种模式（全局默认 + 每源覆盖）：

| 模式 | 行为 |
| --- | --- |
| `off` | 直连 |
| `system` | 读 Windows 注册表拿系统代理，域名 CONNECT |
| `manual` | 用配置的 `proxyUrl`，域名 CONNECT |
| `direct` | **该源**强制直连（国内源、RSSHub 自建实例） |

---

## 3. 证据

2026-12-03 在本机复核（Node v26.13.1，`undici@8`，代理 `127.0.0.1:7890`，TUN 关闭，注册表 `ProxyEnable=1`）：

| # | 测试 | 结果 | 含义 |
| --- | --- | --- | --- |
| 1 | `new ProxyAgent({ uri, proxyTunnel: true })` 请求 YouTube feed | **HTTP 404**（1.4 s） | 隧道建立成功、TLS 完成、到达 YouTube——只是 URL 里的频道 ID 错了 |
| 2 | 同一 URL 直连 | `UND_ERR_CONNECT_TIMEOUT`（10.2 s） | DNS 污染复现，与 v0.3 诊断一致 |
| 3 | Cloudflare Blog 经代理 | 200，20 条 | 未污染域名走代理同样健康 |
| 4 | Cloudflare Blog 直连 | 200，20 条 | 未污染域名直连也通——证明问题在 DNS，不在网络 |

**第 1 行是本次最有力的证据**：它把"网络层坏"和"URL 错"彻底分开了。而这正好构成了产品里最有用的诊断判据：

> **404 / 非 XML → 网络层是通的，问题在地址。**
> **连接超时 → 才是网络层问题。**
> `dsh-rss` 的"检查网络与代理"文案把这两件事混成一件，所以它误导。

复现命令：

```js
import { ProxyAgent, fetch } from 'undici'
const pa = new ProxyAgent({ uri: 'http://127.0.0.1:7890', proxyTunnel: true })
const r = await fetch('https://www.youtube.com/feeds/videos.xml?playlist_id=UULF<id 去掉 UC 前缀>', { dispatcher: pa })
console.log(r.status)          // 预期 200；用错误 id 则 404（仍然证明隧道是通的）
```

补充实测（同批）：

- `playlist_id=UULF{UULF + 去掉 UC}` → **200，15 条**
- `playlist_id=UULFUC…`（保留 `UC`）→ **404**（错误信息里看不出原因）
- `channel_id={UC…}` → 200，15 条（含 Shorts／直播）

---

## 4. 后果

**正面**

- DNS 污染、Fake-IP、IPv6 偏好、ISP 劫持等**一整类问题同时消失**，不需要 TUN。
- 逻辑更简单：不需要 DoH 客户端、不需要解析结果校验分支、不需要维护 IP 白名单。
- 与 MrRSS（Go `net/http`，走标准域名 CONNECT）行为一致——它正是"设个端口就能看 YouTube"的现成证明。

**负面 / 需承担**

- 直连模式下若真的遇到 Fake-IP，必须**明确报错并引导切代理**，而不是静默失败（错误码 `fake-ip`，见 DESIGN §6）。
- 系统代理只读 `ProxyEnable` / `ProxyServer`，**不解析 `ProxyOverride`**。绕过列表的需求改由 `direct` 模式显式表达——比猜绕过规则可靠。
- 代理若本身按域名做分流（Clash 规则），行为取决于用户规则，插件不干预。

---

## 5. 考虑过的替代方案

| 方案 | 否决理由 |
| --- | --- |
| 保留 pin IP，但先做 DoH 校验 | 多一个网络依赖、多一类失败模式；域名 CONNECT 已经根治，没必要 |
| 内置 DoH 客户端（Cloudflare/Google） | 走代理时 DoH 查询同样要过隧道；而不走代理时 DoH 本身也可能被污染路径影响 |
| 让用户开 TUN | 用户明确拒绝：接管全局网络、影响其他软件、增加排障成本 |
| 用 `global-agent` / 环境变量 `HTTPS_PROXY` 兜底 | 无法按源覆盖；且与 undici 的 dispatcher 语义重叠，容易产生"看着设了代理却没生效"的错觉 |

---

## 6. 复审条件

1. 用户环境切到 `system` 代理会返回分协议配置（`http=…;https=…`）且需要区分——那时补解析。
2. DSH 自身提供统一的网络服务（`ctx.http` 之类），则应改为注入它而不是自带 undici。
3. 出现必须锁定解析结果的合规场景——才启用 `pinDns`，并同时补 DoH。
