/**
 * 服务层：把「取网络 → 解析 → 落库」串起来。
 *
 * 设计约束（PRD §2.1 / §5.1）：
 *  - 这里不发任何模型请求，也不抓正文。
 *  - 一条源失败不能影响其他源，也不能清空已有条目。
 *
 * @module dsh-rss-lite/service
 */

import { parseFeed } from './collect/parse.js'
import { BROWSER_UA, resolveYouTube } from './collect/youtube.js'
import { describeError, RssError } from './errors.js'
import { fetchFeed } from './net/fetch.js'
import { feedUrlFor, guessSourceType, normalizeUrl } from './url.js'

/** 简单并发池：抓 20 个源不要一次性开 20 条连接。 */
async function mapLimit(items, limit, worker) {
  const results = new Array(items.length)
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      results[index] = await worker(items[index], index)
    }
  })
  await Promise.all(runners)
  return results
}

export class RssService {
  /**
   * @param {{ store: import('./db/store.js').Store, runtime: import('./net/dispatcher.js').NetworkRuntime, config: any }} deps
   */
  constructor({ store, runtime, config }) {
    this.store = store
    this.runtime = runtime
    this.config = config
  }

  /**
   * 抓一个源。
   * @param {{ id: string, url: string, networkMode?: string, etag?: string }} source
   * @returns {Promise<{ sourceId: string, status: string, inserted: number, skippedOld?: number, notModified?: boolean, feedTitle?: string, error?: { code: string, message: string, hint: string } }>}
   */
  async refreshSource(source) {
    const mode = source.networkMode ?? 'inherit'
    const policy = this.runtime.resolvePolicy(mode)
    try {
      const response = await fetchFeed(source.url, {
        dispatcher: this.runtime.dispatcherFor(mode),
        timeoutMs: this.config.network.timeoutMs,
        maxBodyBytes: this.config.network.maxBodyBytes,
        userAgent: this.config.network.userAgent,
        etag: source.etag || undefined,
        proxyConfigured: policy.kind === 'proxy',
      })

      if (response.notModified) {
        this.store.recordFetch(source.id, { status: 'ok' })
        return { sourceId: source.id, status: 'ok', inserted: 0, notModified: true }
      }

      const feed = parseFeed(response.body, {
        contentType: response.contentType,
        feedUrl: response.finalUrl || source.url,
        excerptMaxChars: this.config.items.excerptMaxChars,
      })

      const { inserted, skippedOld } = this.store.upsertItems(source.id, feed.items, {
        pruneDays: this.config.items.retentionDays,
      })

      // 条件请求凭据只在本次成功时更新，失败时保留旧值
      if (response.etag || response.lastModified) {
        this.store.recordFetch(source.id, {
          status: 'ok',
          etag: response.etag || undefined,
          lastModified: response.lastModified || undefined,
        })
      }

      return {
        sourceId: source.id,
        status: feed.items.length === 0 ? 'degraded' : 'ok',
        inserted,
        skippedOld,
        feedTitle: feed.title,
      }
    } catch (error) {
      const described = describeError(error)
      this.store.recordFetch(source.id, {
        status: described.code === 'auth' ? 'auth' : 'error',
        errorCode: described.code,
        errorText: described.message,
      })
      return { sourceId: source.id, status: 'error', inserted: 0, error: described }
    }
  }

  /**
   * 刷新若干源（缺省=全部启用）。单源失败不抛出，收进 summary。
   * @param {{ sourceId?: string, includeDisabled?: boolean }} [options]
   */
  async refresh(options = {}) {
    await this.runtime.beginCycle()

    /** @type {any[]} */
    let sources
    if (options.sourceId) {
      const source = this.store.getSourceById(options.sourceId)
      sources = source ? [source] : []
    } else {
      sources = this.store.listSources().filter((source) => source.enabled || options.includeDisabled)
    }

    const results = await mapLimit(sources, 3, (source) => this.refreshSource(source))
    const inserted = results.reduce((total, result) => total + (result.inserted || 0), 0)
    const failed = results.filter((result) => result.status === 'error')

    return {
      checked: results.length,
      inserted,
      failed: failed.length,
      results,
      revision: this.store.revision(),
    }
  }

  /** 抓一个 HTML 页面（只用于解析 YouTube 频道 ID 与频道名）。 */
  async fetchHtml(url) {
    await this.runtime.beginCycle()
    const policy = this.runtime.resolvePolicy('inherit')
    const response = await fetchFeed(url, {
      dispatcher: this.runtime.dispatcherFor('inherit'),
      timeoutMs: this.config.network.timeoutMs,
      maxBodyBytes: 4 * 1024 * 1024,
      userAgent: BROWSER_UA,
      proxyConfigured: policy.kind === 'proxy',
    })
    return response.body
  }

  /**
   * 添加订阅：先抓取校验，再落库（PRD FR-1）。校验通过顺手把条目存进去，
   * 用户点完「添加」立刻能看到内容。
   * @param {{ url: string, name?: string, category?: string, networkMode?: string }} input
   */
  async addSubscription(input) {
    const explicitName = typeof input.name === 'string' ? input.name.trim() : ''

    // YouTube 先解析（@handle → channelId → UULF），非 YouTube 返回 null 走通用流程
    const youtube = await resolveYouTube(input.url, {
      fetchHtml: (pageUrl) => this.fetchHtml(pageUrl),
      wantName: explicitName === '',
    })
    if (youtube && !youtube.feedUrl) {
      throw new RssError(
        'not-feed',
        youtube.note || '这条 YouTube 地址无法解析成订阅地址。',
        '可以改用频道主页地址 /channel/UC… 或直接贴 feeds/videos.xml 地址。',
      )
    }

    const converted = feedUrlFor(youtube?.feedUrl || input.url)
    if (!converted.url) {
      throw new RssError(
        'not-feed',
        converted.note || '这不是一个可用的订阅地址。',
        '请给 http(s) 开头的 RSS/Atom/JSON Feed 地址。',
      )
    }
    const url = normalizeUrl(converted.url)
    const existing = this.store.resolveSource({ url })
    if (existing) {
      return { source: existing, created: false, itemCount: 0, note: '该地址已订阅，未重复添加。' }
    }

    await this.runtime.beginCycle()
    const mode = input.networkMode ?? 'inherit'
    const policy = this.runtime.resolvePolicy(mode)
    const response = await fetchFeed(url, {
      dispatcher: this.runtime.dispatcherFor(mode),
      timeoutMs: this.config.network.timeoutMs,
      maxBodyBytes: this.config.network.maxBodyBytes,
      userAgent: this.config.network.userAgent,
      proxyConfigured: policy.kind === 'proxy',
    })

    const feed = parseFeed(response.body, {
      contentType: response.contentType,
      feedUrl: response.finalUrl || url,
      excerptMaxChars: this.config.items.excerptMaxChars,
    })

    const { source, created } = this.store.addSource({
      url,
      // 命名优先级：用户显式给的 > 频道页解析出的真名 > 订阅源标题 > 地址
      // （UULF 播放列表的标题永远只是 "Videos"，所以频道名必须来自频道页）
      name: explicitName || youtube?.channelName || feed.title || url,
      category: input.category,
      sourceType: guessSourceType(url) === 'youtube' ? 'youtube' : feed.kind,
      networkMode: mode,
    })

    const { inserted, skippedOld } = this.store.upsertItems(source.id, feed.items, {
      pruneDays: this.config.items.retentionDays,
    })
    this.store.recordFetch(source.id, {
      status: feed.items.length === 0 ? 'degraded' : 'ok',
      etag: response.etag || undefined,
      lastModified: response.lastModified || undefined,
    })

    return {
      source: this.store.getSourceById(source.id),
      created,
      itemCount: inserted,
      skippedOld,
      kind: feed.kind,
      feedTitle: feed.title,
      note: [
        youtube?.note,
        converted.note,
        feed.items.length === 0 ? '该源当前没有条目（可能暂无更新）。' : '',
        skippedOld > 0 ? `${skippedOld} 条早于 ${this.config.items.retentionDays} 天窗口的旧条目已忽略。` : '',
      ]
        .filter(Boolean)
        .join(' ') || undefined,
    }
  }

  /**
   * 校验地址是否可订阅，不落库（rsslite_check）。
   * @param {string} input
   */
  async checkUrl(input) {
    const youtube = await resolveYouTube(input, { fetchHtml: (pageUrl) => this.fetchHtml(pageUrl) })
    if (youtube && !youtube.feedUrl) {
      return {
        ok: false,
        url: '',
        note: youtube.note,
        error: { code: 'not-feed', message: youtube.note || '这条 YouTube 地址无法解析成订阅地址', hint: '改用 /channel/UC… 或 feeds/videos.xml 地址。' },
      }
    }

    const converted = feedUrlFor(youtube?.feedUrl || input)
    if (!converted.url) {
      return {
        ok: false,
        url: '',
        note: converted.note,
        error: { code: 'not-feed', message: converted.note || '不是可用的订阅地址', hint: '' },
      }
    }
    const url = normalizeUrl(converted.url)
    await this.runtime.beginCycle()
    const policy = this.runtime.resolvePolicy('inherit')
    try {
      const response = await fetchFeed(url, {
        dispatcher: this.runtime.dispatcherFor('inherit'),
        timeoutMs: this.config.network.timeoutMs,
        maxBodyBytes: this.config.network.maxBodyBytes,
        userAgent: this.config.network.userAgent,
        proxyConfigured: policy.kind === 'proxy',
      })
      const feed = parseFeed(response.body, {
        contentType: response.contentType,
        feedUrl: response.finalUrl || url,
        excerptMaxChars: this.config.items.excerptMaxChars,
      })
      return {
        ok: true,
        url,
        kind: feed.kind,
        title: youtube?.channelName || feed.title,
        feedTitle: feed.title,
        channelId: youtube?.channelId || '',
        itemCount: feed.items.length,
        sample: feed.items.slice(0, 3).map((item) => ({ title: item.title, url: item.url, publishedAt: item.publishedAt })),
        note: [youtube?.note, converted.note].filter(Boolean).join(' '),
        network: this.runtime.describe('inherit'),
      }
    } catch (error) {
      return {
        ok: false,
        url,
        note: [youtube?.note, converted.note].filter(Boolean).join(' '),
        error: describeError(error),
        network: this.runtime.describe('inherit'),
      }
    }
  }
}
