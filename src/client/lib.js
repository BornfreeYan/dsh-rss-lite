/**
 * 与宿主共享的客户端基础设施：字典、语言、时间、接口调用。
 *
 * @module dsh-rss-lite/client/lib
 */

import React from 'react'
import zhLocale from '../../locale/zh.json'
import enLocale from '../../locale/en.json'

export const API_PATH = '/api/rss-lite/rss'

const WORDS = { zh: zhLocale.ui, en: enLocale.ui }

let currentLanguage = 'zh'
const languageListeners = new Set()

/** @param {string} next */
export function setLanguage(next) {
  if (next === currentLanguage) return
  currentLanguage = next
  for (const listener of languageListeners) listener()
}

export function getTitle() {
  return (WORDS[currentLanguage] ?? WORDS.zh).title
}

function useLanguage() {
  const [, force] = React.useState(0)
  React.useEffect(() => {
    const listener = () => force((value) => value + 1)
    languageListeners.add(listener)
    return () => languageListeners.delete(listener)
  }, [])
  return currentLanguage
}

export function useT() {
  const language = useLanguage()
  return React.useCallback(
    /** @param {string} key */
    (key) => WORDS[language]?.[key] ?? WORDS.zh[key] ?? key,
    [language],
  )
}

/**
 * 相对时间；缺时间明确说「时间未知」而不是装成刚刚（决策 D-03）。
 * @param {string} iso
 * @param {(key: string) => string} t
 */
// formatTime 拆到 ./time.js（纯函数，测试环境不需要 react）
export { formatTime } from './time.js'

/** @param {string} path */
export async function callApi(path) {
  const response = await fetch(`${API_PATH}${path}`, { credentials: 'same-origin', cache: 'no-store' })
  if (!response.ok && response.status !== 400) throw new Error(`接口返回 HTTP ${response.status}`)
  return response.json()
}

/** @param {Record<string, unknown>} payload */
export async function postAction(payload) {
  const response = await fetch(API_PATH, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok && response.status !== 400) throw new Error(`接口返回 HTTP ${response.status}`)
  return response.json()
}
