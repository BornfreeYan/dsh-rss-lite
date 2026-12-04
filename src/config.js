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

const SUMMARY_LANGUAGES = ['zh', 'source', 'both']

/** 摘要相关配置。用户可调的「摘要风格」入口就是这里的 instructions + language。 */
function resolveSummarizeConfig(block) {
  const provider = optionalString(block, 'provider')
  const model = optionalString(block, 'model')
  if ((provider === '') !== (model === '')) {
    throw new Error('summarize.provider 与 summarize.model 必须同时给或同时留空（留空 = 继承 DSH 当前模型）。')
  }

  const language = optionalString(block, 'language', 'zh') || 'zh'
  if (!SUMMARY_LANGUAGES.includes(language)) {
    throw new Error(`summarize.language 必须是 ${SUMMARY_LANGUAGES.join(' / ')} 之一（当前「${language}」）。`)
  }

  // temperature / maxTokens 默认**不发**：agent loop 自己发请求时也不带这两个，
  // 而有些网关（含 opencode-go 这类聚合）对不支持采样的模型直接返回 400。
  // 只有用户显式配置时才携带，避免我们自己造出一个上游不接受的请求。
  const rawMaxTokens = block.maxTokens
  let maxTokens
  if (rawMaxTokens !== undefined && rawMaxTokens !== null) {
    if (typeof rawMaxTokens !== 'number' || !Number.isInteger(rawMaxTokens) || rawMaxTokens < 1 || rawMaxTokens > 8000) {
      throw new Error('summarize.maxTokens 必须是 1 到 8000 之间的整数（不配就不发这个字段）。')
    }
    maxTokens = rawMaxTokens
  }

  const rawTemperature = block.temperature
  let temperature
  if (rawTemperature !== undefined && rawTemperature !== null) {
    if (typeof rawTemperature !== 'number' || !Number.isFinite(rawTemperature) || rawTemperature < 0 || rawTemperature > 1) {
      throw new Error('summarize.temperature 必须是 0 到 1 之间的数字（不配就不发这个字段）。')
    }
    temperature = rawTemperature
  }

  const rawLangs = block.videoLangs
  let videoLangs = ['zh', 'en']
  if (rawLangs !== undefined && rawLangs !== null) {
    if (!Array.isArray(rawLangs) || rawLangs.some((lang) => typeof lang !== 'string' || lang === '')) {
      throw new Error('summarize.videoLangs 必须是语言代码数组，例如 ["zh", "en"]。')
    }
    videoLangs = rawLangs
  }

  return {
    enabled: optionalBoolean(block, 'enabled', true),
    provider,
    model,
    // 默认 low：不指定时推理模型会用默认高档，实测 334 字的文章烧掉 3021 个
    // reasoning token、耗时近 1 分钟。摘要是压缩任务，不需要深度推理。
    // 若上游不认这个档位，service 会自动退回「不指定」再试一次。
    reasoningEffort: optionalString(block, 'reasoningEffort', 'low'),
    language,
    // 用户自主任意控制摘要方式的唯一入口（PRD D-10）：会被拼进系统提示的最后
    instructions: optionalString(block, 'instructions').slice(0, 2000),
    // 块大小按「现代模型上下文」定，不再按老模型保守取值：
    // 2k/块会把一篇带表格的短文章切成 2 块再合并（3 次调用），而 1M 上下文完全吃得下。
    // 8k/块 + 最多 8 块 = 覆盖 64k 字，绝大多数文章与视频一轮搞定。
    chunkChars: optionalInt(block, 'chunkChars', 8000, { min: 400, max: 24000, hint: '字符数，例如 8000' }),
    chunkOverlap: optionalInt(block, 'chunkOverlap', 300, { min: 0, max: 2000, hint: '字符数，例如 300' }),
    maxChunks: optionalInt(block, 'maxChunks', 8, { min: 1, max: 40, hint: '块数，例如 8' }),
    maxTokens,
    temperature,
    // 默认**关**（用户决定）：摘要是「看一眼简介」，默认不做持久化缓存；
    // 想要「同一内容不重复花钱」就显式开 cache: true。
    cache: optionalBoolean(block, 'cache', false),
    // 缓存有效期：0 表示永不过期。校验哈希必须先有内容（等于已经抓过页面），
    // 所以用时间兜底「源改写了旧文」的陈旧问题（issue #3 附录）。
    cacheTtlHours: optionalInt(block, 'cacheTtlHours', 24, {
      min: 0,
      max: 8760,
      hint: '小时，0 表示永不过期',
    }),
    videoLangs,
  }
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
  const summarize = section(root, 'summarize')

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
      // 注意：面板上的设置会写数据库（schedule.enabled / schedule.minutes），
      // 那边优先于这里的默认值（P8）；这里只作为首次安装时的初始值。
      enabled: optionalBoolean(schedule, 'enabled', false),
      intervalMinutes: optionalInt(schedule, 'intervalMinutes', 1440, {
        min: 5,
        max: 1440,
        hint: '分钟，例如 1440（1 天）。面板只提供 60/360/720/1440 四档',
      }),
    },
    summarize: resolveSummarizeConfig(summarize),
    // 阅读模式
    reading: {
      // 正文图片是否自动加载。默认 true：一篇二十张图的文章逐张点开太打断阅读
      // （用户明确要求）。代价是浏览器会向图片所在主机暴露 IP 与"你在读这篇"。
      autoLoadImages: optionalBoolean(section(root, 'reading'), 'autoLoadImages', true),
    },
    // RSSHub 实例（B 站等需要镜像的源）。空 = 不猜，要求用户提供。
    rsshub: {
      baseUrl: optionalString(section(root, 'rsshub'), 'baseUrl'),
    },
  }
}
