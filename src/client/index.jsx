/**
 * dsh-rss-lite 面板：场景 A —— 扫一眼更新，点一下就跳。
 *
 * 约束（ADR-0003 / practices.md）：
 *  - 只用 --dsw-alias-* 主题 token，类名统一 dsh-rss-lite- 前缀
 *  - 不 require 任何 @deepseek-ai/dsh-client-ui-* 包
 *  - 不写 DOM、不 append document.body、不替换 app root
 *  - 可见文案走 locale 字典（与 locale/*.json 同源，构建时内联）
 *
 * @module dsh-rss-lite/client
 */

import React from 'react'
import zhLocale from '../../locale/zh.json'
import enLocale from '../../locale/en.json'

const API_PATH = '/api/rss-lite/rss'
const WORDS = { zh: zhLocale.ui, en: enLocale.ui }

// ---------------------------------------------------------------- 语言

let currentLanguage = 'zh'
const languageListeners = new Set()

function setLanguage(next) {
  if (next === currentLanguage) return
  currentLanguage = next
  for (const listener of languageListeners) listener()
}

function useLanguage() {
  const [, force] = React.useState(0)
  React.useEffect(() => {
    const listener = () => force((value) => value + 1)
    languageListeners.add(listener)
    return () => languageListeners.delete(listener)
  }, [])
  return currentLanguage
}

/** @param {string} key */
function useT() {
  const language = useLanguage()
  return React.useCallback(
    (key) => WORDS[language]?.[key] ?? WORDS.zh[key] ?? key,
    [language],
  )
}

// ---------------------------------------------------------------- 工具

/** 相对时间；缺时间明确说「时间未知」而不是装成刚刚（决策 D-03）。 */
function formatTime(iso, t) {
  if (!iso) return t('timeUnknown')
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return t('timeUnknown')
  const diff = Date.now() - date.getTime()
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** @param {string} path @param {RequestInit} [init] */
async function callApi(path, init) {
  const response = await fetch(`${API_PATH}${path}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
  })
  if (!response.ok && response.status !== 400) {
    throw new Error(`接口返回 HTTP ${response.status}`)
  }
  return response.json()
}

async function postAction(payload) {
  return callApi('', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

// ---------------------------------------------------------------- 样式

const CSS = `
.dsh-rss-lite-page {
  display: flex; flex-direction: column; height: 100%; min-height: 0;
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #1e293b);
  font: 14px/1.55 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
}
.dsh-rss-lite-header {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 14px 18px; border-bottom: 1px solid var(--dsw-alias-border-l2, #e2e8f0);
}
.dsh-rss-lite-title { font-size: 16px; font-weight: 650; margin: 0; display: flex; align-items: center; gap: 8px; }
.dsh-rss-lite-count {
  font-size: 12px; font-weight: 600; padding: 1px 7px; border-radius: 999px;
  background: var(--dsw-alias-interactive-bg-active, rgba(65,118,230,.11));
  color: var(--dsw-alias-state-business-primary, #3b6fe0);
}
.dsh-rss-lite-spacer { flex: 1 1 auto; }
.dsh-rss-lite-btn {
  font: inherit; font-size: 13px; cursor: pointer; white-space: nowrap;
  padding: 5px 11px; border-radius: 7px;
  border: 1px solid var(--dsw-alias-border-l2, #cbd5e1);
  /* 背景透明 + 用主文字色：这样在亮色/暗色下都与页面正文同色，永不出现「白底白字」。
     之前用 bg-layer-1 + label-secondary 组合，暗色下 both 解析错就看不见了。 */
  background: transparent;
  color: var(--dsw-alias-label-primary, #1e293b);
  text-decoration: none;
  display: inline-block;
  text-align: center;
  transition: background .12s ease, border-color .12s ease, opacity .12s ease;
}
.dsh-rss-lite-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .14));
  border-color: var(--dsw-alias-border-l3, #94a3b8);
}
.dsh-rss-lite-btn:disabled { opacity: .45; cursor: default; }
/* 主按钮：固定的品牌蓝 + 白字。**不**引用 *-fill / *-ink —— 那两个 token 的语义在
   暗色主题下与我们的假设不一致，会把字和底都变成白色。 */
.dsh-rss-lite-btn-primary {
  background: #3b6fe0;
  border-color: #3b6fe0;
  color: #fff;
}
.dsh-rss-lite-btn-primary:hover:not(:disabled) { background: #2f5fc8; border-color: #2f5fc8; }
.dsh-rss-lite-btn-ghost {
  border-color: transparent;
  color: var(--dsw-alias-label-primary, #1e293b);
  opacity: .72;
}
.dsh-rss-lite-btn-ghost:hover:not(:disabled) { opacity: 1; border-color: transparent; }
/* 两步确认的第二态：用错误色，让「这一次点下去就真删了」看得见 */
.dsh-rss-lite-btn[data-confirm="true"] {
  color: var(--dsw-alias-state-error-primary, #c6392f);
  border-color: currentColor;
  opacity: 1;
}
.dsh-rss-lite-notice {
  padding: 7px 18px; font-size: 12.5px;
  color: var(--dsw-alias-label-secondary, #526075);
  background: var(--dsw-alias-bg-layer-1, #f8fafc);
  border-bottom: 1px solid var(--dsw-alias-border-l2, #e2e8f0);
}
.dsh-rss-lite-notice-error { color: var(--dsw-alias-state-error-primary, #c6392f); }
.dsh-rss-lite-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; flex: 1 1 auto; min-height: 0; }
.dsh-rss-lite-row {
  display: flex; gap: 12px; align-items: flex-start;
  padding: 12px 18px; border-bottom: 1px solid var(--dsw-alias-border-l2, #eef2f7);
}
.dsh-rss-lite-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(15,23,42,.045)); }
.dsh-rss-lite-row[data-read="true"] { opacity: .62; }
.dsh-rss-lite-dot {
  width: 7px; height: 7px; border-radius: 50%; margin-top: 8px; flex: 0 0 auto;
  background: var(--dsw-alias-state-business-primary, #3b6fe0);
}
.dsh-rss-lite-row[data-read="true"] .dsh-rss-lite-dot { background: transparent; }
.dsh-rss-lite-main { flex: 1 1 auto; min-width: 0; }
.dsh-rss-lite-rowhead { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.dsh-rss-lite-source {
  font-size: 11.5px; font-weight: 600; letter-spacing: .02em;
  color: var(--dsw-alias-label-tertiary, #64748b);
  max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dsh-rss-lite-time { font-size: 11.5px; color: var(--dsw-alias-label-tertiary, #64748b); }
.dsh-rss-lite-itemtitle {
  font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary, #1e293b);
  text-decoration: none; display: block; margin: 2px 0 3px;
  overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
}
.dsh-rss-lite-itemtitle:hover { color: var(--dsw-alias-state-business-primary, #3b6fe0); }
.dsh-rss-lite-excerpt {
  font-size: 12.5px; color: var(--dsw-alias-label-secondary, #526075);
  margin: 0; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
}
.dsh-rss-lite-cut {
  font-size: 11px; color: var(--dsw-alias-label-tertiary, #94a3b8);
  border: 1px solid var(--dsw-alias-border-l2, #e2e8f0); border-radius: 4px;
  padding: 0 4px; margin-left: 4px; white-space: nowrap;
}
.dsh-rss-lite-actions { display: flex; flex-direction: column; gap: 6px; flex: 0 0 auto; align-items: stretch; }
.dsh-rss-lite-empty { padding: 48px 24px; text-align: center; color: var(--dsw-alias-label-secondary, #526075); }
.dsh-rss-lite-empty h3 { margin: 0 0 8px; font-size: 15px; color: var(--dsw-alias-label-primary, #1e293b); }
/* 摘要块：左侧一条强调线，与「来自订阅的 L0 摘要」视觉上区分开 */
.dsh-rss-lite-summary {
  margin: 8px 0 0; padding: 8px 10px;
  border-left: 2px solid var(--dsw-alias-state-business-primary, #3b6fe0);
  background: var(--dsw-alias-bg-layer-1, #f8fafc);
  border-radius: 0 6px 6px 0;
}
.dsh-rss-lite-summary-tldr {
  margin: 0 0 6px; font-size: 13px; font-weight: 600;
  color: var(--dsw-alias-label-primary, #1e293b);
}
.dsh-rss-lite-summary-points {
  margin: 0; padding-left: 18px; font-size: 12.5px;
  color: var(--dsw-alias-label-secondary, #526075);
}
.dsh-rss-lite-summary-points li { margin: 2px 0; }
.dsh-rss-lite-summary-meta { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
/* 失败原因必须看得见：降级时用户要能判断是「模型没配好」还是「内容抽不到」 */
.dsh-rss-lite-summary-warn {
  margin: 6px 0 0; font-size: 11.5px; line-height: 1.5;
  color: var(--dsw-alias-state-error-primary, #c6392f);
  display: flex; flex-direction: column; gap: 2px;
}
.dsh-rss-lite-form {
  display: flex; gap: 8px; flex-wrap: wrap; padding: 12px 18px;
  border-bottom: 1px solid var(--dsw-alias-border-l2, #e2e8f0);
  background: var(--dsw-alias-bg-layer-1, #f8fafc);
}
.dsh-rss-lite-input {
  font: inherit; font-size: 13px; padding: 6px 10px; border-radius: 7px;
  border: 1px solid var(--dsw-alias-border-l2, #e2e8f0);
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #1e293b);
}
.dsh-rss-lite-input[dsh-rss-lite-wide] { flex: 1 1 260px; min-width: 180px; }
.dsh-rss-lite-sources { display: flex; gap: 6px; flex-wrap: wrap; padding: 8px 18px; border-bottom: 1px solid var(--dsw-alias-border-l2, #eef2f7); }
.dsh-rss-lite-chip {
  font-size: 12px; padding: 2px 9px; border-radius: 999px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2, #cbd5e1);
  background: transparent;
  color: var(--dsw-alias-label-primary, #1e293b);
  opacity: .78;
}
.dsh-rss-lite-chip[data-active="true"] {
  opacity: 1;
  background: var(--dsw-alias-interactive-bg-active, rgba(65,118,230,.14));
  border-color: transparent;
  color: var(--dsw-alias-state-business-primary, #3b6fe0);
}
.dsh-rss-lite-chip[data-error="true"] { color: var(--dsw-alias-state-error-primary, #d4574b); opacity: 1; }
`

function Styles() {
  return <style>{CSS}</style>
}

// ---------------------------------------------------------------- 图标

const RSS_PATH = 'M6.18 17.82a2.18 2.18 0 1 1-4.36 0 2.18 2.18 0 0 1 4.36 0ZM1.82 8.73a11.45 11.45 0 0 1 11.45 11.45h-3.27A8.18 8.18 0 0 0 1.82 12v-3.27ZM1.82 2a18.18 18.18 0 0 1 18.18 18.18h-3.27A14.91 14.91 0 0 0 1.82 5.27V2Z'

function RssIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={RSS_PATH} fill="currentColor" />
    </svg>
  )
}

// ---------------------------------------------------------------- 行

function Row({ item, t, onOpen, onToggleRead, onStar, onSummarize, summary, summarizing, busy }) {
  return (
    <li
      className="dsh-rss-lite-row"
      data-read={item.read ? 'true' : 'false'}
      data-dsh-rss-lite-id={item.id}
    >
      <span className="dsh-rss-lite-dot" aria-hidden="true" />
      <div className="dsh-rss-lite-main">
        <div className="dsh-rss-lite-rowhead">
          <span className="dsh-rss-lite-source" title={item.sourceName}>{item.sourceName || t('source')}</span>
          <span className="dsh-rss-lite-time">{formatTime(item.publishedAt || item.fetchedAt, t)}</span>
          {item.starred ? <span className="dsh-rss-lite-cut" title="已收藏">★</span> : null}
        </div>
        <a
          className="dsh-rss-lite-itemtitle"
          href={item.url}
          title={item.title}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onOpen(item)}
        >
          {item.title}
        </a>
        <p className="dsh-rss-lite-excerpt">
          {item.excerpt || t('noExcerpt')}
          {item.excerptCut ? <span className="dsh-rss-lite-cut" title={t('fromFeed')}>{t('truncated')}</span> : null}
        </p>
        {summary ? (
          <div className="dsh-rss-lite-summary">
            <p className="dsh-rss-lite-summary-tldr">{summary.summary?.tldr || t('summaryFailed')}</p>
            {summary.summary?.points?.length ? (
              <ul className="dsh-rss-lite-summary-points">
                {summary.summary.points.map((point, index) => (
                  <li key={index}>{point}</li>
                ))}
              </ul>
            ) : null}
            <div className="dsh-rss-lite-summary-meta">
              {summary.degraded === 'local' ? <span className="dsh-rss-lite-cut">{t('summaryLocal')}</span> : null}
              {summary.fromCache ? <span className="dsh-rss-lite-cut">{t('summaryCached')}</span> : null}
              {summary.thin ? <span className="dsh-rss-lite-cut">{t('summaryThin')}</span> : null}
              {summary.truncatedChunks > 0 ? (
                <span className="dsh-rss-lite-cut">
                  {t('summaryTruncated')} {summary.chunkTotal - summary.truncatedChunks}/{summary.chunkTotal}
                </span>
              ) : null}
              {summary.model ? <span className="dsh-rss-lite-cut">{summary.model}</span> : null}
            </div>
            {summary.warnings?.length ? (
              <p className="dsh-rss-lite-summary-warn">
                {summary.warnings.map((warning, index) => (
                  <span key={index}>{warning}</span>
                ))}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="dsh-rss-lite-actions">
        <a
          className="dsh-rss-lite-btn dsh-rss-lite-btn-primary"
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onOpen(item)}
        >
          {t('jump')}
        </a>
        <button
          type="button"
          className="dsh-rss-lite-btn dsh-rss-lite-btn-ghost"
          disabled={busy || summarizing}
          onClick={() => onSummarize(item)}
        >
          {summarizing ? t('summarizing') : summary ? t('summarize') : t('summarize')}
        </button>
        <button
          type="button"
          className="dsh-rss-lite-btn dsh-rss-lite-btn-ghost"
          disabled={busy}
          onClick={() => onToggleRead(item)}
        >
          {item.read ? '标记未读' : '标记已读'}
        </button>
        <button
          type="button"
          className="dsh-rss-lite-btn dsh-rss-lite-btn-ghost"
          disabled={busy}
          onClick={() => onStar(item)}
        >
          {item.starred ? '取消收藏' : '收藏'}
        </button>
      </div>
    </li>
  )
}

// ---------------------------------------------------------------- 订阅管理

/**
 * 订阅管理：删除与启停。
 *
 * 删除做成「两步确认」而不是 window.confirm：原生弹窗在 Web GUI 里打断感太强，
 * 而且会被某些环境拦截；两步确认还能把「会一并删掉条目」这句后果说清楚。
 */
function ManageList({ sources, t, busy, pendingDelete, onToggle, onRemove }) {
  if (sources.length === 0) {
    return <div className="dsh-rss-lite-empty"><h3>{t('noSources')}</h3></div>
  }
  return (
    <ul className="dsh-rss-lite-list">
      {sources.map((source) => {
        const failed = source.lastStatus === 'error' || source.lastStatus === 'auth'
        return (
          <li key={source.id} className="dsh-rss-lite-row" data-read={source.enabled ? 'false' : 'true'}>
            <div className="dsh-rss-lite-main">
              <div className="dsh-rss-lite-rowhead">
                <span className="dsh-rss-lite-source">{source.name}</span>
                {source.enabled ? null : <span className="dsh-rss-lite-cut">{t('disabled')}</span>}
                {failed ? (
                  <span className="dsh-rss-lite-cut" title={`${source.lastErrorCode}: ${source.lastErrorText}`}>
                    ⚠ {t('lastFailed')}
                  </span>
                ) : null}
              </div>
              <a
                className="dsh-rss-lite-itemtitle"
                href={source.url}
                target="_blank"
                rel="noopener noreferrer"
                title={source.url}
              >
                {source.url}
              </a>
              <p className="dsh-rss-lite-excerpt">
                {source.lastCheckedAt
                  ? `${t('lastChecked')} ${formatTime(source.lastCheckedAt, t)}`
                  : t('neverFetched')}
                {source.lastSuccessAt ? ` · ${t('lastSuccess')} ${formatTime(source.lastSuccessAt, t)}` : ''}
                {failed && source.lastErrorText ? ` · ${source.lastErrorText}` : ''}
              </p>
            </div>
            <div className="dsh-rss-lite-actions">
              <button
                type="button"
                className="dsh-rss-lite-btn"
                disabled={busy}
                onClick={() => onToggle(source)}
              >
                {source.enabled ? t('disable') : t('enable')}
              </button>
              <button
                type="button"
                className="dsh-rss-lite-btn dsh-rss-lite-btn-ghost"
                disabled={busy}
                data-confirm={pendingDelete === source.id ? 'true' : 'false'}
                onClick={() => onRemove(source)}
              >
                {pendingDelete === source.id ? t('confirmDelete') : t('delete')}
              </button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

// ---------------------------------------------------------------- 面板

function Panel() {
  const t = useT()
  const [snapshot, setSnapshot] = React.useState(null)
  const [status, setStatus] = React.useState('loading')
  const [error, setError] = React.useState('')
  const [notice, setNotice] = React.useState('')
  const [busy, setBusy] = React.useState('')
  const [unreadOnly, setUnreadOnly] = React.useState(true)
  const [sourceFilter, setSourceFilter] = React.useState('')
  const [showAdd, setShowAdd] = React.useState(false)
  const [managing, setManaging] = React.useState(false)
  const [pendingDelete, setPendingDelete] = React.useState('')
  const [draft, setDraft] = React.useState({ url: '', name: '' })
  const [summaries, setSummaries] = React.useState({})
  const [summarizing, setSummarizing] = React.useState('')
  const aliveRef = React.useRef(true)

  React.useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  const query = React.useMemo(() => {
    const params = new URLSearchParams()
    if (unreadOnly) params.set('unreadOnly', '1')
    if (sourceFilter) params.set('sourceId', sourceFilter)
    return params.toString()
  }, [unreadOnly, sourceFilter])

  const load = React.useCallback(async () => {
    try {
      const data = await callApi(query ? `?${query}` : '')
      if (!aliveRef.current) return
      setSnapshot(data)
      setStatus('ready')
      setError('')
    } catch (cause) {
      if (!aliveRef.current) return
      setError(cause instanceof Error ? cause.message : String(cause))
      setStatus('error')
    }
  }, [query])

  React.useEffect(() => {
    setStatus('loading')
    void load()
  }, [load])

  const run = React.useCallback(
    async (label, payload, done) => {
      setBusy(label)
      setNotice('')
      try {
        // 带上当前筛选：服务端用它决定返回哪一份快照，
        // 否则任何动作都会把列表切回「全部」而 chip 还亮着原来源。
        const result = await postAction({ ...payload, unreadOnly, sourceId: sourceFilter || undefined })
        if (!aliveRef.current) return
        if (result.snapshot) {
          setSnapshot(result.snapshot)
          setStatus('ready')
        }
        if (result.ok === false) {
          const hint = result.error?.hint ? ` — ${result.error.hint}` : ''
          setError(`${result.error?.message ?? '操作失败'}${hint}`)
        } else {
          setError('')
          if (done) done(result)
        }
      } catch (cause) {
        if (aliveRef.current) setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        if (aliveRef.current) setBusy('')
      }
    },
    [unreadOnly, sourceFilter],
  )

  /**
   * 跳转交给原生 <a target="_blank" rel="noopener noreferrer">，不调 window.open。
   *
   * 原因（实测 bug）：带 `noopener` 特性时 window.open 按规范返回 null，
   * 用它判断「是否被拦截」必然误报——新窗口明明开出来了，面板却提示
   * 「浏览器拦截了新窗口，请手动打开」。原生锚点还免费拿到中键点击与右键复制链接。
   * 这里只负责标记已读。
   */
  const onOpen = React.useCallback(
    (item) => {
      if (!item.read) void run('', { action: 'markRead', ids: [item.id], read: true })
    },
    [run],
  )

  const onToggleRead = (item) => {
    void run('', { action: 'markRead', ids: [item.id], read: !item.read })
  }

  const onStar = (item) => {
    void run('', { action: 'star', id: item.id, starred: !item.starred })
  }

  const onToggleSource = (source) => {
    void run('toggle', { action: 'toggle', id: source.id, enabled: !source.enabled })
  }

  /**
   * 按需摘要：点一次才跑，且同一个条目第二次命中缓存（服务端保证）。
   * 这里不做乐观更新——模型调用要几秒，先按真实结果渲染。
   */
  const onSummarize = (item) => {
    setSummarizing(item.id)
    void run('summary', { action: 'summarize', itemId: item.id }, (result) => {
      if (result.result) setSummaries((current) => ({ ...current, [item.id]: result.result }))
    }).finally(() => {
      if (aliveRef.current) setSummarizing('')
    })
  }

  const onRemoveSource = (source) => {
    if (pendingDelete !== source.id) {
      setPendingDelete(source.id)
      setNotice(`《${source.name}》${t('deleteHint')}`)
      return
    }
    setPendingDelete('')
    void run('remove', { action: 'remove', id: source.id }, () => {
      setNotice(`已删除《${source.name}》`)
    })
  }

  const doRefresh = () => {
    void run('refresh', { action: 'refresh' }, (result) => {
      const inserted = result.result?.inserted ?? 0
      const failed = result.result?.failed ?? 0
      setNotice(
        inserted > 0
          ? `${inserted} ${t('newCount')}${failed > 0 ? `，${failed} 个源失败` : ''}`
          : failed > 0
            ? `没有新内容，${failed} 个源失败了（看下方来源行的红色标记）`
            : '没有新内容',
      )
    })
  }

  const submitAdd = (event) => {
    event.preventDefault()
    if (!draft.url.trim()) return
    void run('add', { action: 'add', url: draft.url.trim(), name: draft.name.trim() }, (result) => {
      const created = result.result?.created
      setNotice(created ? `已添加，新增 ${result.result?.itemCount ?? 0} 条` : result.result?.note || '该地址已存在')
      setDraft({ url: '', name: '' })
      setShowAdd(false)
    })
  }

  const sources = snapshot?.sources ?? []
  const items = snapshot?.items ?? []
  const counts = snapshot?.counts ?? { total: 0, unread: 0, sources: 0 }

  return (
    <div className="dsh-rss-lite-page">
      <Styles />

      <div className="dsh-rss-lite-header">
        <h1 className="dsh-rss-lite-title">
          <RssIcon size={17} />
          {t('title')}
          {counts.unread > 0 ? <span className="dsh-rss-lite-count">{counts.unread}</span> : null}
        </h1>
        <span className="dsh-rss-lite-spacer" />
        <button type="button" className="dsh-rss-lite-btn" onClick={() => setUnreadOnly((value) => !value)}>
          {unreadOnly ? t('showAll') : t('unreadOnly')}
        </button>
        <button
          type="button"
          className="dsh-rss-lite-btn"
          onClick={() => {
            setManaging((value) => !value)
            setPendingDelete('')
            setNotice('')
          }}
        >
          {managing ? t('done') : t('manage')}
        </button>
        <button type="button" className="dsh-rss-lite-btn" onClick={() => setShowAdd((value) => !value)}>
          {t('add')}
        </button>
        <button
          type="button"
          className="dsh-rss-lite-btn"
          disabled={busy !== '' || counts.unread === 0}
          onClick={() => void run('read', { action: 'markRead', all: true })}
        >
          {t('markAllRead')}
        </button>
        <button
          type="button"
          className="dsh-rss-lite-btn dsh-rss-lite-btn-primary"
          disabled={busy !== ''}
          onClick={doRefresh}
        >
          {busy === 'refresh' ? t('refreshing') : t('refresh')}
        </button>
      </div>

      {showAdd ? (
        <form className="dsh-rss-lite-form" onSubmit={submitAdd}>
          <input
            className="dsh-rss-lite-input"
            dsh-rss-lite-wide=""
            placeholder={t('addHint')}
            value={draft.url}
            onChange={(event) => setDraft({ ...draft, url: event.target.value })}
            aria-label={t('url')}
          />
          <input
            className="dsh-rss-lite-input"
            placeholder={t('name')}
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            aria-label={t('name')}
          />
          <button type="submit" className="dsh-rss-lite-btn dsh-rss-lite-btn-primary" disabled={busy !== ''}>
            {busy === 'add' ? '…' : t('add')}
          </button>
        </form>
      ) : null}

      {error ? <div className="dsh-rss-lite-notice dsh-rss-lite-notice-error">{error}</div> : null}
      {!error && notice ? <div className="dsh-rss-lite-notice">{notice}</div> : null}

      {sources.length > 0 ? (
        <div className="dsh-rss-lite-sources">
          <button
            type="button"
            className="dsh-rss-lite-chip"
            data-active={sourceFilter === '' ? 'true' : 'false'}
            onClick={() => setSourceFilter('')}
          >
            全部（{counts.total}）
          </button>
          {sources.map((source) => (
            <button
              key={source.id}
              type="button"
              className="dsh-rss-lite-chip"
              data-active={sourceFilter === source.id ? 'true' : 'false'}
              data-error={source.lastStatus === 'error' || source.lastStatus === 'auth' ? 'true' : 'false'}
              title={
                source.lastStatus === 'error' || source.lastStatus === 'auth'
                  ? `${source.lastErrorCode}: ${source.lastErrorText}${
                      source.lastSuccessAt ? `\n${t('lastSuccess')} ${formatTime(source.lastSuccessAt, t)}` : ''
                    }`
                  : source.url
              }
              onClick={() => setSourceFilter(sourceFilter === source.id ? '' : source.id)}
            >
              {source.name}
              {source.lastStatus === 'error' || source.lastStatus === 'auth' ? ' ⚠' : ''}
            </button>
          ))}
        </div>
      ) : null}

      {managing ? (
        <ManageList
          sources={sources}
          t={t}
          busy={busy !== ''}
          pendingDelete={pendingDelete}
          onToggle={onToggleSource}
          onRemove={onRemoveSource}
        />
      ) : status === 'loading' ? (
        <div className="dsh-rss-lite-empty">{t('loading')}</div>
      ) : status === 'error' ? (
        <div className="dsh-rss-lite-empty">
          <h3>{t('failed')}</h3>
          <p>{error}</p>
          <button type="button" className="dsh-rss-lite-btn" onClick={() => void load()}>{t('retry')}</button>
        </div>
      ) : items.length === 0 ? (
        <div className="dsh-rss-lite-empty">
          <h3>{sources.length === 0 ? t('empty') : t('emptyFiltered')}</h3>
          {sources.length === 0 ? <p>例如：https://blog.cloudflare.com/rss/</p> : null}
        </div>
      ) : (
        <ul className="dsh-rss-lite-list">
          {items.map((item) => (
            <Row
              key={item.id}
              item={item}
              t={t}
              busy={busy !== ''}
              onOpen={onOpen}
              onToggleRead={onToggleRead}
              onStar={onStar}
              onSummarize={onSummarize}
              summary={summaries[item.id]}
              summarizing={summarizing === item.id}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- 入口

export const inject = ['slots', 'locale']

export function apply(ctx) {
  ctx.effect(() => {
    const service = ctx.get ? ctx.get('locale') : ctx.locale
    const update = () => {
      const active = String(service?.getSnapshot?.().active ?? 'zh')
      setLanguage(active.startsWith('en') ? 'en' : 'zh')
    }
    update()
    const dispose = service?.subscribe?.(update)
    return typeof dispose === 'function' ? dispose : undefined
  }, 'dsh-rss-lite: locale')

  ctx.slots.inject('main', () =>
    ctx.slots.register({ name: 'main', key: 'dsh-rss-lite' }, Panel))

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: 'dsh-rss-lite',
        order: 60,
        label: () => WORDS[currentLanguage].title,
      },
      function RssPanelIcon({ size }) {
        return <RssIcon size={size} />
      },
    ))
}
