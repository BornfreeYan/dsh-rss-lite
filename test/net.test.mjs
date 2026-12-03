import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diagnoseResolve, enrichDnsFailure, isFakeIp, isPrivateAddress, RssError } from '../src/errors.js'

test('isFakeIp：识别常见的 Fake-IP 段', () => {
  assert.equal(isFakeIp('198.18.0.1'), true)
  assert.equal(isFakeIp('198.19.255.3'), true)
  assert.equal(isFakeIp('93.184.216.34'), false)
})

test('isPrivateAddress：识别私网与回环', () => {
  assert.equal(isPrivateAddress('192.168.0.1'), true)
  assert.equal(isPrivateAddress('10.1.2.3'), true)
  assert.equal(isPrivateAddress('172.20.0.1'), true)
  assert.equal(isPrivateAddress('127.0.0.1'), true)
  assert.equal(isPrivateAddress('::1'), true)
  assert.equal(isPrivateAddress('8.8.8.8'), false)
})

test('diagnoseResolve：分类正确', async () => {
  assert.deepEqual(await diagnoseResolve('a.test', async () => '198.18.0.7'), { kind: 'fake-ip', address: '198.18.0.7' })
  assert.deepEqual(await diagnoseResolve('b.test', async () => '192.168.1.1'), { kind: 'private', address: '192.168.1.1' })
  assert.deepEqual(await diagnoseResolve('c.test', async () => '93.184.216.34'), { kind: 'ok', address: '93.184.216.34' })
  assert.deepEqual(await diagnoseResolve('d.test', async () => { throw new Error('ENOTFOUND') }), { kind: 'unknown' })
})

test('enrichDnsFailure：直连超时 + Fake-IP ⇒ 提示是 DNS 被接管（而不是网络不通）', async () => {
  const error = new RssError('timeout', '连接超时了。', '检查代理设置。')
  const enriched = await enrichDnsFailure(error, 'https://www.youtube.com/feeds/videos.xml?channel_id=x', {
    resolve: async () => '198.18.0.42',
  })
  assert.equal(enriched.code, 'timeout', '错误码不变，只补诊断')
  assert.match(enriched.hint, /Fake-IP/)
  assert.match(enriched.hint, /198\.18\.0\.42/)
  assert.match(enriched.hint, /检查代理设置/, '原有提示不能被覆盖')
})

test('enrichDnsFailure：解析到内网 ⇒ 提示 hosts/路由器劫持', async () => {
  const enriched = await enrichDnsFailure(new RssError('timeout', '超时。', ''), 'https://example.com/feed', {
    resolve: async () => '192.168.0.1',
  })
  assert.match(enriched.hint, /内网地址/)
  assert.match(enriched.hint, /192\.168\.0\.1/)
})

test('enrichDnsFailure：走代理时不做诊断（本机解析无意义）', async () => {
  let called = false
  const error = new RssError('timeout', '超时。', '原提示')
  const enriched = await enrichDnsFailure(error, 'https://example.com/feed', {
    proxyConfigured: true,
    resolve: async () => {
      called = true
      return '198.18.0.1'
    },
  })
  assert.equal(called, false)
  assert.equal(enriched, error, '原对象原样返回')
})

test('enrichDnsFailure：非网络类错误不诊断（404 与 DNS 无关）', async () => {
  let called = false
  const error = new RssError('http-404', '地址不存在。', '原提示')
  const enriched = await enrichDnsFailure(error, 'https://example.com/missing', {
    resolve: async () => {
      called = true
      return '198.18.0.1'
    },
  })
  assert.equal(called, false)
  assert.equal(enriched, error)
})

test('enrichDnsFailure：解析成功且是公网地址时保持原样', async () => {
  const error = new RssError('timeout', '超时。', '原提示')
  const enriched = await enrichDnsFailure(error, 'https://example.com/feed', {
    resolve: async () => '93.184.216.34',
  })
  assert.equal(enriched, error)
})
