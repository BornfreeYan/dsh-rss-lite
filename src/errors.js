/**
 * 错误分类：把网络/解析失败翻译成**可执行**的提示。
 *
 * 设计要点（见 docs/adr/0002-network-layer.md）：
 *   HTTP 404 / 非 XML  ⇒ 网络层是通的，问题在地址。
 *   CONNECT 超时       ⇒ 才是网络层问题。
 * dsh-rss 把这两件事混成「检查网络与代理」，所以它误导用户。
 *
 * @module dsh-rss-lite/errors
 */

/** @typedef {'proxy-refused'|'proxy-timeout'|'dns-timeout'|'dns-fail'|'fake-ip'|'dns-private'|'tls'|'socket'|'timeout'|'too-large'|'not-feed'|'auth'|'http-404'|'http-4xx'|'http-5xx'|'rate-limited'|'x-structure'|'parse'|'extract-empty'|'transcript-missing'|'transcript-parse'|'llm-unavailable'|'llm-failed'|'internal'} ErrorCode */

export class RssError extends Error {
  /**
   * @param {ErrorCode} code
   * @param {string} message 面向用户的话
   * @param {string} [hint] 下一步怎么做
   * @param {{ cause?: unknown }} [options]
   */
  constructor(code, message, hint = '', options = {}) {
    super(message, options)
    this.name = 'RssError'
    this.code = code
    this.hint = hint
  }

  toJSON() {
    return { code: this.code, message: this.message, hint: this.hint }
  }
}

const TLS_CODES = new Set([
  'CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'ERR_TLS_CERT_ALTNAME_INVALID', 'ERR_SSL_WRONG_VERSION_NUMBER',
])

/** 沿 cause 链收集所有 code / errno。undici 常把真实原因埋在 cause 里。 */
function collectCodes(error) {
  const codes = new Set()
  /** @type {unknown} */
  let cursor = error
  for (let depth = 0; cursor && depth < 6; depth += 1) {
    if (typeof cursor === 'object') {
      const any = /** @type {any} */ (cursor)
      if (typeof any.code === 'string') codes.add(any.code)
      if (typeof any.errno === 'string') codes.add(any.errno)
      if (Array.isArray(any.errors)) {
        for (const inner of any.errors) {
          if (inner && typeof inner.code === 'string') codes.add(inner.code)
        }
      }
      cursor = any.cause
    } else break
  }
  return codes
}

function firstMatch(codes, candidates) {
  for (const code of candidates) if (codes.has(code)) return code
  return undefined
}

/**
 * 把抓取阶段抛出的任意异常翻译成 RssError。
 * @param {unknown} error
 * @param {{ proxyConfigured?: boolean, aborted?: boolean }} [options]
 * @returns {RssError}
 */
export function classifyFetchError(error, options = {}) {
  if (error instanceof RssError) return error
  const { proxyConfigured = false, aborted = false } = options
  const codes = collectCodes(error)
  const message = error instanceof Error ? error.message : String(error)

  if (aborted) {
    return new RssError('timeout', '抓取超时，已中止。', '可以在配置里调大 network.timeoutMs，或检查代理是否在正常转发。', { cause: error })
  }

  const tls = firstMatch(codes, [...TLS_CODES])
  if (tls) {
    return new RssError('tls', `TLS 握手失败（${tls}）。`, '证书或中间人问题：确认代理没有做 TLS 拦截，或检查系统时间。', { cause: error })
  }

  if (codes.has('UND_ERR_CONNECT_TIMEOUT') || codes.has('ETIMEDOUT')) {
    return proxyConfigured
      ? new RssError('proxy-timeout', '连不上目标：代理隧道建立失败。', '代理在跑但连不通目标。检查 Clash 的规则/节点，或换一个节点再试。', { cause: error })
      : new RssError(
          'dns-timeout',
          '直连超时：很可能是本机 DNS 被污染，解析到了假地址。',
          '改用代理模式（network.mode: system 或 manual）。本插件的代理只发域名、不 pin IP，这正是为这种情况设计的。',
          { cause: error },
        )
  }

  if (codes.has('ECONNREFUSED')) {
    return proxyConfigured
      ? new RssError('proxy-refused', '代理端口拒绝连接。', '代理没开或端口不对。确认代理监听地址（系统代理为 127.0.0.1:7890）与实际一致。', { cause: error })
      : new RssError('dns-fail', '连接被拒绝。', '目标主动拒绝连接，通常是地址写错或该站点要求特定 Host。', { cause: error })
  }

  if (codes.has('ENOTFOUND') || codes.has('EAI_AGAIN')) {
    return new RssError('dns-fail', '域名解析失败。', '检查地址拼写；若直连境外站点失败，改用代理模式。', { cause: error })
  }

  if (codes.has('UND_ERR_HEADERS_TIMEOUT') || codes.has('UND_ERR_BODY_TIMEOUT')) {
    return new RssError('timeout', '目标迟迟不返回数据。', '源站可能很慢或已挂，稍后重试。', { cause: error })
  }

  if (codes.has('UND_ERR_SOCKET')) {
    return new RssError('socket', '连接中途被关闭。', '代理或目标提前断开了连接，重试通常能解决。', { cause: error })
  }

  return new RssError('internal', `抓取失败：${message}`, '这类错误没有明确归类，请把这条消息连同订阅地址一起反馈。', { cause: error })
}

/** @param {string} address */
export function isFakeIp(address) {
  return /^198\.1[89]\./.test(address) || /^198\.18\./.test(address)
}

/** @param {string} address */
export function isPrivateAddress(address) {
  if (address.includes(':')) {
    return address === '::1' || /^f[cd]/i.test(address) || /^fe80:/i.test(address)
  }
  const parts = address.split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false
  const [a, b] = parts
  if (a === 10 || a === 127 || a === 0) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 169 && b === 254) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}

/**
 * 直连失败后做一次解析，判断是不是「被污染 / Fake-IP / 私网」。
 * 只在直连模式调用：走代理时本机解析结果无关紧要。
 *
 * @param {string} hostname
 * @param {(host: string) => Promise<string>} lookup 注入以便单测
 * @returns {Promise<{ kind: 'ok'|'fake-ip'|'private'|'unknown', address?: string }>}
 */
export async function diagnoseResolve(hostname, lookup) {
  let address
  try {
    address = await lookup(hostname)
  } catch {
    return { kind: 'unknown' }
  }
  if (!address) return { kind: 'unknown' }
  if (isFakeIp(address)) return { kind: 'fake-ip', address }
  if (isPrivateAddress(address)) return { kind: 'private', address }
  return { kind: 'ok', address }
}

/** 把分类结果换成给用户看的一句话（用于 rsslite_add / 面板错误行）。 */
export function describeError(error) {
  if (!(error instanceof RssError)) {
    return { code: 'internal', message: error instanceof Error ? error.message : String(error), hint: '' }
  }
  return { code: error.code, message: error.message, hint: error.hint }
}

/** 默认解析器：只取第一条 A/AAAA 记录。 */
async function defaultResolve(hostname) {
  const { lookup } = await import('node:dns/promises')
  const result = await lookup(hostname)
  return result.address
}

/**
 * 直连失败后补一次 DNS 诊断，把「连接超时」升级成能定位病因的话。
 *
 * 为什么值得做：DNS 污染与网络不通对用户是**两种完全不同的处置**——
 * 前者该开代理，后者该查路由器。只报「连接超时」等于把两者混为一谈，
 * 这正是当初批评 dsh-rss 的那个毛病（见 ADR-0002）。
 *
 * @param {RssError} error
 * @param {string} url
 * @param {{ proxyConfigured?: boolean, resolve?: (host: string) => Promise<string> }} [options]
 * @returns {Promise<RssError>}
 */
export async function enrichDnsFailure(error, url, options = {}) {
  // 走代理时本机解析结果无关紧要，不做无谓的查询
  if (options.proxyConfigured) return error
  if (!(error instanceof RssError)) return error
  if (!['timeout', 'dns-fail', 'socket', 'proxy-timeout'].includes(error.code)) return error

  let hostname
  try {
    hostname = new URL(url).hostname
  } catch {
    return error
  }

  const probe = await diagnoseResolve(hostname, options.resolve ?? defaultResolve)
  if (probe.kind !== 'fake-ip' && probe.kind !== 'private') return error

  const extra =
    probe.kind === 'fake-ip'
      ? `诊断：${hostname} 被解析到 ${probe.address}（Fake-IP 段），说明本机 DNS 被代理软件接管或已污染。开启系统代理，或把 network.mode 设为 system 后重试。`
      : `诊断：${hostname} 被解析到内网地址 ${probe.address}，可能被 hosts 或路由器劫持。`

  return new RssError(error.code, error.message, [error.hint, extra].filter(Boolean).join(' '), {
    cause: error.cause,
  })
}
