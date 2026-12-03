import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  channelIdFromPlaylist,
  isGenericYouTubeTitle,
  parseChannelPage,
  resolveYouTube,
  uploadsPlaylistId,
  youtubeFeedUrl,
} from '../src/collect/youtube.js'

const CHANNEL_ID = 'UCBJycsmduvYEL83R_U4JriQ'
const PLAYLIST_ID = 'UULFBJycsmduvYEL83R_U4JriQ'

const PAGE = `<!doctype html><html><head>
<meta property="og:title" content="MKBHD">
<link rel="canonical" href="https://www.youtube.com/channel/${CHANNEL_ID}">
</head><body>
<script>var data = {"channelId":"${CHANNEL_ID}","author":"MKBHD"};</script>
</body></html>`

test('频道 ID → UULF 只去掉 UC 两个字符', () => {
  assert.equal(uploadsPlaylistId(CHANNEL_ID), PLAYLIST_ID)
  assert.equal(uploadsPlaylistId('UCabc'), 'UULFabc', '不要按长度裁剪')
})

test('UULF 播放列表 ID → 频道 ID（可反推）', () => {
  assert.equal(channelIdFromPlaylist(PLAYLIST_ID), CHANNEL_ID)
  assert.equal(channelIdFromPlaylist('PL1234567890'), '', '非 UULF 播放列表不反推')
})

test('通用播放列表标题识别（Videos 之类不能当频道名）', () => {
  assert.equal(isGenericYouTubeTitle('Videos'), true)
  assert.equal(isGenericYouTubeTitle('  uploads '), true)
  assert.equal(isGenericYouTubeTitle('MKBHD'), false)
})

test('parseChannelPage 取 channelId 与频道名', () => {
  const page = parseChannelPage(PAGE)
  assert.equal(page.channelId, CHANNEL_ID)
  assert.equal(page.channelName, 'MKBHD')
})

test('parseChannelPage 去掉标题里的 " - YouTube" 后缀', () => {
  const html = `<meta content="Some Channel - YouTube" property="og:title">`
  assert.equal(parseChannelPage(html).channelName, 'Some Channel')
})

test('parseChannelPage 属性顺序无关（content 在前）', () => {
  const html = `<meta content="Inverted" property="og:title">`
  assert.equal(parseChannelPage(html).channelName, 'Inverted')
})

test('parseChannelPage 什么也没有时返回空值而不是抛错', () => {
  assert.deepEqual(parseChannelPage('<html></html>'), { channelId: '', channelName: '' })
})

test('/channel/UC… 不需要抓页面也能解析（wantName=false）', async () => {
  let called = 0
  const result = await resolveYouTube(`https://www.youtube.com/channel/${CHANNEL_ID}`, {
    fetchHtml: async () => {
      called += 1
      return PAGE
    },
    wantName: false,
  })
  assert.equal(result.feedUrl, youtubeFeedUrl(PLAYLIST_ID))
  assert.equal(result.channelId, CHANNEL_ID)
  assert.equal(called, 0, 'wantName=false 时不该发额外请求')
})

test('/channel/UC… wantName=true 时抓页面取真名', async () => {
  const result = await resolveYouTube(`https://www.youtube.com/channel/${CHANNEL_ID}`, {
    fetchHtml: async () => PAGE,
    wantName: true,
  })
  assert.equal(result.channelName, 'MKBHD')
})

test('@handle 抓页面解析出 channelId 再推导 feed', async () => {
  const result = await resolveYouTube('https://www.youtube.com/@mkbhd', {
    fetchHtml: async (url) => {
      assert.match(url, /@mkbhd/)
      return PAGE
    },
  })
  assert.equal(result.channelId, CHANNEL_ID)
  assert.equal(result.channelName, 'MKBHD')
  assert.equal(result.feedUrl, youtubeFeedUrl(PLAYLIST_ID))
  assert.match(result.note, /UULF/)
})

test('@handle 解析不出 ID 时给可执行建议，而不是抛错', async () => {
  const result = await resolveYouTube('https://www.youtube.com/@nobody', {
    fetchHtml: async () => '<html><head></head><body>no channel here</body></html>',
  })
  assert.equal(result.feedUrl, '')
  assert.match(result.note, /channel\/UC|feeds\/videos\.xml/)
})

test('@handle 抓取失败时也给出替代方案', async () => {
  const result = await resolveYouTube('https://www.youtube.com/@broken', {
    fetchHtml: async () => {
      throw new Error('boom')
    },
  })
  assert.equal(result.feedUrl, '')
  assert.match(result.note, /失败/)
})

test('feeds/videos.xml?channel_id= 自动换 UULF', async () => {
  const result = await resolveYouTube(`https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`, {
    wantName: false,
  })
  assert.equal(result.feedUrl, youtubeFeedUrl(PLAYLIST_ID))
  assert.equal(result.channelId, CHANNEL_ID)
})

test('feeds/videos.xml?playlist_id= 原样保留并反推频道', async () => {
  const result = await resolveYouTube(`https://www.youtube.com/feeds/videos.xml?playlist_id=${PLAYLIST_ID}`, {
    wantName: false,
  })
  assert.equal(result.feedUrl, youtubeFeedUrl(PLAYLIST_ID))
  assert.equal(result.channelId, CHANNEL_ID)
})

test('缺少参数时明确说明缺什么', async () => {
  const result = await resolveYouTube('https://www.youtube.com/feeds/videos.xml')
  assert.equal(result.feedUrl, '')
  assert.match(result.note, /channel_id|playlist_id/)
})

test('非 YouTube 地址返回 null，交给通用流程', async () => {
  assert.equal(await resolveYouTube('https://blog.example.com/rss/'), null)
  assert.equal(await resolveYouTube('not a url'), null)
})
