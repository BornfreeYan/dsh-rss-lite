/**
 * B 站：UP 主更新订阅。
 *
 * 为什么只能走 RSSHub（实测，2026-12-03）：
 *  - `api.bilibili.com/x/space/wbi/arc/search` → **412**（WBI 签名风控，需要浏览器生成的签名）
 *  - `api.bilibili.com/x/polymer/web-dynamic/v1/feed/space` → **412**
 *  - `rsshub-balancer.virworks.moe/bilibili/user/video/<uid>` → **200，30 条**
 *
 * 所以这里只做一件事：把「UP 主空间地址 / UID」解析成 RSSHub 地址，再按实例列表回退。
 * 订阅进来的东西就是普通 RSS，后续抓取/去重/阅读全走既有路径，不需要新适配器。
 *
 * 字幕（需要 SESSDATA）不在本期范围。
 *
 * @module dsh-rss-lite/collect/bilibili
 */

/** 实例按实测可用性排序；第一个失败就换下一个。 */
export const BILIBILI_INSTANCES = [
  'https://rsshub-balancer.virworks.moe',
  'https://rsshub.isrss.com',
  'https://rsshub.rss.tips',
]

/**
 * 从输入里认出 B 站 UID。
 * 支持：纯数字 UID、`space.bilibili.com/12345`、`space.bilibili.com/12345/video`、
 *      `bilibili.com/space/12345`。
 *
 * 注意：**不**把普通 RSS 地址误判成 UID——必须真的是空间地址或纯数字。
 *
 * @param {string} input
 * @returns {string} UID；认不出返回空串
 */
export function bilibiliUidFromInput(input) {
  const text = String(input ?? '').trim()
  if (text === '') return ''
  // UID 是纯数字；早期用户 UID 只有一两位，所以不设下限
  if (/^\d{1,12}$/.test(text)) return text
  const match = /(?:^https?:\/\/)?(?:space\.bilibili\.com|(?:www\.)?bilibili\.com\/space)\/(\d{1,12})/i.exec(text)
  return match ? match[1] : ''
}

/**
 * @param {string} uid
 * @param {string} instance
 * @returns {string}
 */
export function bilibiliFeedUrl(uid, instance) {
  return `${String(instance).replace(/\/+$/, '')}/bilibili/user/video/${uid}`
}
