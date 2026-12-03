/**
 * 网络调度器：全局模式 + 每源覆盖 → undici Dispatcher。
 *
 * ⚠️ 本文件是本插件的立项理由，改动前先读 docs/adr/0002-network-layer.md：
 *    走代理时只把域名交给代理（CONNECT hostname），**永远不传 addresses/lookup/connect
 *    去覆盖解析结果**。dsh-rss 正是因为在 CONNECT 里钉了本地解析出的 IP，
 *    在本机 DNS 被污染时必然超时。
 *
 * @module dsh-rss-lite/net/dispatcher
 */

import { Agent, ProxyAgent } from 'undici'
import { proxyUrlFromEnv, readSystemProxy } from './system-proxy.js'

/** @typedef {'off'|'system'|'manual'|'direct'|'inherit'} NetworkMode */

export class NetworkRuntime {
  /**
   * @param {{ mode: NetworkMode, proxyUrl: string, timeoutMs: number, pinDns: boolean, userAgent: string }} config
   */
  constructor(config) {
    this.config = config
    /** @type {Map<string, import('undici').Dispatcher>} */
    this.pool = new Map()
    /** @type {{ enabled: boolean, url: string, server: string, source: string }|null} */
    this.systemInfo = null
  }

  /**
   * 每个抓取周期开始时调用一次：重读系统代理。
   * 这样用户在 Clash 里开关代理后，下一次刷新自动生效，无需重启 DSH（PRD §5.1-8）。
   */
  async beginCycle() {
    if (this.config.mode === 'system' || this.pool.size === 0) {
      this.systemInfo = await readSystemProxy()
    }
    return this.systemInfo
  }

  /**
   * 解析某个源实际使用的策略。
   * @param {NetworkMode} [sourceMode]
   * @returns {{ kind: 'direct'|'proxy', uri?: string, source: string }}
   */
  resolvePolicy(sourceMode = 'inherit') {
    const mode = !sourceMode || sourceMode === 'inherit' ? this.config.mode : sourceMode

    if (mode === 'off' || mode === 'direct') return { kind: 'direct', source: mode }

    if (mode === 'manual') {
      const uri = String(this.config.proxyUrl ?? '').trim()
      if (uri !== '') return { kind: 'proxy', uri, source: 'manual' }
      const fallback = proxyUrlFromEnv()
      if (fallback !== '') return { kind: 'proxy', uri: fallback, source: 'manual-empty-env' }
      return { kind: 'direct', source: 'manual-empty' }
    }

    // system
    const info = this.systemInfo
    if (info?.enabled && info.url) return { kind: 'proxy', uri: info.url, source: info.source }
    const envUrl = proxyUrlFromEnv()
    if (envUrl !== '') return { kind: 'proxy', uri: envUrl, source: 'env' }
    return { kind: 'direct', source: 'system-none' }
  }

  /**
   * @param {NetworkMode} [sourceMode]
   * @returns {import('undici').Dispatcher}
   */
  dispatcherFor(sourceMode = 'inherit') {
    const policy = this.resolvePolicy(sourceMode)
    const key = `${policy.kind}|${policy.uri ?? ''}`
    const cached = this.pool.get(key)
    if (cached) return cached

    const dispatcher = policy.kind === 'proxy'
      ? new ProxyAgent({ uri: /** @type {string} */ (policy.uri), proxyTunnel: true })
      : new Agent({ connect: { timeout: this.config.timeoutMs } })

    this.pool.set(key, dispatcher)
    // 只留最近几个，避免代理地址频繁变化时泄漏连接池
    if (this.pool.size > 6) {
      const oldestKey = this.pool.keys().next().value
      if (oldestKey !== undefined && oldestKey !== key) {
        const oldest = this.pool.get(oldestKey)
        this.pool.delete(oldestKey)
        void oldest?.close?.()
      }
    }
    return dispatcher
  }

  /** 给 rsslite_health / 面板展示用（不含任何凭据）。 */
  describe(sourceMode = 'inherit') {
    const policy = this.resolvePolicy(sourceMode)
    return {
      requestedMode: !sourceMode || sourceMode === 'inherit' ? this.config.mode : sourceMode,
      kind: policy.kind,
      proxy: policy.kind === 'proxy' ? redactProxy(policy.uri) : '',
      source: policy.source,
      pinDns: this.config.pinDns,
      systemProxy: this.systemInfo ? { enabled: this.systemInfo.enabled, source: this.systemInfo.source } : null,
    }
  }

  async close() {
    const all = [...this.pool.values()]
    this.pool.clear()
    await Promise.allSettled(all.map((dispatcher) => dispatcher.close?.()))
  }
}

/** 代理 URL 里可能含账号密码，展示时必须抹掉。 */
function redactProxy(uri) {
  try {
    const url = new URL(uri)
    if (url.username || url.password) {
      url.username = url.username ? '***' : ''
      url.password = url.password ? '***' : ''
    }
    return url.toString()
  } catch {
    return '***'
  }
}
