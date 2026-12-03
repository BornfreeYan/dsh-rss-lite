/**
 * 端到端验证：真网络 → 真解析 → 真落库。
 *
 * 用法：
 *   node scripts/verify.mjs                      # 默认用几个公开源
 *   node scripts/verify.mjs --url <feed-url>     # 只验一个
 *   node scripts/verify.mjs --mode off           # 强制直连（用来复现 DNS 污染）
 *
 * 这是 P1 的人工验收脚本，不参与单测（单测不许联网）。
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveConfig } from '../src/config.js'
import { Store } from '../src/db/store.js'
import { NetworkRuntime } from '../src/net/dispatcher.js'
import { RssService } from '../src/service.js'

const DEFAULTS = [
  'https://www.youtube.com/feeds/videos.xml?playlist_id=UULFBJycsmduvYEL83R_U4JriQ',
  'https://blog.cloudflare.com/rss/',
]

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
const urls = args.url ? [args.url] : DEFAULTS
const mode = args.mode ?? 'system'

const config = resolveConfig({
  network: { mode },
  items: { retentionDays: 30, excerptMaxChars: 120 },
})

const dir = mkdtempSync(join(tmpdir(), 'rss-lite-verify-'))
const store = new Store({ dbPath: join(dir, 'rss.db') })
const runtime = new NetworkRuntime(config.network)
const service = new RssService({ store, runtime, config })

console.log(`数据库：${store.path}`)
await runtime.beginCycle()
console.log('网络：', JSON.stringify(runtime.describe('inherit')))
console.log('')

let failures = 0
for (const url of urls) {
  console.log(`--- ${url}`)
  try {
    const result = await service.addSubscription({ url })
    console.log(`  添加：${result.created ? '新增' : '已存在'}  《${result.source.name}》  类型 ${result.kind ?? '?'}  新增 ${result.itemCount} 条`)
    if (result.note) console.log(`  备注：${result.note}`)

    const refreshed = await service.refresh({ sourceId: result.source.id })
    const one = refreshed.results[0]
    console.log(`  抓取：status=${one.status} inserted=${one.inserted}${one.notModified ? ' (304 未变更)' : ''}`)
    if (one.error) {
      // degraded 是「源可达但这次没数据」（如 X 限流），不算失败；error 才是失败
      const hardFailure = one.status === 'error'
      if (hardFailure) failures += 1
      console.log(`  ${hardFailure ? '错误' : '降级'}：${one.error.code} — ${one.error.message}`)
      console.log(`  建议：${one.error.hint}`)
    }
  } catch (error) {
    failures += 1
    console.log(`  失败：${error.code ?? 'internal'} — ${error.message}`)
    if (error.hint) console.log(`  建议：${error.hint}`)
  }

  const items = store.listItems({ limit: 3 })
  for (const item of items) {
    console.log(`  · ${item.title.slice(0, 60)}`)
    console.log(`    ${item.url}`)
    console.log(`    ${(item.excerpt || '(无摘要)').slice(0, 70)}${item.excerptCut ? ' …[已截断]' : ''}`)
  }
  console.log('')
}

const counts = store.counts()
console.log(`合计：订阅 ${counts.sources}，条目 ${counts.total}，未读 ${counts.unread}，revision ${store.revision()}`)

store.close()
await runtime.close()
rmSync(dir, { recursive: true, force: true })

if (failures > 0) {
  console.log(`\n有 ${failures} 个源失败。`)
  process.exitCode = 1
} else {
  console.log('\n全部通过。')
}
