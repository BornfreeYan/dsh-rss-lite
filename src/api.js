/**
 * 面板 API：一条已鉴权路由，GET 取快照，POST 发动作（ADR-0003）。
 *
 * 只注册 connection.fetch 这一条：v1 没有独立设置页，不注册需要自己写守卫的裸 HTTP 路由。
 *
 * @module dsh-rss-lite/api
 */

import { describeError, RssError } from './errors.js'
import { tweetIdFromUrl } from './collect/x.js'

export const API_PATH = '/api/rss-lite/rss'

const MAX_BODY_BYTES = 64 * 1024
const MAX_IDS = 500

/** @param {unknown} error */
function errorPayload(error) {
  const described = describeError(error)
  return { ok: false, error: described }
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/**
 * @param {{ store: import('./db/store.js').Store, service: import('./service.js').RssService, runtime: import('./net/dispatcher.js').NetworkRuntime, config: any }} deps
 * @param {{ unreadOnly?: boolean, limit?: number, sourceId?: string }} [query]
 */
function snapshot(deps, query = {}) {
  const { store, runtime, config } = deps
  const limit = Math.min(Math.max(Number(query.limit) || config.items.pageSize, 1), 500)
  const counts = store.counts()
  // 未读计数必须整库算：列表可能是按源筛选过的，用列表算会把别的源清零
  counts.bySource = store.unreadBySource()

  return {
    ok: true,
    revision: store.revision(),
    counts,
    sources: store.listSources(),
    items: store.listItems({
      unreadOnly: Boolean(query.unreadOnly),
      readOnly: Boolean(query.readOnly),
      sourceId: query.sourceId || undefined,
      limit,
    }),
    config: {
      excerptMaxChars: config.items.excerptMaxChars,
      retentionDays: config.items.retentionDays,
      pageSize: config.items.pageSize,
      networkMode: config.network.mode,
      // 正文图片是否自动加载（客户端渲染正文时用）
      autoLoadImages: config.reading?.autoLoadImages !== false,
    },
    // 面板里可改的运行期设置（模型 / 语言 / 全局提示词）
    settings: typeof deps.service.settings === 'function' ? deps.service.settings() : {},
    network: runtime.describe('inherit'),
  }
}

/**
 * @param {Request} request
 * @param {any} deps
 */
export async function handleApi(request, deps) {
  const url = new URL(request.url)

  if (request.method === 'GET') {
    return json(
      snapshot(deps, {
        unreadOnly: url.searchParams.get('unreadOnly') === '1',
        limit: Number(url.searchParams.get('limit')) || undefined,
        sourceId: url.searchParams.get('sourceId') || undefined,
        readOnly: url.searchParams.get('read') === '1',
      }),
    )
  }

  if (request.method !== 'POST') {
    return json({ ok: false, error: { code: 'internal', message: '只支持 GET 和 POST。' } }, 405)
  }

  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > MAX_BODY_BYTES) {
    return json({ ok: false, error: { code: 'internal', message: '请求体过大。' } }, 413)
  }

  /** @type {any} */
  let body
  try {
    const text = await request.text()
    if (text.length > MAX_BODY_BYTES) {
      return json({ ok: false, error: { code: 'internal', message: '请求体过大。' } }, 413)
    }
    body = text === '' ? {} : JSON.parse(text)
  } catch {
    return json({ ok: false, error: { code: 'internal', message: '请求体不是合法 JSON。' } }, 400)
  }

  const action = String(body?.action ?? '')
  const { store, service } = deps
  const unreadOnly = Boolean(body?.unreadOnly)
  const limit = Number(body?.limit) || undefined
  // 关键：动作后返回的快照必须**保持当前筛选**。之前漏了 sourceId，
  // 于是点任何动作都会把列表切回「全部」，而筛选 chip 还亮着原来源。
  const sourceId = typeof body?.sourceId === 'string' && body.sourceId !== '' ? body.sourceId : undefined
  // 「已读」视图：只查 read = 1。字段名用 readOnly —— markRead 动作里的
  // body.read 表示「标已读/标未读」，两者同名会互相污染。
  const readOnly = body?.readOnly === true
  const respond = (extra) => json({ ok: true, ...extra, snapshot: snapshot(deps, { unreadOnly, readOnly, limit, sourceId }) })

  try {
    switch (action) {
      case 'refresh': {
        const result = await service.refresh({
          sourceId: typeof body.sourceId === 'string' && body.sourceId !== '' ? body.sourceId : undefined,
        })
        return respond({ result })
      }

      case 'add': {
        const result = await service.addSubscription({
          url: String(body.url ?? ''),
          name: typeof body.name === 'string' ? body.name : undefined,
          category: typeof body.category === 'string' ? body.category : undefined,
        })
        return respond({
          result: { created: result.created, itemCount: result.itemCount, note: result.note ?? '' },
        })
      }

      case 'remove': {
        const id = String(body.id ?? '')
        const removed = id !== '' && store.removeSource(id)
        return respond({ result: { removed } })
      }

      case 'toggle': {
        const source = store.updateSource(String(body.id ?? ''), { enabled: Boolean(body.enabled) })
        return respond({ result: { source } })
      }

      case 'markRead': {
        if (body.all === true) {
          const changed = store.markAllRead()
          return respond({ result: { changed } })
        }
        const ids = Array.isArray(body.ids) ? body.ids.slice(0, MAX_IDS) : []
        const changed = store.markRead(ids, body.read !== false)
        return respond({ result: { changed } })
      }

      case 'star': {
        const item = store.setStarred(String(body.id ?? ''), Boolean(body.starred))
        return respond({ result: { item } })
      }

      case 'summarize': {
        // 面板触发的摘要没有工具上下文，用 DSH 的默认模型；
        // sessionId 交给 service 填稳定的插件级 id（OpenCode 类 provider 需要它做路由）。
        const result = await deps.service.summarize({
          itemId: typeof body.itemId === 'string' ? body.itemId : '',
          url: typeof body.url === 'string' ? body.url : '',
          level: typeof body.level === 'string' ? body.level : 'auto',
          force: body.force === true,
          modelSelection: deps.modelSelection?.() ?? undefined,
        })
        return respond({ result })
      }

      case 'article': {
        // 阅读模式：只抓正文并回传 HTML（客户端负责净化与图片占位）。
        // 与「总结」共用同一条抽取路径，但**不调模型**——这一步不花钱。
        const item = store.getItemById(String(body.itemId ?? ''))
        if (!item) throw new RssError('internal', '找不到这个条目。', '它可能已被滚动窗口清理，刷新一下列表。')

        // 推文：x.com 的页面是 JS 渲染的，正文抽取必然拿不到东西。
        // 改走 X 的公开 tweet-result 端点，拿到全文/图片/引用推文画卡片（P9）。
        const tweetId = tweetIdFromUrl(item.url)
        if (tweetId !== '') {
          const tweet = await service.fetchTweet(item.url)
          return respond({
            result: {
              kind: 'tweet',
              url: item.url,
              title: item.title,
              tweet,
            },
          })
        }

        const article = await service.fetchArticle(item.url)
        return respond({
          result: {
            url: item.url,
            title: article.title || item.title,
            site: article.site,
            author: article.author,
            published: article.published,
            // 正文 HTML 可能上百 KB，加一道上限，避免把面板拖死
            html: article.html.length > 400_000 ? '' : article.html,
            // 纯文本正文：客户端改用 Markdown 渲染（带 <pre> 兜底）
            plain: article.plain === true,
            markdown: article.plain && article.markdown.length <= 400_000 ? article.markdown : '',
            markdownChars: article.markdown.length,
            thin: article.thin,
          },
        })
      }

      case 'updateSource': {
        const id = String(body.id ?? '')
        const patch = {}
        if (typeof body.name === 'string') patch.name = body.name.trim()
        if (typeof body.category === 'string') patch.category = body.category.trim()
        if (typeof body.summarizePrompt === 'string') patch.summarizePrompt = body.summarizePrompt.trim()
        const source = store.updateSource(id, patch)
        if (!source) throw new RssError('internal', '找不到这个订阅。')
        return respond({ result: { source } })
      }

      case 'saveSettings': {
        const settings = service.saveSettings({
          ...(typeof body.provider === 'string' ? { provider: body.provider.trim() } : {}),
          ...(typeof body.model === 'string' ? { model: body.model.trim() } : {}),
          ...(typeof body.language === 'string' ? { language: body.language.trim() } : {}),
          ...(typeof body.reasoningEffort === 'string' ? { reasoningEffort: body.reasoningEffort.trim() } : {}),
          ...(typeof body.instructions === 'string' ? { instructions: body.instructions } : {}),
          ...(typeof body.hideRead === 'boolean' ? { hideRead: body.hideRead } : {}),
          ...(typeof body.rsshubBase === 'string' ? { rsshubBase: body.rsshubBase } : {}),
          ...(typeof body.listWidth === 'number' ? { listWidth: body.listWidth } : {}),
          ...(typeof body.autoRefresh === 'boolean' ? { autoRefresh: body.autoRefresh } : {}),
          ...(Array.isArray(body.categoryOrder) ? { categoryOrder: body.categoryOrder } : {}),
          ...(typeof body.refreshIntervalMinutes === 'number'
            ? { refreshIntervalMinutes: body.refreshIntervalMinutes }
            : {}),
        })
        return respond({ result: { settings } })
      }

      default:
        return json({ ok: false, error: { code: 'internal', message: `未知动作：${action || '(空)'}` } }, 400)
    }
  } catch (error) {
    if (error instanceof RssError) return json({ ...errorPayload(error), snapshot: snapshot(deps, { unreadOnly, limit }) })
    return json({ ...errorPayload(error) }, 400)
  }
}

/**
 * @param {import('@deepseek-ai/cordis').Context|any} ctx
 * @param {any} deps
 */
export function installApi(ctx, deps) {
  ctx.inject(['connection'], (host) => {
    const register = host.connection?.fetch?.register
    if (typeof register !== 'function') {
      host.logger?.warn?.('dsh-rss-lite: 宿主没有 connection.fetch.register，面板接口未注册（agent 工具不受影响）')
      return
    }
    host.effect(
      () =>
        register.call(host.connection.fetch, {
          path: API_PATH,
          methods: ['GET', 'POST'],
          requestBody: 'buffered',
          fetch: (request) => handleApi(request, deps),
        }),
      'rss-lite: api route',
    )
  })
}
