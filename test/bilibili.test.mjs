import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BILIBILI_INSTANCES, bilibiliFeedUrl, bilibiliUidFromInput, parseRsshubInstances } from '../src/collect/bilibili.js'
import { stripFrontmatter, stripLeadingMetadataBlock } from '../src/client/text.js'

// ------------------------------------------------------------------ B 站

test('bilibiliUidFromInput：纯 UID 与空间地址都能认（含一两位的早期 UID）', () => {
  assert.equal(bilibiliUidFromInput('946974'), '946974')
  assert.equal(bilibiliUidFromInput('12'), '12')
  assert.equal(bilibiliUidFromInput('  https://space.bilibili.com/946974  '), '946974')
  assert.equal(bilibiliUidFromInput('https://space.bilibili.com/2'), '2')
  assert.equal(bilibiliUidFromInput('https://space.bilibili.com/946974/video?tid=0'), '946974')
  assert.equal(bilibiliUidFromInput('https://www.bilibili.com/space/12345'), '12345')
})

test('bilibiliUidFromInput：普通 RSS 地址不能被误判成 UID', () => {
  assert.equal(bilibiliUidFromInput('https://blog.cloudflare.com/rss/'), '')
  assert.equal(bilibiliUidFromInput('https://rsshub.app/bilibili/user/video/946974'), '', '镜像地址不含空间域名，不该二次解析')
  assert.equal(bilibiliUidFromInput('https://www.youtube.com/@mkbhd'), '')
  assert.equal(bilibiliUidFromInput(''), '')
})

test('bilibiliFeedUrl：拼出 RSSHub 路径且处理尾部斜杠', () => {
  assert.equal(bilibiliFeedUrl('946974', 'https://a.example'), 'https://a.example/bilibili/user/video/946974')
  assert.equal(bilibiliFeedUrl('946974', 'https://a.example///'), 'https://a.example/bilibili/user/video/946974')
})

test('实例列表非空且都是 https', () => {
  assert.ok(BILIBILI_INSTANCES.length > 0)
  for (const instance of BILIBILI_INSTANCES) assert.match(instance, /^https:\/\//)
})

test('parseRsshubInstances：多个实例按逗号/空格/换行切分', () => {
  assert.deepEqual(
    parseRsshubInstances('https://a.example, https://b.example'),
    ['https://a.example', 'https://b.example'],
  )
  assert.deepEqual(
    parseRsshubInstances('https://a.example，https://b.example\nhttps://c.example'),
    ['https://a.example', 'https://b.example', 'https://c.example'],
  )
})

test('parseRsshubInstances：去重、去尾部斜杠、丢掉非法项', () => {
  assert.deepEqual(
    parseRsshubInstances('https://a.example//, https://a.example, ftp://b.example, 随便写的'),
    ['https://a.example'],
  )
  assert.deepEqual(parseRsshubInstances(''), [])
  assert.deepEqual(parseRsshubInstances('   '), [])
})

// -------------------------------------------------------- frontmatter

test('stripFrontmatter：去掉 YAML 头', () => {
  const text = '---\nDate: 2026-12-31\nRead time: 1 min\n---\n\n正文第一段。'
  assert.equal(stripFrontmatter(text), '\n正文第一段。')
})

test('stripFrontmatter：正文里的分隔线不能被误删', () => {
  const text = '第一段\n\n---\n\n第二段'
  assert.equal(stripFrontmatter(text), text, '不在开头，原样返回')
})

test('stripFrontmatter：开头的分隔线但内容不像 key: value 时保留', () => {
  const text = '---\n这只是一句普通的话，没有冒号\n---\n正文'
  assert.equal(stripFrontmatter(text), text)
})

test('stripFrontmatter：没有 frontmatter 时原样返回', () => {
  assert.equal(stripFrontmatter('# 标题\n正文'), '# 标题\n正文')
  assert.equal(stripFrontmatter(''), '')
})

test('stripLeadingMetadataBlock：站点把 frontmatter 渲染成文本时也要去掉', () => {
  // 实测样本：分隔线与冒号都丢了
  const text = 'Date2026-12-31\n\nRead time1 min\n\nWords21\n\nCategoryEnglish\n\nTags日志\n\n> 个人的英语学习日志。'
  const stripped = stripLeadingMetadataBlock(text)
  assert.equal(stripped.trim(), '> 个人的英语学习日志。')
})

test('stripLeadingMetadataBlock：不足 3 条时不动（避免误删正文）', () => {
  const text = 'Date2026 年很特别\n\n正文开始'
  assert.equal(stripLeadingMetadataBlock(text), text)
})

test('stripLeadingMetadataBlock：普通开头完全不动', () => {
  const text = '## Backend Dev\n\n- Python\n- Go'
  assert.equal(stripLeadingMetadataBlock(text), text)
})
