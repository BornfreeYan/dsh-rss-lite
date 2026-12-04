/**
 * 时间格式化（纯函数，不依赖 React，可在 Node 里单测）。
 *
 * 从 lib.js 拆出来的原因：lib.js 为了 useT 需要 import react，
 * 而测试环境里 react 是宿主提供的（不存在于本包的依赖里），
 * 一 import 就解析失败。纯计算的部分单独放，才测得到。
 *
 * @module dsh-rss-lite/client/time
 */

/** 没传翻译函数时的兜底文案：宁可显示中文，也不要抛错把面板打黑。 */
export const TIME_FALLBACK = {
  timeUnknown: '时间未知',
  now: '刚刚',
  minutesAgo: '{n} 分钟前',
  hoursAgo: '{n} 小时前',
  daysAgo: '{n} 天前',
}

/**
 * @param {string} iso
 * @param {(key: string) => string} [t] 缺省就用内置中文兜底
 * @returns {string}
 */
export function formatTime(iso, t = (key) => TIME_FALLBACK[key] ?? '') {
  if (!iso) return t('timeUnknown')
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return t('timeUnknown')
  const diff = Date.now() - date.getTime()
  const withCount = (key) => t(key).replace('{n}', String(Math.round(diff / 60_000)))
  if (diff < 60_000) return t('now')
  if (diff < 3_600_000) return withCount('minutesAgo')
  if (diff < 86_400_000) return t('hoursAgo').replace('{n}', String(Math.floor(diff / 3_600_000)))
  if (diff < 7 * 86_400_000) return t('daysAgo').replace('{n}', String(Math.floor(diff / 86_400_000)))
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
