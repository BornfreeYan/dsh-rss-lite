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
