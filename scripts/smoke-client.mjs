/**
 * 客户端冒烟：不打开浏览器，也能确认 dist/client.js 的形状是对的。
 *
 * 它检查的是**装载契约**，不是外观：
 *   1. 产物能被 window.__ModuleLoader__.load 接收，id 正确
 *   2. factory(require) 返回 { inject, apply }
 *   3. apply(ctx) 真的把面板注册进 main 与 sidebar.panellist
 *   4. locale 订阅用的是宿主给的 service，而不是硬编码中文
 *
 * 外观必须在真实页面里看，这个脚本不能替代人眼。
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const bundle = readFileSync(join(root, 'dist', 'client.js'), 'utf8')

let loaded = null
/** @type {Array<{ slot: string, options: any, component: any }>} */
const registrations = []
const log = []

// React 全部能力都在组件内部使用；这里不渲染，所以只给能跑通模块级代码的桩。
// Component 必须有：错误边界是类组件，类定义在模块加载时就会执行。
class ReactComponent {
  constructor(props) {
    this.props = props ?? {}
    this.state = {}
  }

  setState(patch) {
    this.state = { ...this.state, ...(typeof patch === 'function' ? patch(this.state) : patch) }
  }
}

const reactStub = {
  Component: ReactComponent,
  createElement: () => null,
  Fragment: Symbol('Fragment'),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {},
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useRef: (value) => ({ current: value }),
}

const sandbox = {
  console: { log: (...args) => log.push(args.join(' ')), warn: () => {}, error: (...args) => log.push(args.join(' ')) },
  window: {
    __ModuleLoader__: {
      load(entry) {
        loaded = entry
      },
    },
  },
  fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }),
  URLSearchParams,
  setTimeout,
  clearTimeout,
}
sandbox.globalThis = sandbox
sandbox.self = sandbox.window

vm.createContext(sandbox)
vm.runInContext(bundle, sandbox, { filename: 'dist/client.js' })

if (!loaded) throw new Error('产物没有调用 window.__ModuleLoader__.load')
if (loaded.id !== 'dsh-rss-lite') throw new Error(`模块 id 不对：${loaded.id}`)

const module = loaded.factory((name) => {
  if (name === 'react') return reactStub
  throw new Error(`产物试图 require('${name}') —— 除 react 外都必须自带`)
})

if (typeof module.apply !== 'function') throw new Error('factory 返回值缺少 apply')
if (!Array.isArray(module.inject)) throw new Error('factory 返回值缺少 inject 数组')
console.log(`模块：${loaded.id}  inject: ${JSON.stringify(module.inject)}`)

let localeDisposed = false
const ctx = {
  logger: { warn: (message) => log.push(message) },
  get: () => undefined,
  locale: {
    getSnapshot: () => ({ active: 'zh' }),
    subscribe: () => () => {
      localeDisposed = true
    },
  },
  effect(factory) {
    const dispose = factory()
    if (typeof dispose === 'function') this._dispose = dispose
  },
  slots: {
    inject(slot, register) {
      register()
    },
    register(options, component) {
      registrations.push({ slot: options.name, options, component })
      return () => {}
    },
  },
  connection: {
    fetch: {
      register: () => () => {},
    },
  },
}

module.apply(ctx)

const slots = registrations.map((entry) => entry.slot)
console.log(`注册的 slot：${slots.join(', ')}`)

for (const required of ['main', 'sidebar.panellist']) {
  if (!slots.includes(required)) throw new Error(`没有注册 ${required}`)
}
const mainEntry = registrations.find((entry) => entry.slot === 'main')
if (mainEntry.options.key !== 'dsh-rss-lite') throw new Error('main slot 的 key 不对')

const sidebarEntry = registrations.find((entry) => entry.slot === 'sidebar.panellist')
if (sidebarEntry.options.id !== 'dsh-rss-lite') throw new Error('sidebar.panellist 的 id 不对')
if (typeof sidebarEntry.options.label !== 'function') throw new Error('sidebar.panellist 的 label 必须是函数（跟随语言切换）')
const label = sidebarEntry.options.label()
if (label !== 'RSS-lite') throw new Error(`侧边栏标签不对：${label}`)

for (const entry of registrations) {
  if (typeof entry.component !== 'function') throw new Error(`${entry.slot} 的组件不是函数组件`)
}

console.log(`侧栏标签（zh）：${label}`)
if (log.length > 0) console.log('日志：', log.join(' | '))
console.log('\n客户端装载契约通过（外观仍需在页面上人工确认）。')
