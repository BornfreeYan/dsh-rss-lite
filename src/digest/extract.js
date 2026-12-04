/**
 * 正文抽取：用 defuddle（MIT，Obsidian Web Clipper 的引擎）。
 *
 * 为什么是它（ADR-0005）：一次依赖同时覆盖「正文 + 去导航/广告 + 转 Markdown」
 * 和「YouTube / B 站字幕」，比 readability + turndown + 自研字幕少两个构件。
 * 代价是 2.8 MB 未压缩、2 个纯 JS 依赖 —— 用户已确认接受。
 *
 * @module dsh-rss-lite/digest/extract
 */

import { RssError } from '../errors.js'

/** 动态载入并缓存：defuddle 不小，没用到摘要功能时不必为它付加载时间。 */
let defuddlePromise

async function loadDefuddle() {
  if (!defuddlePromise) {
    defuddlePromise = import('defuddle/node').catch((error) => {
      throw new RssError(
        'internal',
        '正文抽取组件（defuddle）加载失败。',
        `请确认插件依赖已安装完整。原始错误：${error?.message ?? error}`,
      )
    })
  }
  return defuddlePromise
}

/**
 * 少于这个长度就认为没抽到正文（导航页、付费墙、登录墙）。
 * 注意不能设太高：短博客、笔记类站点整篇可能只有一两百字，那不是失败。
 */
const MIN_CONTENT_CHARS = 80
/** 低于这个长度会给「内容很短」的提示，但仍照常摘要。 */
const THIN_CHARS = 400

/**
 * @param {{ url: string, html: string }} input
 * @returns {Promise<{ title: string, site: string, author: string, published: string, markdown: string, wordCount: number }>}
 */
export async function extractArticle(input) {
  const { Defuddle } = await loadDefuddle()
  const url = String(input.url ?? '')
  const html = String(input.html ?? '')
  if (html === '') {
    throw new RssError('extract-empty', '页面内容为空。', '抓取可能被拦或返回了重定向页。')
  }

  let result
  try {
    // 注意：**不要**传 markdown: true。实测（defuddle 0.x，OpenAI 那篇对比表格）：
    // markdown 模式会把 <table> 和 <figure> 从 content 里删掉，阅读视图就只剩段落。
    // 不传时同一次抽取能拿到 table/figure，markdown 字段仍由 content 兜底。
    result = await Defuddle(html, url, {})
  } catch (error) {
    throw new RssError('extract-empty', '正文抽取失败。', `defuddle 解析异常：${error?.message ?? error}`, { cause: error })
  }

  const markdown = String(result?.contentMarkdown ?? result?.content ?? '').trim()
  // 阅读模式要的是 HTML（保住标题/表格/代码块的结构），摘要用的是 Markdown。
  // 一次抽取同时产出两者，避免「点阅读」和「点总结」各抓一次。
  const bodyHtml = String(result?.content ?? '').trim()
  if (markdown.length < MIN_CONTENT_CHARS) {
    throw new RssError(
      'extract-empty',
      `没抽到正文（只有 ${markdown.length} 字）。`,
      '这类页面通常是付费墙、登录墙，或者正文由 JS 渲染。可以直接点「跳转」去浏览器读。',
    )
  }

  return {
    title: String(result?.title ?? '').trim(),
    site: String(result?.site ?? result?.domain ?? '').trim(),
    author: String(result?.author ?? '').trim(),
    published: String(result?.published ?? '').trim(),
    markdown,
    html: bodyHtml,
    // 有些静态博客把整篇文章当纯文本输出（实测常见于笔记型站点），
    // defuddle 会原样返回、一个标签都没有。客户端据此改用 Markdown 渲染，
    // 否则整篇会被折叠成一段，无法阅读。
    plain: bodyHtml !== '' && !/<[a-z][\s>]/i.test(bodyHtml),    wordCount: Number(result?.wordCount ?? 0),
    thin: markdown.length < THIN_CHARS,
  }
}
