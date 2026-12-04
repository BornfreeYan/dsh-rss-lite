/**
 * Host 侧冒烟：用一个假 ctx 调 apply()，确认插件能装配、工具能注册、execute 能跑。
 *
 * 目的是在 `install_bundle` 之前把装配错误（拼写、注入、返回值形状）挡掉，
 * 免得在 profile 里反复装卸。
 *
 *   node scripts/smoke-host.mjs            # 不发网络：工具形状 + OPML 往返 + 自检
 *   node scripts/smoke-host.mjs --net      # 额外跑 check + add + fetch（真网络）
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, inject, name } from '../src/index.js'

const withNet = process.argv.includes('--net')
const dir = mkdtempSync(join(tmpdir(), 'rss-lite-host-'))

/** @type {Record<string, any>} */
const tools = {}
const effects = []
const logs = []

const ctx = {
  logger: {
    info: (message) => logs.push(`info: ${message}`),
    warn: (message) => logs.push(`warn: ${message}`),
  },
  get: () => undefined,
  effect(factory, label) {
    const dispose = factory()
    effects.push({ label, dispose })
  },
  inject(_names, factory) {
    factory({ logger: ctx.logger, effect: ctx.effect })
  },
  tools: {
    register(definition) {
      tools[definition.name] = definition
      return () => {
        delete tools[definition.name]
      }
    },
  },
}

console.log(`插件名：${name}  inject: ${JSON.stringify(inject)}`)
apply(ctx, {
  network: { mode: 'system' },
  storage: { dbPath: join(dir, 'rss.db') },
  items: { retentionDays: 30, excerptMaxChars: 120 },
})

const names = Object.keys(tools)
console.log(`已注册工具（${names.length}）：${names.join(', ')}`)
if (names.length !== 10) throw new Error(`期望 10 个工具，实际 ${names.length}`)
for (const toolName of names) {
  if (!toolName.startsWith('rsslite_')) throw new Error(`工具名必须带 rsslite_ 前缀：${toolName}`)
}

for (const tool of Object.values(tools)) {
  if (!tool.description) throw new Error(`${tool.name} 缺少 description`)
  if (!tool.parameters || tool.parameters.type !== 'object') throw new Error(`${tool.name} 的 parameters 不是 JSON Schema object`)
  if (typeof tool.execute !== 'function') throw new Error(`${tool.name} 缺少 execute`)
  if (!tool.output?.schema || typeof tool.output.render !== 'function') throw new Error(`${tool.name} 的 output 不完整`)
}

async function run(toolName, args) {
  const tool = tools[toolName]
  const value = await tool.execute(args ?? {}, { signal: AbortSignal.timeout(180000) })
  const blocks = tool.output.render(args ?? {}, value)
  console.log(`\n[${toolName}] ${blocks.map((block) => block.text).join('\n')}`)
  return value
}

await run('rsslite_health')
await run('rsslite_list')

// OPML 往返：导出空订阅 → 导入两条 → 再导出 → 解析回来应该还是两条
const emptyOpml = await run('rsslite_opml_export')
if (!String(emptyOpml.opml).includes('<opml version="2.0">')) throw new Error('OPML 导出格式不对')

const importOpml = `<?xml version="1.0"?><opml version="2.0"><body>
  <outline text="示例">
    <outline type="rss" text="Cloudflare" xmlUrl="https://blog.cloudflare.com/rss/"/>
    <outline type="rss" text="博客" xmlUrl="https://bornfreeyan.github.io/Blog/rss.xml"/>
  </outline>
</body></opml>`
const imported = await run('rsslite_opml_import', { opml: importOpml })
if (imported.added !== 2) throw new Error(`OPML 导入应新增 2 条，实际 ${imported.added}`)
const again = await run('rsslite_opml_import', { opml: importOpml })
if (again.added !== 0 || again.existing !== 2) throw new Error('重复导入不该产生新订阅')
const exported = await run('rsslite_opml_export')
if (exported.count !== 2) throw new Error(`导出应含 2 条，实际 ${exported.count}`)

if (withNet) {
  await run('rsslite_check', { url: 'https://blog.cloudflare.com/rss/' })
  await run('rsslite_add', { url: 'https://www.youtube.com/@mkbhd', name: 'MKBHD' })
  const fetched = await run('rsslite_fetch', { name: 'MKBHD', limit: 3 })
  if (!Array.isArray(fetched.items) || fetched.items.some((item) => !item.url)) {
    throw new Error('rsslite_fetch 必须返回带 url 的条目')
  }
  // 没接 LLM 时摘要必须降级为本地摘要，而不是抛错
  const summary = await run('rsslite_summarize', { url: 'https://blog.cloudflare.com/pq-is-still-safe/' })
  if (summary.ok !== true || summary.degraded !== 'local') {
    throw new Error(`无 LLM 时应降级为本地摘要，实际 degraded=${JSON.stringify(summary.degraded)}`)
  }
  await run('rsslite_remove', { name: 'MKBHD' })
}

for (const effect of effects.reverse()) {
  if (typeof effect.dispose === 'function') effect.dispose()
}

console.log('\n日志：', logs.join(' | '))
rmSync(dir, { recursive: true, force: true })
console.log('\nHost 冒烟通过。')
