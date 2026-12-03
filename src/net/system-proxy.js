/**
 * 读 Windows 系统代理。
 *
 * ADR-0002 的复审条件之一是「DSH 提供统一网络服务」——结果是 @deepseek-ai/dsh-http-proxy
 * 只读 HTTP(S)_PROXY 环境变量，**不读操作系统代理设置**，而本机代理是 Clash Verge 的
 * 系统代理（注册表 ProxyEnable/ProxyServer），进程环境里没有任何代理变量。
 * 所以这里必须自己读注册表。
 *
 * @module dsh-rss-lite/net/system-proxy
 */

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const REG_PATH = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'

/**
 * 解析 `reg query` 的输出。
 * @param {string} text
 * @returns {{ proxyEnable: boolean, proxyServer: string, proxyOverride: string }}
 */
export function parseRegQuery(text) {
  /** @type {Record<string, string>} */
  const values = {}
  for (const line of String(text).split(/\r?\n/)) {
    // 形如：    ProxyEnable    REG_DWORD    0x1
    const match = /^\s+(\S+)\s+REG_\w+\s+(.*)$/.exec(line)
    if (match) values[match[1]] = match[2].trim()
  }
  const rawEnable = values.ProxyEnable ?? ''
  const proxyEnable = /^(0x)?1$/i.test(rawEnable) || rawEnable === '1'
  return {
    proxyEnable,
    proxyServer: values.ProxyServer ?? '',
    proxyOverride: values.ProxyOverride ?? '',
  }
}

/**
 * 把注册表里的 ProxyServer 变成可用的代理 URL。
 * 支持 `127.0.0.1:7890` 与 `http=h:p;https=h:p` 两种写法。
 * @param {string} server
 * @returns {string}
 */
export function proxyUrlFromServer(server) {
  const text = String(server ?? '').trim()
  if (text === '') return ''
  if (!text.includes('=')) return /^https?:\/\//i.test(text) ? text : `http://${text}`

  /** @type {Record<string, string>} */
  const byScheme = {}
  for (const part of text.split(';')) {
    const [scheme, value] = part.split('=')
    if (scheme && value) byScheme[scheme.trim().toLowerCase()] = value.trim()
  }
  const chosen = byScheme.https ?? byScheme.http ?? byScheme.socks
  if (!chosen) return ''
  if (chosen.startsWith('socks')) return '' // SOCKS 不支持：undici 的 ProxyAgent 只做 HTTP CONNECT
  return /^https?:\/\//i.test(chosen) ? chosen : `http://${chosen}`
}

/** 环境变量兜底：与 DSH 自身的代理策略保持一致。 */
export function proxyUrlFromEnv(env = process.env) {
  const candidates = [
    env.HTTPS_PROXY, env.https_proxy,
    env.ALL_PROXY, env.all_proxy,
    env.HTTP_PROXY, env.http_proxy,
  ]
  for (const value of candidates) {
    const text = String(value ?? '').trim()
    if (text === '') continue
    if (/^socks/i.test(text)) continue
    return /^https?:\/\//i.test(text) ? text : `http://${text}`
  }
  return ''
}

/**
 * 读系统代理。任何失败都当作「没有代理」，不阻塞插件启动。
 * @param {{ platform?: string, timeoutMs?: number }} [options]
 * @returns {Promise<{ enabled: boolean, url: string, server: string, source: string }>}
 */
export async function readSystemProxy(options = {}) {
  const platform = options.platform ?? process.platform
  const timeoutMs = options.timeoutMs ?? 3000
  if (platform !== 'win32') {
    const url = proxyUrlFromEnv()
    return { enabled: url !== '', url, server: '', source: url ? 'env' : 'unsupported-platform' }
  }

  try {
    const { stdout } = await execFileAsync('reg', ['query', REG_PATH], { windowsHide: true, timeout: timeoutMs })
    const parsed = parseRegQuery(stdout)
    if (!parsed.proxyEnable) {
      return { enabled: false, url: '', server: parsed.proxyServer, source: 'registry-disabled' }
    }
    const url = proxyUrlFromServer(parsed.proxyServer)
    if (url === '') {
      const fromEnv = proxyUrlFromEnv()
      return { enabled: fromEnv !== '', url: fromEnv, server: parsed.proxyServer, source: fromEnv ? 'env-fallback' : 'registry-unusable' }
    }
    return { enabled: true, url, server: parsed.proxyServer, source: 'registry' }
  } catch {
    const fromEnv = proxyUrlFromEnv()
    return { enabled: fromEnv !== '', url: fromEnv, server: '', source: fromEnv ? 'env-fallback' : 'registry-error' }
  }
}
