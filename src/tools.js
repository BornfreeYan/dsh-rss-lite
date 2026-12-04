/**
 * Agent 工具（P1：6 个）。
 *
 * 命名必须带 `rsslite_` 前缀：已装的 dsh-rss 占用了 `rss_*`，DSH 不允许同名工具，
 * 两者要共存就只能区分前缀（见 docs/PRD.md v1.1 变更记录）。
 *
 * 用裸 JSON Schema 定义，不依赖 @deepseek-ai/dsh-tools 的 defineTool：
 * 后者在 plugin 的解析路径上不可达，而裸定义是 registry 直接接受的形状
 * （同生态的 dsh-rss 也这么做）。
 *
 * 三条纪律（DESIGN §9）：
 *  1. rsslite_health 绝不发网络请求。
 *  2. 错误必须中文 + 可执行建议，并带 code。
 *  3. rsslite_fetch 返回的每条都必须带 url —— 否则 agent 没法把内容递给浏览器。
 *
 * @module dsh-rss-lite/tools
 */

import { describeError, RssError } from './errors.js'
import { buildOpml, parseOpml } from './opml.js'

const TEXT_OUTPUT = { type: 'object', additionalProperties: true }

/** @param {string} text */
function textBlock(text) {
  return [{ type: 'text', text }]
}

function formatTime(iso) {
  if (!iso) return '时间未知'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '时间未知'
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * @param {{ store: import('./db/store.js').Store, service: import('./service.js').RssService, runtime: import('./net/dispatcher.js').NetworkRuntime, config: any }} deps
 */
export function buildTools({ store, service, runtime, config, resolveModelSelection }) {
  /** @type {Array<Record<string, any>>} */
  const tools = []

  /**
   * 摘要用哪个模型。三级兜底（issue #1）：
   *
   *  1. `exec.modelSelection` —— DSH 0.2.2-rc.5 里它只在 `ToolActivationContext`
   *     （工具**激活**条件）上，执行上下文没有，所以这一级基本恒为 undefined；
   *     留着是为了将来宿主真开放时自动生效。
   *  2. `exec.agent.model.current()` —— 该 agent 下一步要用的模型，最贴近
   *     「当前会话正在跑的模型」。运行时 Agent 才有这个方法，所以包 try。
   *  3. `resolveModelSelection()` —— 全局默认模型（agent-default-model）。
   *
   * @param {any} exec
   * @returns {any | undefined}
   */
  function resolveSelection(exec) {
    const direct = exec?.modelSelection
    if (direct?.provider && direct?.model) return direct

    try {
      const current = exec?.agent?.model?.current?.()
      if (current?.provider && current?.model) return current
    } catch {
      /* 运行时没有这个扩展就往下走 */
    }

    try {
      const fallback = resolveModelSelection?.()
      if (fallback?.provider && fallback?.model) return fallback
    } catch {
      /* 拿不到就当没有 */
    }

    return undefined
  }

  tools.push({
    name: 'rsslite_list',
    description:
      '列出已订阅的 RSS/Atom/JSON Feed 源。返回每个订阅的 url、name、category、启用状态与最近一次抓取结果（含失败原因）。用 rsslite_add / rsslite_remove 管理。与 dsh-rss 的 rss_list 是两套独立数据，不要混用。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: TEXT_OUTPUT,
      render: (_args, value) => {
        if (!value || value.total === 0) return textBlock('还没有任何订阅。用 rsslite_add 添加第一个源。')
        const lines = value.feeds.map((feed) => {
          const state = feed.enabled ? '' : '（已停用）'
          const health = feed.lastStatus === 'error'
            ? `  ⚠ ${feed.lastErrorCode}: ${feed.lastErrorText}`
            : feed.lastStatus === 'auth'
              ? `  ⚠ 需要登录: ${feed.lastErrorText}`
              : ''
          return `- ${feed.name}${state}  ${feed.url}${health}`
        })
        return textBlock(`共 ${value.total} 个订阅：\n${lines.join('\n')}`)
      },
    },
    async execute() {
      const feeds = store.listSources()
      return { total: feeds.length, feeds }
    },
  })

  tools.push({
    name: 'rsslite_add',
    description:
      '添加订阅源。会先抓取校验（不是有效订阅源则报原因）。url 必填；name 缺省时用订阅源自带标题；category 可选。同一 URL 重复添加不会产生第二条。返回新增条目数。',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '订阅地址（http/https）。也接受 YouTube 频道地址 /channel/UC… 会自动推导订阅地址。' },
        name: { type: 'string', description: '显示名，缺省用订阅源标题。' },
        category: { type: 'string', description: '分类标签，可选。' },
      },
      required: ['url'],
      additionalProperties: false,
    },
    output: {
      schema: TEXT_OUTPUT,
      render: (_args, value) => {
        if (!value.ok) return textBlock(`添加失败：${value.error.code} — ${value.error.message}${value.error.hint ? `\n${value.error.hint}` : ''}`)
        const head = value.created ? '已添加' : value.note || '该地址已订阅，未重复添加'
        const tail = value.note ? `\n${value.note}` : ''
        return textBlock(`${head}：《${value.feed.name}》 ${value.feed.url}\n本次新增 ${value.itemCount} 条。${tail}`)
      },
    },
    timeoutMs: 90000,
    async execute(args) {
      try {
        const result = await service.addSubscription({
          url: String(args.url ?? ''),
          name: args.name,
          category: args.category,
        })
        return {
          ok: true,
          created: result.created,
          itemCount: result.itemCount,
          note: result.note ?? '',
          feed: result.source,
        }
      } catch (error) {
        if (error instanceof RssError) return { ok: false, error: describeError(error) }
        return { ok: false, error: describeError(error) }
      }
    },
  })

  tools.push({
    name: 'rsslite_remove',
    description: '删除订阅源，同时删除它的条目。id / url / name 至少给一个；按 name 匹配时会删除所有同名订阅并报告数量。',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '订阅 id（rsslite_list 返回）。' },
        url: { type: 'string', description: '订阅地址。' },
        name: { type: 'string', description: '订阅显示名。' },
      },
      additionalProperties: false,
    },
    output: {
      schema: TEXT_OUTPUT,
      render: (_args, value) => textBlock(value.removed.length === 0
        ? '没有找到匹配的订阅。'
        : `已删除 ${value.removed.length} 个订阅：${value.removed.map((feed) => feed.name).join('、')}`),
    },
    async execute(args) {
      const id = typeof args.id === 'string' ? args.id.trim() : ''
      const url = typeof args.url === 'string' ? args.url.trim() : ''
      const name = typeof args.name === 'string' ? args.name.trim() : ''
      if (!id && !url && !name) throw new RssError('internal', 'id / url / name 至少给一个。')

      /** @type {any[]} */
      let targets = []
      if (id) {
        const source = store.getSourceById(id)
        if (source) targets = [source]
      } else if (url) {
        const source = store.resolveSource({ url })
        if (source) targets = [source]
      } else {
        targets = store.listSources().filter((source) => source.name === name)
      }
      if (targets.length === 0) return { removed: [] }

      for (const source of targets) store.removeSource(source.id)
      return { removed: targets.map((source) => ({ id: source.id, name: source.name, url: source.url })) }
    },
  })

  tools.push({
    name: 'rsslite_check',
    description:
      '校验一个地址是不是可用的订阅源，**不写入任何数据**。返回类型（rss/atom/json）、标题、条目数与前三条样例，或分类后的失败原因。',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string', description: '要校验的地址。' } },
      required: ['url'],
      additionalProperties: false,
    },
    output: {
      schema: TEXT_OUTPUT,
      render: (_args, value) => {
        if (!value.ok) return textBlock(`不可用：${value.error.code} — ${value.error.message}${value.error.hint ? `\n${value.error.hint}` : ''}`)
        const sample = value.sample.map((item) => `  - ${item.title}\n    ${item.url}`).join('\n')
        return textBlock(`可用：${value.kind}，标题《${value.title}》，${value.itemCount} 条。\n${sample}`)
      },
    },
    timeoutMs: 60000,
    async execute(args) {
      return service.checkUrl(String(args.url ?? ''))
    },
  })

  tools.push({
    name: 'rsslite_fetch',
    description:
      '抓取某个订阅源的最新条目并写入本地库。id / url / name 至少给一个。默认返回 20 条，每条都含可直接打开的 url。',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '订阅 id。' },
        url: { type: 'string', description: '订阅地址。' },
        name: { type: 'string', description: '订阅显示名。' },
        limit: { type: 'number', description: '返回条数 1-100，默认 20。' },
      },
      additionalProperties: false,
    },
    output: {
      schema: TEXT_OUTPUT,
      render: (_args, value) => {
        if (value.error) return textBlock(`抓取失败：${value.error.code} — ${value.error.message}\n${value.error.hint ?? ''}`)
        if (value.items.length === 0) return textBlock(`《${value.feed.name}》本次没有条目。${value.note ? `\n${value.note}` : ''}`)
        // 每行都带 id：否则 agent 只能靠标题肉眼配对，标题重复或大小写不同就会错配（issue #2-1）
        const lines = value.items.map((item, index) => {
          const excerpt = item.excerpt ? `${item.excerpt}${item.excerptCut ? '…' : ''}` : '（无摘要）'
          return [
            `${index + 1}. ${item.title}  · ${formatTime(item.publishedAt)}`,
            `   ${item.url}`,
            `   ${excerpt}`,
            `   id: ${item.id}`,
          ].join('\n')
        })
        const scope =
          typeof value.total === 'number'
            ? `本库该源共 ${value.total} 条，本次列出 ${value.items.length} 条${value.total > value.items.length ? '（其余未列出）' : ''}`
            : `列出 ${value.items.length} 条`
        const refreshed = value.updated > 0 ? `，刷新 ${value.updated} 条已有条目` : ''
        return textBlock(`《${value.feed.name}》新增 ${value.inserted} 条${refreshed}，${scope}：\n${lines.join('\n')}`)
      },
    },
    timeoutMs: 90000,
    async execute(args) {
      const ref = {
        id: typeof args.id === 'string' ? args.id.trim() : '',
        url: typeof args.url === 'string' ? args.url.trim() : '',
        name: typeof args.name === 'string' ? args.name.trim() : '',
      }
      if (!ref.id && !ref.url && !ref.name) throw new RssError('internal', 'id / url / name 至少给一个。')

      let source = store.resolveSource(ref)
      if (!source && ref.url) {
        // 允许直接抓一个还没订阅的地址：先校验再临时抓取，不落订阅表
        const checked = await service.checkUrl(ref.url)
        if (!checked.ok) return { feed: { name: ref.url, url: ref.url }, inserted: 0, items: [], error: checked.error }
        return {
          feed: { name: checked.title || ref.url, url: checked.url },
          inserted: 0,
          items: checked.sample,
          error: null,
          note: '该地址尚未订阅，这里只做了一次校验抓取（未写入本地库）。需要长期跟踪请用 rsslite_add。',
        }
      }
      if (!source) throw new RssError('internal', '没有找到这个订阅，先用 rsslite_list 看现有订阅或用 rsslite_add 添加。')

      const result = await service.refreshSource(source)
      const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 100)
      const items = store.listItems({ sourceId: source.id, limit })
      return {
        feed: { id: source.id, name: source.name, url: source.url },
        inserted: result.inserted,
        items,
        // 让 agent 知道自己看到的是不是全部（issue #2-4）
        total: store.countItemsForSource(source.id),
        error: result.error ?? null,
      }
    },
  })

  tools.push({
    name: 'rsslite_health',
    description:
      '自检：订阅数量、条目数量、数据库路径与大小、schema 版本、当前网络策略（走代理还是直连）、配置是否有效。**不发送任何网络请求**，断网也能用。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: TEXT_OUTPUT,
      render: (_args, value) => {
        const size = `${(value.database.sizeBytes / 1024).toFixed(1)} KB`
        const net = value.network
        return textBlock([
          `订阅 ${value.database.sources} 个，条目 ${value.database.total} 条（未读 ${value.database.unread}）。`,
          `数据库：${value.database.dbPath}（${size}，schema v${value.database.schemaVersion}）`,
          `网络：模式 ${net.requestedMode} → ${net.kind === 'proxy' ? `代理 ${net.proxy}` : '直连'}（${net.source}）`,
          `保留窗口：${value.config.retentionDays} 天，摘要截断 ${value.config.excerptMaxChars} 字`,
        ].join('\n'))
      },
    },
    async execute() {
      // 只读一次系统代理（本地注册表查询，不是网络请求）
      await runtime.beginCycle()
      return {
        database: store.health(),
        network: runtime.describe('inherit'),
        config: {
          networkMode: config.network.mode,
          timeoutMs: config.network.timeoutMs,
          maxBodyBytes: config.network.maxBodyBytes,
          excerptMaxChars: config.items.excerptMaxChars,
          retentionDays: config.items.retentionDays,
        },
      }
    },
  })

  tools.push({
    name: 'rsslite_opml_import',
    description:
      '批量导入 OPML 里的订阅。**不联网校验**：只落库，条目等第一次刷新再抓（导入几十条时不会卡几分钟）。同一 URL 不会重复添加。',
    parameters: {
      type: 'object',
      properties: {
        opml: { type: 'string', description: 'OPML 文件内容（整段 XML 文本，不是路径）。' },
        category: { type: 'string', description: '可选：统一分类标签；给了就覆盖 OPML 里原有的分类。' },
      },
      required: ['opml'],
      additionalProperties: false,
    },
    output: {
      schema: TEXT_OUTPUT,
      render: (_args, value) => {
        const skipped = value.skipped.length > 0
          ? `\n跳过 ${value.skipped.length} 条：${value.skipped.slice(0, 5).map((s) => s.reason).join('；')}`
          : ''
        return textBlock(
          `读取 ${value.total} 条，新增 ${value.added} 条，已存在 ${value.existing} 条。${skipped}\n导入的源还没有条目，在面板点一次「刷新」即可。`,
        )
      },
    },
    async execute(args) {
      const { feeds, skipped } = parseOpml(String(args.opml ?? ''))
      const override = typeof args.category === 'string' ? args.category.trim() : ''
      let added = 0
      for (const feed of feeds) {
        if (store.resolveSource({ url: feed.url })) continue
        store.addSource({ url: feed.url, name: feed.name, category: override || feed.category })
        added += 1
      }
      return { total: feeds.length, added, existing: feeds.length - added, skipped }
    },
  })

  tools.push({
    name: 'rsslite_opml_export',
    description:
      '把当前订阅导出为 OPML 2.0 文本（按分类分组），可直接导入 Feedly / Inoreader / NetNewsWire 等阅读器。只返回文本，不写文件。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: TEXT_OUTPUT,
      render: (_args, value) => textBlock(value.opml),
    },
    async execute() {
      const sources = store.listSources()
      return { count: sources.length, opml: buildOpml(sources) }
    },
  })

  tools.push({
    name: 'rsslite_summarize',
    description:
      '对单条内容**按需**生成摘要：文章走正文抽取（L1），视频走字幕（L2，零付费 API）。用 DSH 当前模型，不需要 API Key。结果是结构化的 tldr + 要点 + 金句 + 标签。**注意：摘要缓存默认关闭**（需在配置里设 `summarize.cache: true`），默认每次调用都会重新抓正文并重新调模型、结果可能不同；开启后同一内容在有效期内第二次调用才不花钱。',
    parameters: {
      type: 'object',
      properties: {
        itemId: { type: 'string', description: '条目 id（来自 rsslite_inbox 或 rsslite_fetch 输出里的 id 行）。与 url 二选一。' },
        url: { type: 'string', description: '内容地址，可以不订阅直接总结。' },
        level: { type: 'string', description: 'auto（默认）/ L1（正文）/ L2（字幕）。' },
        force: { type: 'boolean', description: '忽略缓存重新生成，默认 false。' },
      },
      additionalProperties: false,
    },
    output: {
      schema: TEXT_OUTPUT,
      render: (_args, value) => {
        if (value.error) return textBlock(`摘要失败：${value.error.code} — ${value.error.message}\n${value.error.hint ?? ''}`)
        const lines = []
        // 机器可读标记放第一行：agent 需要能一眼判断「这不是模型写的」，
        // 否则它会把残句当正文，甚至绕开插件自己去抓原文（issue #1）。
        if (value.degraded === 'local') {
          const reason = value.warnings?.[0]?.split('：')[0] ?? 'unknown'
          lines.push(`[DEGRADED:local] ${reason}`)
        }
        lines.push(value.summary.tldr)
        if (value.summary.points.length > 0) lines.push('', ...value.summary.points.map((point) => `· ${point}`))
        if (value.summary.quotes.length > 0) {
          lines.push('', ...value.summary.quotes.map((quote) => `> ${quote.text}${quote.at ? `  — ${quote.at}` : ''}`))
        }
        if (value.summary.tags.length > 0) lines.push('', `标签：${value.summary.tags.join('、')}`)
        const footer = [
          value.fromCache ? '（命中缓存，未调用模型）' : '',
          // 未命中时也要说清是「没开缓存」还是「开了但过期/没有」，
          // 否则两句在输出上无法区分（issue #3）
          !value.fromCache && value.cacheEnabled === false ? '（未开启摘要缓存，本次重新抓取并调用模型）' : '',
          !value.fromCache && value.cacheEnabled === true ? '（缓存已开启但未命中，本次重新生成）' : '',
          value.degraded === 'local'
            ? '（模型不可用，这是按正文句子切出来的本地摘要，不是理解结果）'
            : '',
          value.basis === 'description' ? '（B 站字幕匿名不可得，这是基于视频简介的摘要）' : '',
          value.truncatedChunks > 0 ? `（内容过长，只处理了前 ${value.chunkTotal - value.truncatedChunks}/${value.chunkTotal} 段）` : '',
        ].filter(Boolean).join(' ')
        if (footer) lines.push('', footer)
        if (value.warnings?.length) lines.push(`注意：${value.warnings.join('；')}`)
        return textBlock(lines.join('\n'))
      },
    },
    timeoutMs: 180000,
    async execute(args, exec) {
      try {
        const result = await service.summarize({
          itemId: typeof args.itemId === 'string' ? args.itemId.trim() : '',
          url: typeof args.url === 'string' ? args.url.trim() : '',
          level: typeof args.level === 'string' ? args.level.trim() : 'auto',
          force: args.force === true,
          modelSelection: resolveSelection(exec),
          // Agent 契约里保证有的只有 id（SessionId）；`agent.session` 是运行时
          // 才有的扩展字段，不该依赖（issue #2-3）。x-opencode-session 要的就是会话 id。
          sessionId: exec?.agent?.id ? String(exec.agent.id) : '',
          signal: exec?.signal,
        })
        return { ok: true, error: null, ...result }
      } catch (error) {
        return { ok: false, summary: { tldr: '', points: [], quotes: [], tags: [] }, error: describeError(error), fromCache: false, degraded: '', warnings: [] }
      }
    },
  })

  tools.push({
    name: 'rsslite_inbox',
    description:
      '列出本地库里**已抓取的条目**（默认只看未读，跨源）。回答「有多少未读」「未读都讲了什么」用它：读的是库里已有的数据，**不联网、不调模型**。每条带订阅源自带的 L0 摘要；若某条 hasExcerpt=false，说明该源没提供摘要，要内容得对这个 id 调 rsslite_summarize。',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '最多返回几条，默认 20，上限 100' },
        sourceId: { type: 'string', description: '只看某个订阅（id 来自 rsslite_list）' },
        category: { type: 'string', description: '只看某个分类' },
        unreadOnly: { type: 'boolean', description: '默认 true；设 false 则已读也一起列' },
      },
      additionalProperties: false,
    },
    output: {
      schema: TEXT_OUTPUT,
      render: (_args, value) => textBlock(renderInbox(value)),
    },
    async execute(args) {
      try {
        const unreadOnly = args.unreadOnly !== false
        const want = Math.min(Math.max(Number(args.limit) || 20, 1), 100)
        const sourceId = typeof args.sourceId === 'string' && args.sourceId !== '' ? args.sourceId : ''
        const category = typeof args.category === 'string' ? args.category.trim() : ''

        const sources = store.listSources()
        /** @type {Map<string, any>} */
        const byId = new Map(sources.map((source) => [source.id, source]))

        // 按分类过滤时先多取再筛，否则 LIMIT 会先切掉本该保留的行
        let rows = store.listItems({
          unreadOnly,
          sourceId: sourceId || undefined,
          limit: category === '' ? want : 500,
        })
        if (category !== '') {
          rows = rows.filter((row) => (byId.get(row.sourceId)?.category ?? '') === category).slice(0, want)
        }

        const counts = store.counts()
        const items = rows.map((row) => ({
          id: row.id,
          title: row.title,
          url: row.url,
          source: row.sourceName,
          category: byId.get(row.sourceId)?.category ?? '',
          publishedAt: row.publishedAt,
          excerpt: row.excerpt,
          // 关键字段：agent 靠它决定「直接汇总」还是「必须逐条抓正文」
          hasExcerpt: row.excerpt !== '',
          // 摘要被截断（末尾补了 …）：说明看到的不是完整导语
          excerptCut: row.excerptCut === true,
          read: row.read,
        }))

        return {
          ok: true,
          error: null,
          scope: unreadOnly ? 'unread' : 'all',
          totalUnread: counts.unread ?? 0,
          totalItems: counts.items ?? counts.total ?? 0,
          returned: items.length,
          missingExcerpt: items.filter((item) => !item.hasExcerpt).length,
          items,
        }
      } catch (error) {
        return { ok: false, items: [], returned: 0, error: describeError(error) }
      }
    },
  })

  return tools
}

/**
 * @param {any} value
 * @returns {string}
 */
function renderInbox(value) {
  if (value.error) return `读取条目失败：${value.error.message}`
  if (value.returned === 0) {
    return value.scope === 'all'
      ? '库里还没有条目。先刷新订阅源（面板上的 🔄，或让 agent 调 rsslite_fetch）。'
      : `当前没有未读条目（库里共 ${value.totalItems} 条）。`
  }

  const lines = [
    value.scope === 'all'
      ? `库里共 ${value.totalItems} 条，本次返回 ${value.returned} 条：`
      : `未读 ${value.totalUnread} 条，本次返回 ${value.returned} 条：`,
  ]

  value.items.forEach((item, index) => {
    lines.push('')
    lines.push(`${index + 1}. ${item.title}`)
    lines.push(
      `   ${item.source}${item.category ? ` · ${item.category}` : ''} · ${formatTime(item.publishedAt)}${
        item.read ? ' · 已读' : ''
      }`,
    )
    lines.push(`   ${item.hasExcerpt ? `${item.excerpt}${item.excerptCut ? '…' : ''}` : '（该源没有自带摘要，只有标题）'}`)
    lines.push(`   id: ${item.id}`)
  })

  if (value.missingExcerpt > 0) {
    lines.push('')
    lines.push(
      `其中 ${value.missingExcerpt} 条没有自带摘要。要讲内容得对这些 id 调 rsslite_summarize（会联网抓正文并调模型）。`,
    )
  }

  return lines.join('\n')
}
