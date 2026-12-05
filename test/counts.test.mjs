import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/db/store.js'

/**
 * P14：面板按源筛选后，其他源的未读计数不能变成 0。
 * 根因是客户端用「当前列表」算计数，而列表是被筛过的；
 * 修法是服务端整体给一份 counts.bySource。这些用例锁住那份统计。
 */
function withStore(run) {
  const dir = mkdtempSync(join(tmpdir(), 'rss-counts-'))
  const store = new Store({ dbPath: join(dir, 'rss.db') })
  try {
    return run(store)
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

test('unreadBySource：按源统计未读，且不受列表筛选影响', () => {
  withStore((store) => {
    const a = store.addSource({ url: 'https://a.example/rss', name: 'A', sourceType: 'rss' }).source
    const b = store.addSource({ url: 'https://b.example/rss', name: 'B', sourceType: 'rss' }).source
    store.upsertItems(a.id, [
      { title: 'a1', url: 'https://a.example/1', publishedAt: new Date().toISOString() },
      { title: 'a2', url: 'https://a.example/2', publishedAt: new Date().toISOString() },
      { title: 'a3', url: 'https://a.example/3', publishedAt: new Date().toISOString() },
    ], {})
    store.upsertItems(b.id, [
      { title: 'b1', url: 'https://b.example/1', publishedAt: new Date().toISOString() },
    ], {})

    assert.deepEqual(store.unreadBySource(), { [a.id]: 3, [b.id]: 1 })
    assert.equal(store.counts().unread, 4)

    // 只看 B 的列表（模拟点了一个源），整体统计仍然是 4
    const onlyB = store.listItems({ sourceId: b.id, limit: 100 })
    assert.equal(onlyB.length, 1)
    assert.equal(store.counts().unread, 4)
    assert.deepEqual(store.unreadBySource(), { [a.id]: 3, [b.id]: 1 })

    // 标记 B 唯一一条为已读：B 从统计里消失，A 不受影响
    store.markRead([onlyB[0].id], true)
    assert.deepEqual(store.unreadBySource(), { [a.id]: 3 })
    assert.equal(store.counts().unread, 3)
  })
})

test('counts：带 starred 总数（收藏视图的计数不能靠列表算）', () => {
  withStore((store) => {
    const a = store.addSource({ url: 'https://a.example/rss', name: 'A', sourceType: 'rss' }).source
    store.upsertItems(a.id, [
      { title: 'a1', url: 'https://a.example/1', publishedAt: new Date().toISOString() },
      { title: 'a2', url: 'https://a.example/2', publishedAt: new Date().toISOString() },
    ], {})
    assert.equal(store.counts().starred, 0)
    const [first] = store.listItems({ limit: 10 })
    store.setStarred(first.id, true)
    assert.equal(store.counts().starred, 1)
    assert.equal(store.counts().total, 2)
  })
})
