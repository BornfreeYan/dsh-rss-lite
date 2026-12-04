import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detectFeedKind, makeExcerpt, parseFeed, stripHtml } from '../src/collect/parse.js'

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>示例博客</title>
  <description>一个示例源</description>
  <item>
    <title>第一篇</title>
    <link>https://blog.example.com/first?utm_source=rss</link>
    <guid isPermaLink="true">https://blog.example.com/first</guid>
    <pubDate>Tue, 02 Dec 2025 10:00:00 GMT</pubDate>
    <description><![CDATA[<p>这是第一段的摘要。</p>]]></description>
    <dc:creator>张三</dc:creator>
  </item>
  <item>
    <title>第二篇</title>
    <link>https://blog.example.com/second</link>
    <pubDate>Wed, 03 Dec 2025 11:00:00 GMT</pubDate>
  </item>
</channel></rss>`

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <title>某频道</title>
  <entry>
    <id>yt:video:abc123DEF45</id>
    <yt:videoId>abc123DEF45</yt:videoId>
    <title>视频标题</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=abc123DEF45&amp;t=1"/>
    <published>2025-12-01T08:00:00+00:00</published>
    <author><name>某 UP</name></author>
    <media:group><media:description>视频简介在这里。</media:description></media:group>
  </entry>
</feed>`

const JSONFEED = JSON.stringify({
  version: 'https://jsonfeed.org/version/1.1',
  title: 'JSON 源',
  home_page_url: 'https://j.example.com',
  items: [
    {
      id: '1',
      url: 'https://j.example.com/p/1?utm_campaign=x',
      title: 'JSON 条目',
      content_text: '这里是正文文本。',
      date_published: '2025-11-30T00:00:00Z',
      authors: [{ name: '李四' }],
    },
    { id: '2', url: 'https://j.example.com/p/2', title: '第二条', summary: '摘要二' },
  ],
})

test('detectFeedKind', () => {
  assert.equal(detectFeedKind(RSS), 'rss')
  assert.equal(detectFeedKind(ATOM), 'atom')
  assert.equal(detectFeedKind(JSONFEED), 'json')
  assert.equal(detectFeedKind('<!doctype html><html><body>hi</body></html>', 'text/html'), 'unknown')
  assert.equal(detectFeedKind('\uFEFF<?xml version="1.0"?><rss version="2.0"></rss>'), 'rss')
})

test('stripHtml 去标签、解实体、折叠空白', () => {
  assert.equal(stripHtml('<p>你好&nbsp;世界</p><script>x()</script>'), '你好 世界')
  assert.equal(stripHtml('a<br/>b'), 'a b')
})

test('makeExcerpt：短文本不截断', () => {
  const result = makeExcerpt('短短一句', 120)
  assert.deepEqual(result, { excerpt: '短短一句', cut: false })
})

test('makeExcerpt：长文本在句末截断并标记', () => {
  const result = makeExcerpt('第一句话。第二句话。第三句话。第四句话。第五句话。', 20)
  assert.equal(result.cut, true)
  assert.ok(result.excerpt.endsWith('。'), '应该在句末断开，而不是劈成半个词')
  assert.ok(result.excerpt.length <= 20)
})

test('makeExcerpt：有 20 字下限，避免截出半个词', () => {
  const result = makeExcerpt('第一句话。第二句话。第三句话。第四句话。', 1)
  assert.equal(result.cut, false, '20 字以内不截断')
})

test('makeExcerpt：空输入不产出占位符', () => {
  assert.deepEqual(makeExcerpt('<div></div>', 120), { excerpt: '', cut: false })
})

test('解析 RSS 2.0', () => {
  const feed = parseFeed(RSS, { contentType: 'application/rss+xml' })
  assert.equal(feed.kind, 'rss')
  assert.equal(feed.title, '示例博客')
  assert.equal(feed.items.length, 2)

  const first = feed.items[0]
  assert.equal(first.url, 'https://blog.example.com/first', '必须去掉 utm_ 参数')
  assert.equal(first.dedupeKey, 'https://blog.example.com/first')
  assert.equal(first.excerpt, '这是第一段的摘要。')
  assert.equal(first.author, '张三')
  assert.equal(first.publishedAt, '2025-12-02T10:00:00.000Z')
})

test('解析 Atom 并优先用 yt:videoId 生成规范 URL', () => {
  const feed = parseFeed(ATOM, { contentType: 'application/atom+xml' })
  assert.equal(feed.kind, 'atom')
  assert.equal(feed.items.length, 1)
  assert.equal(feed.items[0].url, 'https://www.youtube.com/watch?v=abc123DEF45')
  assert.equal(feed.items[0].author, '某 UP')
  assert.equal(feed.items[0].excerpt, '视频简介在这里。')
})

test('解析 JSON Feed', () => {
  const feed = parseFeed(JSONFEED, { contentType: 'application/feed+json' })
  assert.equal(feed.kind, 'json')
  assert.equal(feed.items.length, 2)
  assert.equal(feed.items[0].url, 'https://j.example.com/p/1')
  assert.equal(feed.items[0].author, '李四')
})

test('解析不出 feed 时报 not-feed，而不是给空数组', () => {
  assert.throws(
    () => parseFeed('<html><head><title>x</title></head></html>', { contentType: 'text/html' }),
    (error) => error.code === 'not-feed',
  )
})

test('没有 URL 的条目被丢弃（不产出只能点不能跳的条目）', () => {
  const feed = parseFeed(
    '<rss version="2.0"><channel><title>t</title><item><title>无链接</title></item></channel></rss>',
  )
  assert.equal(feed.items.length, 0)
})

test('makeExcerpt：没有句末标点时按词边界截断，不切断单词（issue #2-2）', () => {
  const text = 'Company size Enterprise Region Latin America Industry Technology Products API code repositories and how usage varies across regions while keeping legal judgment'
  const { excerpt, cut } = makeExcerpt(text, 60)
  assert.equal(cut, true)
  assert.ok(excerpt.length <= 60)
  assert.ok(!/\s$/.test(excerpt), '结尾不该留空格')
  // 截断点必须是完整单词：下一个字符应是空格或结尾
  const rest = text.slice(excerpt.length)
  assert.ok(rest === '' || rest.startsWith(' '), `不该切在单词中间：${JSON.stringify(excerpt.slice(-12))}`)
})

test('makeExcerpt：中文没有空格时按字切（本来就没有词边界问题）', () => {
  const text = '这是一段没有任何句号的连续中文内容用来测试硬截断行为是否正常并且不应该抛错'
  const { excerpt, cut } = makeExcerpt(text, 20)
  assert.equal(cut, true)
  assert.equal(excerpt.length, 20)
})