# ADR-0004：Host 侧用纯 ESM JavaScript，工具用裸 JSON Schema

| 项 | 内容 |
| --- | --- |
| 状态 | **已接受**（P1 实施后追认） |
| 日期 | 2026-12-03 |
| 决策者 | 用户（授权在实施中按证据调整） |
| 影响 | `DESIGN-v1.md` §2、§9、§12 |

---

## 1. 背景

`DESIGN-v1.md` v1.0 定的是 **TypeScript + `tsc` 出 ESM + `schemastery` 导出 `Config` + `defineTool` 定义工具**。P1 一开始落地就撞上三个事实：

1. **`@deepseek-ai/dsh-tools` 在 profile 的解析路径上不可达。** 插件装进 `~/.dsh/profiles/web/node_modules/` 后，该目录下 `@deepseek-ai` 只有 `cosmokit` 与 `schemastery` 两个包。`import { defineTool } from '@deepseek-ai/dsh-tools'` 会 `ERR_MODULE_NOT_FOUND`。
2. **`@deepseek-ai/cordis` 的类型包同样不可达。** 没有它，`Context` 只能是 `any`，TypeScript 在这个插件里提供不了它该提供的价值（插件的接口面几乎全是 `ctx.*`）。
3. **registry 直接接受裸定义。** 同生态 `dsh-rss`（MIT，已装、在线工作）的工具是 `{ name, description, parameters: <JSON Schema>, output: { schema, render }, execute, timeoutMs }` 裸定义，`parameters` 是标准 JSON Schema，不是 DSH 的 schema DSL。

---

## 2. 决策

### 2.1 Host 侧：纯 ESM JavaScript + JSDoc 类型注释

- 不引入 `typescript` 依赖，不加 `tsc` 构建步骤，`main` 直接指向 `src/index.js`。
- 类型信息用 JSDoc（`@param` / `@typedef`）表达，编辑器仍能推导。

### 2.2 工具定义：裸 JSON Schema

```js
{
  name: 'rsslite_list',
  description: '...',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
  output: { schema: { type: 'object', additionalProperties: true }, render: (args, value) => [{ type: 'text', text }] },
  async execute(args, exec) { ... },
}
```

### 2.3 配置：不导出 `Config`，手工解析

见 `DESIGN-v1.md` §12.4。

### 2.4 客户端仍用 JSX + esbuild

`src/client/index.jsx` 保留 JSX（手写 `React.createElement` 不可维护），由 `esbuild` 打成单文件并包进模块外壳；`dist/client.js` 提交进仓库，因为 `install_bundle` 是 link，不会跑构建。

---

## 3. 理由

| 考虑 | 结论 |
| --- | --- |
| 类型安全值多少 | 在一个 1500 行、接口面全是 `ctx.*`（类型不可得）的插件里，TS 只能给局部变量加类型。收益低于它的成本 |
| 成本是什么 | 一个构建步骤、一个 devDependency（TypeScript 本体 30+ MB）、一条「改完必须 build 才能装」的隐形规则 |
| 替代的保险 | 单测 33 项 + 假 ctx 装配冒烟 + 产物装载契约冒烟 + 编码守卫，四条命令覆盖装配、契约、编码 |
| 与生态一致性 | `dsh-rss`（唯一在线的同类 DSH 插件）同样是纯 ESM JS + 裸 JSON Schema 定义 |

---

## 4. 后果

**正面**

- 「clone → `npm i` → `npm run build`（只为客户端）→ `install_bundle`」这条链路没有 Host 构建环节，装完即生效。
- 少一个可能失败的环节：`tsc` 的 `moduleResolution`/`module` 组合在 Node ESM 上很容易配错，而错了的表现是「装上了但 import 失败」。
- 依赖只剩 2 个运行时包（`fast-xml-parser`、`undici`）和 1 个开发包（`esbuild`）。

**负面 / 需承担**

- **没有编译期类型检查。** 拼错的属性名要到运行或单测才发现。缓解：单测覆盖 URL/解析/存储三层，冒烟覆盖装配层。
- **JSDoc 注释需要维护**，否则类型提示会漂移。
- 后续若想上 TS，需要先把 `@deepseek-ai/*` 的类型包解决掉（vendor 一份 `.d.ts` 或等宿主提供），这不是一次小改。

---

## 5. 考虑过的替代方案

| 方案 | 否决理由 |
| --- | --- |
| TypeScript + 自己写 `ctx` 的 `.d.ts` 桩 | 桩会随 DSH 版本漂移，且写桩的成本接近写实现；错误提示还是来自自己写的桩，不可信 |
| TypeScript + `any` 上下文 | 剩下能检查的只有纯函数（url/parse），而这三个文件已有单测覆盖 |
| 继续 import `defineTool` 并把它列为依赖 | `@deepseek-ai/dsh-tools` 不是 npm 上可用的独立包，装了也解析不到宿主版本 |
| 导出 `schemastery` 的 `Config` | 少一处校验就少一处与宿主版本耦合；且校验错误文案不可控 |

---

## 6. 复审条件

1. DSH 开始向插件分发类型包（例如 `@deepseek-ai/dsh-plugin-types`），使 `ctx` 有真实类型。
2. 插件规模超过约 3000 行，纯 JS 的可维护性开始明显劣化。
3. 需要向 Plugin Manager 提供图形化配置表单——那时必须导出 `Config`。
