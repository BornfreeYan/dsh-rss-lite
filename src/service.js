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
import { bilibiliFeedUrl, bilibiliUidFromInput, parseRsshubInstances } from './collect/bilibili.js'
import { BROWSER_UA, resolveYouTube } from './collect/youtube.js'
import { chunkText, chunkTranscript } from './digest/chunk.js'
import { extractArticle } from './digest/extract.js'
import { completeText, extractJson } from './digest/llm.js'
import {
  buildChunkPrompt,
  buildMergePrompt,
  buildSystemPrompt,
  contentHash,
  extractiveFallback,
  isCacheFresh,
  validateSummary,
} from './digest/summarize.js'
import { fetchTranscript, videoIdFromUrl } from './digest/transcript.js'
import { postJson } from './net/fetch.js'
import {
  fxProfileUrl,
  fxTweetUrl,
  parseFxProfile,
  parseFxTweet,
  parseSyndicationTweets,
  parseTweetResult,
  syndicationUrl,
  tweetIdFromUrl,
  tweetResultUrl,
  tweetsToItems,
  xHandleFromInput,
  xRsshubUrl,
} from './collect/x.js'
import { describeError, RssError } from './errors.js'
import { fetchFeed } from './net/fetch.js'
import { feedUrlFor, guessSourceType, normalizeUrl } from './url.js'

/** 抓取封装用的并发池：抓 20 个源不要一次性开 20 条连接。 */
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

/** 上游拒绝某个推理档位时，值得去掉档位重试一次。 */
function isEffortRejection(error) {
  const text = `${error?.message ?? ''} ${error?.code ?? ''}`
  return /REASONING|EFFORT|UNSUPPORTED|INVALID_REQUEST|not supported/i.test(text)
}

/** 面板上允许的自动刷新档位（分钟）：1 小时 / 6 小时 / 12 小时 / 1 天。 */
export const REFRESH_INTERVAL_CHOICES = [60, 360, 720, 1440]

/**
 * 解析存下来的分类顺序。坏数据一律当空数组，别让面板启动就崩。
 * @param {string | undefined} raw
 * @returns {string[]}
 */
export function parseCategoryOrder(raw) {
  if (!raw) return []
  try {
    const value = JSON.parse(String(raw))
    return Array.isArray(value) ? value.map((name) => String(name)).filter((name) => name !== '') : []
  } catch {
    return []
  }
}

/**
 * 把任意间隔归一到面板支持的档位。不在档位里就取最接近的一档。
 * （旧配置里的 30 分钟会归到 1 小时，避免下拉框显示空白。）
 *
 * @param {number} minutes
 * @returns {number}
 */
export function resolveRefreshMinutes(minutes) {
  const value = Number(minutes)
  if (!Number.isFinite(value) || value <= 0) return 1440
  if (REFRESH_INTERVAL_CHOICES.includes(value)) return value
  return REFRESH_INTERVAL_CHOICES.reduce((best, choice) =>
    Math.abs(choice - value) < Math.abs(best - value) ? choice : best,
  )
}

export class RssService {
  /**
   * @param {{ store: import('./db/store.js').Store, runtime: import('./net/dispatcher.js').NetworkRuntime, config: any, llm?: any, getLlm?: () => any }} deps
   */
  constructor({ store, runtime, config, llm, getLlm }) {
    this.store = store
    this.runtime = runtime
    this.config = config
    this.llm = llm
    // 惰性读取：宿主可能在 apply 之后才把 llm 服务准备好，
    // 按值捕获会让 service 永远拿着 null。
    this.getLlm = getLlm
    // 推文卡片缓存（P9）：同一条推文重复点开不必重复请求，5 分钟足够
    /** @type {Map<string, { at: number, value: any }>} */
    this.tweetCache = new Map()
  }

  /**
   * 抓单条推文的富信息（全文 / 图片 / 引用推文）。
   *
   * 走 X 给嵌入卡片用的公开端点，返回 JSON，不需要登录。
   * 拿不到就返回 null——调用方据此显示「打开原文」，而不是当作错误。
   *
   * @param {string} url 推文地址（含 /status/<id>）
   * @returns {Promise<any | null>}
   */
  async fetchTweet(url) {
    const id = tweetIdFromUrl(url)
    if (id === '') return null

    const cached = this.tweetCache.get(id)
    if (cached && Date.now() - cached.at < 5 * 60_000) return cached.value

    await this.runtime.beginCycle()
    const policy = this.runtime.resolvePolicy('inherit')
    const fetchJson = async (target) => {
      const response = await fetchFeed(target, {
        dispatcher: this.runtime.dispatcherFor('inherit'),
        timeoutMs: Math.min(this.config.network.timeoutMs, 15000),
        maxBodyBytes: 512 * 1024,
        userAgent: BROWSER_UA,
        proxyConfigured: policy.kind === 'proxy',
      })
      return JSON.parse(response.body)
    }

    let value = null
    // ① 官方 embed 接口。2026-12-22 实测三个 token 变体全 403（需要鉴权），
    //    所以它现在基本走不通，留着是为了它哪天恢复。
    try {
      value = parseTweetResult(await fetchJson(tweetResultUrl(id)))
    } catch {
      value = null
    }
    // ② 退回 fxtwitter（第三方镜像）。实测正常返回全文 / 图片 / 视频 / 引用。
    if (!value) {
      try {
        value = parseFxTweet(await fetchJson(fxTweetUrl(id)))
      } catch {
        value = null
      }
    }
    this.tweetCache.set(id, { at: Date.now(), value })
    return value
  }

  /** 每次调用时现取，避免构造顺序把 llm 钉成 null。 */
  llmRuntime() {
    const candidate = this.getLlm ? this.getLlm() : this.llm
    return candidate ?? null
  }

  /**
   * 抓一个源。
   * @param {{ id: string, url: string, networkMode?: string, etag?: string }} source
   * @returns {Promise<{ sourceId: string, status: string, inserted: number, skippedOld?: number, notModified?: boolean, feedTitle?: string, error?: { code: string, message: string, hint: string } }>}
   */
  async refreshSource(source) {
    if (source.sourceType === 'x') return this.refreshX(source)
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

      const { inserted, updated, skippedOld } = this.store.upsertItems(source.id, feed.items, {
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
        updated,
        skippedOld,
        feedTitle: feed.title,
        // 上游这次给到的最新一条的时间。用来回答「是我没刷，还是上游还没有」，
        // 面板会把这句话显示在刷新提示里。
        newestAt: feed.items.reduce(
          (latest, item) => (item.publishedAt && item.publishedAt > latest ? item.publishedAt : latest),
          '',
        ),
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
   * @param {{ sourceId?: string, includeDisabled?: boolean, onlyDue?: boolean }} [options]
   */
  async refresh(options = {}) {
    await this.runtime.beginCycle()

    /** @type {any[]} */
    let sources
    if (options.sourceId) {
      const source = this.store.getSourceById(options.sourceId)
      sources = source ? [source] : []
    } else if (options.onlyDue) {
      // 后台定时用：跳过还在退避窗口里的源，别对着一个挂掉的源每轮都打
      sources = this.store.listDueSources()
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
      // 所有源里最新的那条：面板据此告诉用户「上游最新到哪一刻」
      newestAt: results.reduce(
        (latest, result) => (result.newestAt && result.newestAt > latest ? result.newestAt : latest),
        '',
      ),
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
   * 抓一个 X 源。
   *
   * 与 RSS 的关键差别：**限流不算失败**。X 的公开端点 30 次 / 15 分钟 / 出口 IP，
   * 一天里被限流是常态。所以命中限流时保留已有条目、把状态标成 degraded 并说明原因，
   * 而不是把源判死或清空（PRD §5.3-13）。
   */
  async refreshX(source) {
    const parsed = xHandleFromInput(source.url)
    if (!parsed) {
      const error = { code: 'not-feed', message: '这不是一个有效的 X 账号地址。', hint: '用 https://x.com/<handle> 或 @handle。' }
      this.store.recordFetch(source.id, { status: 'error', errorCode: error.code, errorText: error.message })
      return { sourceId: source.id, status: 'error', inserted: 0, error }
    }

    try {
      const html = await this.fetchHtml(syndicationUrl(parsed.handle))
      const { tweets, error: structureError } = parseSyndicationTweets(html, parsed.handle)
      if (structureError) {
        const error = { code: 'x-structure', message: structureError, hint: 'X 可能改版了。改用 RSSHub 地址可以避开这类变化。' }
        this.store.recordFetch(source.id, { status: 'error', errorCode: error.code, errorText: error.message })
        return { sourceId: source.id, status: 'error', inserted: 0, error }
      }

      const items = tweetsToItems(tweets, {
        handle: parsed.handle,
        excerptMaxChars: this.config.items.excerptMaxChars,
      })
      const { inserted } = this.store.upsertItems(source.id, items, {
        pruneDays: this.config.items.retentionDays,
      })
      return {
        sourceId: source.id,
        status: items.length === 0 ? 'degraded' : 'ok',
        inserted,
        feedTitle: `@${parsed.handle}`,
      }
    } catch (error) {
      const described = describeError(error)
      const transient = described.code === 'rate-limited' || described.code === 'timeout' || described.code === 'proxy-timeout'
      this.store.recordFetch(source.id, {
        status: transient ? 'degraded' : 'error',
        errorCode: described.code,
        errorText: described.message,
      })
      return { sourceId: source.id, status: transient ? 'degraded' : 'error', inserted: 0, error: described }
    }
  }

  /**
   * 添加 X 订阅：先用 fxtwitter 确认账号存在（它稳定、只返回资料），
   * 再尽力抓一次条目；限流不算添加失败。
   */
  async addXSubscription({ handle, url, name, category, networkMode }) {
    const existing = this.store.resolveSource({ url })
    if (existing) {
      return { source: existing, created: false, itemCount: 0, note: `该 X 账号已订阅：「${existing.name}」，未重复添加。` }
    }

    // 优先走 RSSHub 的 twitter 路由（P8）：拿到的是**普通 RSS**，
    // 不碰 syndication 的 30 次/15 分钟限流，也不怕 X 改版。
    // 用户配了多个实例就按顺序试，第一个有内容的胜出。
    const instances = parseRsshubInstances(this.settings().rsshubBase)
    /** @type {string[]} */
    const rsshubFailures = []
    for (const instance of instances) {
      const feedUrl = xRsshubUrl(instance, handle)
      try {
        const checked = await this.checkUrl(feedUrl)
        if (!checked.ok) {
          rsshubFailures.push(`${instance}：${checked.error?.message ?? '校验失败'}`)
          continue
        }
        if ((checked.sample?.length ?? 0) === 0) {
          rsshubFailures.push(`${instance}：能连上但 0 条（可能没开 twitter 路由）`)
          continue
        }
        // 存成普通 RSS 源：后续走标准抓取路径（ETag、退避、并发都由通用逻辑管）
        this.store.addSource({
          url: feedUrl,
          name: name || checked.title || `@${handle}`,
          category,
          sourceType: 'rss',
          networkMode: networkMode ?? 'inherit',
        })
        const source = this.store.resolveSource({ url: feedUrl })
        const refreshed = await this.refreshSource(source)
        return {
          source: this.store.resolveSource({ url: feedUrl }),
          created: true,
          itemCount: refreshed?.inserted ?? 0,
          note: `X 账号 @${handle} 经 RSSHub 实例 ${instance} 订阅（普通 RSS，不受 X 限流影响）。${
            rsshubFailures.length > 0 ? `先前失败的实例：${rsshubFailures.join('；')}。` : ''
          }`,
        }
      } catch (error) {
        rsshubFailures.push(`${instance}：${error instanceof Error ? error.message : String(error)}`)
      }
    }

    // 没配实例（或全失败）才退回原生 syndication
    let profile = { exists: false, name: '' }
    let unknown = false
    try {
      profile = parseFxProfile(await this.fetchHtml(fxProfileUrl(handle)))
    } catch (error) {
      // 4xx 才说明账号确实不存在；网络错误/限流不能当成"查不到"
      unknown = error?.code !== 'http-4xx'
      profile = { exists: false, name: '' }
    }
    if (!profile.exists) {
      if (unknown) {
        throw new RssError(
          'not-feed',
          `无法确认 X 账号 @${handle}（网络或限流问题，不是账号不存在）。`,
          `X 的公开端点有 30 次/15 分钟/出口 IP 的硬限流，被限时也会走到这里。两条路：① 在设置 → RSSHub 里填一个开了 twitter 路由的实例，之后贴 x.com/${handle} 会自动转成普通 RSS；② 直接把该实例的 twitter/user/${handle} 地址当普通订阅粘贴进来。详见 ${rsshubFailures.length > 0 ? `本次已试过的实例：${rsshubFailures.join('；')}` : '设置面板'}。`,
        )
      }
      throw new RssError(
        'not-feed',
        `查不到 X 账号 @${handle}（X 返回 404）。`,
        `确认用户名拼写；也可以直接订阅一个 RSSHub 生成的地址（它按普通 RSS 源处理，不受限流影响）。${
          rsshubFailures.length > 0 ? `本次已试过的实例：${rsshubFailures.join('；')}。` : ''
        }`,
      )
    }

    this.store.addSource({
      url,
      name: name || profile.name || `@${handle}`,
      category,
      sourceType: 'x',
      networkMode: networkMode ?? 'inherit',
    })

    const refreshed = await this.refreshX(this.store.getSourceById(this.store.resolveSource({ url }).id))

    return {
      source: this.store.resolveSource({ url }),
      created: true,
      itemCount: refreshed.inserted ?? 0,
      kind: 'x',
      feedTitle: profile.name,
      note: refreshed.error
        ? `账号已添加（${profile.name}），但这次没拿到条目：${refreshed.error.message} 稍后点「刷新」即可。`
        : undefined,
    }
  }

  /**
   * 添加订阅：先抓取校验，再落库（PRD FR-1）。校验通过顺手把条目存进去，
   * 用户点完「添加」立刻能看到内容。
   * @param {{ url: string, name?: string, category?: string, networkMode?: string }} input
   */
  async addSubscription(input) {
    const explicitName = typeof input.name === 'string' ? input.name.trim() : ''

    // X 最先识别：它不走 feed 解析
    const xTarget = xHandleFromInput(input.url)
    if (xTarget) {
      return this.addXSubscription({
        handle: xTarget.handle,
        url: xTarget.url,
        name: explicitName,
        category: input.category,
        networkMode: input.networkMode,
      })
    }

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

    // B 站：UP 主空间地址 / UID → RSSHub 上的 RSS（官方 API 是 412 风控，只能走镜像）
    const bilibili = await this.resolveBilibili(input.url)

    const converted = feedUrlFor(bilibili?.feedUrl || youtube?.feedUrl || input.url)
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
      return {
        source: existing,
        created: false,
        itemCount: 0,
        note: `该地址已订阅：「${existing.name}」，未重复添加。`,
      }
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

    const { inserted, updated, skippedOld } = this.store.upsertItems(source.id, feed.items, {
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
        bilibili?.note,
        converted.note,
        feed.items.length === 0 ? '该源当前没有条目（可能暂无更新）。' : '',
        skippedOld > 0 ? `${skippedOld} 条早于 ${this.config.items.retentionDays} 天窗口的旧条目已忽略。` : '',
      ]
        .filter(Boolean)
        .join(' ') || undefined,
    }
  }

  /**
   * B 站 UP 主 → RSSHub 上的 RSS 地址。
   *
   * 官方 API 直连实测 412（WBI 签名风控），所以只能走镜像；依次探测，
   * 第一个能产出条目的实例就定下来。订阅成功后它就是一个普通 RSS 源，
   * 抓取/去重/阅读全走既有路径。
   *
   * @param {string} input
   * @returns {Promise<{ feedUrl: string, uid: string, items: number, instance: string, note: string } | null>}
   */
  async resolveBilibili(input) {
    const uid = bilibiliUidFromInput(input)
    if (uid === '') return null

    // 实例不再写死（P6g）：公共实例今天活明天死，写死等于把过期依赖塞进代码。
    // 允许一次配多个，按顺序试，第一个能返回条目的就用它。
    const instances = parseRsshubInstances(this.settings().rsshubBase)
    if (instances.length === 0) {
      throw new RssError(
        'not-feed',
        '订阅 B 站 UP 主需要先配置你的 RSSHub 实例。',
        '两条路：① 设置 → RSSHub 里填你的实例（可填多个，用英文逗号隔开，官方实例列表见设置里的链接），之后贴 space.bilibili.com/<uid> 就能自动转换；② 直接贴完整的 RSSHub 地址，例如 https://你的实例/bilibili/user/video/946974。',
      )
    }

    await this.runtime.beginCycle()
    const policy = this.runtime.resolvePolicy('inherit')
    /** @type {string[]} */
    const failures = []

    for (const instance of instances) {
      const feedUrl = bilibiliFeedUrl(uid, instance)
      try {
        const response = await fetchFeed(feedUrl, {
          dispatcher: this.runtime.dispatcherFor('inherit'),
          timeoutMs: Math.max(this.config.network.timeoutMs, 20000),
          maxBodyBytes: this.config.network.maxBodyBytes,
          userAgent: this.config.network.userAgent,
          proxyConfigured: policy.kind === 'proxy',
        })
        const feed = parseFeed(response.body, {
          contentType: response.contentType,
          feedUrl,
          excerptMaxChars: this.config.items.excerptMaxChars,
        })
        if (feed.items.length === 0) {
          failures.push(`${instance}：连上了但 0 条（可能没开 bilibili 路由）`)
          continue
        }
        return {
          feedUrl,
          uid,
          items: feed.items.length,
          instance,
          note: `B 站 UP 主（UID ${uid}）经 ${instance} 订阅，${feed.items.length} 条。`,
        }
      } catch (error) {
        failures.push(`${instance}：${error instanceof Error ? error.message : String(error)}`)
      }
    }

    throw new RssError(
      'not-feed',
      `试了 ${instances.length} 个 RSSHub 实例都没能订阅这个 UP 主（UID ${uid}）。`,
      `${failures.join('；')}。检查实例地址是否可达、是否开启了 bilibili 路由；也可以直接贴完整的 RSSHub 地址。`,
    )
  }

  // ------------------------------------------------------- 摘要（P4）

  /** 读页面 HTML 并交给 defuddle 抽正文。 */
  async fetchArticle(url) {
    const html = await this.fetchHtml(url)
    return extractArticle({ url, html })
  }

  /** 取视频字幕（InnerTube 多客户端）。 */
  async fetchVideoTranscript(url) {
    const videoId = videoIdFromUrl(url)
    if (!videoId) {
      throw new RssError('transcript-missing', '这不是一个可识别的视频地址。', 'YouTube 请用 youtube.com/watch?v=<id> 形式。')
    }
    await this.runtime.beginCycle()
    const dispatcher = this.runtime.dispatcherFor('inherit')
    const timeoutMs = Math.max(this.config.network.timeoutMs, 15000)
    const policy = this.runtime.resolvePolicy('inherit')

    return fetchTranscript(videoId, {
      languages: this.config.summarize.videoLangs,
      postJson: (target, body, headers) => postJson(target, body, { dispatcher, headers, timeoutMs }),
      getText: async (target) => {
        const response = await fetchFeed(target, {
          dispatcher,
          timeoutMs,
          maxBodyBytes: 8 * 1024 * 1024,
          userAgent: BROWSER_UA,
          proxyConfigured: policy.kind === 'proxy',
        })
        return response.body
      },
    })
  }

  /**
   * 运行期设置：数据库里的覆盖优先，其次 cordis 配置，最后内置默认。
   *
   * 为什么要数据库这一层：改 cordis.patch.yml 需要重载插件，而模型/提示词
   * 属于「边用边调」的东西，必须在面板里改完立刻生效。
   */
  settings() {
    const base = this.config.summarize
    const stored = this.store.allSettings()
    const read = (key, fallback) => {
      const value = stored[`summarize.${key}`]
      return value === undefined ? fallback : value
    }
    return {
      ...base,
      provider: read('provider', base.provider),
      model: read('model', base.model),
      language: read('language', base.language) || 'zh',
      reasoningEffort: read('reasoningEffort', base.reasoningEffort),
      instructions: read('instructions', base.instructions),
      // 界面偏好：默认不显示已读（用户要求，避免列表越堆越长）
      hideRead: stored['ui.hideRead'] !== '0',
      // RSSHub 实例：用户自己的实例，不写死公共实例（P6g）。可填多个，逗号分隔。
      rsshubBase: stored['rsshub.baseUrl'] ?? this.config.rsshub?.baseUrl ?? '',
      // 列表栏宽度（可拖动）：0 表示用默认值
      listWidth: Number(stored['ui.listWidth']) || 0,
      // 自动刷新（P8）：开启后按 refreshIntervalMinutes 定时抓取。
      // 面板只提供 1 小时 / 6 小时 / 12 小时 / 1 天四档，所以配置里给了别的值
      // （例如旧版的 30 分钟）就归一到 1 天，避免下拉框显示空白。
      autoRefresh: stored['schedule.enabled'] === '1',
      refreshIntervalMinutes: resolveRefreshMinutes(
        Number(stored['schedule.minutes']) || Number(this.config.schedule?.intervalMinutes),
      ),
      // 分类的显示顺序（P13）：用户拖出来的顺序，空数组表示按出现顺序
      categoryOrder: parseCategoryOrder(stored['ui.categoryOrder']),
    }
  }

  /**
   * @param {{ provider?: string, model?: string, language?: string, reasoningEffort?: string, instructions?: string, hideRead?: boolean, rsshubBase?: string, listWidth?: number }} patch
   */
  saveSettings(patch) {
    const languages = ['zh', 'source', 'both']
    if (patch.language !== undefined && !languages.includes(patch.language)) {
      throw new RssError('internal', `语言只能是 ${languages.join(' / ')} 之一。`)
    }
    const current = this.settings()
    const provider = patch.provider !== undefined ? patch.provider : current.provider
    const model = patch.model !== undefined ? patch.model : current.model
    if ((provider === '') !== (model === '')) {
      throw new RssError(
        'internal',
        'provider 与 model 必须同时留空或同时填写。',
        '两个都留空表示跟随你在 DSH 里选择的模型。',
      )
    }
    for (const key of ['provider', 'model', 'language', 'reasoningEffort', 'instructions']) {
      if (patch[key] !== undefined) this.store.setSetting(`summarize.${key}`, patch[key])
    }
    if (patch.hideRead !== undefined) this.store.setSetting('ui.hideRead', patch.hideRead ? '1' : '0')
    if (patch.rsshubBase !== undefined) {
      const text = String(patch.rsshubBase).trim()
      if (text !== '') {
        // 允许一次填多个实例（英文/中文逗号、空格、换行分隔），逐个校验后统一存成逗号分隔
        const instances = parseRsshubInstances(text)
        const rawCount = text.split(/[,，\s]+/).filter((item) => item.trim() !== '').length
        if (instances.length === 0) {
          throw new RssError('internal', 'RSSHub 实例地址必须以 http:// 或 https:// 开头。')
        }
        if (instances.length !== rawCount) {
          throw new RssError(
            'internal',
            `有 ${rawCount - instances.length} 个实例地址不合法（必须以 http:// 或 https:// 开头）。`,
          )
        }
        this.store.setSetting('rsshub.baseUrl', instances.join(','))
      } else {
        this.store.setSetting('rsshub.baseUrl', '')
      }
    }
    if (patch.listWidth !== undefined) {
      const width = Math.round(Number(patch.listWidth))
      if (!Number.isFinite(width) || width < 180 || width > 1200) {
        throw new RssError('internal', '列表栏宽度超出范围（180–1200）。')
      }
      this.store.setSetting('ui.listWidth', String(width))
    }
    if (patch.autoRefresh !== undefined) {
      this.store.setSetting('schedule.enabled', patch.autoRefresh ? '1' : '0')
    }
    if (patch.categoryOrder !== undefined) {
      if (!Array.isArray(patch.categoryOrder)) {
        throw new RssError('internal', '分类顺序必须是字符串数组。')
      }
      const order = patch.categoryOrder
        .map((name) => String(name ?? '').trim())
        .filter((name) => name !== '')
      this.store.setSetting('ui.categoryOrder', JSON.stringify(order))
    }
    if (patch.refreshIntervalMinutes !== undefined) {
      const minutes = Math.round(Number(patch.refreshIntervalMinutes))
      // 只允许面板上的几档，避免填出 3 天这种把源饿死的值
      if (!REFRESH_INTERVAL_CHOICES.includes(minutes)) {
        throw new RssError('internal', '自动刷新间隔只支持 1 小时 / 6 小时 / 12 小时 / 1 天。')
      }
      this.store.setSetting('schedule.minutes', String(minutes))
    }
    return this.settings()
  }

  /**
   * 对单条内容按需生成摘要（PRD FR-4 的 L1 / L2）。
   *
   * 只有被显式调用才跑，绝不随抓取自动执行。
   *
   * @param {{ itemId?: string, url?: string, level?: 'auto'|'L1'|'L2', force?: boolean, modelSelection?: any, sessionId?: string, signal?: AbortSignal }} [input]
   */
  async summarize(input = {}) {
    const cfg = this.settings()
    if (!cfg.enabled) {
      throw new RssError('internal', '摘要功能已被配置关闭（summarize.enabled: false）。', '想用就把这一项改成 true 或删掉。')
    }

    const item = input.itemId ? this.store.getItemById(String(input.itemId)) : null
    const url = normalizeUrl(item?.url ?? String(input.url ?? ''))
    if (!url) {
      throw new RssError('internal', '没有可用的条目地址。', '给 itemId（先用 rsslite_fetch 取），或直接给一个 http(s) 地址。')
    }

    const level = input.level === 'L1' || input.level === 'L2'
      ? input.level
      : videoIdFromUrl(url) !== ''
        ? 'L2'
        : 'L1'

    // B 站视频：匿名拿不到字幕（实测 player/v2 与 player/wbi/v2 都返回空数组），
    // 只能退化成「视频简介」摘要。这里如实标注，别让人以为读的是内容。
    const bilibiliVideo = /bilibili\.com\/video\//i.test(url)

    // 缓存命中就不再抓内容、不再调模型（PRD §5.4-16）。
    // 注意：默认 cache: false（D-12b），所以这里通常不生效——工具描述里必须
    // 说清这个前提，否则 agent 会以为重复调用免费（issue #3）。
    const cacheEnabled = Boolean(item) && cfg.cache
    if (cacheEnabled && !input.force) {
      const cached = this.store.getSummary(item.id)
      if (cached && cached.level === level && isCacheFresh(cached, cfg.cacheTtlHours)) {
        return { ...cached, fromCache: true, cacheEnabled: true }
      }
    }

    // 模型选择：配置显式指定优先；否则用调用方给的（工具上下文里的当前模型）。
    // **故意不转发 selection.reasoningEffort**：DSH 会在发请求前用它校验模型能力，
    // 一旦模型没声明这一档就直接失败。摘要不需要高推理档。
    const selection = cfg.provider && cfg.model
      ? { provider: cfg.provider, model: cfg.model }
      : input.modelSelection
        ? { provider: input.modelSelection.provider, model: input.modelSelection.model }
        : null
    if (selection && cfg.reasoningEffort) selection.reasoningEffort = cfg.reasoningEffort

    /** @type {{ text: string, start: number }[]} */
    let chunks
    let sourceText = ''
    let kind = 'article'
    /** @type {Record<string, string>} */
    let meta = { url }

    if (level === 'L2') {
      const transcript = await this.fetchVideoTranscript(url)
      kind = 'video'
      sourceText = transcript.segments.map((segment) => segment.text).join(' ')
      meta = { title: item?.title ?? '', url }
      chunks = chunkTranscript(transcript.segments, { size: cfg.chunkChars, overlap: cfg.chunkOverlap })
    } else {
      // 推文：x.com 页面是 JS 渲染的，正文抽取必然失败。直接用推文正文
      // （含引用推文的内容）作为摘要素材（P9）。
      const tweetId = tweetIdFromUrl(url)
      if (tweetId !== '') {
        const tweet = await this.fetchTweet(url)
        if (tweet) {
          sourceText = [
            tweet.text,
            tweet.quoted ? `引用 @${tweet.quoted.author}：${tweet.quoted.text}` : '',
          ]
            .filter((part) => part !== '')
            .join('\n\n')
          kind = 'tweet'
          meta = { title: item?.title ?? tweet.text.slice(0, 60), url, site: 'X' }
          chunks = chunkText(sourceText, { size: cfg.chunkChars, overlap: cfg.chunkOverlap })
        }
      }

      if (sourceText === '') {
        const article = await this.fetchArticle(url)
        kind = 'article'
        sourceText = article.markdown
        meta = {
          title: article.title || item?.title || '',
          site: article.site,
          author: article.author,
          published: article.published,
          url,
        }
        chunks = chunkText(sourceText, { size: cfg.chunkChars, overlap: cfg.chunkOverlap }).map((text) => ({
          text,
          start: 0,
        }))
      }
    }

    if (chunks.length === 0) {
      throw new RssError('extract-empty', '没拿到可用于摘要的内容。', '可以直接点「跳转」去浏览器读原文。')
    }

    const limited = chunks.slice(0, cfg.maxChunks)
    const truncatedChunks = chunks.length - limited.length
    const chunkTotal = chunks.length
    const thin = sourceText.length < 400
    // 提示词：全局打底，源级追加（源级在最后 = 优先级最高）
    const source = item ? this.store.getSourceById(item.sourceId) : null
    const instructions = [cfg.instructions, source?.summarizePrompt].filter(Boolean).join('\n\n')
    const system = buildSystemPrompt({ language: cfg.language, instructions })

    /** @type {any} */
    let summary
    let degraded = ''
    /** @type {string[]} */
    let warnings = []
    let droppedQuotes = 0

    const runComplete = async (prompt, reasoningEffort) => {
      const output = await completeText({
        llm: this.llmRuntime(),
        selection,
        system,
        prompt,
        // 没有真实会话时用一个稳定的插件级 id：OpenCode 类 provider 靠这个头做路由，
        // 缺失会被 400 拒掉（`MissingSessionID`）。
        sessionId: input.sessionId || 'rss-lite',
        reasoningEffort,
        maxTokens: cfg.maxTokens,
        temperature: cfg.temperature,
        signal: input.signal,
      })
      const parsed = extractJson(output.text)
      if (!parsed) {
        throw new RssError(
          'llm-failed',
          `模型没有返回可解析的 JSON${output.truncated ? '（输出被长度上限截断）' : ''}。`,
          `原始输出前 200 字：${output.text.slice(0, 200)}`,
        )
      }
      return parsed
    }

    /**
     * 压推理档位。不指定时推理模型会用默认高档——实测一篇 334 字的文章
     * 烧掉 3021 个 reasoning token、耗时近 1 分钟。摘要是压缩任务，不需要深度推理。
     * 上游若不认这个档位，去掉档位重试一次（宁可慢，不能失败）。
     */
    const ask = async (prompt) => {
      const effort = cfg.reasoningEffort
      if (!effort) return runComplete(prompt, undefined)
      try {
        return await runComplete(prompt, effort)
      } catch (error) {
        if (!isEffortRejection(error)) throw error
        return runComplete(prompt, undefined)
      }
    }

    try {
      if (limited.length === 1) {
        const parsed = await ask(
          buildChunkPrompt({ chunk: limited[0].text, index: 0, total: 1, meta, kind }),
        )
        const checked = validateSummary(parsed, { sourceText, itemUrl: url })
        summary = checked.summary
        warnings = checked.warnings
        droppedQuotes = checked.droppedQuotes ?? 0
      } else {
        // 逐块摘要**并发**（3 路）：串行时一个 12 块的视频要等 12 次往返，
        // 每次几十秒，用户体感就是「卡了一分钟」。顺序由下标保证，不依赖完成顺序。
        /** @type {string[]} */
        const partials = new Array(limited.length).fill('')
        await mapLimit(limited, 3, async (chunk, index) => {
          const parsed = await ask(
            buildChunkPrompt({ chunk: chunk.text, index, total: limited.length, meta, kind }),
          )
          partials[index] = [
            parsed.tldr ?? '',
            ...(Array.isArray(parsed.points) ? parsed.points : []),
          ]
            .filter(Boolean)
            .join('\n')
        })
        const merged = await ask(buildMergePrompt({ summaries: partials, meta }))
        const checked = validateSummary(merged, { sourceText, itemUrl: url })
        summary = checked.summary
        warnings = checked.warnings
        droppedQuotes = checked.droppedQuotes ?? 0
      }
    } catch (error) {
      // 失败要「部分可用」：退回抽取式摘要并标明，不整条丢掉（PRD FR-4）。
      // 诊断信息（hint）必须一起带出来，否则面板上只剩一个错误码，无法判断原因。
      degraded = 'local'
      summary = extractiveFallback(sourceText, { title: meta.title })
      const described = describeError(error)
      warnings = [
        `模型不可用，已退回本地抽取式摘要：${described.message}${described.hint ? `（${described.hint}）` : ''}`,
      ]
    }

    const result = {
      url,
      level,
      summary,
      model: selection ? `${selection.provider}/${selection.model}` : '',
      llmSource: this.llmSource ?? '',
      llmAvailable: this.llmRuntime() !== null,
      degraded,
      warnings,
      truncatedChunks,
      chunkTotal,
      thin,
      basis: bilibiliVideo && level === 'L1' ? 'description' : '',
      // 诊断用，不在面板上渲染：模型改写过的金句数量
      notes: droppedQuotes > 0 ? [`丢弃 ${droppedQuotes} 条非逐字金句`] : [],
      // 让调用方（工具/面板）知道缓存到底开没开，从而不说假话（issue #3）
      cacheEnabled,
      generatedAt: new Date().toISOString(),
      fromCache: false,
    }

    // 只缓存「真的成功」的摘要。降级结果（模型不可用）绝不能缓存，
    // 否则一次临时故障会被永久钉在缓存里，用户再点也只会看到那份原文照抄。
    if (item && cfg.cache && degraded === '') {
      this.store.putSummary({
        itemId: item.id,
        url,
        contentHash: contentHash(sourceText),
        level,
        summary,
        model: result.model,
        degraded,
        warnings,
      })
    }

    return result
  }

  async checkUrl(input) {
    // X 单独一条路：存在性用 fxtwitter 判定，条目尽力抓（限流不影响「账号有效」的结论）
    const xTarget = xHandleFromInput(input)
    if (xTarget) {
      let profile = { exists: false, name: '' }
      try {
        profile = parseFxProfile(await this.fetchHtml(fxProfileUrl(xTarget.handle)))
      } catch {
        profile = { exists: false, name: '' }
      }
      if (!profile.exists) {
        return {
          ok: false,
          url: xTarget.url,
          error: { code: 'not-feed', message: `查不到 X 账号 @${xTarget.handle}。`, hint: '确认用户名拼写；也可以改用 RSSHub 地址。' },
        }
      }
      try {
        const html = await this.fetchHtml(syndicationUrl(xTarget.handle))
        const { tweets, error } = parseSyndicationTweets(html, xTarget.handle)
        if (error) {
          return {
            ok: true,
            url: xTarget.url,
            kind: 'x',
            title: profile.name,
            itemCount: 0,
            sample: [],
            note: `账号存在（${profile.name}），但页面结构解析失败：${error}`,
            warning: { code: 'x-structure', message: error, hint: '改用 RSSHub 地址更稳。' },
          }
        }
        const items = tweetsToItems(tweets, { handle: xTarget.handle, excerptMaxChars: this.config.items.excerptMaxChars })
        return {
          ok: true,
          url: xTarget.url,
          kind: 'x',
          title: profile.name,
          itemCount: items.length,
          sample: items.slice(0, 3).map((item) => ({ title: item.title, url: item.url, publishedAt: item.publishedAt })),
          note: 'X 走公开 syndication 端点，限流较严（30 次 / 15 分钟 / 出口 IP）；要稳定请用 RSSHub 源。',
          network: this.runtime.describe('inherit'),
        }
      } catch (error) {
        const described = describeError(error)
        return {
          ok: true,
          url: xTarget.url,
          kind: 'x',
          title: profile.name,
          itemCount: 0,
          sample: [],
          note: `账号存在（${profile.name}），但这次没拿到条目：${described.message}`,
          warning: described,
          network: this.runtime.describe('inherit'),
        }
      }
    }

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
