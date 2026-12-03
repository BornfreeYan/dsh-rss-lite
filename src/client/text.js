/**
 * 纯文本处理（不依赖 DOM，可在 Node 里单测）。
 *
 * @module dsh-rss-lite/client/text
 */

/**
 * 去掉 Markdown 开头的 YAML frontmatter。
 *
 * 有些静态博客（含本项目作者的博客）把 frontmatter 当正文输出，渲染后会变成
 * `Date2026-12-31` `Read time1 min` 这种串在一起的噪音行。它属于元数据，
 * 不该出现在阅读区。
 *
 * 三条判断，缺一不可：
 *  1. 必须在**开头**（正文中间的分隔线不能动）；
 *  2. 必须成对（`---` 开头、`---` 结束）；
 *  3. 块内要像 `key: value`——否则那只是被两条分隔线包起来的普通段落。
 *
 * @param {string} text
 * @returns {string}
 */
export function stripFrontmatter(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '')
  if (!source.startsWith('---')) return source
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source)
  if (!match) return source
  const body = match[1].trim()
  if (body !== '' && !/^[A-Za-z_][\w-]*\s*:/.test(body)) return source
  return source.slice(match[0].length)
}

/**
 * 去掉开头连续出现的「元数据行」。
 *
 * 现实里更常见的情况不是标准 YAML，而是站点把 frontmatter 渲染成了列表，
 * 再被正文抽取器压成纯文本，**分隔线与冒号都丢了**，剩下：
 *
 *   Date2026-12-31 / Read time1 min / Words21 / CategoryEnglish / Tags日志
 *
 * 这些行对读者没有价值，还会顶在正文最前面。规则用白名单 + 连续出现计数，
 * 避免把真正以「Date …」开头的一句话当元数据删掉。
 *
 * @param {string} text
 * @returns {string}
 */
const META_KEYS = [
  'Date', 'Read time', 'Reading time', 'Words', 'Word count', 'Category', 'Categories',
  'Tags', 'Title', 'Author', 'Published', 'Updated', 'Description', 'Draft', 'Cover',
  'Series', 'Summary', 'Slug', 'Layout', 'Permalink', 'Last modified',
]

// 键和值之间没有分隔符（冒号在渲染时丢了，例如 `CategoryEnglish`、`Read time1 min`），
// 所以这里不要求词边界——靠「白名单 + 连续 3 条」两道闸来防误伤。
const META_LINE = new RegExp(
  `^(?:${META_KEYS.map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})[^\\n]*$`,
)

export function stripLeadingMetadataBlock(text) {
  const source = String(text ?? '')
  const lines = source.split(/\r?\n/)
  let cursor = 0
  let matched = 0

  // 允许元数据行之间有空行
  while (cursor < lines.length) {
    const line = lines[cursor].trim()
    if (line === '') {
      cursor += 1
      continue
    }
    if (META_LINE.test(line)) {
      matched += 1
      cursor += 1
      continue
    }
    break
  }

  // 少于 3 条就认为不是元数据块——一句「Date 2026 年很特别」不该被删
  if (matched < 3) return source
  return lines.slice(cursor).join('\n').replace(/^\s*\n/, '')
}
