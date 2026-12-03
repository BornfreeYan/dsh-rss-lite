/**
 * YouTube 字幕获取：InnerTube 移动端多客户端 + 解析 timedtext。
 *
 * 三条实测事实（见 DESIGN §13.3 / §13.4）：
 *  1. `POST youtubei/v1/player` 带 ANDROID 客户端上下文，无 Key、无 Cookie 就能拿到
 *     captionTracks（实测 200 + 6 条轨，人工轨排在 ASR 前面）。
 *  2. 字幕响应是 `<timedtext format="3">` + `<p t="..." d="...">`，
 *     **不是**经典 srv1 的 `<text start dur>`；`&fmt=json3/srv1` 被签名覆盖、完全无效。
 *  3. 拿不到字幕时必须**抛错**，不能静默返回空数组——否则解析 bug 永远发现不了。
 *
 * @module dsh-rss-lite/digest/transcript
 */

import { RssError } from '../errors.js'

/**
 * 客户端回退顺序。Google 作废某个版本时，换下一个通常还能用；
 * 列表同时也是配置项，改这里或改配置都能救，不必发新版。
 */
export const DEFAULT_CLIENTS = [
  {
    clientName: 'ANDROID',
    clientVersion: '20.10.38',
    androidSdkVersion: 34,
    userAgent: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
  },
  {
    clientName: 'IOS',
    clientVersion: '20.10.3',
    userAgent: 'com.google.ios.youtube/20.10.3 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)',
  },
  {
    clientName: 'ANDROID_VR',
    clientVersion: '1.60.19',
    androidSdkVersion: 32,
    userAgent: 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12; en_US) gzip',
  },
]

const ENTITIES = new Map([
  ['&amp;', '&'], ['&lt;', '<'], ['&gt;', '>'], ['&quot;', '"'], ['&#39;', "'"], ['&apos;', "'"],
])

function decodeEntities(text) {
  return String(text)
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&(amp|lt|gt|quot|#39|apos);/g, (match) => ENTITIES.get(match) ?? match)
}

/** 去掉字幕里的词级标签（format 3 可能出现 `<s>`）与换行。 */
function cleanCaption(raw) {
  return decodeEntities(String(raw).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
}

/**
 * 解析 timedtext。同时支持 format 3（`<p t d>`）与 srv1（`<text start dur>`）。
 * @param {string} xml
 * @returns {{ start: number, text: string }[]}
 */
export function parseTimedText(xml) {
  const body = String(xml ?? '')
  /** @type {{ start: number, text: string }[]} */
  const segments = []

  // format 3：<p t="2587" d="1974">…</p>，t/d 单位是毫秒
  for (const match of body.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    const attrs = match[1]
    const t = /\bt="(-?\d+(?:\.\d+)?)"/.exec(attrs)
    if (!t) continue
    const text = cleanCaption(match[2])
    if (text === '') continue
    segments.push({ start: Number(t[1]) / 1000, text })
  }

  // srv1：<text start="1.23" dur="4.5">…</text>，单位是秒
  if (segments.length === 0) {
    for (const match of body.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
      const attrs = match[1]
      const start = /\bstart="(-?\d+(?:\.\d+)?)"/.exec(attrs)
      if (!start) continue
      const text = cleanCaption(match[2])
      if (text === '') continue
      segments.push({ start: Number(start[1]), text })
    }
  }

  return segments
}

/**
 * 选轨：人工字幕优先于 ASR，再按语言偏好。
 * @param {any[]} tracks
 * @param {string[]} preferredLanguages
 */
export function pickTrack(tracks, preferredLanguages = ['zh', 'en']) {
  const list = (Array.isArray(tracks) ? tracks : []).filter(
    (track) => track && typeof track.baseUrl === 'string' && track.baseUrl !== '',
  )
  if (list.length === 0) return null

  const manual = list.filter((track) => track.kind !== 'asr')
  const pool = manual.length > 0 ? manual : list

  const rank = (track) => {
    const code = String(track.languageCode ?? '').toLowerCase()
    const index = preferredLanguages.findIndex((lang) => code === lang || code.startsWith(`${lang}-`))
    return index === -1 ? preferredLanguages.length + 1 : index
  }
  // 需要 token 的轨跳过（DESIGN §13 的前提：token-gated tracks 拿不到）
  return pool.sort((a, b) => rank(a) - rank(b))[0] ?? null
}

/**
 * @param {string} url
 * @returns {string} videoId；不是视频页返回空串
 */
export function videoIdFromUrl(url) {
  try {
    const parsed = new URL(String(url ?? ''))
    if (parsed.hostname.replace(/^www\./, '') === 'youtu.be') {
      return parsed.pathname.split('/').filter(Boolean)[0] ?? ''
    }
    return parsed.searchParams.get('v') ?? ''
  } catch {
    return ''
  }
}

/**
 * 拉字幕轨列表。逐个客户端尝试，第一个成功的就用。
 *
 * @param {string} videoId
 * @param {{ postJson: (url: string, body: unknown, headers: Record<string, string>) => Promise<any>, clients?: typeof DEFAULT_CLIENTS }} deps
 */
export async function fetchCaptionTracks(videoId, deps) {
  const clients = deps.clients ?? DEFAULT_CLIENTS
  /** @type {string[]} */
  const failures = []

  for (const client of clients) {
    try {
      const data = await deps.postJson(
        'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        {
          videoId,
          context: {
            client: {
              clientName: client.clientName,
              clientVersion: client.clientVersion,
              ...(client.androidSdkVersion ? { androidSdkVersion: client.androidSdkVersion } : {}),
              hl: 'en',
            },
          },
        },
        {
          'user-agent': client.userAgent,
          'content-type': 'application/json',
          'x-youtube-client-name': client.clientName === 'ANDROID' ? '3' : '1',
          'x-youtube-client-version': client.clientVersion,
        },
      )
      const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks
      if (Array.isArray(tracks) && tracks.length > 0) {
        return { tracks, client: client.clientName }
      }
      failures.push(`${client.clientName}: 无字幕轨`)
    } catch (error) {
      failures.push(`${client.clientName}: ${error?.message ?? error}`)
    }
  }

  throw new RssError(
    'transcript-missing',
    `拿不到这个视频的字幕轨（试过 ${clients.length} 个客户端）。`,
    `详情：${failures.join('；')}。视频可能真的没有字幕，也可能是客户端版本被作废了——可以在配置里更新 video.clients。`,
  )
}

/**
 * 完整取字幕：轨列表 → 选轨 → 抓 XML → 解析。
 *
 * @param {string} videoId
 * @param {{ postJson: Function, getText: (url: string) => Promise<string>, languages?: string[], clients?: typeof DEFAULT_CLIENTS }} deps
 * @returns {Promise<{ segments: { start: number, text: string }[], language: string, client: string, auto: boolean }>}
 */
export async function fetchTranscript(videoId, deps) {
  const { tracks, client } = await fetchCaptionTracks(videoId, deps)
  const track = pickTrack(tracks, deps.languages ?? ['zh', 'en'])
  if (!track) {
    throw new RssError('transcript-missing', '这个视频有字幕轨，但都不可用。', '可能都需要登录 token，v1 不支持。')
  }

  const xml = await deps.getText(track.baseUrl)
  const segments = parseTimedText(xml)

  // 硬要求：解析出 0 段必须报错，不许静默降级（DESIGN §13.4）
  if (segments.length === 0) {
    throw new RssError(
      'transcript-parse',
      '字幕下载成功但解析出 0 段。',
      '很可能是 YouTube 改了 timedtext 格式。请把这条消息反馈出来（响应前 200 字：' +
        JSON.stringify(String(xml).slice(0, 200)) +
        '）。',
    )
  }

  return {
    segments,
    language: String(track.languageCode ?? ''),
    client,
    auto: track.kind === 'asr',
  }
}
