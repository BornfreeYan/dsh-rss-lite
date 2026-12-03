/**
 * 数据库 schema 与迁移。
 *
 * 迁移框架第一天就要有：加字段是迟早的事，而用户库里的数据不能丢。
 * 每步迁移在一个事务里跑，失败即回滚，schema_version 不前进。
 *
 * @module dsh-rss-lite/db/schema
 */

/** @type {{ to: number, statements: string[] }[]} */
export const MIGRATIONS = [
  {
    to: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      ) WITHOUT ROWID`,

      `CREATE TABLE IF NOT EXISTS sources (
        id              TEXT PRIMARY KEY,
        url             TEXT NOT NULL UNIQUE,
        name            TEXT NOT NULL,
        category        TEXT,
        source_type     TEXT NOT NULL DEFAULT 'auto'
                        CHECK (source_type IN ('auto','rss','atom','json','youtube','page')),
        enabled         INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
        network_mode    TEXT CHECK (network_mode IN ('inherit','off','system','manual','direct')),
        etag            TEXT,
        last_modified   TEXT,
        last_checked_at TEXT,
        last_status     TEXT CHECK (last_status IN ('ok','degraded','error','auth')),
        last_error_code TEXT,
        last_error_text TEXT,
        created_at      TEXT NOT NULL
      )`,

      `CREATE INDEX IF NOT EXISTS idx_sources_due ON sources(enabled, last_checked_at)`,

      `CREATE TABLE IF NOT EXISTS items (
        id           TEXT PRIMARY KEY,
        source_id    TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
        dedupe_key   TEXT NOT NULL,
        title        TEXT NOT NULL,
        url          TEXT NOT NULL,
        author       TEXT,
        published_at TEXT,
        excerpt      TEXT,
        excerpt_cut  INTEGER NOT NULL DEFAULT 0 CHECK (excerpt_cut IN (0,1)),
        read         INTEGER NOT NULL DEFAULT 0 CHECK (read IN (0,1)),
        starred      INTEGER NOT NULL DEFAULT 0 CHECK (starred IN (0,1)),
        fetched_at   TEXT NOT NULL
      )`,

      `CREATE UNIQUE INDEX IF NOT EXISTS idx_items_dedupe ON items(source_id, dedupe_key)`,

      `CREATE INDEX IF NOT EXISTS idx_items_timeline
        ON items(COALESCE(published_at, fetched_at) DESC)`,

      `CREATE INDEX IF NOT EXISTS idx_items_unread
        ON items(read, COALESCE(published_at, fetched_at) DESC)`,
    ],
  },
]

export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].to

export const PRAGMAS = [
  'PRAGMA journal_mode = WAL',
  'PRAGMA synchronous = NORMAL',
  'PRAGMA foreign_keys = ON',
  'PRAGMA busy_timeout = 5000',
]
