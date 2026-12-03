/**
 * 去重浸泡测试：用真实订阅源连续刷新 N 次，证明「重复抓取不产生重复条目」。
 *
 * PRD §5.1-6 要求「连续运行 7 天不产生重复条目」，那是时间维度的验收，跑不了。
 * 这个脚本用次数换时间：同一源连续刷新 20 次，只要第 2 次起新增恒为 0，
 * 就证明去重与窗口过滤是幂等的（真出问题时它会一直涨）。
 *
 *   node scripts/soak.mjs                          # 默认源，20 轮
 *   node scripts/soak.mjs --url <feed> --cycles 30
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveConfig } from '../src/config.js'
import { Store } from '../src/db/store.js'
import { NetworkRuntime } from '../src/net/dispatcher.js'
import { RssService } from '../src/service.js'

function readArgs(argv) {
  /** @type {Record<string, string>} */
  const out = {}
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const next = argv[index + 1]
    out[key] = next && !next.startsWith('--') ? (index += 1, next) : 'true'
  }
  return out
}

const args = readArgs(process.argv.slice(2))
const url = args.url ?? 'https://blog.cloudflare.com/rss/'
const cycles = Math.min(Math.max(Number(args.cycles) || 20, 2), 100)

const config = resolveConfig({ network: { mode: 'system' }, items: { retentionDays: 30 } })
const dir = mkdtempSync(join(tmpdir(), 'rss-lite-soak-'))
const store = new Store({ dbPath: join(dir, 'rss.db') })
const runtime = new NetworkRuntime(config.network)
const service = new RssService({ store, runtime, config })

console.log(`源：${url}`)
console.log(`轮数：${cycles}`)

const added = await service.addSubscription({ url })
console.log(`首次添加：新增 ${added.itemCount} 条，source=${added.source.id}\n`)

let totalInserted = added.itemCount
let violations = 0
const started = Date.now()

for (let cycle = 1; cycle <= cycles; cycle += 1) {
  const result = await service.refresh({ sourceId: added.source.id })
  const one = result.results[0] ?? { inserted: 0, status: 'error' }
  totalInserted += one.inserted ?? 0

  const stable = store.counts().total
  const flag = (one.inserted ?? 0) === 0 ? 'ok' : '新增'
  if ((one.inserted ?? 0) > 0) violations += 1
  console.log(
    `#${String(cycle).padStart(2, '0')}  status=${one.status}  inserted=${one.inserted ?? 0}  ` +
      `累计条目=${stable}  ${flag}${one.notModified ? '  (304)' : ''}`,
  )
}

const elapsed = ((Date.now() - started) / 1000).toFixed(1)
const counts = store.counts()

console.log(`\n用时 ${elapsed}s，最终条目 ${counts.total}（未读 ${counts.unread}），累计新增 ${totalInserted}`)

store.close()
await runtime.close()
rmSync(dir, { recursive: true, force: true })

if (violations > 0) {
  console.log(`\n❌ ${violations} 轮出现「新增」——源本身可能真的更新了，或去重坏了。`)
  process.exitCode = 1
} else {
  console.log('\n✅ 首次之后每一轮新增都是 0：去重与窗口过滤是幂等的。')
}
