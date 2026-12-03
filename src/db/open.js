/**
 * 打开数据库：路径解析、PRAGMA、迁移。
 *
 * 用 Node 内置 node:sqlite（零依赖）。见 docs/adr/0001-storage-and-codebase.md。
 * 探测放在模块顶层：不支持时插件行直接 failed 并给出人话，而不是「装了但没数据」。
 *
 * @module dsh-rss-lite/db/open
 */

import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { MIGRATIONS, PRAGMAS, SCHEMA_VERSION } from './schema.js'

const require = createRequire(import.meta.url)

/** @type {typeof import('node:sqlite')} */
let sqlite
try {
  sqlite = require('node:sqlite')
} catch {
  throw new Error(
    `dsh-rss-lite 依赖 Node 内置模块 node:sqlite，当前 Node ${process.version} 不支持。` +
      '请使用 Node ^22.19.0 或 >=24.0.0（见 package.json 的 engines）。',
  )
}

/** DSH 数据根目录：与 storage-json 的 root（$DSH_HOME/storages）同一个地方。 */
export function dshHome() {
  const fromEnv = String(process.env.DSH_HOME ?? '').trim()
  return fromEnv !== '' ? fromEnv : join(homedir(), '.dsh')
}

/**
 * @param {string} [configured] 配置里显式指定的路径；空串表示用默认位置
 * @returns {string}
 */
export function resolveDbPath(configured) {
  const text = String(configured ?? '').trim()
  if (text !== '') {
    const expanded = text.startsWith('~') ? join(homedir(), text.slice(1)) : text
    return isAbsolute(expanded) ? expanded : resolve(expanded)
  }
  return join(dshHome(), 'storages', 'rss-lite', 'rss.db')
}

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {number} 迁移后的版本
 */
function migrate(db) {
  // meta 必须先于版本查询存在，否则全新库读 schema_version 会直接报 no such table
  db.exec(
    'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID',
  )
  const current = Number(
    db.prepare('SELECT value FROM meta WHERE key = ?').get('schema_version')?.value ?? 0,
  )

  for (const migration of MIGRATIONS) {
    if (migration.to <= current) continue
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const statement of migration.statements) db.exec(statement)
      db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
        'schema_version',
        String(migration.to),
      )
      db.exec('COMMIT')
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {
        /* 回滚失败时保留原始错误 */
      }
      throw error
    }
  }

  return SCHEMA_VERSION
}

/**
 * @param {{ dbPath?: string }} [config]
 * @returns {{ db: import('node:sqlite').DatabaseSync, path: string, version: number }}
 */
export function openDatabase(config = {}) {
  const path = resolveDbPath(config.dbPath)
  mkdirSync(dirname(path), { recursive: true })

  const db = new sqlite.DatabaseSync(path)
  for (const pragma of PRAGMAS) db.exec(pragma)

  // 迁移期间必须关外键：重建 sources 的 DROP TABLE 会级联删掉 items。
  // PRAGMA 在事务内无效，所以只能在 migrate() 外面切换，跑完立刻恢复。
  db.exec('PRAGMA foreign_keys = OFF')
  let version
  try {
    version = migrate(db)
  } finally {
    db.exec('PRAGMA foreign_keys = ON')
  }

  return { db, path, version }
}
