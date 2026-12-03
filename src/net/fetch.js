/**
 * 抓取封装：超时、体积上限、条件请求、错误分类。
 *
 * @module dsh-rss-lite/net/fetch
 */

import { fetch as undiciFetch } from 'undici'
import { classifyFetchError, enrichDnsFailure, RssError } from '../errors.js'

/**
 * @typedef {object} FetchFeedOptions
 * @property {import('undici').Dispatcher} [dispatcher]
 * @property {number} [timeoutMs]
 * @property {number} [maxBodyBytes]
 * @property {string} [userAgent]
 * @property {string} [etag]
 * @property {string} [lastModified]
 * @property {AbortSignal} [signal]
 * @property {boolean} [proxyConfigured]
 */

/**
 * @typedef {object} FetchFeedResult
 * @property {boolean} notModified
 * @property {number} status
 * @property {string} body
 * @property {string} contentType
 * @property {string} etag
 * @property {string} lastModified
 * @property {string} finalUrl
 * @property {number} bytes
 */

/** 从 content-type 里取 charset，缺省 utf-8。GBK 系站点很常见，必须尊重它。 */
function charsetOf(contentType) {
  const match = /charset\s*=\s*"?([\w-]+)"?/i.exec(String(contentType ?? ''))
  const label = match?.[1]?.toLowerCase()
  if (!label) return 'utf-8'
  if (label === 'gb2312' || label === 'gbk' || label === 'gb18030') return 'gb18030'
  return label
}

/** @param {Uint8Array} bytes @param {string} contentType */
function decodeBody(bytes, contentType) {
  const label = charsetOf(contentType)
  try {
    return new TextDecoder(label, { fatal: false }).decode(bytes)
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
  }
}

/**
 * POST JSON（InnerTube 的 player 端点需要）。返回值已解析。
 * @param {string} url
 * @param {unknown} body
 * @param {{ dispatcher?: import('undici').Dispatcher, headers?: Record<string,string>, timeoutMs?: number, maxBodyBytes?: number, signal?: AbortSignal }} [options]
 */
export async function postJson(url, body, options = {}) {
  const timeoutMs = options.timeoutMs ?? 20000
  const maxBodyBytes = options.maxBodyBytes ?? 4 * 1024 * 1024
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const signal = options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal

  try {
    const response = await undiciFetch(url, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
      body: JSON.stringify(body),
      ...(options.dispatcher ? { dispatcher: options.dispatcher } : {}),
    })
    const text = await response.text()
    if (text.length > maxBodyBytes) {
      throw new RssError('too-large', '响应超过体积上限，已中止。', '目标返回了异常大的内容。')
    }
    if (response.status === 429) {
      throw new RssError('rate-limited', '被抓取方限流了（HTTP 429）。', '等一会儿再试。')
    }
    if (response.status !== 200) {
      throw new RssError(
        response.status >= 500 ? 'http-5xx' : 'http-4xx',
        `请求失败（HTTP ${response.status}）。`,
        '这是对方的响应，不是本插件的网络问题；稍后重试或换地址。',
      )
    }
    try {
      return JSON.parse(text)
    } catch (error) {
      throw new RssError('parse', '返回的不是合法 JSON。', '接口可能改了，或返回了验证页。', { cause: error })
    }
  } catch (error) {
    // 先分类，直连时再补一次 DNS 诊断：把「连接超时」升级成「DNS 被污染」
    throw await enrichDnsFailure(
      classifyFetchError(error, { proxyConfigured: Boolean(options.dispatcher), aborted: timedOut || signal.aborted }),
      url,
      { proxyConfigured: Boolean(options.dispatcher) },
    )
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 抓取一个订阅源。
 * @param {string} url
 * @param {FetchFeedOptions} options
 * @returns {Promise<FetchFeedResult>}
 */
export async function fetchFeed(url, options = {}) {
  const timeoutMs = options.timeoutMs ?? 20000
  const maxBodyBytes = options.maxBodyBytes ?? 5 * 1024 * 1024
  const userAgent = options.userAgent || 'dsh-rss-lite/0.1.0'

  /** @type {Record<string, string>} */
  const headers = {
    'user-agent': userAgent,
    accept: 'application/atom+xml, application/rss+xml, application/xml, application/feed+json, application/json;q=0.9, text/xml;q=0.8, */*;q=0.5',
    'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
  }
  if (options.etag) headers['if-none-match'] = options.etag
  if (options.lastModified) headers['if-modified-since'] = options.lastModified

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const signal = options.signal
    ? AbortSignal.any([controller.signal, options.signal])
    : controller.signal

  try {
    const response = await undiciFetch(url, {
      method: 'GET',
      headers,
      signal,
      redirect: 'follow',
      ...(options.dispatcher ? { dispatcher: options.dispatcher } : {}),
    })

    if (response.status === 304) {
      await response.body?.cancel?.()
      return {
        notModified: true,
        status: 304,
        body: '',
        contentType: response.headers.get('content-type') ?? '',
        etag: options.etag ?? '',
        lastModified: options.lastModified ?? '',
        finalUrl: response.url || url,
        bytes: 0,
      }
    }

    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel?.()
      throw new RssError(
        'auth',
        `源站要求登录（HTTP ${response.status}）。`,
        '该地址需要 Cookie 或特定 UA 才能读。确认地址是否公开可读；需要登录的源 v1 不支持。',
      )
    }
    if (response.status === 404) {
      await response.body?.cancel?.()
      throw new RssError(
        'http-404',
        '地址不存在（HTTP 404）——但网络是通的。',
        '这说明代理与 DNS 都正常，只是这个订阅地址本身错了。检查路径或站点是否已停止提供 RSS。',
      )
    }
    if (response.status === 429) {
      await response.body?.cancel?.()
      throw new RssError(
        'rate-limited',
        '被抓取方限流了（HTTP 429）。',
        'X 的公开端点限流是 30 次 / 15 分钟 / 出口 IP。等一会儿再刷新，或改用 RSSHub 源。',
      )
    }
    if (response.status >= 500) {
      await response.body?.cancel?.()
      throw new RssError('http-5xx', `源站故障（HTTP ${response.status}）。`, '这是对方服务器的问题，稍后重试。')
    }
    if (response.status >= 400) {
      await response.body?.cancel?.()
      throw new RssError('http-4xx', `请求被拒绝（HTTP ${response.status}）。`, '检查地址是否需要额外参数，或站点是否限制了抓取。')
    }
    if (!response.body) {
      return {
        notModified: false,
        status: response.status,
        body: '',
        contentType: response.headers.get('content-type') ?? '',
        etag: response.headers.get('etag') ?? '',
        lastModified: response.headers.get('last-modified') ?? '',
        finalUrl: response.url || url,
        bytes: 0,
      }
    }

    const contentType = response.headers.get('content-type') ?? ''
    const reader = response.body.getReader()
    /** @type {Uint8Array[]} */
    const chunks = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      size += value.byteLength
      if (size > maxBodyBytes) {
        await reader.cancel().catch(() => {})
        throw new RssError(
          'too-large',
          `响应超过体积上限（>${Math.round(maxBodyBytes / 1024 / 1024)} MiB），已中止。`,
          '这个地址可能不是订阅源，或站点返回了异常大的页面。',
        )
      }
      chunks.push(value)
    }

    const merged = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }

    return {
      notModified: false,
      status: response.status,
      body: decodeBody(merged, contentType),
      contentType,
      etag: response.headers.get('etag') ?? '',
      lastModified: response.headers.get('last-modified') ?? '',
      finalUrl: response.url || url,
      bytes: size,
    }
  } catch (error) {
    const aborted = timedOut || signal.aborted
    const classified = classifyFetchError(error, { proxyConfigured: Boolean(options.proxyConfigured), aborted })
    throw await enrichDnsFailure(classified, url, { proxyConfigured: Boolean(options.proxyConfigured) })
  } finally {
    clearTimeout(timer)
  }
}
