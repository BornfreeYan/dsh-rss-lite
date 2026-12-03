import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BILIBILI_INSTANCES, bilibiliFeedUrl, bilibiliUidFromInput } from '../src/collect/bilibili.js'
import { stripFrontmatter } from '../src/client/text.js'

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
