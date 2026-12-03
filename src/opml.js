/**
 * OPML 导入/导出（PRD FR-1）。
 *
 * 两条刻意的设计：
 *  1. **导入不联网校验**。OPML 动辄几十上百条，逐条抓取会让导入卡几分钟。
 *     导入只落库，条目等第一次刷新再抓；用户可在「管理」里看到每条的失败原因。
 *  2. **导出按分类分组**。OPML 的 outline 天然是树，把所有源平铺会丢掉用户
 *     在别的阅读器里整理过的分类。
 *
 * @module dsh-rss-lite/opml
 */

import { XMLParser } from 'fast-xml-parser'
import { normalizeUrl } from './url.js'

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
  parseTagValue: false,
  isArray: (name) => name === 'outline',
})

const ESCAPES = new Map([
  ['&', '&amp;'], ['<', '&lt;'], ['>', '&gt;'], ['"', '&quot;'], ["'", '&apos;'],
])

/** @param {string} text */
function escapeXml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (char) => ESCAPES.get(char) ?? char)
}

/** 递归收集 outline：带 xmlUrl 的是源，不带的当分类。 */
function collect(node, category, out) {
  if (!node || typeof node !== 'object') return
  const list = Array.isArray(node) ? node : [node]
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue
    const url = String(entry['@_xmlUrl'] ?? entry['@_xmlurl'] ?? '').trim()
    const label = String(entry['@_text'] ?? entry['@_title'] ?? '').trim()
    if (url !== '') {
      out.push({ url, name: label, category })
      continue
    }
    // 没有 xmlUrl 的分组节点：它的 text 就是子项的分类
    const groupLabel = label || category
    if (entry.outline) collect(entry.outline, groupLabel, out)
  }
}

/**
 * @param {string} text OPML 正文
 * @returns {{ feeds: { url: string, name: string, category: string }[], skipped: { url: string, reason: string }[] }}
 */
export function parseOpml(text) {
  const raw = String(text ?? '').trim()
  if (raw === '') return { feeds: [], skipped: [{ url: '', reason: 'OPML 内容为空' }] }

  let doc
  try {
    doc = parser.parse(raw)
  } catch {
    return { feeds: [], skipped: [{ url: '', reason: 'XML 解析失败，可能不是 OPML 文件' }] }
  }
  const body = doc?.opml?.body
  if (!body) return { feeds: [], skipped: [{ url: '', reason: '找不到 opml > body 节点' }] }

  /** @type {{ url: string, name: string, category: string }[]} */
  const collected = []
  collect(body.outline ?? [], '', collected)

  /** @type {{ url: string, name: string, category: string }[]} */
  const feeds = []
  /** @type {{ url: string, reason: string }[]} */
  const skipped = []
  const seen = new Set()

  for (const entry of collected) {
    const url = normalizeUrl(entry.url)
    if (url === '') {
      skipped.push({ url: entry.url, reason: '不是合法的 http(s) 地址' })
      continue
    }
    if (seen.has(url)) continue
    seen.add(url)
    feeds.push({ url, name: entry.name || url, category: entry.category || '' })
  }

  return { feeds, skipped }
}

/**
 * @param {{ url: string, name: string, category?: string, enabled?: boolean }[]} sources
 * @param {{ title?: string, now?: string }} [options]
 */
export function buildOpml(sources, options = {}) {
  const title = options.title ?? 'dsh-rss-lite 订阅'
  const now = options.now ?? new Date().toUTCString()

  /** @type {Map<string, typeof sources>} */
  const byCategory = new Map()
  for (const source of sources) {
    const category = String(source.category ?? '').trim() || '未分类'
    if (!byCategory.has(category)) byCategory.set(category, [])
    byCategory.get(category).push(source)
  }

  const groups = [...byCategory.entries()].map(([category, feeds]) => {
    const children = feeds.map((feed) => {
      const label = escapeXml(feed.name || feed.url)
      return `      <outline type="rss" text="${label}" title="${label}" xmlUrl="${escapeXml(feed.url)}"/>`
    })
    return [
      `    <outline text="${escapeXml(category)}" title="${escapeXml(category)}">`,
      ...children,
      '    </outline>',
    ].join('\n')
  })

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    `    <title>${escapeXml(title)}</title>`,
    `    <dateCreated>${escapeXml(now)}</dateCreated>`,
    '  </head>',
    '  <body>',
    ...groups,
    '  </body>',
    '</opml>',
    '',
  ].join('\n')
}
