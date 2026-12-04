import React from 'react'
import { formatTime } from './time.js'

/** 把毫秒格式化成 1:05 / 12:03。 */
function formatDuration(ms) {
  const total = Math.round(Number(ms) / 1000)
  if (!Number.isFinite(total) || total <= 0) return ''
  const minutes = Math.floor(total / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return `${minutes}:${seconds}`
}

/**
 * 推文卡片（P9 / P11）。
 *
 * 为什么不做「正文抽取」：x.com 的帖子页是 JS 渲染的，抽取器只能拿到空壳。
 * 这里的数据来自 X 给嵌入卡片用的公开端点（全文 + 图片 + 视频封面 + 引用推文）。
 *
 * 三条边界：
 *  1. 视频不内嵌播放——只给封面、时长和「在 X 上观看」。X 主要给 HLS(m3u8)，
 *     浏览器原生放不了；虽然偶尔有 mp4，也不值得为一个阅读器引播放器。
 *  2. 被 X 截断的长文半截不展示——直接引导去原文，避免把半句话当成全文。
 *  3. 纯转推没有自己的正文，标题上的 `RT @某人:` 由调用方传进来，这里只做标注。
 *
 * @param {{ tweet: any | null, url: string, retweetedBy?: string, t: (key: string) => string }} props
 */
export function TweetCard({ tweet, url, retweetedBy = '', t }) {
  if (!tweet) {
    return (
      <div className="dsrl-center">
        <h3>{t('tweetUnavailable')}</h3>
        <a className="dsrl-btn" href={url} target="_blank" rel="noopener noreferrer">
          {t('openOriginal')}
        </a>
      </div>
    )
  }

  // 长文/长贴被截断：本界面不展示半截内容
  if (tweet.truncated) {
    return (
      <div className="dsrl-center">
        <h3>{t('tweetTruncated')}</h3>
        <p className="dsrl-hint">{t('tweetTruncatedHint')}</p>
        <a className="dsrl-btn dsrl-btn-primary" href={url} target="_blank" rel="noopener noreferrer">
          {t('openOriginal')}
        </a>
      </div>
    )
  }

  const quoted = tweet.quoted
  const quotedUrl = quoted ? `https://x.com/${quoted.author}/status/${quoted.id}` : ''
  const duration = formatDuration(tweet.videoDurationMs)

  return (
    <div className="dsrl-tweet">
      {retweetedBy ? (
        <div className="dsrl-tweet-retweeted">{t('tweetRetweeted').replace('{name}', retweetedBy)}</div>
      ) : null}

      <div className="dsrl-tweet-head">
        <span className="dsrl-tweet-name">{tweet.name || tweet.author || 'X'}</span>
        {tweet.author ? <span className="dsrl-tweet-handle">@{tweet.author}</span> : null}
        {tweet.createdAt ? <span className="dsrl-tweet-time">{formatTime(tweet.createdAt, t)}</span> : null}
        <a className="dsrl-btn" href={url} target="_blank" rel="noopener noreferrer">
          {t('tweetOnX')}
        </a>
      </div>

      {tweet.text ? <p className="dsrl-tweet-text">{tweet.text}</p> : null}

      {tweet.photos.map((src) => (
        <img
          key={src}
          className="dsrl-tweet-photo"
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
        />
      ))}

      {/* 视频：封面 + 时长 + 去 X 观看（不内嵌播放器） */}
      {tweet.video ? (
        <a className="dsrl-tweet-video" href={url} target="_blank" rel="noopener noreferrer">
          {tweet.videoPoster ? (
            <img src={tweet.videoPoster} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
          ) : null}
          <span className="dsrl-tweet-video-play">
            ▶ {t('tweetWatchVideo')}
            {duration ? ` · ${duration}` : ''}
          </span>
        </a>
      ) : null}

      {quoted ? (
        <a className="dsrl-quote" href={quotedUrl} target="_blank" rel="noopener noreferrer">
          <div className="dsrl-quote-head">
            {quoted.name || quoted.author
              ? `${quoted.name}${quoted.name && quoted.author ? ' · ' : ''}${quoted.author ? `@${quoted.author}` : ''}`
              : t('tweetQuoted')}
          </div>
          {quoted.text ? <p className="dsrl-quote-text">{quoted.text}</p> : null}
          {quoted.photos.length > 0 ? (
            <img
              className="dsrl-quote-photo"
              src={quoted.photos[0]}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
            />
          ) : null}
        </a>
      ) : null}
    </div>
  )
}
