/**
 * 分块（PRD FR-4「长文/长字幕分块 + 重叠上下文」）。
 *
 * 为什么必须分：1 小时视频约 4 万字，1 篇长文也常有 2 万字，
 * 一次性送进模型会超长、贵、而且模型容易漏掉中段细节。
 *
 * 为什么必须重叠：不重叠时，一句话正好被切在边界上，两块都读不懂。
 * 重叠 200 字能保证任何跨边界的内容至少有一块是完整的。
 *
 * @module dsh-rss-lite/digest/chunk
 */

const SENTENCE_END = /[。！？!?；;\n]/

/**
 * 把长文本切成带重叠的块，尽量在句末断开。
 *
 * @param {string} text
 * @param {{ size?: number, overlap?: number }} [options]
 * @returns {string[]}
 */
export function chunkText(text, options = {}) {
  const size = Math.max(200, Math.floor(options.size ?? 8000))
  const overlap = Math.min(Math.max(0, Math.floor(options.overlap ?? 200)), Math.floor(size / 2))
  const source = String(text ?? '').trim()
  if (source === '') return []
  if (source.length <= size) return [source]

  /** @type {string[]} */
  const chunks = []
  let cursor = 0
  while (cursor < source.length) {
    let end = Math.min(cursor + size, source.length)
    if (end < source.length) {
      // 在窗口后半段找一个句末，找不到就硬切
      const floor = cursor + Math.floor(size * 0.6)
      let boundary = -1
      for (let index = end; index > floor; index -= 1) {
        if (SENTENCE_END.test(source[index - 1])) {
          boundary = index
          break
        }
      }
      if (boundary > 0) end = boundary
    }
    chunks.push(source.slice(cursor, end).trim())
    if (end >= source.length) break
    cursor = Math.max(end - overlap, cursor + 1)
  }
  return chunks.filter((chunk) => chunk !== '')
}

/**
 * 字幕分块：块的起始时间戳取该块第一段的时间，供「章节 + 时间戳」用。
 *
 * @param {{ start: number, text: string }[]} segments
 * @param {{ size?: number, overlap?: number }} [options]
 * @returns {{ text: string, start: number }[]}
 */
export function chunkTranscript(segments, options = {}) {
  const size = Math.max(200, Math.floor(options.size ?? 8000))
  const overlap = Math.min(Math.max(0, Math.floor(options.overlap ?? 300)), Math.floor(size / 2))
  const list = Array.isArray(segments) ? segments : []
  if (list.length === 0) return []

  /** @type {{ text: string, start: number }[]} */
  const chunks = []
  let buffer = ''
  let start = list[0]?.start ?? 0

  /** 保留末尾约 overlap 字的尾巴，作为下一块的开头 */
  const tail = () => {
    if (buffer.length <= overlap) return { text: buffer, start }
    const cut = buffer.length - overlap
    // 尾巴的起点时间近似取「末尾字符占比」对应的段时间，够用且稳定
    const ratio = cut / buffer.length
    const approxStart = start + (list[list.length - 1].start - start) * ratio
    return { text: buffer.slice(cut), start: Math.max(start, approxStart) }
  }

  for (const segment of list) {
    const piece = String(segment.text ?? '').replace(/\s+/g, ' ').trim()
    if (piece === '') continue
    if (buffer === '') start = segment.start
    buffer = buffer === '' ? piece : `${buffer} ${piece}`
    if (buffer.length >= size) {
      chunks.push({ text: buffer.trim(), start })
      const kept = tail()
      buffer = kept.text
      start = kept.start
    }
  }
  if (buffer.trim() !== '') chunks.push({ text: buffer.trim(), start })
  return chunks
}
