/**
 * 客户端入口：注册面板与侧栏图标，跟随宿主语言。
 *
 * 约束（ADR-0003）：只用 slot 注册，不写 DOM、不碰 app root、不 require
 * 任何 @deepseek-ai/dsh-client-ui-* 包。
 *
 * @module dsh-rss-lite/client
 */

import React from 'react'
import { Panel } from './panel.jsx'
import { getTitle, setLanguage } from './lib.js'

/** RSS 图标（圆点 + 两道弧），跟随 currentColor。 */
function RssIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="6" cy="18" r="2" fill="currentColor" />
      <path d="M4 11a9 9 0 0 1 9 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M4 5a15 15 0 0 1 15 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export const inject = ['slots', 'locale']

/** @param {any} ctx */
export function apply(ctx) {
  ctx.effect(() => {
    const service = ctx.get ? ctx.get('locale') : ctx.locale
    const update = () => {
      const active = String(service?.getSnapshot?.().active ?? 'zh')
      setLanguage(active.startsWith('en') ? 'en' : 'zh')
    }
    update()
    const dispose = service?.subscribe?.(update)
    return typeof dispose === 'function' ? dispose : undefined
  }, 'dsh-rss-lite: locale')

  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'dsh-rss-lite' }, Panel))

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: 'dsh-rss-lite',
        order: 60,
        label: () => getTitle(),
      },
      function RssPanelIcon({ size }) {
        return <RssIcon size={size} />
      },
    ),
  )
}
