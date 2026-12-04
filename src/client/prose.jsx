/**
 * 正文渲染：净化 + 图片占位。
 *
 * 安全是硬要求：正文来自**别人网站的 HTML**，而宿主是 Electron 渲染进程。
 * 不净化等于把任意站点的脚本请进桌面应用，所以这里 DOMPurify 是必需的，
 * 不是「可选优化」。
 *
 * 图片默认不加载（用户决定）：深色主题下白底图刺眼，且远程图片会向第三方
 * 暴露 IP 与阅读行为。点一下才替换成真 <img>。
 *
 * @module dsh-rss-lite/client/prose
 */

import React from 'react'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { stripFrontmatter, stripLeadingMetadataBlock } from './text.js'

/**
 * 直接剔掉：样式表、脚本、表单控件、以及能外链资源的标签。
 *
 * `source` 不在列表里：`<picture><source srcset>` 是响应式图片的正常写法，
 * 剔掉它会让整张图失去地址（P7）。`video/audio` 仍然剔除——我们不播放媒体。
 */
const FORBID_TAGS = [
  'style', 'script', 'iframe', 'object', 'embed', 'form', 'input',
  'button', 'textarea', 'select', 'link', 'meta', 'base', 'video', 'audio',
]

/**
 * 去掉 Markdown 开头的 YAML frontmatter。实现见 ./text.js（那边可在 Node 里单测）。
 *
 * @param {string} text
 * @returns {string}
 */

/**
 * style 属性剔掉：正文的排版由我们的 .dsrl-prose 决定，否则深色主题会被打乱。
 * `srcset`/`sizes` 放行：它们只是一组 URL，浏览器自己挑最合适的尺寸（P7）。
 */
const FORBID_ATTR = ['style', 'onerror', 'onload', 'onclick']

/**
 * 正文里是否有我们跑不了的东西（脚本 / 内联样式）。
 *
 * 这类内容一律不执行——阅读器不承担运行第三方代码的责任。检测出来只是为了
 * 告诉用户「去原文看」，而不是静默地留一片空白（note-diagrams 小组件就是这样）。
 *
 * @param {string} html
 * @returns {boolean}
 */
function hasInteractiveEmbed(html) {
  return /<script[\s>]/i.test(html) || /<style[\s>]/i.test(html) || /<!--\s*embed\b/i.test(html)
}

/**
 * 把正文里内嵌的媒体换成「缩略图 + 链接」块（P11）。
 *
 * 为什么要换而不是留着：`<iframe>`/`<video>` 会被净化整块删掉，
 * 结果那一段在页面上**彻底消失**——读者根本不知道原文这里有个视频。
 * 我们也不真嵌播放器：iframe 会引入第三方脚本，播放器比整个面板还重。
 *
 * @param {string} html
 * @param {{ baseUrl?: string, mediaLabel?: string }} options
 * @returns {string}
 */
function rewriteEmbeddedMedia(html, options = {}) {
  const baseUrl = options.baseUrl ?? ''
  const mediaLabel = options.mediaLabel ?? 'video'
  const doc = new DOMParser().parseFromString(html, 'text/html')

  const absolute = (value) => {
    const raw = String(value ?? '').trim()
    if (raw === '' || raw.startsWith('data:')) return ''
    try {
      return new URL(raw, baseUrl || undefined).href
    } catch {
      return raw
    }
  }

  /** @param {Element} node */
  const infoOf = (node) => {
    const tag = node.tagName.toLowerCase()
    if (tag === 'video' || tag === 'audio') {
      const src = node.getAttribute('src') || node.querySelector('source')?.getAttribute('src') || ''
      return {
        url: absolute(src),
        site: tag === 'audio' ? 'audio' : 'video',
        poster: absolute(node.getAttribute('poster') || ''),
      }
    }
    const src = absolute(node.getAttribute('src') || node.getAttribute('data') || '')
    const youtube = /youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,})/i.exec(src)
    if (youtube) {
      return { url: src, site: 'YouTube', poster: `https://i.ytimg.com/vi/${youtube[1]}/hqdefault.jpg` }
    }
    if (/player\.bilibili\.com|bilibili\.com\/player/i.test(src)) {
      return { url: src, site: '哔哩哔哩', poster: '' }
    }
    let site = ''
    try {
      site = new URL(src).hostname
    } catch {
      site = ''
    }
    return { url: src, site, poster: '' }
  }

  for (const node of Array.from(doc.querySelectorAll('iframe, video, audio, object, embed'))) {
    const info = infoOf(node)
    if (info.url === '' && info.poster === '') {
      node.remove()
      continue
    }

    const box = doc.createElement('div')
    box.className = 'dsrl-media'

    const link = doc.createElement('a')
    link.className = 'dsrl-media-link'
    link.setAttribute('href', info.url || info.poster)
    link.setAttribute('target', '_blank')
    link.setAttribute('rel', 'noopener noreferrer')

    if (info.poster !== '') {
      const thumb = doc.createElement('img')
      thumb.className = 'dsrl-media-thumb'
      thumb.setAttribute('src', info.poster)
      thumb.setAttribute('alt', '')
      thumb.setAttribute('loading', 'lazy')
      thumb.setAttribute('referrerpolicy', 'no-referrer')
      link.appendChild(thumb)
    }

    const label = doc.createElement('span')
    label.className = 'dsrl-media-label'
    label.textContent = info.site ? `${mediaLabel} · ${info.site}` : mediaLabel
    link.appendChild(label)

    box.appendChild(link)
    node.replaceWith(box)
  }

  return doc.body.innerHTML
}

/**
 * @param {{ html?: string, markdown?: string, plain?: boolean }} input
 * @param {{ imageLabel: string, autoLoad?: boolean, sourceUrl?: string, figureLabel?: string, openLabel?: string, mediaLabel?: string }} [options]
 * @returns {{ html: string, headings: { id: string, level: number, text: string }[], interactive: boolean }}
 */
export function prepareArticle(input, options = {}) {
  const imageLabel = options.imageLabel ?? 'image'
  const autoLoad = options.autoLoad !== false
  const sourceUrl = options.sourceUrl ?? ''
  const figureLabel = options.figureLabel ?? 'figure'
  const openLabel = options.openLabel ?? 'open'
  const mediaLabel = options.mediaLabel ?? 'video'
  const source = input?.plain
    ? stripLeadingMetadataBlock(stripFrontmatter(input.markdown))
    : String(input?.html ?? '')
  if (source === '') return { html: '', headings: [], interactive: false }

  // 必须在净化之前判断：DOMPurify 会把 script/style 整个删掉，之后就没证据了
  const interactive = hasInteractiveEmbed(source)

  let raw = source
  if (input?.plain) {
    // 纯文本正文：按 Markdown 渲染，否则整篇会被折叠成一段
    try {
      raw = marked.parse(source, { breaks: true, gfm: true, async: false })
    } catch {
      raw = `<pre>${source.replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[ch])}</pre>`
    }
  }

  // 内嵌媒体先换成「缩略图 + 链接」，否则净化会把它们删得一点痕迹都不留
  raw = rewriteEmbeddedMedia(raw, { baseUrl: sourceUrl, mediaLabel })

  const clean = DOMPurify.sanitize(raw, {
    FORBID_TAGS,
    FORBID_ATTR,
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'rel'],
  })

  const doc = new DOMParser().parseFromString(clean, 'text/html')

  // 图片：
  //  - 默认自动加载（逐张点开太打断阅读），但要 lazy + 不传 referrer；
  //  - autoLoadImages: false 时退回「点击加载」占位条。
  for (const img of doc.querySelectorAll('img')) {
    let src = (img.getAttribute('src') ?? '').trim()
    // <picture><source srcset="a.jpg 1x, a@2x.jpg 2x"><img src=""> —— 地址只在 source 里
    if (src === '') {
      const picture = img.parentElement?.tagName === 'PICTURE' ? img.parentElement : null
      const srcset = picture
        ? Array.from(picture.querySelectorAll('source'))
            .map((node) => node.getAttribute('srcset') ?? '')
            .find((value) => value.trim() !== '') ?? ''
        : ''
      src = srcset.split(',')[0]?.trim().split(/\s+/)[0] ?? ''
    }
    if (src === '') {
      img.remove()
      continue
    }
    // 协议相对地址（//cdn.example/a.jpg）在 file:// 或本地页面里会失效
    if (src.startsWith('//')) src = `https:${src}`
    img.setAttribute('src', src)

    if (autoLoad) {
      img.setAttribute('loading', 'lazy')
      img.setAttribute('decoding', 'async')
      // 不把「你从哪个页面来」带给图床：少一个指纹、少一次热链校验被拒的机会
      img.setAttribute('referrerpolicy', 'no-referrer')
      img.removeAttribute('width')
      img.removeAttribute('height')
      continue
    }
    const alt = (img.getAttribute('alt') ?? '').trim()
    const holder = doc.createElement('button')
    holder.className = 'dsrl-img-holder'
    holder.setAttribute('type', 'button')
    holder.setAttribute('data-src', src)
    holder.textContent = alt === '' ? imageLabel : `${imageLabel} · ${alt}`
    img.replaceWith(holder)
  }

  // 图表兜底：抽取器会丢掉内联 SVG，只留下 <figure><figcaption>…
  // 这种「空图 + 一行图注」看着像图片加载失败，必须明确说出来（P7b）。
  for (const figure of Array.from(doc.querySelectorAll('figure'))) {
    if (figure.querySelector('img, svg, picture, object, embed, canvas, video')) continue

    const caption = figure.querySelector('figcaption')
    const holder = doc.createElement('div')
    holder.className = 'dsrl-figure-missing'

    const label = doc.createElement('span')
    label.textContent = figureLabel
    holder.appendChild(label)

    if (sourceUrl !== '') {
      const link = doc.createElement('a')
      link.className = 'dsrl-btn'
      link.setAttribute('href', sourceUrl)
      link.setAttribute('target', '_blank')
      link.setAttribute('rel', 'noopener noreferrer')
      link.textContent = openLabel
      holder.appendChild(link)
    }

    // 图注本身常常是有信息量的（"不同代模型评估意识递增"），留着
    if (caption) {
      const note = doc.createElement('p')
      note.className = 'dsrl-figure-caption'
      note.innerHTML = caption.innerHTML
      holder.appendChild(note)
    }
    figure.replaceWith(holder)
  }

  // 正文里的链接一律新窗口打开
  for (const anchor of doc.querySelectorAll('a[href]')) {
    anchor.setAttribute('target', '_blank')
    anchor.setAttribute('rel', 'noopener noreferrer')
  }

  // 目录：给 h1–h3 打上稳定 id，供 TOC 跳转（不做平滑滚动以外的花活）
  /** @type {{ id: string, level: number, text: string }[]} */
  const headings = []
  for (const node of doc.querySelectorAll('h1, h2, h3, h4')) {
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (text === '') continue
    const id = `dsrl-toc-${headings.length}`
    node.setAttribute('id', id)
    headings.push({ id, level: Number(node.tagName.slice(1)), text })
  }

  return { html: doc.body.innerHTML, headings, interactive }
}

/**
 * @param {{ html: string, imageLabel?: string }} props
 */
export function ArticleBody({ html, imageLabel = 'image' }) {
  const ref = React.useRef(null)

  // 占位条（autoLoadImages=false 时才有）点击后换成真图
  const onClick = React.useCallback((event) => {
    const holder = event.target?.closest?.('.dsrl-img-holder')
    if (!holder) return
    const src = holder.getAttribute('data-src')
    if (!src) return
    const img = document.createElement('img')
    img.src = src
    img.loading = 'lazy'
    img.referrerPolicy = 'no-referrer'
    img.alt = holder.textContent ?? ''
    holder.replaceWith(img)
  }, [])

  // 自动加载时，坏图不该留一片空白：error 不冒泡，所以用捕获阶段监听
  React.useEffect(() => {
    const node = ref.current
    if (!node) return
    const onError = (event) => {
      const img = event.target
      if (!(img instanceof HTMLImageElement)) return
      if (img.dataset.failed === '1') return
      img.dataset.failed = '1'
      const holder = document.createElement('span')
      holder.className = 'dsrl-img-holder dsrl-img-broken'
      holder.textContent = imageLabel
      img.replaceWith(holder)
    }
    node.addEventListener('error', onError, true)
    return () => node.removeEventListener('error', onError, true)
  }, [imageLabel])

  // eslint-disable-next-line react/no-danger -- 已用 DOMPurify 净化
  return (
    <div
      ref={ref}
      className="dsrl-prose"
      onClick={onClick}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
