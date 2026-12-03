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
  {
    to: 2,
    statements: [
      // 「上次成功抓取」与 last_checked_at 不是一回事：限流/失败时 last_checked_at
      // 会前移，但数据其实更旧了。面板要靠这一列告诉用户「内容有多陈旧」（PRD §5.3-13）。
      'ALTER TABLE sources ADD COLUMN last_success_at TEXT',
    ],
  },
  {
    to: 3,
    statements: [
      // 加 'x' 到 source_type 的白名单。SQLite 改不了 CHECK 约束，只能重建表。
      // 注意：重建期间必须关掉 foreign_keys，否则 DROP TABLE sources 会级联删掉所有 items
      // （open.js 在迁移前后显式切换这个 PRAGMA）。
      `CREATE TABLE sources_v3 (
        id              TEXT PRIMARY KEY,
        url             TEXT NOT NULL UNIQUE,
        name            TEXT NOT NULL,
        category        TEXT,
        source_type     TEXT NOT NULL DEFAULT 'auto'
                        CHECK (source_type IN ('auto','rss','atom','json','youtube','page','x')),
        enabled         INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
        network_mode    TEXT CHECK (network_mode IN ('inherit','off','system','manual','direct')),
        etag            TEXT,
        last_modified   TEXT,
        last_checked_at TEXT,
        last_success_at TEXT,
        last_status     TEXT CHECK (last_status IN ('ok','degraded','error','auth')),
        last_error_code TEXT,
        last_error_text TEXT,
        created_at      TEXT NOT NULL
      )`,
      `INSERT INTO sources_v3
         (id, url, name, category, source_type, enabled, network_mode, etag, last_modified,
          last_checked_at, last_success_at, last_status, last_error_code, last_error_text, created_at)
       SELECT id, url, name, category, source_type, enabled, network_mode, etag, last_modified,
              last_checked_at, last_success_at, last_status, last_error_code, last_error_text, created_at
         FROM sources`,
      'DROP TABLE sources',
      'ALTER TABLE sources_v3 RENAME TO sources',
      'CREATE INDEX IF NOT EXISTS idx_sources_due ON sources(enabled, last_checked_at)',
    ],
  },
  {
    to: 4,
    statements: [
      // 连续失败次数。用它算指数退避：反复失败的源不该每轮都去打（P3 稳定性）。
      'ALTER TABLE sources ADD COLUMN failures INTEGER NOT NULL DEFAULT 0',
    ],
  },
  {
    to: 5,
    statements: [
      // 摘要缓存（PRD FR-4）：同一内容第二次点「总结」不该再花钱调模型。
      // payload 存整份 JSON，字段结构随提示词演进，不拆列。
      `CREATE TABLE IF NOT EXISTS summaries (
        item_id      TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
        url          TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        level        TEXT NOT NULL CHECK (level IN ('L1','L2')),
        payload      TEXT NOT NULL,
        model        TEXT,
        degraded     TEXT,
        warnings     TEXT,
        generated_at TEXT NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS idx_summaries_url ON summaries(url)',
    ],
  },
  {
    to: 6,
    statements: [
      // 一次性清理：v1 的 P4 版本会把「模型失败的本地摘要」也写进缓存，
      // 导致临时故障被永久钉住、用户再点只会看到原文照抄。
      // 新代码不再缓存降级结果，这里把历史遗留清掉，让用户能重新生成。
      `DELETE FROM summaries WHERE COALESCE(degraded, '') <> ''`,
    ],
  },
  {
    to: 7,
    statements: [
      // 每源摘要提示词（P6b）：优先级高于全局提示词。
      `ALTER TABLE sources ADD COLUMN summarize_prompt TEXT`,
      // 面板里能改的运行期设置（模型 / 全局提示词等）。
      // 放数据库而不是回写 cordis.patch.yml：改配置要重载插件，改这里立刻生效。
      `CREATE TABLE IF NOT EXISTS settings (
        key        TEXT PRIMARY KEY,
        value      TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    ],
  },
]

export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].to

/** 连接级 PRAGMA。foreign_keys 不在这里：迁移要在关闭外键的状态下重建表，由 open.js 显式切换。 */
export const PRAGMAS = [
  'PRAGMA journal_mode = WAL',
  'PRAGMA synchronous = NORMAL',
  'PRAGMA busy_timeout = 5000',
]
