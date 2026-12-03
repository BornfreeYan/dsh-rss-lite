/**
 * 配置解析：把 cordis.patch.yml 里的行配置变成强类型配置。
 *
 * 不导出 Config（schemastery）：手工解析能给出**中文、可执行**的错误，
 * 而 schema 校验失败只会给一句泛泛的类型错误。同生态的 dsh-rss 也是这么做的。
 *
 * @module dsh-rss-lite/config
 */

const DEFAULT_USER_AGENT = 'dsh-rss-lite/0.1.0 (DeepSeek Harness RSS plugin)'

export const NETWORK_MODES = ['off', 'system', 'manual']
export const SOURCE_NETWORK_MODES = ['inherit', 'off', 'system', 'manual', 'direct']

/** @param {unknown} config */
function asRecord(config) {
  if (config === undefined || config === null) return {}
  if (typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('dsh-rss-lite 的 config 必须是对象（YAML 映射）。')
  }
  return /** @type {Record<string, any>} */ (config)
}

/** @param {Record<string, any>} parent @param {string} key */
function section(parent, key) {
  const value = parent[key]
  if (value === undefined || value === null) return {}
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`config.${key} 必须是对象。`)
  }
  return /** @type {Record<string, any>} */ (value)
}

function optionalString(parent, key, fallback = '') {
  const value = parent[key]
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'string') throw new Error(`config.${key} 必须是字符串。`)
  return value.trim()
}

function optionalBoolean(parent, key, fallback) {
  const value = parent[key]
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'boolean') throw new Error(`config.${key} 必须是 true 或 false。`)
  return value
}

function optionalInt(parent, key, fallback, { min, max, hint }) {
  const value = parent[key]
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`config.${key} 必须是 ${min} 到 ${max} 之间的整数（${hint}）。`)
  }
  return value
}

/**
 * @param {unknown} raw
 * @returns {{
 *   network: { mode: string, proxyUrl: string, pinDns: boolean, timeoutMs: number, maxBodyBytes: number, userAgent: string },
 *   storage: { dbPath: string },
 *   items: { excerptMaxChars: number, retentionDays: number, pageSize: number },
 * }}
 */
export function resolveConfig(raw) {
  const root = asRecord(raw)
  const network = section(root, 'network')
  const storage = section(root, 'storage')
  const items = section(root, 'items')
  const schedule = section(root, 'schedule')

  const mode = optionalString(network, 'mode', 'system') || 'system'
  if (!NETWORK_MODES.includes(mode)) {
    throw new Error(`network.mode 必须是 ${NETWORK_MODES.join(' / ')} 之一，当前是「${mode}」。`)
  }

  const proxyUrl = optionalString(network, 'proxyUrl')
  if (proxyUrl !== '') {
    let parsed
    try {
      parsed = new URL(proxyUrl)
    } catch {
      throw new Error('network.proxyUrl 不是合法地址，例如 http://127.0.0.1:7890。')
    }
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.hostname === '') {
      throw new Error('network.proxyUrl 必须是 http(s) 地址；SOCKS 代理不被支持（undici 只做 HTTP CONNECT）。')
    }
  }

  const pinDns = optionalBoolean(network, 'pinDns', false)
  if (pinDns) {
    // 不是禁止，但要让人知道自己在关掉本插件的核心修复
    console.warn('[dsh-rss-lite] network.pinDns 已开启：代理隧道会使用本地解析的 IP。DNS 被污染时抓取会超时。')
  }

  return {
    network: {
      mode,
      proxyUrl,
      pinDns,
      timeoutMs: optionalInt(network, 'timeoutMs', 20000, { min: 1000, max: 120000, hint: '毫秒，例如 20000' }),
      maxBodyBytes: optionalInt(network, 'maxBodyBytes', 5 * 1024 * 1024, {
        min: 64 * 1024,
        max: 50 * 1024 * 1024,
        hint: '字节，例如 5242880',
      }),
      userAgent: optionalString(network, 'userAgent') || DEFAULT_USER_AGENT,
    },
    storage: {
      dbPath: optionalString(storage, 'dbPath'),
    },
    items: {
      excerptMaxChars: optionalInt(items, 'excerptMaxChars', 120, { min: 20, max: 600, hint: '字符数，例如 120' }),
      retentionDays: optionalInt(items, 'retentionDays', 30, { min: 0, max: 3650, hint: '天，0 表示不清理' }),
      pageSize: optionalInt(items, 'pageSize', 100, { min: 10, max: 500, hint: '条，例如 100' }),
    },
    schedule: {
      // 默认关：v1 的核心场景是「打开面板时按需刷新」，后台定时是可选项（ROADMAP D-08）
      enabled: optionalBoolean(schedule, 'enabled', false),
      intervalMinutes: optionalInt(schedule, 'intervalMinutes', 30, {
        min: 5,
        max: 1440,
        hint: '分钟，例如 30',
      }),
    },
  }
}
