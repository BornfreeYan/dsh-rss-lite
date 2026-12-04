/**
 * 摘要：提示词、JSON 校验、降级。
 *
 * PRD FR-4 的三条硬要求在这里落地：
 *  - 摘要产物结构化：`tldr` + `points` + `quotes?` + `tags?`
 *  - **摘要不得编造 URL**
 *  - 失败要「部分可用」：保留标题与链接，摘要位置显示原因，不整条丢失
 *
 * @module dsh-rss-lite/digest/summarize
 */

import { createHash } from 'node:crypto'

/** @param {string} text */
export function contentHash(text) {
  return createHash('sha1').update(String(text ?? '')).digest('hex')
}

const LANGUAGE_RULES = {
  zh: '所有 tldr 与 points 用简体中文写；quotes 必须保留原文原句，不要翻译。',
  source: '全部用素材原文的语言写，不要翻译。',
  both: 'tldr 先用素材语言写一句，再用中文写一句；points 用中文；quotes 保留原文。',
}

/**
 * 系统提示：角色 + 输出格式 + 硬规则。
 * @param {{ language?: 'zh'|'source'|'both', instructions?: string }} [options]
 */
export function buildSystemPrompt(options = {}) {
  const language = options.language ?? 'zh'
  const extra = String(options.instructions ?? '').trim()

  return [
    '你是一个严谨的阅读助手，把给定素材压缩成结构化摘要。',
    '',
    '只输出一个 JSON 对象，不要任何解释、不要 Markdown 代码块。字段：',
    '{',
    '  "tldr": "一句话说清这段素材讲了什么（不超过 60 字）",',
    '  "points": ["3 到 7 条要点，每条一句话"],',
    '  "quotes": [{"text": "逐字摘录的原句", "at": "视频时间戳 mm:ss，文章可省略"}],',
    '  "tags": ["2 到 4 个主题标签"]',
    '}',
    '',
    '硬规则（违反即视为失败）：',
    '1. **不许编造 URL**。输出里不要出现任何链接，除非素材原文里就有。',
    '2. quotes 必须**逐字**来自素材，不许改写、不许拼凑。',
    '3. 素材不足以支撑某个字段时，宁可留空数组，也不要猜。',
    '4. 不要复述你的任务，不要写"以下是摘要"。',
    '',
    `语言要求：${LANGUAGE_RULES[language] ?? LANGUAGE_RULES.zh}`,
    ...(extra ? ['', '用户附加要求（优先级最高）：', extra] : []),
  ].join('\n')
}

/**
 * @param {{
 *   chunk: string, index: number, total: number,
 *   meta: { title?: string, site?: string, author?: string, published?: string, url?: string },
 *   kind: 'article'|'video',
 * }} input
 */
export function buildChunkPrompt(input) {
  const { chunk, index, total, meta, kind } = input
  const header = [
    meta.title ? `标题：${meta.title}` : '',
    meta.site ? `来源：${meta.site}` : '',
    meta.author ? `作者：${meta.author}` : '',
    meta.published ? `发布时间：${meta.published}` : '',
    meta.url ? `原文地址：${meta.url}` : '',
  ].filter(Boolean)

  const part = total > 1 ? `\n这是第 ${index + 1}/${total} 段（只有这一段的素材，不要假装看过其他段）。` : ''
  const label = kind === 'video' ? '字幕片段' : '正文片段'

  return `${header.join('\n')}${part}\n\n${label}：\n<<<\n${chunk}\n>>>`
}

/**
 * 多块时的合并提示：把逐块摘要收敛成一份。
 * @param {{ summaries: string[], meta: { title?: string } }} input
 */
export function buildMergePrompt(input) {
  const parts = input.summaries.map((summary, index) => `--- 第 ${index + 1} 段摘要 ---\n${summary}`).join('\n\n')
  return [
    input.meta.title ? `标题：${input.meta.title}` : '',
    '下面是一段长素材逐段生成的摘要。请合并成一份摘要：去掉重复，保留最关键的 3–7 条要点，',
    'quotes 只保留最有代表性的 1–3 条（逐字，不许改写）。',
    '',
    parts,
  ]
    .filter(Boolean)
    .join('\n')
}

/** 把 URL 从文本里抠出来，用于「不许编造」校验。 */
export function urlsIn(text) {
  return [...String(text ?? '').matchAll(/https?:\/\/[^\s)"'，。]+/g)].map((match) => match[0])
}

/**
 * 校验并收敛模型输出。
 *
 * @param {any} raw 模型返回的 JSON
 * @param {{ sourceText: string, itemUrl: string, maxTldr?: number }} context
 * @returns {{ summary: { tldr: string, points: string[], quotes: { text: string, at?: string }[], tags: string[] }, warnings: string[] }}
 */
export function validateSummary(raw, context) {
  const warnings = []
  const maxTldr = context.maxTldr ?? 120
  const source = String(context.sourceText ?? '')
  const sourceCompact = source.replace(/\s+/g, '')

  const tldr = String(raw?.tldr ?? '').replace(/\s+/g, ' ').trim().slice(0, maxTldr)
  if (tldr === '') warnings.push('模型没有给出 tldr')

  const points = (Array.isArray(raw?.points) ? raw.points : [])
    .map((point) => String(point ?? '').replace(/\s+/g, ' ').trim())
    .filter((point) => point !== '')
    .slice(0, 10)
  if (points.length === 0) warnings.push('模型没有给出要点')

  // 金句必须逐字：把空白差异抹平后做包含判断。
  // 丢弃不计入 warnings——那是模型的改写行为，不是用户需要处理的问题，
  // 每丢一条就弹一行提示只会变成噪音。数量单独返回，供诊断用。
  const quotes = []
  let droppedQuotes = 0
  for (const quote of Array.isArray(raw?.quotes) ? raw.quotes : []) {
    const text = String(quote?.text ?? quote ?? '').replace(/\s+/g, ' ').trim()
    if (text === '') continue
    const compact = text.replace(/\s+/g, '')
    if (sourceCompact.includes(compact)) {
      const at = String(quote?.at ?? '').trim()
      quotes.push(at ? { text, at } : { text })
    } else {
      droppedQuotes += 1
    }
  }

  const tags = (Array.isArray(raw?.tags) ? raw.tags : [])
    .map((tag) => String(tag ?? '').trim())
    .filter((tag) => tag !== '')
    .slice(0, 6)

  // 不许编造 URL：输出里出现的链接必须能在素材或条目本身里找到
  const allowed = new Set([...urlsIn(source), String(context.itemUrl ?? '')])
  const seenUrls = urlsIn([tldr, ...points, ...quotes.map((quote) => quote.text)].join('\n'))
  const fabricated = seenUrls.filter((url) => !allowed.has(url))
  if (fabricated.length > 0) {
    warnings.push(`输出里出现了素材中不存在的链接，已记录：${fabricated.slice(0, 3).join(', ')}`)
  }

  return { summary: { tldr, points, quotes, tags }, warnings, fabricated, droppedQuotes }
}

/**
 * 缓存是否还新鲜。
 *
 * 为什么用时间而不是 `content_hash` 判失效：**校验哈希必须先有内容**，
 * 而拿到内容就意味着已经抓过页面——那缓存就已经没意义了。所以 `content_hash`
 * 存着是为了溯源/排查，不能用来做命中判断（issue #3 附录）。
 * 现实可行的替代是过期时间：超过 TTL 就重新生成，把「源改写了旧文」造成的
 * 陈旧限制在一个已知窗口内。
 *
 * @param {{ generatedAt?: string }} cached
 * @param {number} ttlHours 0 或负数表示永不过期
 * @param {number} [nowMs]
 * @returns {boolean}
 */
export function isCacheFresh(cached, ttlHours, nowMs = Date.now()) {
  if (!(ttlHours > 0)) return true
  const generated = Date.parse(String(cached?.generatedAt ?? ''))
  if (!Number.isFinite(generated)) return false
  const ageMs = nowMs - generated
  // 时钟回拨（ageMs < 0）当作新鲜，避免系统时间变化导致永远不命中
  if (ageMs < 0) return true
  return ageMs <= ttlHours * 3_600_000
}

/**
 * 降级：模型不可用时的抽取式摘要（PRD「本地摘要」）。
 * 只做切句与前 N 句，不假装理解。
 *
 * @param {string} text
 * @param {{ title?: string }} [meta]
 */
export function extractiveFallback(text, meta = {}) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  const sentences = clean
    // 中文句末后面没有空格，所以两种断句规则要分开写
    .split(/(?<=[。！？])\s*|(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 12)

  /** 按词边界截断，别把英文单词或数字切成两半（issue #1 附）。 */
  const clampText = (value, limit = 120) => {
    if (value.length <= limit) return value
    const slice = value.slice(0, limit)
    const space = slice.lastIndexOf(' ')
    return (space >= limit * 0.6 ? slice.slice(0, space) : slice).trim()
  }

  const tldr = clampText(sentences[0] ?? meta.title ?? '')
  // points 从第二句开始：第一句已经是 tldr，再列一次就是重复
  const points = sentences.slice(1, 6).map((sentence) => clampText(sentence))
  // 只有一句话时，宁可用正文首段兜底，也不要和 tldr 一模一样
  const fallback = clean !== '' && clampText(clean) !== tldr ? [clampText(clean)] : []

  return {
    tldr,
    points: points.length > 0 ? points : fallback,
    quotes: [],
    tags: [],
  }
}
