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
  const service = new RssService({ store, runtime, config: resolved })

  ctx.effect(() => () => {
    store.close()
    void runtime.close()
  }, 'rss-lite: close store and dispatchers')

  for (const definition of buildTools({ store, service, runtime, config: resolved })) {
    ctx.effect(() => ctx.tools.register(definition), `rss-lite: tool ${definition.name}`)
  }

  installApi(ctx, { store, service, runtime, config: resolved })

  ctx.logger?.info?.(`dsh-rss-lite 已加载：${store.path}（${store.counts().sources} 个订阅）`)
}
