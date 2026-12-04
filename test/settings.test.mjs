import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveConfig } from '../src/config.js'
import { Store } from '../src/db/store.js'
import { RssService } from '../src/service.js'

/** 需要数据库但不发网络请求的设置类用例（P8）。 */
function withService(run) {
  const dir = mkdtempSync(join(tmpdir(), 'rss-settings-'))
  const store = new Store({ dbPath: join(dir, 'rss.db') })
  const service = new RssService({ store, runtime: null, config: resolveConfig({}), getLlm: () => null })
  try {
    return run({ store, service })
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

test('自动刷新：默认关闭，默认间隔 1 天', () => {
  withService(({ service }) => {
    const settings = service.settings()
    assert.equal(settings.autoRefresh, false)
    assert.equal(settings.refreshIntervalMinutes, 1440)
  })
})

test('自动刷新：开启与间隔能落库并读回', () => {
  withService(({ service }) => {
    service.saveSettings({ autoRefresh: true, refreshIntervalMinutes: 360 })
    const settings = service.settings()
    assert.equal(settings.autoRefresh, true)
    assert.equal(settings.refreshIntervalMinutes, 360)

    service.saveSettings({ autoRefresh: false })
    assert.equal(service.settings().autoRefresh, false)
    assert.equal(service.settings().refreshIntervalMinutes, 360, '只改开关不该丢间隔')
  })
})

test('自动刷新：只接受面板上的四档间隔', () => {
  withService(({ service }) => {
    for (const minutes of [60, 360, 720, 1440]) {
      service.saveSettings({ refreshIntervalMinutes: minutes })
      assert.equal(service.settings().refreshIntervalMinutes, minutes)
    }
    assert.throws(() => service.saveSettings({ refreshIntervalMinutes: 30 }), /1 小时|6 小时|12 小时|1 天/)
    assert.throws(() => service.saveSettings({ refreshIntervalMinutes: 4320 }), /1 小时|6 小时|12 小时|1 天/)
  })
})

test('列表栏宽度与 RSSHub 多实例：设置层仍正常', () => {
  withService(({ service }) => {
    service.saveSettings({ listWidth: 520, rsshubBase: 'https://a.example, https://b.example' })
    const settings = service.settings()
    assert.equal(settings.listWidth, 520)
    assert.equal(settings.rsshubBase, 'https://a.example,https://b.example')
  })
})
