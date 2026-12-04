/**
 * 订阅源解析：RSS 2.0 / RSS 1.0(RDF) / Atom / JSON Feed。
 *
 * 只用订阅源自带的内容（PRD §2.1 推论一）：标题、链接、时间、摘要。
 * 不抓正文、不调用模型。
 *
 * @module dsh-rss-lite/collect/parse
 */

import { XMLParser } from 'fast-xml-parser'
import { RssError } from '../errors.js'
import { normalizeUrl } from '../url.js'

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  trimValues: true,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
  // 保证条目一定是数组，调用方不用再判空
  isArray: (name, jpath) =>
    jpath === 'rss.channel.item' ||
    jpath === 'rdf:RDF.item' ||
    jpath === 'feed.entry' ||
    name === 'yt:videoId',
})

/** 把 fast-xml-parser 的节点取成纯文本。数组取第一个。 */
function textOf(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string') return node
  if (typeof node === 'number' || typeof node === 'boolean') return String(node)
  if (Array.isArray(node)) return textOf(node[0])
  if (typeof node === 'object') {
    if ('#text' in node) return textOf(node['#text'])
    if ('#cdata' in node) return textOf(node['#cdata'])
  }
  return ''
}

const ENTITIES = new Map([
  ['&nbsp;', ' '], ['&amp;', '&'], ['&lt;', '<'], ['&gt;', '>'],
  ['&quot;', '"'], ['&#39;', "'"], ['&apos;', "'"], ['&hellip;', '…'],
  ['&mdash;', '—'], ['&ndash;', '–'], ['&ldquo;', '“'], ['&rdquo;', '”'],
])

/** 去 HTML 标签 + 折叠空白 + 解常见实体。 */
export function stripHtml(input) {
  let text = String(input ?? '')
  if (text === '') return ''
  text = text.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
  text = text.replace(/<br\s*\/?>/gi, ' ').replace(/<\/(p|div|li|h[1-6])>/gi, ' ')
  text = text.replace(/<[^>]+>/g, ' ')
  for (const [entity, replacement] of ENTITIES) text = text.split(entity).join(replacement)
  text = text.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
  text = text.replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * L0 摘要：零请求、零模型（PRD FR-4）。
 * 尽量在句末截断，别把一句话劈成两半。
 *
 * @param {string} raw 可能是 HTML
 * @param {number} max
 * @returns {{ excerpt: string, cut: boolean }}
 */
export function makeExcerpt(raw, max = 120) {
  const text = stripHtml(raw)
  if (text === '') return { excerpt: '', cut: false }
  const limit = Math.max(20, Math.floor(max))
  if (text.length <= limit) return { excerpt: text, cut: false }

  const slice = text.slice(0, limit)
  const candidates = ['。', '！', '？', '. ', '! ', '? ', '；', '; ']
  let best = -1
  for (const mark of candidates) {
    const index = slice.lastIndexOf(mark)
    if (index > best) best = index + mark.length
  }
  if (best >= limit * 0.5) return { excerpt: slice.slice(0, best).trim(), cut: true }

  // 句末标点没落在后半段时，退到最近的**词边界**再切。
  // 直接按字符硬切会把英文单词切成 `judgme`、把数字切成 `25,0`（issue #2-2）。
  // 中文没有空格，按字切本来就是词边界，所以这条对中文无副作用。
  const lastSpace = slice.lastIndexOf(' ')
  if (lastSpace >= limit * 0.5) return { excerpt: slice.slice(0, lastSpace).trim(), cut: true }

  return { excerpt: slice.trim(), cut: true }
}

/** @param {unknown} linkNode */
function linkOf(linkNode) {
  if (typeof linkNode === 'string') return linkNode
  if (Array.isArray(linkNode)) {
    for (const candidate of linkNode) {
      const value = linkOf(candidate)
      if (value) return value
    }
    return ''
  }
  if (linkNode && typeof linkNode === 'object') {
    const any = /** @type {any} */ (linkNode)
    if (typeof any['@_href'] === 'string') return any['@_href']
    return textOf(any)
  }
  return ''
}

/** Atom 里挑 rel="alternate" 的链接，没有就退回第一个带 href 的。 */
function atomLinkOf(linkNode) {
  const list = Array.isArray(linkNode) ? linkNode : linkNode ? [linkNode] : []
  const usable = list.filter((node) => node && typeof node === 'object' && typeof node['@_href'] === 'string')
  const alternate = usable.find((node) => (node['@_rel'] ?? 'alternate') === 'alternate')
  return (alternate ?? usable[0])?.['@_href'] ?? ''
}

/** Atom 标题可能是 { '@_type': 'html', '#text': '...' }。 */
function titleOf(titleNode) {
  const text = textOf(titleNode)
  return stripHtml(text) || text
}

function dateOf(...candidates) {
  for (const value of candidates) {
    const text = textOf(value).trim()
    if (text === '') continue
    const date = new Date(text)
    if (!Number.isNaN(date.getTime())) return date.toISOString()
  }
  return ''
}

/**
 * @typedef {object} RawItem
 * @property {string} title
 * @property {string} url
 * @property {string} dedupeKey
 * @property {string} [author]
 * @property {string} [publishedAt]
 * @property {string} [excerpt]
 * @property {boolean} [excerptCut]
 */

/** @param {string} body @param {string} contentType */
export function detectFeedKind(body, contentType = '') {
  const head = body.replace(/^\uFEFF/, '').trimStart().slice(0, 4000)
  const ct = contentType.toLowerCase()
  if (head.startsWith('{') || head.startsWith('[')) return 'json'
  if (/<rss[\s>]|<rdf:RDF[\s>]/i.test(head)) return 'rss'
  if (/<feed[\s>]/i.test(head)) return 'atom'
  if (ct.includes('json')) return 'json'
  if (ct.includes('rss')) return 'rss'
  if (ct.includes('atom')) return 'atom'
  return 'unknown'
}

/**
 * @param {string} body
 * @param {{ contentType?: string, sourceType?: string, feedUrl?: string, excerptMaxChars?: number }} [options]
 * @returns {{ kind: 'rss'|'atom'|'json', title: string, description: string, items: RawItem[] }}
 */
export function parseFeed(body, options = {}) {
  const kind = detectFeedKind(body, options.contentType ?? '')
  const excerptMax = options.excerptMaxChars ?? 120
  const base = options.feedUrl ?? ''

  if (kind === 'unknown') {
    throw new RssError(
      'not-feed',
      '这个地址返回的不是订阅源（既不是 RSS、Atom，也不是 JSON Feed）。',
      '如果是网页，请找它的 RSS 地址；YouTube 请用 feeds/videos.xml?channel_id=UC… 或本站自动推导的 playlist_id=UULF…。',
    )
  }

  if (kind === 'json') return parseJsonFeed(body, excerptMax)

  /** @type {any} */
  let doc
  try {
    doc = parser.parse(body)
  } catch (error) {
    throw new RssError('parse', '订阅源格式损坏，XML 解析失败。', '源站可能返回了错误页或半截内容，稍后重试。', { cause: error })
  }

  if (kind === 'rss') return parseRss(doc, { base, excerptMax })
  return parseAtom(doc, { base, excerptMax })
}

/** @param {any} doc @param {{ base: string, excerptMax: number }} options */
function parseRss(doc, { base, excerptMax }) {
  const channel = doc?.rss?.channel ?? doc?.['rdf:RDF'] ?? doc?.RDF
  if (!channel) {
    throw new RssError('parse', '看起来是 RSS，但找不到 channel 节点。', '源站结构异常，或返回了残缺内容。')
  }
  const rawItems = channel.item ?? channel.items ?? []
  const items = (Array.isArray(rawItems) ? rawItems : [rawItems]).map((raw) => {
    if (!raw || typeof raw !== 'object') return null
    const link = linkOf(raw.link) || textOf(raw['feedburner:origLink'])
    const guid = textOf(raw.guid) || (typeof raw.guid === 'object' ? raw.guid?.['#text'] ?? '' : '')
    const url = normalizeUrl(link || guid, base)
    const summary = raw.description ?? raw['content:encoded'] ?? raw.summary ?? ''
    const { excerpt, cut } = makeExcerpt(summary, excerptMax)
    const publishedAt = dateOf(raw.pubDate, raw['dc:date'], raw.published, raw.updated)
    return {
      title: titleOf(raw.title) || url || '(无标题)',
      url,
      dedupeKey: guid || url,
      author: stripHtml(textOf(raw['dc:creator']) || textOf(raw.author)).slice(0, 200),
      publishedAt,
      excerpt,
      excerptCut: cut,
    }
  }).filter(Boolean)

  return {
    kind: 'rss',
    title: titleOf(channel.title) || '',
    description: makeExcerpt(channel.description ?? channel.subtitle ?? '', 240).excerpt,
    items: dropBroken(items),
  }
}

/** @param {any} doc @param {{ base: string, excerptMax: number }} options */
function parseAtom(doc, { base, excerptMax }) {
  const feed = doc?.feed
  if (!feed) {
    throw new RssError('parse', '看起来是 Atom，但找不到 feed 节点。', '源站结构异常，或返回了残缺内容。')
  }
  const rawEntries = feed.entry ?? []
  const items = (Array.isArray(rawEntries) ? rawEntries : [rawEntries]).map((entry) => {
    if (!entry || typeof entry !== 'object') return null
    const videoId = textOf(entry['yt:videoId'])
    const link = videoId ? `https://www.youtube.com/watch?v=${videoId}` : atomLinkOf(entry.link) || linkOf(entry.link)
    const url = normalizeUrl(link, base)
    const id = textOf(entry.id)
    const summary = entry.summary ?? entry.content ?? entry['media:group']?.['media:description'] ?? ''
    const { excerpt, cut } = makeExcerpt(summary, excerptMax)
    const authorNode = entry.author
    const author = Array.isArray(authorNode)
      ? stripHtml(textOf(authorNode[0]?.name ?? authorNode[0])).slice(0, 200)
      : stripHtml(textOf(authorNode?.name ?? authorNode)).slice(0, 200)
    return {
      title: titleOf(entry.title) || url || '(无标题)',
      url,
      dedupeKey: id || url,
      author,
      publishedAt: dateOf(entry.published, entry.updated),
      excerpt,
      excerptCut: cut,
    }
  }).filter(Boolean)

  return {
    kind: 'atom',
    title: titleOf(feed.title) || '',
    description: makeExcerpt(feed.subtitle ?? feed.tagline ?? '', 240).excerpt,
    items: dropBroken(items),
  }
}

/** @param {string} body @param {number} excerptMax */
function parseJsonFeed(body, excerptMax) {
  /** @type {any} */
  let doc
  try {
    doc = JSON.parse(body)
  } catch (error) {
    throw new RssError('parse', 'JSON Feed 解析失败：不是合法 JSON。', '源站可能返回了错误页。', { cause: error })
  }
  if (!doc || !Array.isArray(doc.items)) {
    throw new RssError('not-feed', 'JSON 里没有 items 数组，不是 JSON Feed。', '标准 JSON Feed 需要 version 与 items 字段。')
  }

  const items = doc.items.map((raw) => {
    const url = normalizeUrl(raw?.url || raw?.external_url || '', doc.home_page_url ?? '')
    if (!url) return null
    const summary = raw.summary ?? raw.content_html ?? raw.content_text ?? ''
    const { excerpt, cut } = makeExcerpt(summary, excerptMax)
    return {
      title: stripHtml(raw.title ?? '') || url,
      url,
      dedupeKey: String(raw.id ?? '') || url,
      author: stripHtml(String(raw.authors?.[0]?.name ?? raw.author?.name ?? '')).slice(0, 200),
      publishedAt: dateOf(raw.date_published, raw.date_modified),
      excerpt,
      excerptCut: cut,
    }
  }).filter(Boolean)

  return {
    kind: 'json',
    title: stripHtml(String(doc.title ?? '')),
    description: makeExcerpt(doc.description ?? '', 240).excerpt,
    items: dropBroken(items),
  }
}

/**
 * 没有可用 URL 的条目一律丢弃：产品只承诺 URL（PRD §2.7），
 * 留一条只能点不能跳的条目比不留更糟。
 * @param {RawItem[]} items
 */
function dropBroken(items) {
  return items.filter((item) => typeof item.url === 'string' && item.url !== '')
}
