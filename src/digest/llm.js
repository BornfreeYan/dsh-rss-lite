/**
 * 调用 DSH 的 LLM 服务（**不自己管端点与密钥**）。
 *
 * 依据安装版本的类型定义：
 *  - `ctx.llm.stream(GenerateOptions)` 返回流，chunk 形如
 *    `{ type: 'text-delta', index, text }` / `{ type: 'finish', reason }`；
 *  - `GenerateOptions` 支持 `system`（一次性调用的系统提示）、`messages`、`maxTokens`、`temperature`；
 *  - 工具执行上下文自带 `modelSelection`（`{ provider, model, reasoningEffort? }`），
 *    这就是「用户当前选的模型」。
 *
 * @module dsh-rss-lite/digest/llm
 */

import { RssError } from '../errors.js'

/**
 * @typedef {{ provider: string, model: string, reasoningEffort?: string }} ModelSelection
 */

/**
 * 把一次补全压成纯文本。失败按 finish.reason 分类，不靠 message 文本。
 *
 * @param {{
 *   llm: any,
 *   selection: ModelSelection,
 *   system?: string,
 *   prompt: string,
 *   sessionId?: string,
 *   reasoningEffort?: string,
 *   maxTokens?: number,
 *   temperature?: number,
 *   signal?: AbortSignal,
 * }} input
 * @returns {Promise<{ text: string, truncated: boolean }>}
 */
export async function completeText(input) {
  const { llm, selection, system, prompt } = input
  if (!llm || typeof llm.stream !== 'function') {
    throw new RssError(
      'llm-unavailable',
      '当前宿主没有可用的 LLM 服务。',
      '摘要需要 DSH 的模型服务（ctx.llm）。请确认 profile 里装了 LLM 包与至少一个 provider。',
    )
  }
  if (!selection?.provider || !selection?.model) {
    throw new RssError(
      'llm-unavailable',
      '拿不到当前模型设置。',
      '可以在 DSH 里先选一个模型，或在本插件配置的 summarize.provider / summarize.model 里显式指定。',
    )
  }

  /** @type {any} */
  const request = {
    provider: selection.provider,
    model: selection.model,
    ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
    ...(input.reasoningEffort ? { reasoningEffort: input.reasoningEffort } : {}),
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    ...(system ? { system } : {}),
    // 必须传 sessionId：pi-ai 会用它在 OpenCode 类 provider 上加
    // `x-opencode-session` 路由头，缺失会被上游以 400 MissingSessionID 拒绝。
    // agent loop 每次都会传，插件发起的调用必须自己补上。
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    ...(input.maxTokens ? { maxTokens: input.maxTokens } : {}),
    ...(typeof input.temperature === 'number' ? { temperature: input.temperature } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
  }

  let text = ''
  /** @type {any} */
  let finish

  try {
    for await (const chunk of llm.stream(request)) {
      if (chunk?.type === 'text-delta') text += chunk.text ?? ''
      else if (chunk?.type === 'finish') finish = chunk.reason
    }
  } catch (error) {
    const code = String(error?.code ?? '')
    throw new RssError(
      'llm-failed',
      `模型调用失败${code ? `（${code}）` : ''}。`,
      code === 'MISSING_CREDENTIAL' || code === 'AUTH'
        ? 'DSH 里的模型凭据没配好。打开设置检查模型配置。'
        : code === 'RATE_LIMIT' || code === 'QUOTA'
          ? '模型额度或速率受限，稍后再试。'
          : `原始错误：${error?.message ?? error}`,
      { cause: error },
    )
  }

  const kind = finish?.kind
  if (kind === 'error' || kind === 'aborted') {
    const failure = finish?.failure
    const code = String(failure?.code ?? kind)
    // 上游的真实原因必须一路带到面板上：400/401 这类只有对方能说清。
    const detail = String(failure?.message ?? failure?.details?.message ?? '').trim()
    throw new RssError(
      'llm-failed',
      `模型返回失败（${code}）${detail ? `：${detail}` : ''}`,
      `provider=${selection.provider} model=${selection.model}`,
    )
  }

  return { text: text.trim(), truncated: kind === 'max-tokens' }
}

/**
 * 从文本里抠出第一个 JSON 对象。模型常会多说话（```json 包裹、前后解释），
 * 所以不能直接 JSON.parse。
 * @param {string} text
 * @returns {any|null}
 */
export function extractJson(text) {
  const source = String(text ?? '')
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(source)
  const candidates = [fenced?.[1], source]
  for (const candidate of candidates) {
    if (!candidate) continue
    const start = candidate.indexOf('{')
    const end = candidate.lastIndexOf('}')
    if (start === -1 || end <= start) continue
    try {
      return JSON.parse(candidate.slice(start, end + 1))
    } catch {
      continue
    }
  }
  return null
}
