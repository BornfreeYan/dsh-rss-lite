import assert from 'node:assert/strict'
import { test } from 'node:test'
import { feedUrlFor, guessSourceType, normalizeUrl } from '../src/url.js'

test('去跟踪参数，保留业务参数', () => {
  assert.equal(
    normalizeUrl('https://example.com/post?utm_source=rss&utm_medium=feed&id=7&fbclid=abc'),
    'https://example.com/post?id=7',
  )
})

test('去掉 fragment，主机名小写', () => {
  assert.equal(normalizeUrl('https://Example.COM/A/b#section'), 'https://example.com/A/b')
})

test('默认端口不写出', () => {
  assert.equal(normalizeUrl('https://example.com:443/x'), 'https://example.com/x')
  assert.equal(normalizeUrl('http://example.com:80/x'), 'http://example.com/x')
})

test('保留末尾斜杠（语义不同）', () => {
  assert.equal(normalizeUrl('https://example.com/a/'), 'https://example.com/a/')
})

test('YouTube 三种形式统一成 watch?v=', () => {
  assert.equal(normalizeUrl('https://youtu.be/abc123DEF45?t=30'), 'https://www.youtube.com/watch?v=abc123DEF45')
  assert.equal(normalizeUrl('https://www.youtube.com/shorts/abc123DEF45'), 'https://www.youtube.com/watch?v=abc123DEF45')
  assert.equal(
    normalizeUrl('https://m.youtube.com/watch?v=abc123DEF45&t=30s&feature=share'),
    'https://www.youtube.com/watch?v=abc123DEF45',
  )
})

test('不猜 URL：非法输入返回空串', () => {
  assert.equal(normalizeUrl('not a url'), '')
  assert.equal(normalizeUrl('javascript:alert(1)'), '')
  assert.equal(normalizeUrl(''), '')
})

test('相对地址用 base 解析', () => {
  assert.equal(normalizeUrl('/post/1', 'https://example.com/feed.xml'), 'https://example.com/post/1')
})

test('feedUrlFor: channel_id 换 UULF（去掉 UC）', () => {
  const result = feedUrlFor('https://www.youtube.com/feeds/videos.xml?channel_id=UCBJycsmduvYEL83R_U4JriQ')
  assert.equal(result.url, 'https://www.youtube.com/feeds/videos.xml?playlist_id=UULFBJycsmduvYEL83R_U4JriQ')
})

test('feedUrlFor: 频道地址推导 UULF', () => {
  const result = feedUrlFor('https://www.youtube.com/channel/UCBJycsmduvYEL83R_U4JriQ')
  assert.equal(result.url, 'https://www.youtube.com/feeds/videos.xml?playlist_id=UULFBJycsmduvYEL83R_U4JriQ')
})

test('feedUrlFor: @handle 明确拒绝而不是猜（抓页面由 service 负责）', () => {
  const result = feedUrlFor('https://www.youtube.com/@mkbhd')
  assert.equal(result.url, '')
  assert.match(result.note, /channel\/UC|feeds\/videos\.xml/)
})

test('guessSourceType', () => {
  assert.equal(guessSourceType('https://www.youtube.com/feeds/videos.xml?channel_id=X'), 'youtube')
  assert.equal(guessSourceType('https://example.com/feed.json'), 'json')
  assert.equal(guessSourceType('https://example.com/feed.atom'), 'atom')
  assert.equal(guessSourceType('https://example.com/feed'), 'auto')
})
