import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { Store } from '../src/db/store.js'
import { SCHEMA_VERSION } from '../src/db/schema.js'

/** @type {Store} */
let store
/** @type {string} */
let dir

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'rss-lite-test-'))
  store = new Store({ dbPath: join(dir, 'test.db') })
})

after(() => {
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

function recentIso(daysAgo = 0) {
  return new Date(Date.now() - daysAgo * 86_400_000).toISOString()
}

test('新建库自动建表并写入 schema 版本', () => {
  assert.equal(store.schemaVersion, SCHEMA_VERSION)
  assert.equal(store.counts().total, 0)
})

test('迁移真的加了 v2 的列（不是只改了版本号）', () => {
  const columns = store.db.prepare('PRAGMA table_info(sources)').all().map((row) => row.name)
  assert.ok(columns.includes('last_success_at'), `sources 缺 last_success_at，实际有 ${columns.join(',')}`)
})

test('添加订阅：同一 URL 不产生第二条', () => {
  const first = store.addSource({ url: 'https://a.example.com/feed', name: 'A 源' })
  assert.equal(first.created, true)
  const second = store.addSource({ url: 'https://a.example.com/feed', name: 'A 源改名' })
  assert.equal(second.created, false)
  assert.equal(store.listSources().length, 1)
  assert.equal(second.source.name, 'A 源改名')
})

test('条目去重：重复写入只算一次新增', () => {
  const source = store.listSources()[0]
  const items = [
    { title: '1', url: 'https://a.example.com/1', dedupeKey: 'k1', publishedAt: recentIso(1) },
    { title: '2', url: 'https://a.example.com/2', dedupeKey: 'k2', publishedAt: recentIso(2) },
  ]
  assert.equal(store.upsertItems(source.id, items).inserted, 2)
  assert.equal(store.upsertItems(source.id, items).inserted, 0)
  assert.equal(store.counts().total, 2)
})

test('窗口外的旧条目不插入（否则每次刷新都虚报新增）', () => {
  const source = store.listSources()[0]
  const old = [{ title: 'old', url: 'https://a.example.com/old', dedupeKey: 'o1', publishedAt: recentIso(90) }]
  const result = store.upsertItems(source.id, old, { pruneDays: 30 })
  assert.equal(result.inserted, 0)
  assert.equal(result.skippedOld, 1)
})

test('没有 URL 的条目被丢弃', () => {
  const source = store.listSources()[0]
  const result = store.upsertItems(source.id, [{ title: 'no url', url: '', dedupeKey: 'x' }])
  assert.equal(result.inserted, 0)
})

test('列表按时间倒序，缺时间回落 fetchedAt', () => {
  const source = store.listSources()[0]
  store.upsertItems(source.id, [
    { title: 'undated', url: 'https://a.example.com/undated', dedupeKey: 'u1' },
  ])
  const titles = store.listItems({ limit: 10 }).map((item) => item.title)
  assert.equal(titles[0], 'undated', '没有发布时间时用抓取时间参与排序')
})

test('已读与收藏', () => {
  const source = store.listSources()[0]
  const item = store.listItems({ limit: 1 })[0]
  assert.equal(store.markRead([item.id], true), 1)
  const reloaded = store.listItems({ limit: 10 }).find((row) => row.id === item.id)
  assert.equal(reloaded.read, true)

  const starred = store.setStarred(item.id, true)
  assert.equal(starred.starred, true)

  assert.ok(store.markAllRead() >= 0)
  assert.equal(store.counts().unread, 0)
  assert.equal(source.id, item.sourceId)
})

test('revision 随写操作单调递增', () => {
  const before = store.revision()
  store.markAllRead()
  store.addSource({ url: 'https://b.example.com/feed', name: 'B 源' })
  assert.ok(store.revision() > before)
})

test('删除订阅级联删除条目', () => {
  const source = store.listSources()[0]
  assert.ok(store.removeSource(source.id))
  assert.equal(store.listItems({ sourceId: source.id }).length, 0)
})

test('prune 不动收藏条目', () => {
  const source = store.listSources()[0]
  const inserted = store.upsertItems(source.id, [
    { title: 'starred-old', url: 'https://b.example.com/starred', dedupeKey: 's1', publishedAt: recentIso(40) },
  ], { pruneDays: 0 })
  assert.equal(inserted.inserted, 1)
  const item = store.listItems({ limit: 10 })[0]
  store.setStarred(item.id, true)
  store.prune(30)
  assert.ok(store.listItems({ limit: 10 }).some((row) => row.id === item.id), '收藏的条目不该被清理')
})

test('health 不发网络请求也能给出结论', () => {
  const health = store.health()
  assert.equal(health.schemaVersion, SCHEMA_VERSION)
  assert.ok(health.dbPath.endsWith('test.db'))
  assert.ok(health.sizeBytes > 0)
})
