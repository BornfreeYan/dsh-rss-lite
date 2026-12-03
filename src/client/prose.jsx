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

/** 直接剔掉：样式表、脚本、表单控件、以及能外链资源的标签。 */
const FORBID_TAGS = [
  'style', 'script', 'iframe', 'object', 'embed', 'form', 'input',
  'button', 'textarea', 'select', 'link', 'meta', 'base', 'video', 'audio', 'source',
]

/**
 * 去掉 Markdown 开头的 YAML frontmatter。实现见 ./text.js（那边可在 Node 里单测）。
 *
 * @param {string} text
 * @returns {string}
 */

/** style 属性也剔掉：正文的排版由我们的 .dsrl-prose 决定，否则深色主题会被打乱。 */
const FORBID_ATTR = ['style', 'srcset', 'sizes', 'onerror', 'onload', 'onclick']

/**
 * @param {{ html?: string, markdown?: string, plain?: boolean }} input
 * @param {string} imageLabel 占位条上的文案
 * @returns {{ html: string, headings: { id: string, level: number, text: string }[] }}
 */
export function prepareArticle(input, imageLabel) {
  const source = input?.plain
    ? stripLeadingMetadataBlock(stripFrontmatter(input.markdown))
    : String(input?.html ?? '')
  if (source === '') return { html: '', headings: [] }

  let raw = source
  if (input?.plain) {
    // 纯文本正文：按 Markdown 渲染，否则整篇会被折叠成一段
    try {
      raw = marked.parse(source, { breaks: true, gfm: true, async: false })
    } catch {
      raw = `<pre>${source.replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[ch])}</pre>`
    }
  }

  const clean = DOMPurify.sanitize(raw, {
    FORBID_TAGS,
    FORBID_ATTR,
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'rel'],
  })

  const doc = new DOMParser().parseFromString(clean, 'text/html')

  // 图片 → 占位按钮（保留 data-src，点了才真正加载）
  for (const img of doc.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? ''
    if (src === '') {
      img.remove()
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

  return { html: doc.body.innerHTML, headings }
}

/**
 * @param {{ html: string, imageLabel?: string }} props
 */
export function ArticleBody({ html }) {
  // 图片占位是原生 DOM 节点，点击用事件委托处理
  const onClick = React.useCallback((event) => {
    const holder = event.target?.closest?.('.dsrl-img-holder')
    if (!holder) return
    const src = holder.getAttribute('data-src')
    if (!src) return
    const img = document.createElement('img')
    img.src = src
    img.loading = 'lazy'
    img.alt = holder.textContent ?? ''
    holder.replaceWith(img)
  }, [])

  // eslint-disable-next-line react/no-danger -- 已用 DOMPurify 净化
  return <div className="dsrl-prose" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
}
