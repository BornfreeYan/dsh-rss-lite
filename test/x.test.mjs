import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isRateLimited,
  parseFxProfile,
  parseFxTweet,
  parseSyndicationTweets,
  syndicationUrl,
  tweetUrl,
  tweetsToItems,
  xHandleFromInput,
  tweetIdFromUrl,
  tweetResultUrl,
  parseTweetResult,
  xRsshubUrl,
} from '../src/collect/x.js'

/** 按已知结构手工构造的 fixture（不是抓来的页面：抓取端点限流，见 DESIGN §13.7）。 */
function page(entries) {
  const data = { props: { pageProps: { timeline: { entries } } } }
  return `<html><head></head><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></body></html>`
}

const TWEET = {
  type: 'tweet',
  content: {
    tweet: {
      id_str: '1867000000000000001',
      full_text: 'New video is up.  First look at the studio.',
      created_at: 'Mon Dec 01 10:00:00 +0000 2025',
      user: { screen_name: 'mkbhd' },
      entities: { media: [{ type: 'photo' }] },
    },
  },
}

test('xHandleFromInput：多种写法归一', () => {
  assert.equal(xHandleFromInput('https://x.com/mkbhd').handle, 'mkbhd')
  assert.equal(xHandleFromInput('https://twitter.com/mkbhd').handle, 'mkbhd')
  assert.equal(xHandleFromInput('https://x.com/mkbhd/status/123').handle, 'mkbhd')
  assert.equal(xHandleFromInput('https://www.x.com/mkbhd/').handle, 'mkbhd')
  assert.equal(xHandleFromInput('@mkbhd').handle, 'mkbhd')
  assert.equal(xHandleFromInput('mkbhd').handle, 'mkbhd')
})

test('xHandleFromInput：站点自身路径与非法输入返回 null', () => {
  assert.equal(xHandleFromInput('https://x.com/home'), null)
  assert.equal(xHandleFromInput('https://x.com/i/flow/login'), null)
  assert.equal(xHandleFromInput('https://x.com/search?q=hi'), null)
  assert.equal(xHandleFromInput('https://example.com/mkbhd'), null)
  assert.equal(xHandleFromInput('not a handle at all!'), null)
  assert.equal(xHandleFromInput('this_handle_is_way_too_long'), null)
})

test('统一 URL：profile 与 tweet', () => {
  assert.equal(xHandleFromInput('@mkbhd').url, 'https://x.com/mkbhd')
  assert.equal(tweetUrl('mkbhd', '1867000000000000001'), 'https://x.com/mkbhd/status/1867000000000000001')
  assert.match(syndicationUrl('mkbhd'), /showReplies=false/)
})

test('parseSyndicationTweets：走已知路径', () => {
  const { tweets, error } = parseSyndicationTweets(page([TWEET]), 'mkbhd')
  assert.equal(error, undefined)
  assert.equal(tweets.length, 1)
  assert.equal(tweets[0].id, '1867000000000000001')
  assert.equal(tweets[0].author, 'mkbhd')
  assert.match(tweets[0].createdAt, /^2025-12-01T10:00:00/)
})

test('parseSyndicationTweets：过滤掉别人的推文（转推不算该账号更新）', () => {
  const other = JSON.parse(JSON.stringify(TWEET))
  other.content.tweet.id_str = '1867000000000000002'
  other.content.tweet.user.screen_name = 'someoneelse'
  const { tweets } = parseSyndicationTweets(page([TWEET, other]), 'mkbhd')
  assert.equal(tweets.length, 1)
  assert.equal(tweets[0].id, '1867000000000000001')
})

test('parseSyndicationTweets：结构变了也能靠深搜捞回来', () => {
  const data = { props: { pageProps: { somethingRenamed: { nodes: [TWEET.content.tweet] } } } }
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`
  const { tweets } = parseSyndicationTweets(html, 'mkbhd')
  assert.equal(tweets.length, 1, '主路径失效时应退回深搜')
})

test('parseSyndicationTweets：没有 __NEXT_DATA__ 时给明确错误', () => {
  const { tweets, error } = parseSyndicationTweets('<html><body>verify you are human</body></html>', 'mkbhd')
  assert.equal(tweets.length, 0)
  assert.match(error, /__NEXT_DATA__/)
})

test('isRateLimited：429 与文本两种形态', () => {
  assert.equal(isRateLimited(429, ''), true)
  assert.equal(isRateLimited(200, 'Rate limit exceeded\n'), true)
  assert.equal(isRateLimited(200, '<html>ok</html>'), false)
})

test('tweetsToItems：URL、去重键、摘要', () => {
  const items = tweetsToItems(
    [{ id: '1867000000000000001', text: 'New video is up.\n\nFirst look at the studio.', createdAt: '2025-12-01T10:00:00.000Z', author: 'mkbhd' }],
    { handle: 'mkbhd', excerptMaxChars: 60 },
  )
  assert.equal(items.length, 1)
  assert.equal(items[0].url, 'https://x.com/mkbhd/status/1867000000000000001')
  assert.equal(items[0].dedupeKey, '1867000000000000001')
  assert.equal(items[0].author, '@mkbhd')
  assert.equal(items[0].excerpt, 'New video is up. First look at the studio.')
})

test('parseFxProfile：正常与异常响应', () => {
  const body = JSON.stringify({ code: 200, user: { screen_name: 'MKBHD', name: 'Marques Brownlee' } })
  assert.deepEqual(parseFxProfile(body), { exists: true, name: 'Marques Brownlee' })
  assert.deepEqual(parseFxProfile('{"code":404,"message":"NOT_FOUND"}'), { exists: false, name: '' })
  assert.deepEqual(parseFxProfile('<html>'), { exists: false, name: '' })
})

test('xRsshubUrl：拼出实例上的 twitter 路由，容忍尾部斜杠', () => {
  assert.equal(
    xRsshubUrl('https://rsshub.example/', 'OpenAI'),
    'https://rsshub.example/twitter/user/OpenAI',
  )
  assert.equal(
    xRsshubUrl('https://rsshub.example', 'a_b'),
    'https://rsshub.example/twitter/user/a_b',
  )
})
test('tweetIdFromUrl：各种推文地址形态', () => {
  assert.equal(tweetIdFromUrl('https://x.com/a/status/2128718626572390496'), '2128718626572390496')
  assert.equal(tweetIdFromUrl('https://twitter.com/a/status/2128718626572390496/photo/1'), '2128718626572390496')
  assert.equal(tweetIdFromUrl('https://x.com/a'), '')
  assert.equal(tweetIdFromUrl(''), '')
})

test('parseTweetResult：图片、引用推文都归一出来', () => {
  const tweet = parseTweetResult({
    id_str: '111',
    text: '主推文',
    user: { screen_name: 'a', name: 'A' },
    mediaDetails: [{ type: 'photo', media_url_https: 'https://pbs.twimg.com/media/x.jpg' }],
    quoted_tweet: {
      id_str: '222',
      text: '被引用的推文',
      user: { screen_name: 'b', name: 'B' },
      photos: [{ url: 'https://pbs.twimg.com/media/y.jpg' }],
    },
  })
  assert.equal(tweet.id, '111')
  assert.equal(tweet.author, 'a')
  assert.deepEqual(tweet.photos, ['https://pbs.twimg.com/media/x.jpg'])
  assert.equal(tweet.quoted.id, '222')
  assert.equal(tweet.quoted.author, 'b')
  assert.deepEqual(tweet.quoted.photos, ['https://pbs.twimg.com/media/y.jpg'])
})

test('parseTweetResult：缺字段/坏数据返回 null，不抛错', () => {
  assert.equal(parseTweetResult(null), null)
  assert.equal(parseTweetResult({}), null)
  assert.equal(parseTweetResult({ id_str: '1' }), null, '没有正文不算一条推文')
})
test('parseTweetResult：视频带封面与时长', () => {
  const tweet = parseTweetResult({
    id_str: '333',
    text: '看这个视频',
    user: { screen_name: 'v' },
    mediaDetails: [{ type: 'video', media_url_https: 'https://pbs.twimg.com/poster.jpg' }],
    video: { poster: 'https://pbs.twimg.com/poster.jpg', durationMs: 35349 },
  })
  assert.equal(tweet.video, true)
  assert.equal(tweet.videoPoster, 'https://pbs.twimg.com/poster.jpg')
  assert.equal(tweet.videoDurationMs, 35349)
  assert.deepEqual(tweet.photos, [], '视频不算图片')
})

test('parseTweetResult：长文被截断时打标记', () => {
  const long = parseTweetResult({ id_str: '444', text: '很长很长的一段内容… https://t.co/abc', user: { screen_name: 'x' } })
  assert.equal(long.truncated, true)
  const normal = parseTweetResult({ id_str: '555', text: '正常推文 https://t.co/abc', user: { screen_name: 'x' } })
  assert.equal(normal.truncated, false, '普通带链接的推文不能被误判')
})
test('parseFxTweet：图片、视频、引用、长文标记都归一', () => {
  const tweet = parseFxTweet({
    tweet: {
      id: '999',
      text: '正文',
      is_note_tweet: false,
      created_at: 'Mon Dec 21 02:01:13 +0000 2026',
      author: { screen_name: 'a', name: 'A' },
      media: {
        photos: [{ url: 'https://pbs.twimg.com/media/p1.jpg' }],
        videos: [{ url: 'https://video.twimg.com/v.mp4', thumbnail_url: 'https://pbs.twimg.com/t.jpg', duration: 35 }],
      },
      quote: { id: '888', text: '被引用', author: { screen_name: 'b', name: 'B' }, media: { photos: [] } },
    },
  })
  assert.equal(tweet.id, '999')
  assert.equal(tweet.author, 'a')
  assert.deepEqual(tweet.photos, ['https://pbs.twimg.com/media/p1.jpg'])
  assert.equal(tweet.video, true)
  assert.equal(tweet.videoPoster, 'https://pbs.twimg.com/t.jpg')
  assert.equal(tweet.videoDurationMs, 35000)
  assert.equal(tweet.quoted.id, '888')
  assert.equal(tweet.quoted.author, 'b')
  assert.equal(tweet.truncated, false)
})

test('parseFxTweet：is_note_tweet 视为长文；空正文（已删除）返回 null', () => {
  const note = parseFxTweet({ tweet: { id: '1', text: '很长', is_note_tweet: true, author: {} } })
  assert.equal(note.truncated, true)
  assert.equal(parseFxTweet({ tweet: { id: '2', text: '' } }), null)
  assert.equal(parseFxTweet(null), null)
})