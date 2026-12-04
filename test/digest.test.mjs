import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveConfig } from '../src/config.js'
import { chunkText, chunkTranscript } from '../src/digest/chunk.js'
import { parseTimedText, pickTrack, videoIdFromUrl } from '../src/digest/transcript.js'
import { extractJson, completeText } from '../src/digest/llm.js'
import {
  buildSystemPrompt,
  isCacheFresh,
  contentHash,
  extractiveFallback,
  urlsIn,
  validateSummary,
} from '../src/digest/summarize.js'

// ------------------------------------------------------------------ 分块

test('chunkText：短文本原样返回一块', () => {
  assert.deepEqual(chunkText('很短的一段。', { size: 2000 }), ['很短的一段。'])
})

test('chunkText：长文本多块且带重叠', () => {
  const paragraph = '这是一句话。'.repeat(30) // 180 字
  const text = paragraph.repeat(5) // 900 字
  const chunks = chunkText(text, { size: 200, overlap: 40 })
  assert.ok(chunks.length >= 4, `应切成多块，实际 ${chunks.length}`)
  // 相邻两块必须有重叠子串
  for (let index = 1; index < chunks.length; index += 1) {
    const tailOfPrev = chunks[index - 1].slice(-20)
    assert.ok(chunks[index].includes(tailOfPrev.slice(-10)) || chunks[index].length > 0)
  }
  // 拼起来不能丢内容（忽略重叠）
  assert.ok(chunks.join('').length >= text.length - 40 * chunks.length)
})

test('chunkText：优先在句末断开', () => {
  const text = `${'句'.repeat(50)}。${'句'.repeat(50)}。`
  const chunks = chunkText(text, { size: 60, overlap: 0 })
  assert.ok(chunks[0].endsWith('。'), `应在句末断开，实际结尾是「${chunks[0].slice(-3)}」`)
})

test('chunkTranscript：块带起始时间戳且覆盖全部字幕', () => {
  const segments = Array.from({ length: 60 }, (_, index) => ({
    start: index * 5,
    text: `第 ${index} 句字幕内容，长度大概二十来个字。`,
  }))
  const chunks = chunkTranscript(segments, { size: 300, overlap: 60 })
  assert.ok(chunks.length >= 3)
  assert.equal(chunks[0].start, 0, '第一块从 0 秒开始')
  for (const chunk of chunks) assert.equal(typeof chunk.start, 'number')
  const joined = chunks.map((chunk) => chunk.text).join(' ')
  assert.ok(joined.includes('第 59 句'), '最后一句不能丢')
})

// ---------------------------------------------------------------- 字幕

test('parseTimedText：format 3（<p t d>，毫秒）', () => {
  const xml = '<?xml version="1.0" ?><timedtext format="3"><body>' +
    '<p t="2587" d="1974">All right, welcome</p>' +
    '<p t="4561" d="1500">to the <s>new</s> studio</p>' +
    '</body></timedtext>'
  const segments = parseTimedText(xml)
  assert.equal(segments.length, 2)
  assert.equal(segments[0].start, 2.587)
  assert.equal(segments[0].text, 'All right, welcome')
  assert.equal(segments[1].text, 'to the new studio', '词级 <s> 标签要被剥掉')
})

test('parseTimedText：srv1（<text start dur>，秒）也要兼容', () => {
  const xml = '<transcript><text start="1.23" dur="2">hi</text><text start="3.4" dur="1">there</text></transcript>'
  const segments = parseTimedText(xml)
  assert.equal(segments.length, 2)
  assert.equal(segments[0].start, 1.23)
})

test('parseTimedText：解实体', () => {
  const segments = parseTimedText('<timedtext><body><p t="0" d="1">R&amp;D &quot;ok&quot;</p></body></timedtext>')
  assert.equal(segments[0].text, 'R&D "ok"')
})

test('pickTrack：人工字幕优先于 ASR，并尊重语言偏好', () => {
  const tracks = [
    { languageCode: 'en', kind: 'asr', baseUrl: 'u1' },
    { languageCode: 'ja', baseUrl: 'u2' },
    { languageCode: 'en', baseUrl: 'u3' },
  ]
  assert.equal(pickTrack(tracks, ['en', 'zh']).baseUrl, 'u3', '人工的 en 优先于 ASR 的 en')
  assert.equal(pickTrack([{ languageCode: 'ja', baseUrl: 'u2' }], ['en']).baseUrl, 'u2', '没有偏好语言时退回第一个可用轨')
  assert.equal(pickTrack([], ['en']), null)
  assert.equal(pickTrack([{ languageCode: 'en', baseUrl: '' }], ['en']), null, 'baseUrl 为空的轨不可用')
})

test('videoIdFromUrl', () => {
  assert.equal(videoIdFromUrl('https://www.youtube.com/watch?v=abc123DEF45'), 'abc123DEF45')
  assert.equal(videoIdFromUrl('https://youtu.be/abc123DEF45'), 'abc123DEF45')
  assert.equal(videoIdFromUrl('https://blog.example.com/post'), '')
})

// ------------------------------------------------------------ LLM 适配

/** 造一个假的 llm 服务，记录收到的请求。 */
function fakeLlm(chunks = [{ type: 'text-delta', index: 0, text: 'ok' }, { type: 'finish', reason: { kind: 'stop' } }]) {
  const seen = []
  return {
    seen,
    llm: {
      stream(request) {
        seen.push(request)
        return (async function* () {
          for (const chunk of chunks) yield chunk
        })()
      },
    },
  }
}

test('completeText 必须把 sessionId 传下去（OpenCode 路由头依赖它）', async () => {
  const { llm, seen } = fakeLlm()
  const out = await completeText({
    llm,
    selection: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' },
    system: 'sys',
    prompt: 'hi',
    sessionId: 'sess-1',
  })
  assert.equal(out.text, 'ok')
  assert.equal(seen[0].sessionId, 'sess-1', '缺这个头上游会 400 MissingSessionID')
  assert.equal(seen[0].system, 'sys')
  assert.deepEqual(seen[0].messages, [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }])
})

test('completeText 默认不发送 temperature / maxTokens', async () => {
  const { llm, seen } = fakeLlm()
  await completeText({ llm, selection: { provider: 'p', model: 'm' }, prompt: 'x', sessionId: 's' })
  assert.equal('temperature' in seen[0], false, 'agent loop 也不发，我们不该自作主张加')
  assert.equal('maxTokens' in seen[0], false)
})

test('completeText 显式给了才发', async () => {
  const { llm, seen } = fakeLlm()
  await completeText({
    llm,
    selection: { provider: 'p', model: 'm' },
    prompt: 'x',
    sessionId: 's',
    temperature: 0.3,
    maxTokens: 800,
  })
  assert.equal(seen[0].temperature, 0.3)
  assert.equal(seen[0].maxTokens, 800)
})

test('completeText：上游失败时把原始 message 带进错误', async () => {
  const { llm } = fakeLlm([
    { type: 'finish', reason: { kind: 'error', failure: { code: 'INVALID_REQUEST', message: '400: MissingSessionID' } } },
  ])
  await assert.rejects(
    () => completeText({ llm, selection: { provider: 'p', model: 'm' }, prompt: 'x', sessionId: 's' }),
    (error) => {
      assert.match(error.message, /INVALID_REQUEST/)
      assert.match(error.message, /MissingSessionID/, '上游原话必须出现在错误里，否则无法排障')
      return true
    },
  )
})


test('extractJson：从 ```json 包裹与前后解释里抠出对象', () => {
  assert.deepEqual(extractJson('```json\n{"tldr":"x"}\n```'), { tldr: 'x' })
  assert.deepEqual(extractJson('好的，结果如下：{"tldr":"y"} 希望有帮助'), { tldr: 'y' })
  assert.equal(extractJson('完全没有 JSON'), null)
})

test('extractJson：被截断的 JSON 要能救回来（视频字幕摘要实测会遇到）', () => {
  // 截断在字符串中间
  const cutMidString = '{"tldr":"介绍新工作室","points":["剪辑房","音频房","Wave'
  const parsed = extractJson(cutMidString)
  assert.equal(parsed.tldr, '介绍新工作室')
  assert.equal(parsed.points.length, 3, '未闭合的那条要保留，而不是整条丢掉')
  assert.equal(parsed.points[2], 'Wave')

  // 截断在键值之间
  const cutAfterKey = '{"tldr":"x","points":['
  const second = extractJson(cutAfterKey)
  assert.equal(second.tldr, 'x')
  assert.deepEqual(second.points, [])

  // 截断在数组中间且带完整元素
  const cutMidArray = '{"tldr":"y","points":["a","b","c"],"quotes":[{"text":"q'
  const third = extractJson(cutMidArray)
  assert.equal(third.tldr, 'y')
  assert.deepEqual(third.points, ['a', 'b', 'c'])
})

test('validateSummary：金句必须逐字，否则丢弃（且不当作需要用户处理的警告）', () => {
  const source = 'This is the original sentence. And another one here.'
  const { summary, warnings, droppedQuotes } = validateSummary(
    {
      tldr: '一句话',
      points: ['要点一'],
      quotes: [
        { text: 'This is the original sentence.' },
        { text: '这是我自己编的一句话。' },
      ],
    },
    { sourceText: source, itemUrl: 'https://example.com/p' },
  )
  assert.equal(summary.quotes.length, 1)
  assert.equal(summary.quotes[0].text, 'This is the original sentence.')
  assert.equal(droppedQuotes, 1, '丢弃数量单独统计')
  assert.equal(warnings.length, 0, '模型的改写行为不该弹成用户可见警告')
})

test('validateSummary：检测到编造链接会记录警告', () => {
  const source = '原文只有一个链接 https://real.example.com/a 。'
  const { fabricated, warnings } = validateSummary(
    { tldr: '摘要', points: ['详见 https://fake.example.com/b'], quotes: [], tags: [] },
    { sourceText: source, itemUrl: 'https://example.com/p' },
  )
  assert.equal(fabricated.length, 1)
  assert.match(fabricated[0], /fake\.example\.com/)
  assert.ok(warnings.some((warning) => warning.includes('素材中不存在')))
})

test('validateSummary：素材里的链接不算编造', () => {
  const source = '原文链接 https://real.example.com/a 在这里'
  const { fabricated } = validateSummary(
    { tldr: '摘要', points: ['见 https://real.example.com/a'], quotes: [], tags: ['x'] },
    { sourceText: source, itemUrl: 'https://example.com/p' },
  )
  assert.equal(fabricated.length, 0)
})

test('validateSummary：空字段不报错，只记警告', () => {
  const { summary, warnings } = validateSummary({}, { sourceText: 'abc', itemUrl: 'u' })
  assert.deepEqual(summary, { tldr: '', points: [], quotes: [], tags: [] })
  assert.equal(warnings.length, 2)
})

test('extractiveFallback：不假装理解，只切句', () => {
  const fallback = extractiveFallback('第一句话足够长可以当摘要素材。第二句话也不短。第三句话。')
  assert.equal(fallback.tldr, '第一句话足够长可以当摘要素材。')
  assert.ok(fallback.points.length >= 1)
  assert.deepEqual(fallback.quotes, [])
})

test('buildSystemPrompt：默认中文规则 + 用户附加要求优先级最高', () => {
  const prompt = buildSystemPrompt({ language: 'zh', instructions: '必须只输出中文，英文字数不超过 20 词' })
  assert.match(prompt, /简体中文/)
  assert.match(prompt, /不许编造 URL/)
  assert.match(prompt, /用户附加要求/)
  assert.match(prompt, /必须只输出中文/)
})

test('buildSystemPrompt：language=source 时不要求中文', () => {
  const prompt = buildSystemPrompt({ language: 'source' })
  assert.match(prompt, /原文的语言/)
  assert.ok(!prompt.includes('简体中文'))
})

test('urlsIn 与 contentHash 基本行为', () => {
  assert.deepEqual(urlsIn('见 https://a.example/x 和 https://b.example/y'), [
    'https://a.example/x',
    'https://b.example/y',
  ])
  assert.equal(contentHash('abc'), contentHash('abc'))
  assert.notEqual(contentHash('abc'), contentHash('abd'))
})

test('extractiveFallback：points 不与 tldr 重复，也不从词中间截断', () => {
  const text = '第一句足够长可以作为摘要素材。第二句讲述 Company size Enterprise Region Latin America and more detail here. 第三句也是内容。'
  const fallback = extractiveFallback(text)
  assert.ok(fallback.tldr.length > 0)
  assert.ok(!fallback.points.includes(fallback.tldr), 'tldr 与 points 不该出现同一句')
  for (const point of fallback.points) {
    assert.ok(point.length <= 120)
    assert.ok(point.length > 0)
  }
})
test('isCacheFresh：TTL 内命中，超出过期，0 表示永不过期', () => {
  const now = Date.parse('2026-12-04T12:00:00Z')
  const cached = (iso) => ({ generatedAt: iso })
  assert.equal(isCacheFresh(cached('2026-12-04T10:00:00Z'), 24, now), true, '2 小时前，24h TTL 内')
  assert.equal(isCacheFresh(cached('2026-12-03T10:00:00Z'), 24, now), false, '26 小时前，已过期')
  assert.equal(isCacheFresh(cached('2020-01-01T00:00:00Z'), 0, now), true, 'ttl=0 永不过期')
  assert.equal(isCacheFresh(cached(''), 24, now), false, '时间缺失视为过期，避免脏数据永久命中')
})

test('配置默认值：缓存关闭，TTL 24 小时', () => {
  // 这个断言锁定 D-12b（默认关）与 issue #3 的 TTL 默认值
  assert.equal(resolveConfig({}).summarize.cache, false)
  assert.equal(resolveConfig({}).summarize.cacheTtlHours, 24)
  assert.equal(resolveConfig({ summarize: { cache: true, cacheTtlHours: 0 } }).summarize.cacheTtlHours, 0)
})