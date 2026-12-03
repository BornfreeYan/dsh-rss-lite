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

## 订阅 YouTube 的正确地址

```
https://www.youtube.com/feeds/videos.xml?playlist_id=UULF<频道ID去掉UC前缀>
```

`UULF` 是该频道的上传播放列表，只含长视频，能滤掉 Shorts 与直播回放。也可以直接粘频道地址 `https://www.youtube.com/channel/UC…`，插件会自动推导。

**注意**：`UULF` 后面如果保留了 `UC` 前缀，YouTube 会返回 404，而错误信息里看不出原因。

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

## 已知限制

- 不支持需要登录/Cookie 的源（会明确报「需要登录」）。
- 不支持 `@handle` 形式的 YouTube 地址（要 `/channel/UC…` 或 `feeds/videos.xml?…`）；P1.5 会补。
- 需要 Node ^22.19 或 >=24（`node:sqlite`）。**已验证 web profile；Desktop（Electron）未验证。**
- v1 不抓正文、不做摘要、不写知识库——那是 P4/P5 的事。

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
