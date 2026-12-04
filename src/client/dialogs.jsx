/**
 * 弹窗与管理工作区。
 *
 * 设计取舍（P6b）：
 *  - 「添加」用悬空弹窗，不再在列表上方压一条表单——表单会挤掉列表高度，
 *    而且一次只做一件事，弹窗更合适。
 *  - 「管理」不放进设置：管理是**源**的操作（分类、提示词、启停、删除），
 *    设置是**全局**的（模型、语言、提示词）。两者混在一起会让人找不到东西。
 *
 * @module dsh-rss-lite/client/dialogs
 */

import React from 'react'
import { formatTime } from './lib.js'

function Overlay({ children, onClose }) {
  // 点遮罩关闭；点内容不关（用 stopPropagation 而不是判断 target === currentTarget 以外的东西）
  return (
    <div
      className="dsrl-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      {children}
    </div>
  )
}

/** @param {{ title: string, children: React.ReactNode, actions: React.ReactNode, onClose: () => void }} props */
function Dialog({ title, children, actions, onClose }) {
  React.useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <Overlay onClose={onClose}>
      <div className="dsrl-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className="dsrl-dialog-head">
          <span className="dsrl-dialog-title">{title}</span>
          <button type="button" className="dsrl-btn dsrl-btn-ghost" onClick={onClose} aria-label="close">
            ✕
          </button>
        </div>
        <div className="dsrl-dialog-body">{children}</div>
        <div className="dsrl-dialog-actions">{actions}</div>
      </div>
    </Overlay>
  )
}

// ------------------------------------------------------------------ 添加

export function AddDialog({ t, busy, categories = [], onClose, onSubmit }) {
  const [draft, setDraft] = React.useState({ url: '', name: '', category: '' })
  const categoryListId = React.useId()

  const submit = (event) => {
    event.preventDefault()
    if (draft.url.trim() === '') return
    onSubmit({ url: draft.url.trim(), name: draft.name.trim(), category: draft.category.trim() })
  }

  return (
    <Dialog
      title={t('add')}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="dsrl-btn" onClick={onClose}>
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="dsrl-add-form"
            className="dsrl-btn dsrl-btn-primary"
            disabled={busy || draft.url.trim() === ''}
          >
            {t('add')}
          </button>
        </>
      }
    >
      <form id="dsrl-add-form" onSubmit={submit}>
        <div className="dsrl-field">
          <label htmlFor="dsrl-url">{t('url')}</label>
          <input
            id="dsrl-url"
            className="dsrl-input"
            autoFocus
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
            list={categoryListId}
            placeholder={t('categoryHint')}
            value={draft.category}
            onChange={(event) => setDraft({ ...draft, category: event.target.value })}
          />
          <datalist id={categoryListId}>
            {categories.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
      </form>
    </Dialog>
  )
}

// ------------------------------------------------------------------ 设置

const LANGUAGES = [
  { id: 'zh', label: '中文 tldr + 原文金句' },
  { id: 'source', label: '跟随原文语言' },
  { id: 'both', label: '中英各一句' },
]

export function SettingsDialog({ t, settings, busy, onClose, onSave }) {
  const [draft, setDraft] = React.useState({
    provider: settings?.provider ?? '',
    model: settings?.model ?? '',
    language: settings?.language ?? 'zh',
    reasoningEffort: settings?.reasoningEffort ?? 'low',
    instructions: settings?.instructions ?? '',
    hideRead: settings?.hideRead !== false,
    rsshubBase: settings?.rsshubBase ?? '',
    autoRefresh: settings?.autoRefresh === true,
    refreshIntervalMinutes: Number(settings?.refreshIntervalMinutes) || 1440,
  })

  return (
    <Dialog
      title={t('settings')}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="dsrl-btn" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="button" className="dsrl-btn dsrl-btn-primary" disabled={busy} onClick={() => onSave(draft)}>
            {t('save')}
          </button>
        </>
      }
    >
      <div className="dsrl-section">{t('sectionDisplay')}</div>
      <div className="dsrl-field dsrl-check">
        <label htmlFor="dsrl-hideread">
          <input
            id="dsrl-hideread"
            type="checkbox"
            checked={draft.hideRead}
            onChange={(event) => setDraft({ ...draft, hideRead: event.target.checked })}
          />
          <span>{t('hideRead')}</span>
        </label>
        <p className="dsrl-hint">{t('hideReadHint')}</p>
      </div>

      <div className="dsrl-field">
        <label htmlFor="dsrl-refresh">{t('autoRefresh')}</label>
        <select
          id="dsrl-refresh"
          className="dsrl-input"
          value={draft.autoRefresh ? String(draft.refreshIntervalMinutes) : 'off'}
          onChange={(event) => {
            const value = event.target.value
            if (value === 'off') setDraft({ ...draft, autoRefresh: false })
            else setDraft({ ...draft, autoRefresh: true, refreshIntervalMinutes: Number(value) })
          }}
        >
          <option value="off">{t('refreshOff')}</option>
          <option value="60">{t('refreshHour')}</option>
          <option value="360">{t('refresh6h')}</option>
          <option value="720">{t('refresh12h')}</option>
          <option value="1440">{t('refreshDay')}</option>
        </select>
        <p className="dsrl-hint">{t('autoRefreshHint')}</p>
      </div>

      <div className="dsrl-section">{t('sectionSummary')}</div>
      <p className="dsrl-hint">{t('settingsModelHint')}</p>
      <div className="dsrl-grid-2">
        <div className="dsrl-field">
          <label htmlFor="dsrl-provider">{t('provider')}</label>
          <input
            id="dsrl-provider"
            className="dsrl-input"
            placeholder={t('providerPlaceholder')}
            value={draft.provider}
            onChange={(event) => setDraft({ ...draft, provider: event.target.value })}
          />
        </div>
        <div className="dsrl-field">
          <label htmlFor="dsrl-model">{t('model')}</label>
          <input
            id="dsrl-model"
            className="dsrl-input"
            placeholder={t('modelPlaceholder')}
            value={draft.model}
            onChange={(event) => setDraft({ ...draft, model: event.target.value })}
          />
        </div>
      </div>

      <div className="dsrl-grid-2">
        <div className="dsrl-field">
          <label htmlFor="dsrl-language">{t('language')}</label>
          <select
            id="dsrl-language"
            className="dsrl-input"
            value={draft.language}
            onChange={(event) => setDraft({ ...draft, language: event.target.value })}
          >
            {LANGUAGES.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </select>
        </div>
        <div className="dsrl-field">
          <label htmlFor="dsrl-effort">{t('reasoningEffort')}</label>
          <select
            id="dsrl-effort"
            className="dsrl-input"
            value={draft.reasoningEffort}
            onChange={(event) => setDraft({ ...draft, reasoningEffort: event.target.value })}
          >
            {['off', 'low', 'medium', 'high'].map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="dsrl-field">
        <label htmlFor="dsrl-instructions">{t('instructions')}</label>
        <textarea
          id="dsrl-instructions"
          className="dsrl-input dsrl-textarea"
          rows={6}
          placeholder={t('instructionsPlaceholder')}
          value={draft.instructions}
          onChange={(event) => setDraft({ ...draft, instructions: event.target.value })}
        />
        <p className="dsrl-hint">{t('instructionsHint')}</p>
      </div>

      <div className="dsrl-section">{t('rsshub')}</div>
      <div className="dsrl-field">
        <label htmlFor="dsrl-rsshub">{t('rsshubBase')}</label>
        <div className="dsrl-inline">
          <input
            id="dsrl-rsshub"
            className="dsrl-input"
            placeholder="https://your-rsshub.example"
            value={draft.rsshubBase}
            onChange={(event) => setDraft({ ...draft, rsshubBase: event.target.value })}
          />
          <a
            className="dsrl-btn"
            href="https://docs.rsshub.app/zh/guide/instances"
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('rsshubDocs')}
          </a>
        </div>
        <p className="dsrl-hint">{t('rsshubHint')}</p>
      </div>
    </Dialog>
  )
}

// ------------------------------------------------------------------ 管理

function SourceCard({ source, categories = [], t, busy, pendingDelete, onToggle, onRemove, onSave }) {
  const [draft, setDraft] = React.useState({
    name: source.name,
    category: source.category ?? '',
    summarizePrompt: source.summarizePrompt ?? '',
  })
  const [open, setOpen] = React.useState(false)
  const categoryListId = React.useId()

  const dirty =
    draft.name !== source.name ||
    draft.category !== (source.category ?? '') ||
    draft.summarizePrompt !== (source.summarizePrompt ?? '')

  return (
    <div className="dsrl-source">
      <div className="dsrl-source-head">
        <div className="dsrl-source-name">
          <strong>{source.name}</strong>
          <span className="dsrl-source-meta">
            {source.category ? `${source.category} · ` : ''}
            {source.enabled ? '' : `${t('disabled')} · `}
            {t('lastSuccess')}：
            {source.lastSuccessAt ? formatTime(source.lastSuccessAt, t) : t('neverFetched')}
          </span>
        </div>
        <button type="button" className="dsrl-btn dsrl-btn-ghost" onClick={() => setOpen((value) => !value)}>
          {open ? t('collapse') : t('edit')}
        </button>
        <button type="button" className="dsrl-btn" disabled={busy} onClick={() => onToggle(source)}>
          {source.enabled ? t('disable') : t('enable')}
        </button>
        <button type="button" className="dsrl-btn" disabled={busy} onClick={() => onRemove(source)}>
          {pendingDelete === source.id ? t('confirmDelete') : t('delete')}
        </button>
      </div>

      {open ? (
        <div className="dsrl-source-body">
          <div className="dsrl-grid-2">
            <div className="dsrl-field">
              <label>{t('name')}</label>
              <input
                className="dsrl-input"
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </div>
            <div className="dsrl-field">
              <label>{t('category')}</label>
              <input
                className="dsrl-input"
                list={categoryListId}
                placeholder={t('categoryHint')}
                value={draft.category}
                onChange={(event) => setDraft({ ...draft, category: event.target.value })}
              />
              <datalist id={categoryListId}>
                {categories.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
          </div>
          <div className="dsrl-field">
            <label>{t('sourcePrompt')}</label>
            <textarea
              className="dsrl-input dsrl-textarea"
              rows={4}
              placeholder={t('sourcePromptPlaceholder')}
              value={draft.summarizePrompt}
              onChange={(event) => setDraft({ ...draft, summarizePrompt: event.target.value })}
            />
            <p className="dsrl-hint">{t('sourcePromptHint')}</p>
          </div>
          <div className="dsrl-form-actions">
            <button
              type="button"
              className="dsrl-btn dsrl-btn-primary"
              disabled={busy || !dirty}
              onClick={() => onSave(source.id, draft)}
            >
              {t('save')}
            </button>
            <span className="dsrl-hint dsrl-hint-inline">{source.url}</span>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function ManagePanel({ t, sources, categories = [], busy, pendingDelete, onToggle, onRemove, onSave }) {
  if (sources.length === 0) {
    return (
      <div className="dsrl-center">
        <h3>{t('noSources')}</h3>
      </div>
    )
  }
  return (
    <div className="dsrl-col dsrl-manage">
      <p className="dsrl-hint">{t('manageHint')}</p>
      {sources.map((source) => (
        <SourceCard
          key={source.id}
          source={source}
          categories={categories}
          t={t}
          busy={busy}
          pendingDelete={pendingDelete}
          onToggle={onToggle}
          onRemove={onRemove}
          onSave={onSave}
        />
      ))}
    </div>
  )
}
