import React from 'react'
import { formatTime } from './lib.js'

/**
 * 推文卡片（P9）。
 *
 * 为什么不做「正文抽取」：x.com 的帖子页是 JS 渲染的，抽取器只能拿到空壳。
 * 这里的数据来自 X 给嵌入卡片用的公开端点（全文 + 图片 + 引用推文），
 * 所以能画出接近原生的样子；取不到时才退回「打开原文」。
 *
 * @param {{ tweet: any | null, url: string, t: (key: string) => string }} props
 */
export function TweetCard({ tweet, url, t }) {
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

  const quoted = tweet.quoted
  const quotedUrl = quoted ? `https://x.com/${quoted.author}/status/${quoted.id}` : ''

  return (
    <div className="dsrl-tweet">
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

      {tweet.video ? <p className="dsrl-hint">{t('tweetVideo')}</p> : null}

      {quoted ? (
        <a className="dsrl-quote" href={quotedUrl} target="_blank" rel="noopener noreferrer">
          <div className="dsrl-quote-head">
            {quoted.name || quoted.author ? `${quoted.name}${quoted.name && quoted.author ? ' · ' : ''}${
              quoted.author ? `@${quoted.author}` : ''
            }` : t('tweetQuoted')}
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
