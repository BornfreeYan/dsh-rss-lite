/**
 * 仓储层：所有 SQL 都在这里，别的地方不写 SQL。
 *
 * 注意 node:sqlite 是**同步** API（DatabaseSync）。优点是事务里没有 await，
 * 写入不会相互交错；代价是长查询会阻塞事件循环，所以每个列表查询都必须带 LIMIT。
 *
 * @module dsh-rss-lite/db/store
 */

import { createHash, randomUUID } from 'node:crypto'
import { statSync } from 'node:fs'
import { openDatabase } from './open.js'

/** @param {string} sourceId @param {string} dedupeKey */
function itemIdFor(sourceId, dedupeKey) {
  return createHash('sha1').update(`${sourceId}\u0000${dedupeKey}`).digest('hex')
}

export function nowIso() {
  return new Date().toISOString()
}

/** @param {any} row */
function toSource(row) {
  return {
    id: row.id,
    url: row.url,
    name: row.name,
    category: row.category ?? '',
    sourceType: row.source_type,
    enabled: row.enabled === 1,
    networkMode: row.network_mode ?? 'inherit',
    lastCheckedAt: row.last_checked_at ?? '',
    lastSuccessAt: row.last_success_at ?? '',
    lastStatus: row.last_status ?? '',
    lastErrorCode: row.last_error_code ?? '',
    lastErrorText: row.last_error_text ?? '',
    failures: Number(row.failures ?? 0),
    summarizePrompt: row.summarize_prompt ?? '',
    createdAt: row.created_at,
  }
}

/** @param {any} row */
function toItem(row) {
  return {
    id: row.id,
    sourceId: row.source_id,
    sourceName: row.source_name ?? '',
    title: row.title,
    url: row.url,
    author: row.author ?? '',
    publishedAt: row.published_at ?? '',
    excerpt: row.excerpt ?? '',
    excerptCut: row.excerpt_cut === 1,
    read: row.read === 1,
    starred: row.starred === 1,
    fetchedAt: row.fetched_at,
  }
}

export class Store {
  /** @param {{ dbPath?: string }} [config] */
  constructor(config = {}) {
    const { db, path, version } = openDatabase(config)
    this.db = db
    this.path = path
    this.schemaVersion = version
    /** @type {Map<string, import('node:sqlite').StatementSync>} */
    this.statements = new Map()
    this.closed = false
  }

  /** @param {string} sql */
  stmt(sql) {
    const cached = this.statements.get(sql)
    if (cached) return cached
    const prepared = this.db.prepare(sql)
    this.statements.set(sql, prepared)
    return prepared
  }

  // ---------------------------------------------------------------- meta

  /** @param {string} key @param {string} [fallback] */
  getMeta(key, fallback = '') {
    const row = this.stmt('SELECT value FROM meta WHERE key = ?').get(key)
    return row?.value ?? fallback
  }

  /** @param {string} key @param {string} value */
  setMeta(key, value) {
    this.stmt(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ).run(key, value)
  }

  /** 客户端用它判断「是否需要重取」。任何写操作都应 bump。 */
  revision() {
    return Number(this.getMeta('revision', '0'))
  }

  bumpRevision() {
    const next = this.revision() + 1
    this.setMeta('revision', String(next))
    return next
  }

  // ------------------------------------------------------------- sources

  listSources() {
    return this.stmt('SELECT * FROM sources ORDER BY created_at ASC').all().map(toSource)
  }

  /** @param {string} id */
  getSourceById(id) {
    const row = this.stmt('SELECT * FROM sources WHERE id = ?').get(id)
    return row ? toSource(row) : null
  }

  /**
   * 按 id / url / name 找到一个源（工具参数允许三者任一）。
   * @param {{ id?: string, url?: string, name?: string }} ref
   */
  resolveSource(ref = {}) {
    if (ref.id) {
      const byId = this.getSourceById(ref.id)
      if (byId) return byId
    }
    if (ref.url) {
      const row = this.stmt('SELECT * FROM sources WHERE url = ?').get(ref.url)
      if (row) return toSource(row)
    }
    if (ref.name) {
      const row = this.stmt('SELECT * FROM sources WHERE name = ? ORDER BY created_at ASC LIMIT 1').get(ref.name)
      if (row) return toSource(row)
    }
    return null
  }

  /**
   * 新增订阅。同一 URL 已存在时只更新 name/category（PRD FR-1）。
   * @param {{ url: string, name: string, category?: string, sourceType?: string, networkMode?: string }} input
   */
  addSource(input) {
    const existing = this.stmt('SELECT * FROM sources WHERE url = ?').get(input.url)
    if (existing) {
      this.stmt('UPDATE sources SET name = ?, category = ? WHERE id = ?').run(
        input.name || existing.name,
        input.category ?? existing.category ?? null,
        existing.id,
      )
      this.bumpRevision()
      return { source: this.getSourceById(existing.id), created: false }
    }

    const id = randomUUID()
    this.stmt(
      `INSERT INTO sources (id, url, name, category, source_type, enabled, network_mode, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(
      id,
      input.url,
      input.name || input.url,
      input.category ?? null,
      input.sourceType ?? 'auto',
      input.networkMode ?? 'inherit',
      nowIso(),
    )
    this.bumpRevision()
    return { source: this.getSourceById(id), created: true }
  }

  /** @param {string} id @param {{ enabled?: boolean, name?: string, category?: string, networkMode?: string, summarizePrompt?: string }} patch */
  updateSource(id, patch) {
    const source = this.getSourceById(id)
    if (!source) return null
    if (patch.enabled !== undefined) {
      this.stmt('UPDATE sources SET enabled = ? WHERE id = ?').run(patch.enabled ? 1 : 0, id)
    }
    if (patch.name !== undefined) this.stmt('UPDATE sources SET name = ? WHERE id = ?').run(patch.name, id)
    if (patch.category !== undefined) this.stmt('UPDATE sources SET category = ? WHERE id = ?').run(patch.category, id)
    if (patch.summarizePrompt !== undefined) {
      this.stmt('UPDATE sources SET summarize_prompt = ? WHERE id = ?').run(patch.summarizePrompt, id)
    }
    if (patch.networkMode !== undefined) {
      this.stmt('UPDATE sources SET network_mode = ? WHERE id = ?').run(patch.networkMode, id)
    }
    this.bumpRevision()
    return this.getSourceById(id)
  }

  // -------------------------------------------------------------- settings

  /** @param {string} key */
  getSetting(key) {
    const row = this.stmt('SELECT value FROM settings WHERE key = ?').get(key)
    return row?.value
  }

  /** @returns {Record<string, string>} */
  allSettings() {
    /** @type {Record<string, string>} */
    const result = {}
    for (const row of this.stmt('SELECT key, value FROM settings').all()) result[row.key] = row.value
    return result
  }

  /** @param {string} key @param {string} value 传空串表示删除覆盖，回到配置文件的默认值 */
  setSetting(key, value) {
    const text = String(value ?? '').trim()
    if (text === '') {
      this.stmt('DELETE FROM settings WHERE key = ?').run(key)
    } else {
      this.stmt(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      ).run(key, text, nowIso())
    }
    this.bumpRevision()
  }

  /** @param {string} id */
  removeSource(id) {
    const result = this.stmt('DELETE FROM sources WHERE id = ?').run(id)
    if (Number(result.changes) > 0) this.bumpRevision()
    return Number(result.changes) > 0
  }

  /**
   * 记录一次抓取结果。失败也必须写，否则面板看不出哪条源坏了。
   * @param {string} id
   * @param {{ status: 'ok'|'degraded'|'error'|'auth', errorCode?: string, errorText?: string, etag?: string, lastModified?: string }} result
   */
  recordFetch(id, result) {
    this.stmt(
      `UPDATE sources
          SET last_checked_at = ?, last_status = ?, last_error_code = ?, last_error_text = ?,
              etag = COALESCE(?, etag), last_modified = COALESCE(?, last_modified),
              last_success_at = CASE WHEN ? = 'ok' THEN ? ELSE last_success_at END,
              failures = CASE WHEN ? = 'ok' THEN 0 ELSE failures + 1 END
        WHERE id = ?`,
    ).run(
      nowIso(),
      result.status,
      result.errorCode ?? null,
      result.errorText ?? null,
      result.etag ?? null,
      result.lastModified ?? null,
      result.status,
      nowIso(),
      result.status,
      id,
    )
  }

  /**
   * 指数退避：失败次数越多，下次该等越久。上限 2 小时，
   * 否则一次长时间故障后要等到明天才会重试。
   * @param {{ failures: number, lastCheckedAt: string, lastSuccessAt: string }} source
   * @param {number} nowMs
   */
  static nextDueAt(source, nowMs = Date.now()) {
    if (!source.lastCheckedAt) return 0
    if (!source.failures) return 0
    const base = 5 * 60_000
    const delay = Math.min(base * 2 ** Math.min(source.failures - 1, 6), 2 * 3600_000)
    return new Date(source.lastCheckedAt).getTime() + delay
  }

  /** 到点该抓的源（供后台定时任务用）。 */
  listDueSources(nowMs = Date.now()) {
    return this.listSources().filter(
      (source) => source.enabled && Store.nextDueAt(source, nowMs) <= nowMs,
    )
  }

  // --------------------------------------------------------------- items

  /**
   * 批量写入条目。重复的 dedupe_key 会被忽略（INSERT OR IGNORE），
   * 返回写入条数——这就是「3 条新内容」的来源。
   *
   * @param {string} sourceId
   * @param {{ title: string, url: string, dedupeKey: string, author?: string, publishedAt?: string, excerpt?: string, excerptCut?: boolean }[]} items
   * @param {{ pruneDays?: number }} [options]
   */
  upsertItems(sourceId, items, options = {}) {
    const insert = this.stmt(
      `INSERT INTO items
         (id, source_id, dedupe_key, title, url, author, published_at, excerpt, excerpt_cut, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         -- 摘要允许被刷新：截断规则改进后，老条目重新抓一次就能修正，
         -- 否则「按词边界切」只对未来的新条目生效（issue #2-2）。
         -- 新值为空时保留旧值，避免上游临时缺字段把已有摘要抹掉。
         excerpt = COALESCE(NULLIF(excluded.excerpt, ''), items.excerpt),
         excerpt_cut = excluded.excerpt_cut`,
    )
    const exists = this.stmt('SELECT 1 AS one FROM items WHERE id = ?')
    const fetchedAt = nowIso()
    // 窗口外的条目**根本不插**：否则它会在每次刷新时「插入 → 被 prune → 再插入」，
    // 让「新增 N 条」永远虚高，还白写一遍盘。
    const cutoff = options.pruneDays > 0
      ? new Date(Date.now() - options.pruneDays * 86_400_000).toISOString()
      : ''
    let inserted = 0
    let updated = 0
    let skippedOld = 0

    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const item of items) {
        if (!item.url) continue // 没有 URL 的条目直接丢弃：产品的硬契约
        if (cutoff !== '' && (item.publishedAt || fetchedAt) < cutoff) {
          skippedOld += 1
          continue
        }
        const dedupeKey = item.dedupeKey || item.url
        const id = itemIdFor(sourceId, dedupeKey)
        const isNew = !exists.get(id)
        insert.run(
          id,
          sourceId,
          dedupeKey,
          item.title || item.url,
          item.url,
          item.author ?? null,
          item.publishedAt ?? null,
          item.excerpt ?? null,
          item.excerptCut ? 1 : 0,
          fetchedAt,
        )
        if (isNew) inserted += 1
        else updated += 1
      }

      this.recordFetchInTransaction(sourceId)
      if (options.pruneDays && options.pruneDays > 0) this.pruneInTransaction(options.pruneDays)
      this.bumpRevisionInTransaction()
      this.db.exec('COMMIT')
    } catch (error) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        /* 保留原始错误 */
      }
      throw error
    }

    return { inserted, updated, skippedOld }
  }

  recordFetchInTransaction(sourceId) {
    this.stmt(
      `UPDATE sources SET last_checked_at = ?, last_status = 'ok', last_error_code = NULL, last_error_text = NULL
        WHERE id = ?`,
    ).run(nowIso(), sourceId)
  }

  bumpRevisionInTransaction() {
    this.setMeta('revision', String(this.revision() + 1))
  }

  /**
   * @param {{ unreadOnly?: boolean, readOnly?: boolean, sourceId?: string, limit?: number, offset?: number }} [query]
   */
  listItems(query = {}) {
    const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 500)
    const offset = Math.max(Number(query.offset) || 0, 0)
    const clauses = []
    /** @type {any[]} */
    const params = []
    if (query.unreadOnly) clauses.push('i.read = 0')
    if (query.readOnly) clauses.push('i.read = 1')
    if (query.sourceId) {
      clauses.push('i.source_id = ?')
      params.push(query.sourceId)
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    params.push(limit, offset)

    return this.stmt(
      `SELECT i.*, s.name AS source_name
         FROM items i JOIN sources s ON s.id = i.source_id
         ${where}
        ORDER BY COALESCE(i.published_at, i.fetched_at) DESC
        LIMIT ? OFFSET ?`,
    ).all(...params).map(toItem)
  }

  counts() {
    const row = this.stmt(
      `SELECT
         (SELECT COUNT(*) FROM items) AS total,
         (SELECT COUNT(*) FROM items WHERE read = 0) AS unread,
         (SELECT COUNT(*) FROM items WHERE starred = 1) AS starred,
         (SELECT COUNT(*) FROM sources) AS sources`,
    ).get()
    return {
      total: Number(row.total),
      unread: Number(row.unread),
      starred: Number(row.starred),
      sources: Number(row.sources),
    }
  }

  /**
   * 每个源的未读条数。
   *
   * 面板按源筛选时只会拿到该源的条目，客户端的「按源/按分类未读」就会变成 0
   * （P14 修的 bug）。所以这份统计必须**不受筛选影响**，由服务端整体给。
   *
   * @returns {Record<string, number>}
   */
  unreadBySource() {
    /** @type {Record<string, number>} */
    const result = {}
    for (const row of this.stmt('SELECT source_id, COUNT(*) AS c FROM items WHERE read = 0 GROUP BY source_id').all()) {
      result[String(row.source_id)] = Number(row.c)
    }
    return result
  }

  /** @param {string[]} ids @param {boolean} read */
  markRead(ids, read = true) {
    const list = (ids ?? []).filter((id) => typeof id === 'string' && id !== '')
    if (list.length === 0) return 0
    const placeholders = list.map(() => '?').join(',')
    const result = this.stmt(`UPDATE items SET read = ? WHERE id IN (${placeholders})`).run(read ? 1 : 0, ...list)
    const changed = Number(result.changes)
    if (changed > 0) this.bumpRevision()
    return changed
  }

  markAllRead() {
    const result = this.stmt('UPDATE items SET read = 1 WHERE read = 0').run()
    const changed = Number(result.changes)
    if (changed > 0) this.bumpRevision()
    return changed
  }

  /** @param {string} id @param {boolean} starred */
  setStarred(id, starred) {
    const result = this.stmt('UPDATE items SET starred = ? WHERE id = ?').run(starred ? 1 : 0, id)
    if (Number(result.changes) === 0) return null
    this.bumpRevision()
    const row = this.stmt('SELECT i.*, s.name AS source_name FROM items i JOIN sources s ON s.id = i.source_id WHERE i.id = ?').get(id)
    return row ? toItem(row) : null
  }

  /** @param {string} id */
  getItemById(id) {
    const row = this.stmt(
      'SELECT i.*, s.name AS source_name FROM items i JOIN sources s ON s.id = i.source_id WHERE i.id = ?',
    ).get(id)
    return row ? toItem(row) : null
  }

  /** 某个源在本地库里一共存了多少条（用于告诉 agent「你看到的是不是全部」）。 */
  /** @param {string} sourceId */
  countItemsForSource(sourceId) {
    const row = this.stmt('SELECT COUNT(*) AS c FROM items WHERE source_id = ?').get(sourceId)
    return Number(row?.c ?? 0)
  }

  /** @param {string} sourceId */
  clearItems(sourceId) {
    const result = this.stmt('DELETE FROM items WHERE source_id = ?').run(sourceId)
    const changed = Number(result.changes)
    if (changed > 0) this.bumpRevision()
    return changed
  }

  // ----------------------------------------------------------- summaries

  /** @param {string} itemId */
  getSummary(itemId) {
    const row = this.stmt('SELECT * FROM summaries WHERE item_id = ?').get(itemId)
    if (!row) return null
    let payload = null
    try {
      payload = JSON.parse(row.payload)
    } catch {
      return null
    }
    return {
      itemId: row.item_id,
      url: row.url,
      contentHash: row.content_hash,
      level: row.level,
      summary: payload,
      model: row.model ?? '',
      degraded: row.degraded ?? '',
      warnings: row.warnings ? JSON.parse(row.warnings) : [],
      generatedAt: row.generated_at,
    }
  }

  /**
   * @param {{ itemId: string, url: string, contentHash: string, level: 'L1'|'L2', summary: any, model?: string, degraded?: string, warnings?: string[] }} input
   */
  putSummary(input) {
    this.stmt(
      `INSERT INTO summaries (item_id, url, content_hash, level, payload, model, degraded, warnings, generated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(item_id) DO UPDATE SET
         url = excluded.url,
         content_hash = excluded.content_hash,
         level = excluded.level,
         payload = excluded.payload,
         model = excluded.model,
         degraded = excluded.degraded,
         warnings = excluded.warnings,
         generated_at = excluded.generated_at`,
    ).run(
      input.itemId,
      input.url,
      input.contentHash,
      input.level,
      JSON.stringify(input.summary),
      input.model ?? null,
      input.degraded ?? null,
      JSON.stringify(input.warnings ?? []),
      nowIso(),
    )
  }

  /** @param {string} itemId */
  deleteSummary(itemId) {
    const result = this.stmt('DELETE FROM summaries WHERE item_id = ?').run(itemId)
    return Number(result.changes)
  }

  // ------------------------------------------------------------- upkeep

  pruneInTransaction(days) {
    const result = this.stmt(
      `DELETE FROM items
        WHERE starred = 0
          AND COALESCE(published_at, fetched_at)
            < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`,
    ).run(`-${Math.floor(days)} days`)
    return Number(result.changes)
  }

  /** @param {number} days @returns {number} 删除条数 */
  prune(days) {
    if (!(days > 0)) return 0
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const deleted = this.pruneInTransaction(days)
      if (deleted > 0) this.bumpRevisionInTransaction()
      this.db.exec('COMMIT')
      return deleted
    } catch (error) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        /* 保留原始错误 */
      }
      throw error
    }
  }

  /** 不发任何网络请求（PRD §5.1-7）。 */
  health() {
    let sizeBytes = 0
    try {
      sizeBytes = statSync(this.path).size
    } catch {
      sizeBytes = 0
    }
    return {
      dbPath: this.path,
      sizeBytes,
      schemaVersion: this.schemaVersion,
      revision: this.revision(),
      ...this.counts(),
    }
  }

  close() {
    if (this.closed) return
    this.closed = true
    this.statements.clear()
    try {
      this.db.close()
    } catch {
      /* 已关闭 */
    }
  }
}
