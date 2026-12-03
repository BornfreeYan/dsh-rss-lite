/**
 * 三栏面板：导航 | 条目 | 详情（摘要 + 正文）。
 *
 * 为什么是三栏（P6a 决策）：
 *  - 宿主的主区域是全宽的（约 1250px），不是窄侧栏，所以分栏成立；
 *  - 第三栏本来会空着（我们不做阅读器），现在放「摘要 + 正文」，
 *    正文只对文章类来源抓取，视频仍然只跳转。
 *
 * @module dsh-rss-lite/client/panel
 */

import React from 'react'
import { ArticleBody } from './prose.jsx'
import { CSS } from './styles.js'
import { callApi, formatTime, postAction, useT } from './lib.js'

const VIEWS = [
  { id: 'all', label: 'viewAll' },
  { id: 'unread', label: 'viewUnread' },
  { id: 'starred', label: 'viewStarred' },
]

/** 视频条目不做本页阅读（用户决定）。 */
function isVideoUrl(url) {
  return /(?:^https?:\/\/(?:www\.)?youtube\.com\/watch|^https?:\/\/youtu\.be\/)/i.test(String(url ?? ''))
}

/** 分类分组：单层，空分类归到「未分类」。 */
function groupByCategory(sources, uncategorized) {
  /** @type {Map<string, any[]>} */
  const groups = new Map()
  for (const source of sources) {
    const key = String(source.category ?? '').trim() || uncategorized
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(source)
  }
  return [...groups.entries()].map(([name, list]) => ({ name, sources: list }))
}

// ------------------------------------------------------------------ 摘要

function SummaryBlock({ summary, t }) {
  const data = summary.summary ?? {}
  const points = Array.isArray(data.points) ? data.points : []
  const quotes = Array.isArray(data.quotes) ? data.quotes : []
  const tags = Array.isArray(data.tags) ? data.tags : []

  return (
    <section className="dsrl-summary">
      <p className="dsrl-summary-tldr">{data.tldr || t('summaryFailed')}</p>
      {points.length > 0 ? (
        <ul className="dsrl-summary-points">
          {points.map((point, index) => (
            <li key={index}>{point}</li>
          ))}
        </ul>
      ) : null}
      {quotes.length > 0 ? (
        <ul className="dsrl-quotes">
          {quotes.map((quote, index) => (
            <li className="dsrl-quote" key={index}>
              {quote.at ? <time>{quote.at}</time> : null}
              {quote.text}
            </li>
          ))}
        </ul>
      ) : null}
      {tags.length > 0 ? (
        <div className="dsrl-tags">
          {tags.map((tag, index) => (
            <span className="dsrl-tag" key={index}>
              {tag}
            </span>
          ))}
        </div>
      ) : null}
      <div className="dsrl-summary-meta">
        {summary.degraded === 'local' ? <span className="dsrl-chip">{t('summaryLocal')}</span> : null}
        {summary.fromCache ? <span className="dsrl-chip">{t('summaryCached')}</span> : null}
        {summary.thin ? <span className="dsrl-chip">{t('summaryThin')}</span> : null}
        {summary.truncatedChunks > 0 ? (
          <span className="dsrl-chip">
            {t('summaryTruncated')} {summary.chunkTotal - summary.truncatedChunks}/{summary.chunkTotal}
          </span>
        ) : null}
        {summary.model ? <span className="dsrl-chip">{summary.model}</span> : null}
      </div>
      {summary.warnings?.length ? (
        <p className="dsrl-warn">
          {summary.warnings.map((warning, index) => (
            <span key={index}>{warning}</span>
          ))}
        </p>
      ) : null}
    </section>
  )
}

// ------------------------------------------------------------------ 详情

function DetailPane({ item, t, summary, summarizing, article, busy, onSummarize, onStar, onToggleRead, onRetryArticle }) {
  if (!item) {
    return (
      <div className="dsrl-center">
        <h3>{t('selectHint')}</h3>
      </div>
    )
  }

  const video = isVideoUrl(item.url)
  const readingMinutes = article.data?.markdownChars ? Math.max(1, Math.round(article.data.markdownChars / 500)) : 0

  return (
    <>
      <header className="dsrl-detail-head">
        <h1 className="dsrl-detail-title">{item.title}</h1>
        <div className="dsrl-detail-meta">
          <span>{item.sourceName || t('source')}</span>
          <span>·</span>
          <span>{formatTime(item.publishedAt, t)}</span>
          {readingMinutes > 0 ? (
            <>
              <span>·</span>
              <span>{t('readingTime').replace('{n}', String(readingMinutes))}</span>
            </>
          ) : null}
          <div className="dsrl-detail-actions">
            <a className="dsrl-btn" href={item.url} target="_blank" rel="noopener noreferrer">
              {t('jump')}
            </a>
            <button type="button" className="dsrl-btn" disabled={busy || summarizing} onClick={() => onSummarize(item)}>
              {summarizing ? t('summarizing') : t('summarize')}
            </button>
            <button type="button" className="dsrl-btn" disabled={busy} onClick={() => onStar(item)}>
              {item.starred ? t('unstar') : t('star')}
            </button>
            <button type="button" className="dsrl-btn dsrl-btn-ghost" disabled={busy} onClick={() => onToggleRead(item)}>
              {item.read ? t('markUnread') : t('markRead')}
            </button>
          </div>
        </div>
      </header>

      <div className="dsrl-detail-scroll">
        {summary ? (
          <SummaryBlock summary={summary} t={t} />
        ) : (
          <section className="dsrl-summary">
            <div className="dsrl-summary-empty">
              <span>{t('noSummary')}</span>
              <button type="button" className="dsrl-btn" disabled={busy || summarizing} onClick={() => onSummarize(item)}>
                {summarizing ? t('summarizing') : t('summaryCta')}
              </button>
            </div>
          </section>
        )}

        {video ? (
          <div className="dsrl-center">
            <h3>{t('videoTitle')}</h3>
            <p>{t('videoHint')}</p>
            <a className="dsrl-btn dsrl-btn-primary" href={item.url} target="_blank" rel="noopener noreferrer">
              {t('jump')}
            </a>
          </div>
        ) : article.status === 'loading' ? (
          <div className="dsrl-skeleton">{t('articleLoading')}</div>
        ) : article.status === 'error' ? (
          <div className="dsrl-center">
            <h3>{t('articleFailed')}</h3>
            <p>{article.error}</p>
            <div className="dsrl-form-actions">
              <button type="button" className="dsrl-btn" onClick={() => onRetryArticle(item)}>
                {t('retryArticle')}
              </button>
              <a className="dsrl-btn" href={item.url} target="_blank" rel="noopener noreferrer">
                {t('openOriginal')}
              </a>
            </div>
          </div>
        ) : article.status === 'ready' ? (
          article.data?.html || article.data?.markdown ? (
            <ArticleBody
              html={article.data.html}
              markdown={article.data.markdown}
              plain={article.data.plain}
              imageLabel={t('loadImage')}
            />
          ) : (
            <div className="dsrl-center">
              <h3>{t('articleEmpty')}</h3>
              <a className="dsrl-btn" href={item.url} target="_blank" rel="noopener noreferrer">
                {t('openOriginal')}
              </a>
            </div>
          )
        ) : null}
      </div>
    </>
  )
}

// -------------------------------------------------------------- 左侧导航

function NavPane({ sources, items, total, unread, view, sourceId, t, onView, onSource }) {
  const groups = groupByCategory(sources, t('uncategorized'))
  const unreadBySource = React.useMemo(() => {
    const map = new Map()
    for (const item of items) if (!item.read) map.set(item.sourceId, (map.get(item.sourceId) ?? 0) + 1)
    return map
  }, [items])

  return (
    <aside className="dsrl-col dsrl-nav">
      <div className="dsrl-nav-group">
        <div className="dsrl-nav-label">{t('views')}</div>
        {VIEWS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="dsrl-nav-item"
            data-active={view === entry.id && sourceId === ''}
            onClick={() => onView(entry.id)}
          >
            <span className="dsrl-nav-name">{t(entry.label)}</span>
            <span className="dsrl-nav-count">
              {entry.id === 'all' ? total : entry.id === 'unread' ? unread : items.filter((item) => item.starred).length}
            </span>
          </button>
        ))}
      </div>

      <div className="dsrl-nav-group">
        <div className="dsrl-nav-label">{t('categories')}</div>
        <button
          type="button"
          className="dsrl-nav-item"
          data-active={sourceId === ''}
          onClick={() => onSource('')}
        >
          <span className="dsrl-dot" data-off="true" />
          <span className="dsrl-nav-name">{t('allSources')}</span>
        </button>
        {groups.map((group) => (
          <div key={group.name}>
            <div className="dsrl-nav-label" style={{ paddingTop: 8 }}>
              {group.name}
            </div>
            {group.sources.map((source) => (
              <button
                key={source.id}
                type="button"
                className="dsrl-nav-item"
                data-active={sourceId === source.id}
                onClick={() => onSource(source.id)}
                title={source.url}
              >
                <span className="dsrl-dot" data-off={!(unreadBySource.get(source.id) > 0)} />
                <span className="dsrl-nav-name">{source.name}</span>
                {unreadBySource.get(source.id) ? (
                  <span className="dsrl-nav-count">{unreadBySource.get(source.id)}</span>
                ) : null}
              </button>
            ))}
          </div>
        ))}
      </div>
    </aside>
  )
}

// ---------------------------------------------------------------- 条目列表

function ItemList({ items, selectedId, t, onSelect, showSource }) {
  return (
    <div className="dsrl-col dsrl-list">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="dsrl-item"
          data-active={selectedId === item.id}
          data-read={item.read}
          onClick={() => onSelect(item)}
        >
          <p className="dsrl-item-title">
            {item.read ? null : <span className="dsrl-item-dot" aria-hidden="true" />}
            {item.title}
          </p>
          <p className="dsrl-item-meta">
            {showSource ? (
              <>
                <span>{item.sourceName}</span>
                <span>·</span>
              </>
            ) : null}
            <span>{formatTime(item.publishedAt, t)}</span>
            {item.starred ? <span className="dsrl-star">★</span> : null}
          </p>
          {item.excerpt ? <p className="dsrl-item-excerpt">{item.excerpt}</p> : null}
        </button>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ 管理

function ManageList({ sources, t, busy, pendingDelete, onToggle, onRemove }) {
  if (sources.length === 0) {
    return (
      <div className="dsrl-center">
        <h3>{t('noSources')}</h3>
      </div>
    )
  }
  return (
    <div className="dsrl-col" style={{ gridColumn: '2 / -1' }}>
      {sources.map((source) => (
        <div className="dsrl-manage-row" key={source.id}>
          <div className="dsrl-manage-name">
            <strong>
              {source.name}
              {source.enabled ? '' : ` · ${t('disabled')}`}
            </strong>
            <div className="dsrl-manage-meta">
              {source.category ? `${source.category} · ` : ''}
              {source.url}
            </div>
            <div className="dsrl-manage-meta">
              {t('lastSuccess')}：{source.lastSuccessAt ? formatTime(source.lastSuccessAt, t) : t('neverFetched')}
              {source.lastError ? ` · ${t('lastFailed')}：${source.lastError}` : ''}
            </div>
          </div>
          <button type="button" className="dsrl-btn" disabled={busy} onClick={() => onToggle(source)}>
            {source.enabled ? t('disable') : t('enable')}
          </button>
          <button
            type="button"
            className="dsrl-btn"
            disabled={busy}
            onClick={() => onRemove(source)}
            title={t('deleteHint')}
          >
            {pendingDelete === source.id ? t('confirmDelete') : t('delete')}
          </button>
        </div>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ 主体

export function Panel() {
  const t = useT()
  const [snapshot, setSnapshot] = React.useState(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState('')
  const [notice, setNotice] = React.useState(null)
  const [view, setView] = React.useState('all')
  const [sourceId, setSourceId] = React.useState('')
  const [selectedId, setSelectedId] = React.useState('')
  const [summaries, setSummaries] = React.useState({})
  const [summarizing, setSummarizing] = React.useState('')
  const [article, setArticle] = React.useState({ status: 'idle', data: null, error: '' })
  const [addOpen, setAddOpen] = React.useState(false)
  const [manageOpen, setManageOpen] = React.useState(false)
  const [draft, setDraft] = React.useState({ url: '', name: '', category: '' })
  const [pendingDelete, setPendingDelete] = React.useState('')

  const alive = React.useRef(true)
  const articleCache = React.useRef(new Map())
  const selectedRef = React.useRef('')

  React.useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const sources = snapshot?.sources ?? []
  const items = snapshot?.items ?? []
  const counts = snapshot?.counts ?? {}
  const total = counts.items ?? counts.total ?? items.length
  const unread = counts.unread ?? 0
  const visible = view === 'starred' ? items.filter((item) => item.starred) : items
  const selected = items.find((item) => item.id === selectedId) ?? null

  // ------------------------------------------------------------ 数据加载

  const load = React.useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      if (view === 'unread') params.set('unreadOnly', '1')
      if (sourceId) params.set('sourceId', sourceId)
      const query = params.toString()
      const data = await callApi(query ? `?${query}` : '')
      if (alive.current) setSnapshot(data)
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      if (alive.current) setLoading(false)
    }
  }, [view, sourceId])

  React.useEffect(() => {
    void load()
  }, [load])

  const run = React.useCallback(
    async (label, payload, done) => {
      setBusy(label)
      setNotice(null)
      try {
        // 带上当前筛选，服务端据此返回同一视角的快照
        const result = await postAction({ ...payload, unreadOnly: view === 'unread', sourceId: sourceId || undefined })
        if (!alive.current) return
        if (result.snapshot) setSnapshot(result.snapshot)
        if (result.ok === false) {
          setNotice({ kind: 'error', text: result.error?.message ?? '' })
          return
        }
        if (done) done(result)
      } catch (cause) {
        if (alive.current) setNotice({ kind: 'error', text: cause instanceof Error ? cause.message : String(cause) })
      } finally {
        if (alive.current) setBusy('')
      }
    },
    [view, sourceId],
  )

  // ------------------------------------------------------------ 打开条目

  const loadArticle = React.useCallback(async (item) => {
    const cached = articleCache.current.get(item.id)
    if (cached) {
      setArticle({ status: 'ready', data: cached, error: '' })
      return
    }
    setArticle({ status: 'loading', data: null, error: '' })
    try {
      const result = await postAction({ action: 'article', itemId: item.id })
      if (!alive.current || selectedRef.current !== item.id) return
      if (result.ok === false) throw new Error(result.error?.message ?? t('articleFailed'))
      articleCache.current.set(item.id, result.result)
      setArticle({ status: 'ready', data: result.result, error: '' })
    } catch (cause) {
      if (!alive.current || selectedRef.current !== item.id) return
      setArticle({ status: 'error', data: null, error: cause instanceof Error ? cause.message : String(cause) })
    }
  }, [t])

  const openItem = React.useCallback(
    (item) => {
      selectedRef.current = item.id
      setSelectedId(item.id)
      if (!item.read) void run('read', { action: 'markRead', ids: [item.id], read: true })
      if (isVideoUrl(item.url)) {
        setArticle({ status: 'video', data: null, error: '' })
        return
      }
      void loadArticle(item)
    },
    [loadArticle, run],
  )

  // ------------------------------------------------------------ 动作

  const onSummarize = React.useCallback(
    async (item) => {
      setSummarizing(item.id)
      setNotice(null)
      try {
        const result = await postAction({
          action: 'summarize',
          itemId: item.id,
          unreadOnly: view === 'unread',
          sourceId: sourceId || undefined,
        })
        if (!alive.current) return
        if (result.ok === false) {
          setNotice({ kind: 'error', text: result.error?.message ?? '' })
          return
        }
        setSummaries((current) => ({ ...current, [item.id]: result.result }))
      } catch (cause) {
        if (alive.current) setNotice({ kind: 'error', text: cause instanceof Error ? cause.message : String(cause) })
      } finally {
        if (alive.current) setSummarizing('')
      }
    },
    [view, sourceId],
  )

  const onStar = React.useCallback(
    (item) => void run('star', { action: 'star', id: item.id, starred: !item.starred }),
    [run],
  )

  const onToggleRead = React.useCallback(
    (item) => void run('read', { action: 'markRead', ids: [item.id], read: !item.read }),
    [run],
  )

  const onRemoveSource = React.useCallback(
    (source) => {
      if (pendingDelete !== source.id) {
        setPendingDelete(source.id)
        return
      }
      setPendingDelete('')
      void run('remove', { action: 'remove', id: source.id })
    },
    [pendingDelete, run],
  )

  const submitAdd = React.useCallback(
    (event) => {
      event.preventDefault()
      if (draft.url.trim() === '') return
      void run('add', { action: 'add', url: draft.url.trim(), name: draft.name.trim(), category: draft.category.trim() }, () => {
        setDraft({ url: '', name: '', category: '' })
        setAddOpen(false)
      })
    },
    [draft, run],
  )

  // ------------------------------------------------------------ 渲染

  const body =
    manageOpen ? (
      <ManageList
        sources={sources}
        t={t}
        busy={busy !== ''}
        pendingDelete={pendingDelete}
        onToggle={(source) => void run('toggle', { action: 'toggle', id: source.id, enabled: !source.enabled })}
        onRemove={onRemoveSource}
      />
    ) : loading ? (
      <div className="dsrl-center">{t('loading')}</div>
    ) : error ? (
      <div className="dsrl-center">
        <h3>{t('failed')}</h3>
        <p>{error}</p>
        <button type="button" className="dsrl-btn" onClick={() => void load()}>
          {t('retry')}
        </button>
      </div>
    ) : sources.length === 0 ? (
      <div className="dsrl-center">
        <h3>{t('empty')}</h3>
        <button type="button" className="dsrl-btn dsrl-btn-primary" onClick={() => setAddOpen(true)}>
          {t('add')}
        </button>
      </div>
    ) : (
      <>
        <NavPane
          sources={sources}
          items={items}
          total={total}
          unread={unread}
          view={view}
          sourceId={sourceId}
          t={t}
          onView={(next) => {
            setView(next)
            setSourceId('')
          }}
          onSource={(next) => setSourceId(next)}
        />
        {visible.length === 0 ? (
          <div className="dsrl-col dsrl-list">
            <div className="dsrl-center">{t('emptyFiltered')}</div>
          </div>
        ) : (
          <ItemList
            items={visible}
            selectedId={selectedId}
            t={t}
            onSelect={openItem}
            // 已经按来源筛选（或只有一个来源）时，每行再重复来源名就是噪音
            showSource={sourceId === '' && sources.length > 1}
          />
        )}
        <section className="dsrl-col dsrl-detail">
          <DetailPane
            item={selected}
            t={t}
            summary={selected ? summaries[selected.id] : null}
            summarizing={summarizing !== '' && summarizing === selected?.id}
            article={article}
            busy={busy !== ''}
            onSummarize={onSummarize}
            onStar={onStar}
            onToggleRead={onToggleRead}
            onRetryArticle={(item) => {
              articleCache.current.delete(item.id)
              void loadArticle(item)
            }}
          />
        </section>
      </>
    )

  return (
    <div className="dsrl-root">
      <style>{CSS}</style>
      <div className="dsrl-toolbar">
        <span className="dsrl-title">{t('title')}</span>
        {unread > 0 ? <span className="dsrl-badge">{unread}</span> : null}
        <div className="dsrl-spacer" />
        <button type="button" className="dsrl-btn" disabled={busy !== ''} onClick={() => void run('refresh', { action: 'refresh', sourceId: sourceId || undefined })}>
          {busy === 'refresh' ? t('refreshing') : t('refresh')}
        </button>
        <button type="button" className="dsrl-btn" disabled={busy !== '' || unread === 0} onClick={() => void run('readAll', { action: 'markRead', all: true })}>
          {t('markAllRead')}
        </button>
        <button type="button" className="dsrl-btn" data-active={addOpen} onClick={() => { setAddOpen((open) => !open); setManageOpen(false) }}>
          {t('add')}
        </button>
        <button type="button" className="dsrl-btn" data-active={manageOpen} onClick={() => { setManageOpen((open) => !open); setAddOpen(false) }}>
          {manageOpen ? t('done') : t('manage')}
        </button>
      </div>

      {notice ? (
        <p className="dsrl-note" data-kind={notice.kind}>
          {notice.text}
        </p>
      ) : null}

      {addOpen ? (
        <form className="dsrl-form" onSubmit={submitAdd}>
          <div className="dsrl-field">
            <label htmlFor="dsrl-url">{t('url')}</label>
            <input
              id="dsrl-url"
              className="dsrl-input"
              placeholder={t('addHint')}
              value={draft.url}
              onChange={(event) => setDraft({ ...draft, url: event.target.value })}
            />
          </div>
          <div className="dsrl-field">
            <label htmlFor="dsrl-name">{t('name')}</label>
            <input
              id="dsrl-name"
              className="dsrl-input"
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </div>
          <div className="dsrl-field">
            <label htmlFor="dsrl-category">{t('category')}</label>
            <input
              id="dsrl-category"
              className="dsrl-input"
              placeholder={t('categoryHint')}
              value={draft.category}
              onChange={(event) => setDraft({ ...draft, category: event.target.value })}
            />
          </div>
          <div className="dsrl-form-actions">
            <button type="submit" className="dsrl-btn dsrl-btn-primary" disabled={busy !== '' || draft.url.trim() === ''}>
              {t('add')}
            </button>
            <button type="button" className="dsrl-btn" onClick={() => setAddOpen(false)}>
              {t('done')}
            </button>
          </div>
        </form>
      ) : null}

      <div className="dsrl-body" data-detail={selectedId !== ''}>
        {body}
      </div>
    </div>
  )
}
