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
import { ArticleBody, prepareArticle } from './prose.jsx'
import { TweetCard } from './tweet.jsx'
import { CSS } from './styles.js'
import { AddDialog, ManagePanel, SettingsDialog } from './dialogs.jsx'
import { callApi, formatTime, postAction, useT } from './lib.js'

const VIEWS = [
  { id: 'all', label: 'viewAll' },
  { id: 'unread', label: 'viewUnread' },
  { id: 'read', label: 'viewRead' },
  { id: 'starred', label: 'viewStarred' },
]

/** 列表栏的默认/最窄宽度。最窄与第一栏同宽（用户要求：不能比导航栏还窄）。 */
const LIST_WIDTH_DEFAULT = 372
const LIST_WIDTH_MIN = 196
const LIST_WIDTH_MAX = 1200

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
        {summary.basis === 'description' ? <span className="dsrl-chip">{t('basedOnDescription')}</span> : null}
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

function DetailPane({ item, t, summary, summarizing, article, busy, autoLoadImages, onSummarize, onStar, onToggleRead, onRetryArticle }) {
  const video = isVideoUrl(item.url)
  const readingMinutes = article.data?.markdownChars ? Math.max(1, Math.round(article.data.markdownChars / 500)) : 0

  // 正文准备与目录：一次 memo 出 html + 标题列表（TOC 跳转靠这些 id）
  const prepared = React.useMemo(
    () =>
      article.status === 'ready' && !video
        ? prepareArticle(
            { html: article.data?.html, markdown: article.data?.markdown, plain: article.data?.plain },
            { imageLabel: t('loadImage'), autoLoad: autoLoadImages, sourceUrl: item.url, figureLabel: t('figureMissing'), openLabel: t('openOriginal'), mediaLabel: t('mediaEmbed') },
          )
        : { html: '', headings: [], interactive: false },
    [article, video, t, autoLoadImages],
  )
  const [tocOpen, setTocOpen] = React.useState(false)
  React.useEffect(() => {
    setTocOpen(false)
  }, [item.id])

  // 往下读时把标题栏收起来，多出 70px 阅读面积；往回滚再浮出来（P12）。
  const [headHidden, setHeadHidden] = React.useState(false)
  const [headHeight, setHeadHeight] = React.useState(0)
  const headRef = React.useRef(null)
  const lastScrollTop = React.useRef(0)

  React.useEffect(() => {
    setHeadHidden(false)
    lastScrollTop.current = 0
  }, [item.id])

  // 标题可能换行，高度是变的：实测一次再据此收，不然长标题会露出一截
  React.useEffect(() => {
    const node = headRef.current
    if (!node) return undefined
    const measure = () => setHeadHeight(node.offsetHeight)
    measure()
    if (typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [item.id, item.title])

  const onScroll = React.useCallback((event) => {
    const node = event.currentTarget
    const top = node.scrollTop
    const delta = top - lastScrollTop.current
    lastScrollTop.current = top
    if (top < 48) {
      setHeadHidden(false)
      return
    }
    // 阈值 6px：避免触控板微抖把标题栏闪来闪去
    if (delta > 6) setHeadHidden(true)
    else if (delta < -6) setHeadHidden(false)
  }, [])

  const jumpTo = (id) => {
    setTocOpen(false)
    document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  return (
    <>
      <header
        ref={headRef}
        className="dsrl-detail-head"
        data-hidden={headHidden}
        aria-hidden={headHidden}
        style={headHeight > 0 ? { '--dsrl-head-h': `${headHeight}px` } : undefined}
      >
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
            {prepared.headings.length >= 2 ? (
              <button type="button" className="dsrl-btn" data-active={tocOpen} onClick={() => setTocOpen((open) => !open)}>
                {t('toc')}
              </button>
            ) : null}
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

      {tocOpen && prepared.headings.length > 0 ? (
        <div className="dsrl-toc" role="menu">
          {prepared.headings.map((heading) => (
            <button
              key={heading.id}
              type="button"
              className="dsrl-toc-item"
              data-level={heading.level}
              onClick={() => jumpTo(heading.id)}
            >
              {heading.text}
            </button>
          ))}
        </div>
      ) : null}

      <div className="dsrl-detail-scroll" onScroll={onScroll}>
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
        ) : article.status === 'ready' && article.data?.kind === 'tweet' ? (
          <TweetCard
            tweet={article.data.tweet}
            url={item.url}
            retweetedBy={(/^RT @([A-Za-z0-9_]{1,15}):/.exec(item.title ?? '') ?? [])[1] ?? ''}
            t={t}
          />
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
          prepared.html ? (
            <>
              {prepared.interactive ? (
                <div className="dsrl-embed-warn">
                  <span>{t('embedBlocked')}</span>
                  <a className="dsrl-btn" href={item.url} target="_blank" rel="noopener noreferrer">
                    {t('openOriginal')}
                  </a>
                </div>
              ) : null}
              <ArticleBody html={prepared.html} imageLabel={t('imgFailed')} />
            </>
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

function NavPane({ sources, items, total, unread, starred, view, sourceId, t, categoryOrder, unreadBySource, onReorderCategories, onView, onSource }) {
  const uncategorized = t('uncategorized')
  const groups = React.useMemo(() => groupByCategory(sources, uncategorized), [sources, uncategorized])
  // 未读数从服务端整体给（counts.bySource），**不能**用当前列表算：
  // 列表是按源/视图筛过的，用它会把这个源以外的计数都清零（P14）。
  const unreadMap = React.useMemo(() => {
    const map = new Map()
    for (const [id, value] of Object.entries(unreadBySource ?? {})) {
      const count = Number(value) || 0
      if (count > 0) map.set(id, count)
    }
    return map
  }, [unreadBySource])

  // 分类的未读总数：各源未读之和，和单个源的计数分开显示（样式也不同）
  const unreadByCategory = React.useMemo(() => {
    const map = new Map()
    for (const group of groups) {
      let sum = 0
      for (const source of group.sources) sum += unreadMap.get(source.id) ?? 0
      map.set(group.name, sum)
    }
    return map
  }, [groups, unreadMap])

  // 用户拖出来的顺序优先；不在记录里的分类按出现顺序接在后面。
  // 「未分类」永远排最后，也不参与拖动（它不是一个真实分类）。
  const ordered = React.useMemo(() => {
    const real = groups.filter((group) => group.name !== uncategorized)
    const byName = new Map(real.map((group) => [group.name, group]))
    const saved = Array.isArray(categoryOrder) ? categoryOrder : []
    const known = saved.filter((name) => byName.has(name))
    const rest = real.map((group) => group.name).filter((name) => !known.includes(name))
    const list = [...known, ...rest].map((name) => byName.get(name)).filter(Boolean)
    const tail = groups.find((group) => group.name === uncategorized)
    return tail ? [...list, tail] : list
  }, [groups, categoryOrder, uncategorized])

  // 展开状态只在本次会话内有效：每次进来都是全部收起
  const [expanded, setExpanded] = React.useState(() => new Set())
  const toggleCategory = React.useCallback((name) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }, [])

  const dragFrom = React.useRef(-1)
  const [draggingName, setDraggingName] = React.useState('')
  const [dropName, setDropName] = React.useState('')

  const commitOrder = React.useCallback(
    (from, to) => {
      const names = ordered.filter((group) => group.name !== uncategorized).map((group) => group.name)
      if (from < 0 || to < 0 || from === to || from >= names.length || to >= names.length) return
      const next = names.slice()
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      onReorderCategories(next)
    },
    [ordered, uncategorized, onReorderCategories],
  )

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
              {entry.id === 'all'
                ? total
                : entry.id === 'unread'
                  ? unread
                  : entry.id === 'read'
                    ? Math.max(0, total - unread)
                    : starred}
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
        {ordered.map((group, index) => {
          const isOpen = expanded.has(group.name)
          const draggable = group.name !== uncategorized
          return (
            <div
              key={group.name}
              className="dsrl-cat"
              data-open={isOpen}
              data-dragging={draggingName === group.name}
              data-drop={dropName === group.name && draggingName !== group.name && draggingName !== ''}
              draggable={draggable}
              onDragStart={(event) => {
                if (!draggable) return
                dragFrom.current = index
                setDraggingName(group.name)
                event.dataTransfer.effectAllowed = 'move'
                // Firefox 不 setData 就不触发拖动
                event.dataTransfer.setData('text/plain', group.name)
              }}
              onDragEnd={() => {
                dragFrom.current = -1
                setDraggingName('')
                setDropName('')
              }}
              onDragOver={(event) => {
                if (!draggable || draggingName === '') return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setDropName(group.name)
              }}
              onDragLeave={() => setDropName((current) => (current === group.name ? '' : current))}
              onDrop={(event) => {
                if (!draggable) return
                event.preventDefault()
                const to = ordered.filter((entry) => entry.name !== uncategorized).findIndex((entry) => entry.name === group.name)
                commitOrder(dragFrom.current, to)
                dragFrom.current = -1
                setDraggingName('')
                setDropName('')
              }}
            >
              <button
                type="button"
                className="dsrl-cat-head"
                onClick={() => toggleCategory(group.name)}
                aria-expanded={isOpen}
              >
                <span className="dsrl-tri" data-open={isOpen} aria-hidden="true">
                  ▶
                </span>
                <span className="dsrl-nav-name">{group.name}</span>
                <span className="dsrl-cat-count">{unreadByCategory.get(group.name) ?? 0}</span>
              </button>
              {isOpen
                ? group.sources.map((source) => (
                    <button
                      key={source.id}
                      type="button"
                      className="dsrl-nav-item"
                      data-active={sourceId === source.id}
                      onClick={() => onSource(source.id)}
                      title={source.url}
                    >
                      <span className="dsrl-dot" data-off={!(unreadMap.get(source.id) > 0)} />
                      <span className="dsrl-nav-name">{source.name}</span>
                      {unreadMap.get(source.id) ? (
                        <span className="dsrl-nav-count">{unreadMap.get(source.id)}</span>
                      ) : null}
                    </button>
                  ))
                : null}
            </div>
          )
        })}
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


// ------------------------------------------------------------------ 主体

/**
 * 错误边界：面板里任何一处渲染抛错，都只让面板变成一条错误提示，
 * 而不是把整个对话页打黑（用户实测过：黑屏后只能刷新网页）。
 *
 * React 没有函数式等价物，只能写类组件。
 */
class PanelBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error) {
    // 留在控制台，方便用户贴日志
    console.error('[dsh-rss-lite] 面板渲染失败：', error)
  }

  render() {
    const { t } = this.props
    if (this.state.error) {
      return (
        <div className="dsrl-root">
          <div className="dsrl-center">
            <h3>{t('panelCrashed')}</h3>
            <p className="dsrl-hint">{String(this.state.error?.message ?? this.state.error)}</p>
            <div className="dsrl-form-actions">
              <button
                type="button"
                className="dsrl-btn dsrl-btn-primary"
                onClick={() => this.setState({ error: null })}
              >
                {t('retryRender')}
              </button>
              <button type="button" className="dsrl-btn" onClick={() => window.location.reload()}>
                {t('reloadPage')}
              </button>
            </div>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export function Panel() {
  const t = useT()
  return (
    <PanelBoundary t={t}>
      <PanelInner />
    </PanelBoundary>
  )
}

function PanelInner() {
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
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const [pendingDelete, setPendingDelete] = React.useState('')
  // 列表栏宽度：可拖动，落在 settings 里（ui.listWidth），刷新后保留
  const [listWidth, setListWidth] = React.useState(LIST_WIDTH_DEFAULT)
  const dragRef = React.useRef(null)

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
  // 现有分类（去重、去空）+ 用户拖出来的顺序：编辑订阅时用它做下拉候选
  const categories = React.useMemo(() => {
    const seen = new Set()
    for (const source of sources) {
      const name = String(source.category ?? '').trim()
      if (name !== '') seen.add(name)
    }
    const ordered = (snapshot?.settings?.categoryOrder ?? []).filter((name) => seen.has(name))
    const rest = [...seen].filter((name) => !ordered.includes(name))
    return [...ordered, ...rest]
  }, [sources, snapshot?.settings?.categoryOrder])
  const items = snapshot?.items ?? []
  const counts = snapshot?.counts ?? {}
  const total = counts.items ?? counts.total ?? items.length
  const unread = counts.unread ?? 0
  // 默认不显示已读（设置里可关）。「全部」视图在开启时也按未读查询，
  // 这样分页仍然有效，而不是在客户端把一页行删到只剩几条。
  const hideRead = snapshot?.settings?.hideRead !== false
  const visible = view === 'starred' ? items.filter((item) => item.starred) : items

  // 「已读」视图只看 read=1（P6g）；「全部」在隐藏已读时等同未读。
  // 键名必须叫 readOnly 而不是 read：markRead 动作也用 body.read 表示
  // 「标已读还是标未读」，同名字段会把整条请求的解释翻过来。
  const viewQuery = React.useMemo(() => {
    if (view === 'read') return { readOnly: true, unreadOnly: false }
    if (view === 'unread') return { readOnly: false, unreadOnly: true }
    if (view === 'all' && hideRead) return { readOnly: false, unreadOnly: true }
    return { readOnly: false, unreadOnly: false }
  }, [view, hideRead])

  // 选中项钉住：点开就变已读，若当前视图把它过滤掉了，它仍留在列表顶部，
  // 否则你正在读的东西会从眼前消失（用户实测到的「闪一下就空」）。
  const [pinned, setPinned] = React.useState(null)
  const selected = items.find((item) => item.id === selectedId) ?? (pinned?.id === selectedId ? pinned : null)
  const listed = React.useMemo(() => {
    if (!pinned) return visible
    if (visible.some((item) => item.id === pinned.id)) return visible
    return [pinned, ...visible]
  }, [visible, pinned])

  // ------------------------------------------------------------ 数据加载

  const load = React.useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      if (viewQuery.unreadOnly) params.set('unreadOnly', '1')
      if (viewQuery.readOnly) params.set('read', '1')
      if (sourceId) params.set('sourceId', sourceId)
      const query = params.toString()
      const data = await callApi(query ? `?${query}` : '')
      if (alive.current) setSnapshot(data)
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      if (alive.current) setLoading(false)
    }
  }, [viewQuery, sourceId])

  React.useEffect(() => {
    void load()
  }, [load])

  // 换视图/换来源时取消钉住，避免它变成一个到处跟着的幽灵条目
  React.useEffect(() => {
    setPinned(null)
  }, [view, sourceId])

  // 从设置里恢复列宽（0 表示还没存过）
  React.useEffect(() => {
    const stored = Number(snapshot?.settings?.listWidth) || 0
    if (stored >= LIST_WIDTH_MIN) {
      setListWidth(Math.min(stored, LIST_WIDTH_MAX))
    }
  }, [snapshot?.settings?.listWidth])

  const onSplitterDown = React.useCallback(
    (event) => {
      event.preventDefault()
      event.currentTarget.setPointerCapture?.(event.pointerId)
      dragRef.current = { startX: event.clientX, startWidth: listWidth }
    },
    [listWidth],
  )

  const onSplitterMove = React.useCallback((event) => {
    const drag = dragRef.current
    if (!drag) return
    const next = drag.startWidth + (event.clientX - drag.startX)
    setListWidth(Math.min(Math.max(LIST_WIDTH_MIN, Math.round(next)), LIST_WIDTH_MAX))
  }, [])

  const onSplitterUp = React.useCallback(
    (event) => {
      if (!dragRef.current) return
      dragRef.current = null
      event.currentTarget.releasePointerCapture?.(event.pointerId)
      // 松手才落库，拖动过程中不发请求
      void postAction({ action: 'saveSettings', listWidth }).catch(() => {})
    },
    [listWidth],
  )

  const run = React.useCallback(
    async (label, payload, done) => {
      setBusy(label)
      setNotice(null)
      try {
        // 带上当前筛选，服务端据此返回同一视角的快照
        const result = await postAction({ ...payload, ...viewQuery, sourceId: sourceId || undefined })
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
    [viewQuery, sourceId],
  )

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
      // 钉住：这条马上要变成已读，可能在当前视图里被过滤掉
      setPinned({ ...item, read: true })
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
          ...viewQuery,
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
    [viewQuery, sourceId],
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

  const onAdd = React.useCallback(
    (values) => {
      void run('add', { action: 'add', url: values.url, name: values.name, category: values.category }, () => {
        setAddOpen(false)
      })
    },
    [run],
  )

  const onSaveSource = React.useCallback(
    (id, patch) => {
      void run('updateSource', { action: 'updateSource', id, ...patch }, () => {
        setNotice({ kind: 'info', text: t('saved') })
      })
    },
    [run, t],
  )

  // 刷新要有可见结果：否则点了好几次也不知道到底抓没抓（P9）。
  // 走 RSSHub 的源还要多说一句——实例端有 5 分钟缓存，新推文本来就会延迟。
  const onRefreshed = React.useCallback(
    (result) => {
      const checked = result?.result?.checked ?? 0
      const inserted = result?.result?.inserted ?? 0
      const viaRsshub = sources.some((source) => /\/twitter\/user\//.test(source.url ?? ''))
      const newestAt = result?.result?.newestAt ?? ''
      setNotice({
        kind: 'info',
        text:
          t('refreshDone').replace('{checked}', String(checked)).replace('{inserted}', String(inserted)) +
          (newestAt ? t('refreshNewest').replace('{time}', formatTime(newestAt, t)) : '') +
          (viaRsshub ? t('refreshSlowHint') : ''),
      })
    },
    [sources, t],
  )

  // 分类拖动排序：落库到 settings.categoryOrder（P13）
  const onReorderCategories = React.useCallback(
    (order) => {
      void run('saveSettings', { action: 'saveSettings', categoryOrder: order }, () => {})
    },
    [run],
  )

  const onSaveSettings = React.useCallback(
    (patch) => {
      void run('saveSettings', { action: 'saveSettings', ...patch }, () => {
        setSettingsOpen(false)
        setNotice({ kind: 'info', text: t('saved') })
      })
    },
    [run, t],
  )

  // ------------------------------------------------------------ 渲染

  const body =
    manageOpen ? (
      <ManagePanel
        t={t}
        sources={sources}
        categories={categories}
        busy={busy !== ''}
        pendingDelete={pendingDelete}
        onToggle={(source) => void run('toggle', { action: 'toggle', id: source.id, enabled: !source.enabled })}
        onRemove={onRemoveSource}
        onSave={onSaveSource}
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
          starred={counts.starred ?? 0}
          unreadBySource={counts.bySource ?? {}}
          view={view}
          sourceId={sourceId}
          t={t}
          categoryOrder={snapshot?.settings?.categoryOrder ?? []}
          onReorderCategories={onReorderCategories}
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
            items={listed}
            selectedId={selectedId}
            t={t}
            onSelect={openItem}
            // 已经按来源筛选（或只有一个来源）时，每行再重复来源名就是噪音
            showSource={sourceId === '' && sources.length > 1}
          />
        )}
        <section className="dsrl-col dsrl-detail">
          {selected ? (
            <DetailPane
              item={selected}
              t={t}
              summary={summaries[selected.id]}
              summarizing={summarizing !== '' && summarizing === selected.id}
              article={article}
              busy={busy !== ''}
              autoLoadImages={snapshot?.config?.autoLoadImages !== false}
              onSummarize={onSummarize}
              onStar={onStar}
              onToggleRead={onToggleRead}
              onRetryArticle={(item) => {
                articleCache.current.delete(item.id)
                void loadArticle(item)
              }}
            />
          ) : (
            <div className="dsrl-center">
              <h3>{t('selectHint')}</h3>
            </div>
          )}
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
        <button type="button" className="dsrl-btn" disabled={busy !== ''} onClick={() => void run('refresh', { action: 'refresh', sourceId: sourceId || undefined }, onRefreshed)}>
          {busy === 'refresh' ? t('refreshing') : t('refresh')}
        </button>
        <button type="button" className="dsrl-btn" disabled={busy !== '' || unread === 0} onClick={() => void run('readAll', { action: 'markRead', all: true })}>
          {t('markAllRead')}
        </button>
        <button type="button" className="dsrl-btn" onClick={() => setAddOpen(true)}>
          {t('add')}
        </button>
        <button type="button" className="dsrl-btn" data-active={manageOpen} onClick={() => setManageOpen((open) => !open)}>
          {manageOpen ? t('done') : t('manage')}
        </button>
        <button type="button" className="dsrl-btn" onClick={() => setSettingsOpen(true)} title={t('settings')}>
          ⚙
        </button>
      </div>

      {notice ? (
        <div className="dsrl-note" data-kind={notice.kind} role="status">
          <span className="dsrl-note-text">{notice.text}</span>
          <button
            type="button"
            className="dsrl-note-close"
            aria-label={t('dismiss')}
            title={t('dismiss')}
            onClick={() => setNotice(null)}
          >
            ×
          </button>
        </div>
      ) : null}

      <div
        className="dsrl-body"
        data-detail={selectedId !== ''}
        data-manage={manageOpen}
        style={{ '--dsrl-list-w': `${listWidth}px` }}
      >
        {body}
        {!manageOpen ? (
          <div
            className="dsrl-splitter"
            style={{ left: `calc(196px + ${listWidth}px - 3px)` }}
            role="separator"
            aria-orientation="vertical"
            onPointerDown={onSplitterDown}
            onPointerMove={onSplitterMove}
            onPointerUp={onSplitterUp}
            onPointerCancel={onSplitterUp}
          />
        ) : null}
      </div>

      {addOpen ? (
        <AddDialog
          t={t}
          busy={busy !== ''}
          categories={categories}
          onClose={() => setAddOpen(false)}
          onSubmit={onAdd}
        />
      ) : null}
      {settingsOpen ? (
        <SettingsDialog
          t={t}
          settings={snapshot?.settings ?? {}}
          busy={busy !== ''}
          onClose={() => setSettingsOpen(false)}
          onSave={onSaveSettings}
        />
      ) : null}
    </div>
  )
}
