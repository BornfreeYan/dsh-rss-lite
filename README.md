# dsh-rss-lite

DSH（DeepSeek Harness）的**轻量 RSS 订阅插件**：只负责「知道有更新」和「把内容整理进知识库」，阅读与观看交给浏览器和已有扩展。

> **状态：方案已冻结，尚未开始编码。** 本仓库当前只有设计文档。

## 它解决什么

`dsh-rss@0.12.2` 在本机订阅 YouTube 必然失败，开 Clash TUN 才恢复。根因不是代理没配，而是它把本地 DNS 解析出的 **IP 钉进了代理隧道**——本机 DNS 被污染，返回假 IP，代理于是去连一个不存在的地址。

本插件的网络层只做一件事：**CONNECT 只发域名，永不 pin IP。** 于是 DNS 污染、Fake-IP、IPv6 偏好这一整类问题同时消失，不需要 TUN。

## 边界

| 做什么 | 不做什么 |
| --- | --- |
| 抓订阅、去重、增量、已读、跳转 | ❌ 不做视频播放器、字幕滚动、时间戳跳转 |
| 三级按需摘要（L0 抓取时 / L1 正文 / L2 字幕） | ❌ 不做全文阅读页、双语对照排版 |
| 按 `AGENTS.md` 沉淀进知识库 | ❌ 不做多端同步、不做 RSSHub 实例 |

一句话：**DSH 负责「知道有更新」和「整理」，浏览器负责「读」和「看」。**

## 文档

| 文件 | 内容 |
| --- | --- |
| [docs/PRD.md](docs/PRD.md) | 需求：定位、场景、功能需求、验收标准（**已冻结**） |
| [docs/ROADMAP.md](docs/ROADMAP.md) | 阶段划分、决策门、未决问题清单 |
| [docs/DESIGN-v1.md](docs/DESIGN-v1.md) | 技术方案：SQLite schema、模块划分、API、已实测的坑 |
| [docs/adr/0001](docs/adr/0001-storage-and-codebase.md) | 存储用 `node:sqlite`；不从 `dsh-rss` fork |
| [docs/adr/0002](docs/adr/0002-network-layer.md) | 网络层：域名 CONNECT，不做 DoH 回退 |
| [docs/adr/0003](docs/adr/0003-ui-surface.md) | 面板挂 `main` slot；通信走一条已鉴权路由 |
| [docs/archive/PRD-v0.3.md](docs/archive/PRD-v0.3.md) | 历史方案（含完整根因诊断与字幕技术调研） |

## 里程碑

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| P0 | 方案冻结 | ✅ 2026-12-03 |
| P1 | 订阅线（RSS/Atom/JSON + 面板 + 6 个工具） | 待开始 |
| P1.5 | YouTube 频道 | — |
| P2 | X 线 | — |
| P3 | 稳定性加固 | — |
| P4 | 消化线（按需摘要） | — |
| P5 | 归档线（知识库沉淀） | — |

## 技术栈

- Host：TypeScript → ESM，`undici`（网络）、`fast-xml-parser`（解析）、`node:sqlite`（存储，零依赖）
- Client：React + esbuild，挂在 `main` slot 与 `sidebar.panellist`
- 运行环境：DSH ≥ 0.2.2-rc.5 / Node ^22.19 || >=24 / Windows 10-11（web profile 已验证，Desktop 未验证）

## 许可

MIT
