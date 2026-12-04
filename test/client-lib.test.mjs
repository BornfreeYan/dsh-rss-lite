import assert from 'node:assert/strict'
import test from 'node:test'
import { formatTime } from '../src/client/time.js'

/** 这一组锁定 P9 的黑屏 bug：formatTime 少了翻译函数就必须自己兜住。 */

test('formatTime：不传 t 也不抛错（曾经导致整个面板黑屏）', () => {
  const now = new Date().toISOString()
  assert.doesNotThrow(() => formatTime(now))
  assert.equal(typeof formatTime(now), 'string')
  assert.equal(formatTime(now), '刚刚', '一分钟内应给出「刚刚」')

  const tenMinutesAgo = new Date(Date.now() - 10 * 60_000).toISOString()
  assert.equal(formatTime(tenMinutesAgo), '10 分钟前')
})

test('formatTime：非法/缺失时间返回兜底文案，不抛错', () => {
  assert.equal(formatTime(undefined), '时间未知')
  assert.equal(formatTime(''), '时间未知')
  assert.equal(formatTime('不是时间'), '时间未知')
})

test('formatTime：传了 t 就用 t 的文案', () => {
  const dict = { now: 'just now', minutesAgo: '{n} min ago' }
  const t = (key) => dict[key] ?? key
  assert.equal(formatTime(new Date().toISOString(), t), 'just now')
  assert.equal(formatTime(new Date(Date.now() - 5 * 60_000).toISOString(), t), '5 min ago')
})

test('formatTime：超过一周显示日期', () => {
  const old = new Date(Date.now() - 30 * 86_400_000)
  const text = formatTime(old.toISOString())
  assert.match(text, /^\d{4}-\d{2}-\d{2}$/)
})
