/**
 * X（Twitter）适配：**只走公开、免登录的 syndication 端点**，不做 GraphQL。
 *
 * 为什么不做 GraphQL（2026-12-03 实测，全部在本机跑过）：
 *  - `POST /1.1/guest/activate.json` 能拿到 guest_token（HTTP 200）；
 *  - 但 `UserTweets` / `UserByScreenName` 一律 **HTTP 403 空响应** —— X 现在要求
 *    浏览器生成的 `x-client-transaction-id`，无法在 Node 侧稳定伪造。
 *  - `api.fxtwitter.com/<handle>` 只返回用户资料，**没有时间线**。
 * 所以只剩 syndication 一条直连路径，而它是 **30 次 / 15 分钟 / 出口 IP** 的硬限流。
 *
 * 这决定了本插件的 X 策略（已写入 ROADMAP D-07）：
 *   syndication 尽力而为 → 命中限流就展示上次结果并标注陈旧 → 想要稳定就配 RSSHub 源。
 *
 * @module dsh-rss-lite/collect/x
 */

import { makeExcerpt } from './parse.js'

const X_HOSTS = new Set([
  'x.com', 'www.x.com', 'mobile.x.com',
  'twitter.com', 'www.twitter.com', 'mobile.twitter.com',
])

export const SYNDICATION_LIMIT_PER_WINDOW = 30
export const SYNDICATION_WINDOW_MS = 15 * 60 * 1000

/** 用户可能粘的形态：主页、带状态链接、@handle、纯 handle。 */
export function xHandleFromInput(input) {
  const raw = String(input ?? '').trim()
  if (raw === '') return null

  if (raw.startsWith('@')) {
    const handle = raw.slice(1).trim()
    return /^[A-Za-z0-9_]{1,15}$/.test(handle) ? { handle, url: xProfileUrl(handle) } : null
  }

  let url
  try {
    url = new URL(raw)
  } catch {
    // 纯 handle（不含点、不含斜杠）
    if (/^[A-Za-z0-9_]{1,15}$/.test(raw)) return { handle: raw, url: xProfileUrl(raw) }
    return null
  }
  if (!X_HOSTS.has(url.hostname)) return null

  const first = url.pathname.split('/').filter(Boolean)[0] ?? ''
  // 这些是站点自己的路径，不是用户名
  if (['i', 'home', 'explore', 'search', 'settings', 'intent', 'share', 'hashtag'].includes(first.toLowerCase())) {
    return null
  }
  if (!/^[A-Za-z0-9_]{1,15}$/.test(first)) return null
  return { handle: first, url: xProfileUrl(first) }
}

export function xProfileUrl(handle) {
  return `https://x.com/${handle}`
}

export function tweetUrl(handle, id) {
  return `https://x.com/${encodeURIComponent(handle)}/status/${id}`
}

export function syndicationUrl(handle) {
  return `https://syndication.twitter.com/srv/timeline-profile/screen-name/${encodeURIComponent(handle)}?lang=en&showReplies=false`
}

/**
 * X 账号在某个 RSSHub 实例上的订阅地址。
 *
 * 走这条路的好处：它是**普通 RSS**，不碰 syndication 的 30 次/15 分钟限流，
 * 也躲开 X 改版导致的解析失效（P8）。
 *
 * @param {string} instance 例如 https://rsshub.example
 * @param {string} handle
 * @returns {string}
 */
export function xRsshubUrl(instance, handle) {
  return `${String(instance).replace(/\/+$/, '')}/twitter/user/${encodeURIComponent(handle)}`
}

/**
 * fxtwitter 的推文详情地址（第三方镜像，官方 embed 接口 2026-12 起返回 403）。
 * 只用 id 即可，不需要 handle —— 实测 `/status/<id>` 与 `/<handle>/status/<id>` 都 200。
 * @param {string} id
 */
export function fxTweetUrl(id) {
  return `https://api.fxtwitter.com/status/${encodeURIComponent(id)}`
}

/**
 * 把 fxtwitter 的推文 JSON 归一成和 parseTweetResult 相同的形状，
 * 这样上层的卡片不用关心数据来自哪个接口（P15）。
 *
 * 字段对照（实测 2026-12-22）：
 *  - `tweet.media.photos[]` / `tweet.media.videos[]`（含 thumbnail_url、duration 秒）
 *  - `tweet.quote` / `tweet.is_note_tweet` / `tweet.reposted_by`
 *
 * @param {any} json
 * @returns {any | null}
 */
export function parseFxTweet(json) {
  const tweet = json?.tweet
  if (!tweet || typeof tweet !== 'object') return null
  const id = String(tweet.id ?? '')
  const text = String(tweet.text ?? '').trim()
  if (id === '' || text === '') return null

  /** @param {any} node */
  const photosOf = (node) => {
    const photos = Array.isArray(node?.media?.photos) ? node.media.photos : []
    return photos.map((photo) => String(photo?.url ?? '')).filter((url) => url !== '')
  }

  /** @param {any} node */
  const quotedOf = (node) => {
    const quote = node?.quote
    if (!quote || typeof quote !== 'object') return null
    const quoteId = String(quote.id ?? '')
    if (quoteId === '') return null
    return {
      id: quoteId,
      author: String(quote.author?.screen_name ?? ''),
      name: String(quote.author?.name ?? ''),
      text: String(quote.text ?? '').trim(),
      photos: photosOf(quote),
    }
  }

  const video = Array.isArray(tweet.media?.videos) && tweet.media.videos.length > 0 ? tweet.media.videos[0] : null

  return {
    id,
    author: String(tweet.author?.screen_name ?? ''),
    name: String(tweet.author?.name ?? ''),
    text,
    photos: photosOf(tweet),
    video: Boolean(video),
    videoPoster: String(video?.thumbnail_url ?? ''),
    videoDurationMs: Number(video?.duration ?? 0) > 0 ? Math.round(Number(video.duration) * 1000) : 0,
    // is_note_tweet 是长文的确定性标记；正则只作为官方接口那条路的兜底
    truncated: tweet.is_note_tweet === true || /…\s*https:\/\/t\.co\//.test(text),
    createdAt: String(tweet.created_at ?? ''),
    quoted: quotedOf(tweet),
  }
}

/**
 * 从推文地址里取出 id。`/status/123` 之外还有 `/status/123/photo/1` 这类变体。
 * @param {string} url
 * @returns {string}
 */
export function tweetIdFromUrl(url) {
  const match = /\/status(?:es)?\/(\d{6,})/i.exec(String(url ?? ''))
  return match ? match[1] : ''
}

/**
 * 推文详情端点（X 自己给嵌入卡片用的公开接口，不需要登录）。
 *
 * 为什么不解析 x.com 页面：那个页面是 JS 渲染的，抽取器拿不到内容。
 * 这个端点直接给 JSON：全文、图片、引用推文，正好够画一张卡片（P9）。
 *
 * @param {string} id
 * @returns {string}
 */
export function tweetResultUrl(id) {
  return `https://cdn.syndication.twimg.com/tweet-result?id=${encodeURIComponent(id)}&lang=zh&token=a`
}

/**
 * 把 tweet-result 的 JSON 归一成卡片需要的形状。
 *
 * @param {any} json
 * @returns {{ id: string, author: string, name: string, text: string, photos: string[], video: boolean, videoPoster: string, videoDurationMs: number, truncated: boolean, createdAt: string, quoted: { id: string, author: string, name: string, text: string, photos: string[] } | null } | null}
 */
export function parseTweetResult(json) {
  if (!json || typeof json !== 'object') return null
  const id = String(json.id_str ?? json.id ?? '')
  const text = String(json.text ?? '').trim()
  if (id === '' || text === '') return null

  /** @param {any} node */
  const photosOf = (node) => {
    const details = Array.isArray(node?.mediaDetails) ? node.mediaDetails : []
    const fromDetails = details
      .filter((media) => media?.type === 'photo' && typeof media.media_url_https === 'string')
      .map((media) => String(media.media_url_https))
    if (fromDetails.length > 0) return fromDetails
    const photos = Array.isArray(node?.photos) ? node.photos : []
    return photos.map((photo) => String(photo?.url ?? '')).filter((url) => url !== '')
  }

  /** 视频封面：video.poster 优先，退到首个视频类 mediaDetails 的图。 */
  /** @param {any} node */
  const videoPosterOf = (node) => {
    if (typeof node?.video?.poster === 'string' && node.video.poster !== '') return String(node.video.poster)
    const details = Array.isArray(node?.mediaDetails) ? node.mediaDetails : []
    const videoMedia = details.find((media) => media?.type === 'video' || media?.type === 'animated_gif')
    return typeof videoMedia?.media_url_https === 'string' ? String(videoMedia.media_url_https) : ''
  }

  const quotedRaw = json.quoted_tweet ?? null
  const quoted =
    quotedRaw && typeof quotedRaw === 'object'
      ? {
          id: String(quotedRaw.id_str ?? quotedRaw.id ?? ''),
          author: String(quotedRaw.user?.screen_name ?? ''),
          name: String(quotedRaw.user?.name ?? ''),
          text: String(quotedRaw.text ?? '').trim(),
          photos: photosOf(quotedRaw),
        }
      : null

  const mediaDetails = Array.isArray(json.mediaDetails) ? json.mediaDetails : []
  const video = Boolean(json.video) || mediaDetails.some((m) => m?.type === 'video' || m?.type === 'animated_gif')

  return {
    id,
    author: String(json.user?.screen_name ?? ''),
    name: String(json.user?.name ?? ''),
    text,
    photos: photosOf(json),
    video,
    // 卡片上用封面 + 时长代替一句干巴巴的「含视频」
    videoPoster: video ? videoPosterOf(json) : '',
    videoDurationMs: Number(json.video?.durationMs ?? 0) || 0,
    // X 把超长内容（长文/长贴）截断时会留下「…https://t.co/xxx」，
    // 这种半截内容不在本界面展示，直接引导去原文（P11）。
    truncated: /…\s*https:\/\/t\.co\//.test(text),
    createdAt: String(json.created_at ?? ''),
    quoted: quoted && quoted.id !== '' ? quoted : null,
  }
}

/**
 * fxtwitter 只用来做两件事：确认账号存在、拿显示名。
 * 它**没有时间线接口**（实测 `/handle` 只返回用户资料），所以不能代替 syndication。
 */
export function fxProfileUrl(handle) {
  return `https://api.fxtwitter.com/${encodeURIComponent(handle)}`
}

/**
 * @param {string} body fxtwitter 的响应
 * @returns {{ exists: boolean, name: string }}
 */
export function parseFxProfile(body) {
  try {
    const data = JSON.parse(String(body ?? ''))
    const user = data?.user
    if (!user || typeof user.screen_name !== 'string') return { exists: false, name: '' }
    return { exists: true, name: String(user.name ?? '').trim() }
  } catch {
    return { exists: false, name: '' }
  }
}

/**
 * 从响应里判断是不是限流。syndication 命中限流时返回 429 + 纯文本。
 * @param {number} status @param {string} body
 */
export function isRateLimited(status, body) {
  if (status === 429) return true
  return /rate limit exceeded/i.test(String(body ?? '').slice(0, 200))
}

/** 递归找「像推文的对象」：结构变了也能捞回来。 */
function walkTweetNodes(node, out, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 12) return out
  if (Array.isArray(node)) {
    for (const entry of node) walkTweetNodes(entry, out, depth + 1)
    return out
  }
  const id = node.id_str ?? node.rest_id
  const text = node.full_text ?? node.text
  if (typeof id === 'string' && typeof text === 'string' && /^\d{6,}$/.test(id)) {
    out.push(node)
    return out
  }
  for (const value of Object.values(node)) walkTweetNodes(value, out, depth + 1)
  return out
}

/**
 * 解析 syndication 页面。
 * 主路径是已知的 `props.pageProps.timeline.entries[].content.tweet`；
 * 主路径拿不到时退回结构无关的深搜 —— X 改版时不会整条挂掉。
 *
 * @param {string} html
 * @param {string} handle
 * @returns {{ tweets: { id: string, text: string, createdAt: string, author: string }[], error?: string }}
 */
export function parseSyndicationTweets(html, handle) {
  const text = String(html ?? '')
  const match = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(text)
  if (!match) {
    return { tweets: [], error: '没有找到 __NEXT_DATA__：X 可能改了页面结构，或返回了验证页。' }
  }

  let data
  try {
    data = JSON.parse(match[1])
  } catch {
    return { tweets: [], error: '__NEXT_DATA__ 不是合法 JSON。' }
  }

  /** @type {any[]} */
  let candidates = []
  const entries = data?.props?.pageProps?.timeline?.entries
  if (Array.isArray(entries)) {
    for (const entry of entries) {
      const tweet = entry?.content?.tweet
      if (tweet) candidates.push(tweet)
    }
  }
  if (candidates.length === 0) candidates = walkTweetNodes(data, [])

  const wanted = String(handle).toLowerCase()
  const seen = new Set()
  const tweets = []
  for (const tweet of candidates) {
    const id = String(tweet.id_str ?? tweet.rest_id ?? '')
    if (id === '' || seen.has(id)) continue
    const author = String(tweet.user?.screen_name ?? tweet.screen_name ?? '')
    if (author !== '' && author.toLowerCase() !== wanted) continue // 转推他人内容不算这条源的更新
    const createdAtRaw = String(tweet.created_at ?? tweet.createdAt ?? '')
    const createdAt = Number.isNaN(new Date(createdAtRaw).getTime()) ? '' : new Date(createdAtRaw).toISOString()
    seen.add(id)
    tweets.push({ id, text: String(tweet.full_text ?? tweet.text ?? ''), createdAt, author: author || handle })
  }

  tweets.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  return { tweets }
}

/**
 * 推文 → 统一 Item。
 * 标题取首行（X 没有标题），摘要取全文去换行后的截断。
 * @param {{ id: string, text: string, createdAt: string, author: string }[]} tweets
 * @param {{ handle: string, excerptMaxChars: number }} options
 */
export function tweetsToItems(tweets, { handle, excerptMaxChars }) {
  return tweets.map((tweet) => {
    const cleaned = tweet.text.replace(/\s+/g, ' ').trim()
    const firstLine = cleaned.split(' ').slice(0, 14).join(' ').slice(0, 80)
    const { excerpt, cut } = makeExcerpt(cleaned, excerptMaxChars)
    return {
      title: firstLine || tweetUrl(handle, tweet.id),
      url: tweetUrl(handle, tweet.id),
      dedupeKey: tweet.id,
      author: `@${tweet.author}`,
      publishedAt: tweet.createdAt,
      excerpt,
      excerptCut: cut,
    }
  })
}
