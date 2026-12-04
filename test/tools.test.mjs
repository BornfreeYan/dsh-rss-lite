import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildTools } from '../src/tools.js'

/**
 * 这些用例锁定 issue #1 的修复：DSH 0.2.2-rc.5 的执行上下文里没有
 * `modelSelection`，所以必须靠 agent / 全局默认兜底，否则工具路径永远降级。
 */

function makeTools({ resolveModelSelection } = {}) {
  /** @type {any} */
  const captured = {}
  const tools = buildTools({
    store: {},
    runtime: {},
    config: {},
    resolveModelSelection,
    service: {
      async summarize(input) {
        captured.input = input
        return {
          modelSelection: input.modelSelection,
          sessionId: input.sessionId,
          summary: { tldr: 'x', points: [], quotes: [], tags: [] },
        }
      },
    },
  })
  return { tools, summarize: tools.find((tool) => tool.name === 'rsslite_summarize'), captured }
}

test('summarize：exec.modelSelection 缺失时用 agent.model.current()', async () => {
  const { summarize } = makeTools({ resolveModelSelection: () => ({ provider: 'global', model: 'g' }) })
  const value = await summarize.execute(
    { itemId: 'x' },
    { agent: { id: 'sess-1', model: { current: () => ({ provider: 'agent', model: 'a' }) } } },
  )
  assert.equal(value.modelSelection.provider, 'agent', '应优先采用该 agent 当前步骤的模型')
  assert.equal(value.modelSelection.model, 'a')
})

test('summarize：agent 上没有 model 时退回全局默认模型', async () => {
  const { summarize } = makeTools({ resolveModelSelection: () => ({ provider: 'global', model: 'g' }) })
  const value = await summarize.execute({ itemId: 'x' }, { agent: { id: 'sess-2' } })
  assert.equal(value.modelSelection.provider, 'global')
})

test('summarize：全都拿不到时为 undefined（由 service 抛 llm-unavailable）', async () => {
  const { summarize } = makeTools({})
  const value = await summarize.execute({ itemId: 'x' }, {})
  assert.equal(value.modelSelection, undefined)
})

test('summarize：sessionId 取 agent.id（契约保证存在），不依赖 agent.session', async () => {
  const { summarize } = makeTools({})
  const value = await summarize.execute({ itemId: 'x' }, { agent: { id: 'sess-9' } })
  assert.equal(value.sessionId, 'sess-9')
})

test('summarize：没有 agent 时 sessionId 为空串（由 service 填插件级 id）', async () => {
  const { summarize } = makeTools({})
  const value = await summarize.execute({ itemId: 'x' }, {})
  assert.equal(value.sessionId, '')
})

test('summarize：降级时 render 首行给出机器可读标记', async () => {
  const { summarize } = makeTools({})
  const text = summarize.output.render({}, {
    ok: true,
    summary: { tldr: '残句', points: [], quotes: [], tags: [] },
    degraded: 'local',
    warnings: ['模型不可用，已退回本地抽取式摘要：拿不到当前模型设置。'],
    fromCache: false,
    truncatedChunks: 0,
    chunkTotal: 1,
  })[0].text
  assert.match(text.split('\n')[0], /^\[DEGRADED:local\]/, 'agent 要能一眼判定这不是模型产物')
  assert.match(text, /本地摘要/)
})

test('fetch：每行带 id（否则 agent 只能靠标题配对）', () => {
  const { tools } = makeTools({})
  const fetchTool = tools.find((tool) => tool.name === 'rsslite_fetch')
  const text = fetchTool.output.render({}, {
    feed: { name: 'A' },
    inserted: 2,
    total: 9,
    items: [
      { id: 'id-1', title: 'One', url: 'https://a/1', publishedAt: '2026-12-04T00:00:00Z', excerpt: 'abc', excerptCut: true },
      { id: 'id-2', title: 'Two', url: 'https://a/2', publishedAt: '2026-12-04T00:00:00Z', excerpt: '', excerptCut: false },
    ],
  })[0].text
  assert.match(text, /id: id-1/)
  assert.match(text, /id: id-2/)
  assert.match(text, /abc…/, '截断的摘要要标出来')
  assert.match(text, /共 9 条/)
})
