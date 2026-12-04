# 轻量 RSS（dsh-rss-lite）

在 DSH 里订阅 RSS / Atom / JSON Feed 与 YouTube 频道，**一眼扫完更新、一键跳到浏览器原文**。不做阅读器，也不在 DSH 里播放视频。

## 它解决什么

`dsh-rss` 在本机订阅 YouTube 会失败，开 Clash 的 TUN 模式才恢复。根因不是没配代理，而是它把本地 DNS 解析出的 **IP 钉进了代理隧道**——本机 DNS 被污染、返回假 IP，代理于是去连一个不存在的地址。

本插件的网络层只做一件事：**CONNECT 只发域名，永不 pin IP。** DNS 污染、Fake-IP、IPv6 偏好这一整类问题因此同时消失，不需要 TUN。

## 怎么用

1. 侧栏出现「更新」入口，点开是面板：按时间倒序的条目列表，每行有来源、标题、时间、一句摘要和「跳转」。
2. 「跳转」用系统浏览器打开原文；URL 已去掉 `utm_*`、`fbclid`、`spm` 等跟踪参数。
3. 也可以让 agent 干活：

   - `rsslite_add`：添加订阅（先抓取校验，失败会说是 DNS 问题还是地址问题）
   - `rsslite_list` / `rsslite_remove`：管理订阅
   - `rsslite_check`：只校验、不写入
   - `rsslite_fetch`：抓某源的最新条目（每条都带可直接打开的 url）
   - `rsslite_health`：自检，**不发网络请求**，断网也能用

> 工具名带 `rsslite_` 前缀，是因为 `dsh-rss` 已占用 `rss_*`，DSH 不允许重名。两个插件的数据互不相通，可以并存。

## 订阅 YouTube：三种地址都能用

| 粘这个 | 效果 |
| --- | --- |
| `https://www.youtube.com/@mkbhd` | 解析出频道 ID 与真频道名，再推导订阅地址 |
| `https://www.youtube.com/channel/UC…` | 直接推导；为了取名字抓一次频道页 |
| `https://www.youtube.com/feeds/videos.xml?channel_id=UC…` | 自动换成 `UULF` 版本，滤掉 Shorts 与直播回放 |
| `https://www.youtube.com/feeds/videos.xml?playlist_id=UULF…` | 原样使用 |

统一落到 `…?playlist_id=UULF<频道ID去掉UC前缀>`。

- 手写时**不要保留 `UC` 前缀**，否则 YouTube 返回 404 且看不出原因。
- 订阅名来自频道页，因为 UULF 播放列表的标题永远只是 `Videos`。

## 数据与保留策略

- 数据在 `$DSH_HOME/storages/rss-lite/rss.db`（单个 SQLite 文件，用 Node 内置 `node:sqlite`，零原生依赖）。
- 只存标题、链接、时间、来源自带的摘要、已读/收藏状态。**不存正文、不抓字幕、不调用模型。**
- 默认只保留最近 30 天的条目（`items.retentionDays` 可调，`0` 表示不清理）；**收藏的条目不会被清理**。

## 配置（可选）

在 profile 的 `cordis.patch.yml` 里按 id 覆盖（覆盖会替换整份 config）：

```yaml
- id: rss-lite
  name: 'dsh-rss-lite'
  config:
    network:
      mode: system            # off | system | manual
      # proxyUrl: http://127.0.0.1:7890   # mode: manual 时使用
      timeoutMs: 20000
      maxBodyBytes: 5242880
    items:
      excerptMaxChars: 120    # L0 摘要截断长度（20–600）
      retentionDays: 30       # 0 = 不清理
      pageSize: 100
```

`mode: system` 读 Windows 系统代理（注册表 `Internet Settings`）；没有系统代理时回退到 `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY` 环境变量。

## 订阅 X（受限）

支持 `https://x.com/<handle>`、`@handle`。但 X 的直连路径只剩 syndication 一条，且限流为 **30 次 / 15 分钟 / 出口 IP**：

- 账号校验通过就允许订阅（用 fxtwitter 判定存在性与显示名）；
- 条目取不到时**保留旧内容**、标成「降级」并说明是限流；
- 想稳定刷 X 请用 **RSSHub** 地址，它按普通 RSS 源处理。实测可用：
  `https://rsshub.isrss.com/twitter/user/<handle>`（公共实例可能随时失效，建议自建）。

## 订阅管理

面板右上「管理」里可以停用/启用订阅、删除订阅（两步确认，会一并删掉条目），并查看每个源的上次检查、上次成功与上次失败原因。

## 批量导入导出

- 让 agent 调 `rsslite_opml_export` 导出 OPML 2.0（按分类分组），可直接导入 Feedly / Inoreader / NetNewsWire。
- 调 `rsslite_opml_import` 传入 OPML 正文批量导入。**导入不联网校验**：只落库，条目等第一次刷新再抓，所以几十条也是秒级。
- 失败的源按指数退避（5 分钟起，封顶 2 小时）重试，不会每轮都去撞。

## 按需总结

条目上点「总结」才会抓正文/字幕并调模型。文章走 defuddle 抽正文，YouTube 走 InnerTube 取字幕（零付费 API）。

- 结构化输出：`tldr` + 要点 + 逐字金句（视频带时间戳）+ 标签。
- **不许编造 URL**，**金句必须逐字**，否则丢弃。
- 模型不可用时退回本地抽取式摘要并标注，条目不会消失。
- **摘要默认不缓存**（`summarize.cache: false`）：每次点都重新生成，结果可能不同。想省钱就设 `cache: true`，同一内容在 `cacheTtlHours`（默认 24 小时）内第二次点不再调模型；超过有效期会重新生成——因为校验内容是否变化必须先抓页面，等于缓存已失去意义，所以用时间兜底。失败的降级结果永远不缓存。

摘要语言与风格可调：`summarize.language`（zh / source / both）+ `summarize.instructions`（任意附加要求，优先级最高）。

## 已知限制

- 不支持需要登录/Cookie 的源（会明确报「需要登录」）。
- 某个 `@handle` 解析不出频道 ID 时（可能是已改名或页面结构变化），会提示改用 `/channel/UC…`。
- 需要 Node ^22.19 或 >=24（`node:sqlite`）。**已验证 web profile；Desktop（Electron）未验证。**
- 按需摘要只在点「总结」时才抓正文/字幕（P4）。
- **不写知识库**：沉淀交给 agent 完成（v1.3 取消插件内沉淀）。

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
