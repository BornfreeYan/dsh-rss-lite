/**
 * URL 规范化：产品的唯一硬契约（PRD §2.7）。
 *
 * 目标：给出一条**干净、能直接打开**的 URL。
 * 不做的事：不猜 URL（解析失败返回空串，绝不编造）。
 *
 * @module dsh-rss-lite/url
 */

/** 跟踪参数（小写比较，支持前缀匹配）。 */
const TRACKING_EXACT = new Set([
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'msclkid', 'yclid', 'twclid',
  'mc_cid', 'mc_eid', 'igshid', 'si', 'spm', 'ref', 'ref_src', 'ref_url',
  'share_token', 'share_source', 'from', 'source',
  '_hsenc', '_hsmi', 'vero_id', 'vero_conv', 'oly_anon_id', 'oly_enc_id',
])

const TRACKING_PREFIX = ['utm_']

function isTrackingParam(name) {
  const key = name.toLowerCase()
  if (TRACKING_EXACT.has(key)) return true
  return TRACKING_PREFIX.some((prefix) => key.startsWith(prefix))
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com',
  'youtu.be', 'www.youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com',
])

/**
 * YouTube 视频 ID 归一。识别 /watch?v=ID、youtu.be/ID、/shorts/ID、/embed/ID、/live/ID。
 * @param {URL} url
 * @returns {string|null} 规范 URL；不是视频页则 null
 */
function normalizeYouTube(url) {
  const host = url.hostname.replace(/^www\./, '')
  if (!YOUTUBE_HOSTS.has(url.hostname) && !YOUTUBE_HOSTS.has(host)) return null

  let id = ''
  if (host === 'youtu.be') {
    id = url.pathname.split('/').filter(Boolean)[0] ?? ''
  } else if (url.pathname === '/watch' || url.pathname === '/watch/') {
    id = url.searchParams.get('v') ?? ''
  } else {
    const match = /^\/(?:shorts|embed|live|v)\/([\w-]{6,})/.exec(url.pathname)
    if (match) id = match[1]
  }
  if (!/^[\w-]{6,}$/.test(id)) return null
  return `https://www.youtube.com/watch?v=${id}`
}

/**
 * 规范化任意条目 URL。
 * @param {string} raw
 * @param {string} [base] 用于解析相对地址
 * @returns {string} 规范化结果；无法解析返回空串
 */
export function normalizeUrl(raw, base) {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text === '') return ''

  let url
  try {
    url = base ? new URL(text, base) : new URL(text)
  } catch {
    return ''
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
  if (url.hostname === '') return ''

  const youtube = normalizeYouTube(url)
  if (youtube) return youtube

  url.hash = ''
  url.hostname = url.hostname.toLowerCase()

  // 去跟踪参数，保留其余（很多站点靠 query 区分文章）
  const kept = []
  for (const [key, value] of url.searchParams) {
    if (!isTrackingParam(key)) kept.push([key, value])
  }
  const search = new URLSearchParams()
  for (const [key, value] of kept) search.append(key, value)
  url.search = search.toString()

  // 默认端口不写出来
  if ((url.protocol === 'http:' && url.port === '80') || (url.protocol === 'https:' && url.port === '443')) {
    url.port = ''
  }

  return url.toString()
}

/**
 * 把用户可能粘贴的几种地址变成可用的订阅地址。
 * 只做**确定可推导**的转换；需要抓页面才能确定的（@handle）留给 P1.5。
 *
 * @param {string} input
 * @returns {{ url: string, note?: string }}
 */
export function feedUrlFor(input) {
  const text = typeof input === 'string' ? input.trim() : ''
  if (text === '') return { url: '' }

  let url
  try {
    url = new URL(text)
  } catch {
    return { url: '' }
  }

  const host = url.hostname.replace(/^www\./, '')
  const isYouTube = host === 'youtube.com' || host === 'm.youtube.com'

  if (isYouTube && (url.pathname === '/feeds/videos.xml' || url.pathname === '/feeds/videos.xml/')) {
    // 已经是订阅地址：把 channel_id 换成 UULF 播放列表（只含长视频，滤掉 Shorts 与直播回放）
    const channelId = url.searchParams.get('channel_id')
    if (channelId && channelId.startsWith('UC')) {
      const playlistId = `UULF${channelId.slice(2)}`
      return {
        url: `https://www.youtube.com/feeds/videos.xml?playlist_id=${playlistId}`,
        note: '已把 channel_id 换成 UULF 上传播放列表（滤掉 Shorts 与直播回放）',
      }
    }
    return { url: normalizeUrl(url.toString()) }
  }

  if (isYouTube) {
    const channel = /^\/channel\/(UC[\w-]+)/.exec(url.pathname)
    if (channel) {
      const playlistId = `UULF${channel[1].slice(2)}`
      return {
        url: `https://www.youtube.com/feeds/videos.xml?playlist_id=${playlistId}`,
        note: '已从频道地址推导出 UULF 上传播放列表',
      }
    }
    if (url.pathname.startsWith('/@')) {
      return {
        url: '',
        note: '解析 @handle 需要抓频道页（由 service 层负责）；纯 URL 推导做不到。请用 /channel/UC… 或 feeds/videos.xml 地址。',
      }
    }
  }

  return { url: normalizeUrl(url.toString()) }
}

/**
 * 从订阅源地址推断 sourceType（采集器用它选解析器；失败再靠内容嗅探）。
 * @param {string} url
 * @returns {'rss'|'atom'|'json'|'youtube'|'auto'}
 */
export function guessSourceType(url) {
  const text = String(url ?? '').toLowerCase()
  if (text.includes('youtube.com/feeds/videos.xml') || text.includes('youtu.be/feeds')) return 'youtube'
  if (text.endsWith('.json') || text.includes('format=json') || text.includes('jsonfeed')) return 'json'
  if (text.endsWith('.atom')) return 'atom'
  if (text.endsWith('.rss')) return 'rss'
  return 'auto'
}
