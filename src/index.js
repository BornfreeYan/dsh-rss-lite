/**
 * dsh-rss-lite 的 Host 入口。
 *
 * 这里只做装配：解析配置、开库、建网络运行时、注册工具与面板接口。
 * 业务逻辑在 service / collect / db 里，别往这里堆。
 *
 * @module dsh-rss-lite
 */

import { installApi } from './api.js'
import { resolveConfig } from './config.js'
import { Store } from './db/store.js'
import { NetworkRuntime } from './net/dispatcher.js'
import { RssService } from './service.js'
import { buildTools } from './tools.js'

export const name = 'rss-lite'

/** 只声明必需的服务；connection 用 ctx.inject 可选获取，避免在没有它的组成里启动失败。 */
export const inject = ['tools']

/**
 * @param {any} ctx
 * @param {any} [config]
 */
export function apply(ctx, config) {
  const resolved = resolveConfig(config)

  const store = new Store({ dbPath: resolved.storage.dbPath })
  const runtime = new NetworkRuntime(resolved.network)
  // LLM 服务：摘要用用户当前选的模型，插件自己不管端点与密钥（P4 决策）
  const llm = ctx.get?.('llm') ?? ctx.llm ?? null
  /** 面板没有工具上下文，摘要用 DSH 的默认模型 */
  const resolveModelSelection = () => {
    try {
      return ctx.get?.('agentDefaultModel')?.currentSelection?.() ?? null
    } catch {
      return null
    }
  }
  const service = new RssService({ store, runtime, config: resolved, llm })

  ctx.effect(() => () => {
    store.close()
    void runtime.close()
  }, 'rss-lite: close store and dispatchers')

  for (const definition of buildTools({ store, service, runtime, config: resolved })) {
    ctx.effect(() => ctx.tools.register(definition), `rss-lite: tool ${definition.name}`)
  }

  installApi(ctx, { store, service, runtime, config: resolved, modelSelection: resolveModelSelection })

  // 后台定时（默认关）。用全局 setInterval + ctx.effect 自己管生命周期，
  // 不依赖宿主是否挂了 timer 插件。
  if (resolved.schedule.enabled) {
    const intervalMs = Math.max(resolved.schedule.intervalMinutes, 5) * 60_000
    const timer = setInterval(() => {
      void service.refresh({ onlyDue: true })
    }, intervalMs)
    timer.unref?.()
    ctx.effect(() => () => clearInterval(timer), 'rss-lite: background schedule')
  }

  ctx.logger?.info?.(`dsh-rss-lite 已加载：${store.path}（${store.counts().sources} 个订阅）`)
}
