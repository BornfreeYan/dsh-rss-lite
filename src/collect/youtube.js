/**
 * YouTube 适配：把用户可能粘贴的几种地址，解析成一条可靠的订阅地址。
 *
 * 三条事实（均已实测，见 docs/adr/0002-network-layer.md 与 DESIGN §13.2）：
 *  1. `playlist_id=UULF{频道ID去掉 UC}` 是「频道上传」播放列表，只含长视频，
 *     能滤掉 Shorts 与直播回放；**保留 UC 前缀会 404**，且报错看不出原因。
 *  2. `channel_id=UC…` 也能用，但会混进 Shorts 与直播回放，所以默认转成 UULF。
 *  3. 频道页面的 `<title>`/og:title 才是真频道名；UULF 播放列表的 `<title>`
 *     只是 "Videos"，直接用会让所有 YouTube 订阅都叫同一个名字。
 *
 * @module dsh-rss-lite/collect/youtube
 */

const CHANNEL_ID = 'UC[\\w-]{22}'
const HANDLE_PATH = /^\/@([\w.\-]+)/
const CHANNEL_PATH = new RegExp(`^/channel/(${CHANNEL_ID})`)
const LEGACY_PATH = /^\/(?:c|user)\/([\w.\-]+)/

/** 播放列表标题里的通用值：拿到这些说明我们没拿到真频道名。 */
const GENERIC_TITLES = new Set(['', 'videos', 'uploads', 'shorts', 'live', 'streams'])

/** 抓 HTML 时用浏览器 UA：YouTube 对非浏览器 UA 可能返回不带头像/ID 的降级页。 */
export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** @param {string} playlistId */
export function youtubeFeedUrl(playlistId) {
  return `https://www.youtube.com/feeds/videos.xml?playlist_id=${playlistId}`
}

/**
 * 频道 ID（UC + 22 位）→ 上传播放列表 ID（UULF + 22 位）。
 * 只去掉 `UC` 两个字符，不是任意裁剪。
 * @param {string} channelId
 */
export function uploadsPlaylistId(channelId) {
  return `UULF${String(channelId).replace(/^UC/, '')}`
}

/**
 * UULF 播放列表 ID → 频道 ID。用于「用户直接贴了 feed 地址」时反推频道，
 * 以便去频道页拿真名。
 * @param {string} playlistId
 */
export function channelIdFromPlaylist(playlistId) {
  const match = /^UULF([\w-]{22})$/.exec(String(playlistId ?? ''))
  return match ? `UC${match[1]}` : ''
}

/** @param {string} title */
export function isGenericYouTubeTitle(title) {
  return GENERIC_TITLES.has(String(title ?? '').trim().toLowerCase())
}

function decodeEntities(text) {
  return String(text)
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

/**
 * 从 meta 标签里取内容。属性顺序不固定，所以逐标签解析而不是用一个正则套死。
 * @param {string} html @param {string} key
 */
function metaContent(html, key) {
  for (const tag of String(html).match(/<meta\b[^>]*>/gi) ?? []) {
    const name = /(?:property|name)\s*=\s*"([^"]+)"/i.exec(tag)
    const content = /content\s*=\s*"([^"]*)"/i.exec(tag)
    if (name && content && name[1].toLowerCase() === key.toLowerCase()) {
      return decodeEntities(content[1]).trim()
    }
  }
  return ''
}

/**
 * 从频道页面里抽 channelId 与频道名。
 * @param {string} html
 * @returns {{ channelId: string, channelName: string }}
 */
export function parseChannelPage(html) {
  const text = String(html ?? '')

  let channelId = ''
  const patterns = [
    new RegExp(`"channelId"\\s*:\\s"(${CHANNEL_ID})"`),
    new RegExp(`"externalId"\\s*:\\s"(${CHANNEL_ID})"`),
    new RegExp(`<link[^>]+rel="canonical"[^>]+/channel/(${CHANNEL_ID})`),
    new RegExp(`<meta[^>]+itemprop="identifier"[^>]+content="(${CHANNEL_ID})"`),
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (match) {
      channelId = match[1]
      break
    }
  }

  let channelName = metaContent(text, 'og:title') || metaContent(text, 'title')
  if (!channelName) {
    const author = /"author"\s*:\s*"([^"]{1,200})"/.exec(text)
    if (author) channelName = decodeEntities(author[1])
  }
  channelName = channelName.replace(/\s*-\s*YouTube\s*$/i, '').trim()

  return { channelId, channelName }
}

/**
 * @typedef {{ feedUrl: string, channelId: string, channelName: string, note: string }} YouTubeResolution
 */

/**
 * 解析一个 YouTube 输入。返回 null 表示「不是 YouTube 地址，交给通用流程」。
 *
 * @param {string} input
 * @param {{ fetchHtml?: (url: string) => Promise<string>, wantName?: boolean }} [options]
 * @returns {Promise<YouTubeResolution|null>}
 */
export async function resolveYouTube(input, options = {}) {
  const { fetchHtml, wantName = true } = options
  let url
  try {
    url = new URL(String(input ?? '').trim())
  } catch {
    return null
  }
  const host = url.hostname.replace(/^www\./, '')
  if (host !== 'youtube.com' && host !== 'm.youtube.com') return null

  // 1) 已经是订阅地址：能做 UULF 推导就不要抓页面
  if (url.pathname === '/feeds/videos.xml') {
    const channelIdParam = url.searchParams.get('channel_id') ?? ''
    const playlistId = url.searchParams.get('playlist_id') ?? ''

    if (playlistId) {
      const channelId = channelIdFromPlaylist(playlistId)
      const channelName = wantName && channelId ? await nameFromPage(fetchHtml, channelId) : ''
      return {
        feedUrl: youtubeFeedUrl(playlistId),
        channelId,
        channelName,
        note: channelId ? '已识别为频道上传播放列表（只含长视频）' : '已识别为播放列表订阅',
      }
    }
    if (channelIdParam.startsWith('UC')) {
      const feedUrl = youtubeFeedUrl(uploadsPlaylistId(channelIdParam))
      const channelName = wantName ? await nameFromPage(fetchHtml, channelIdParam) : ''
      return {
        feedUrl,
        channelId: channelIdParam,
        channelName,
        note: '已把 channel_id 换成 UULF 上传播放列表（滤掉 Shorts 与直播回放）',
      }
    }
    return { feedUrl: '', channelId: '', channelName: '', note: '这条 YouTube 订阅地址缺少 channel_id 或 playlist_id。' }
  }

  // 2) /channel/UC…：ID 就在地址里，页面只用于取名字
  const channelMatch = CHANNEL_PATH.exec(url.pathname)
  if (channelMatch) {
    const channelId = channelMatch[1]
    const channelName = wantName ? await nameFromPage(fetchHtml, channelId) : ''
    return {
      feedUrl: youtubeFeedUrl(uploadsPlaylistId(channelId)),
      channelId,
      channelName,
      note: '已从频道地址推导出 UULF 上传播放列表（滤掉 Shorts 与直播回放）',
    }
  }

  // 3) @handle / c / user：必须抓页面才知道 channelId
  const handleMatch = HANDLE_PATH.exec(url.pathname)
  const legacyMatch = LEGACY_PATH.exec(url.pathname)
  if (handleMatch || legacyMatch) {
    if (typeof fetchHtml !== 'function') {
      return { feedUrl: '', channelId: '', channelName: '', note: '解析 @handle 需要抓取频道页，但当前上下文没有网络能力。' }
    }
    let page = { channelId: '', channelName: '' }
    try {
      page = parseChannelPage(await fetchHtml(url.href))
    } catch (error) {
      return {
        feedUrl: '',
        channelId: '',
        channelName: '',
        note: `抓取频道页失败（${error?.message ?? error}）。可以改用频道主页地址 /channel/UC… 或直接贴 feeds/videos.xml 地址。`,
      }
    }
    if (!page.channelId) {
      return {
        feedUrl: '',
        channelId: '',
        channelName: '',
        note: '没能在该页面解析出频道 ID（可能是无效的 @handle 或页面结构变了）。请改用 /channel/UC… 或 feeds/videos.xml 地址。',
      }
    }
    return {
      feedUrl: youtubeFeedUrl(uploadsPlaylistId(page.channelId)),
      channelId: page.channelId,
      channelName: page.channelName,
      note: '@handle 已解析为频道 ID 并推导出 UULF 上传播放列表',
    }
  }

  return null
}

/** 频道页 → 名字。失败一律返回空串：拿不到名字不影响订阅。 */
async function nameFromPage(fetchHtml, channelId) {
  if (typeof fetchHtml !== 'function' || !channelId) return ''
  try {
    const page = parseChannelPage(await fetchHtml(`https://www.youtube.com/channel/${channelId}`))
    return page.channelName
  } catch {
    return ''
  }
}
