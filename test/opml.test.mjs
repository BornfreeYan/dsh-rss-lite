import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildOpml, parseOpml } from '../src/opml.js'

const OPML = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>我的订阅</title></head>
  <body>
    <outline text="科技" title="科技">
      <outline type="rss" text="Cloudflare Blog" xmlUrl="https://blog.cloudflare.com/rss/"/>
      <outline type="rss" title="MKBHD" xmlUrl="https://www.youtube.com/feeds/videos.xml?playlist_id=UULFBJycsmduvYEL83R_U4JriQ"/>
    </outline>
    <outline text="我的博客" xmlUrl="https://bornfreeyan.github.io/Blog/rss.xml"/>
    <outline text="坏地址" xmlUrl="not a url"/>
    <outline text="科技" title="科技">
      <outline type="rss" text="Cloudflare 重复" xmlUrl="https://blog.cloudflare.com/rss/?utm_source=opml"/>
    </outline>
  </body>
</opml>`

test('parseOpml：分类、嵌套与属性顺序', () => {
  const { feeds } = parseOpml(OPML)
  const byUrl = new Map(feeds.map((feed) => [feed.url, feed]))

  assert.equal(byUrl.get('https://blog.cloudflare.com/rss/').category, '科技')
  assert.equal(byUrl.get('https://blog.cloudflare.com/rss/').name, 'Cloudflare Blog')
  assert.equal(byUrl.get('https://bornfreeyan.github.io/Blog/rss.xml').category, '', '根级源没有分类')
  assert.equal(byUrl.get('https://bornfreeyan.github.io/Blog/rss.xml').name, '我的博客')
  assert.ok(
    byUrl.get('https://www.youtube.com/feeds/videos.xml?playlist_id=UULFBJycsmduvYEL83R_U4JriQ'),
    'title 属性也要能当名字',
  )
})

test('parseOpml：同一 URL 归一化后去重（utm 参数被去掉）', () => {
  const { feeds } = parseOpml(OPML)
  const cloudflare = feeds.filter((feed) => feed.url === 'https://blog.cloudflare.com/rss/')
  assert.equal(cloudflare.length, 1, 'utm_source 不同的同一地址应只保留一条')
})

test('parseOpml：非法地址进 skipped 而不是静默丢掉', () => {
  const { feeds, skipped } = parseOpml(OPML)
  assert.equal(feeds.length, 3)
  assert.equal(skipped.length, 1)
  assert.equal(skipped[0].url, 'not a url')
  assert.match(skipped[0].reason, /http/)
})

test('parseOpml：非 OPML 输入给出可读原因', () => {
  assert.match(parseOpml('<html><body>hi</body></html>').skipped[0].reason, /body/)
  assert.match(parseOpml('').skipped[0].reason, /为空/)
})

test('buildOpml 与 parseOpml 往返一致', () => {
  const sources = [
    { url: 'https://a.example.com/feed', name: 'A & B <源>', category: '科技' },
    { url: 'https://b.example.com/feed', name: 'B 源', category: '科技' },
    { url: 'https://c.example.com/feed', name: 'C 源', category: '' },
  ]
  const xml = buildOpml(sources, { title: '测试', now: 'Wed, 03 Dec 2025 00:00:00 GMT' })
  assert.match(xml, /^<\?xml/)
  assert.match(xml, /A &amp; B &lt;源&gt;/, 'XML 特殊字符要转义')

  const { feeds } = parseOpml(xml)
  assert.equal(feeds.length, 3)
  const byUrl = new Map(feeds.map((feed) => [feed.url, feed]))
  assert.equal(byUrl.get('https://a.example.com/feed').name, 'A & B <源>')
  assert.equal(byUrl.get('https://a.example.com/feed').category, '科技')
  assert.equal(byUrl.get('https://c.example.com/feed').category, '未分类')
})

test('buildOpml：空订阅也能产出合法 OPML', () => {
  const xml = buildOpml([], {})
  assert.match(xml, /<opml version="2.0">/)
  assert.deepEqual(parseOpml(xml).feeds, [])
})
