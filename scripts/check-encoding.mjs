/**
 * 编码守卫：这个仓库里所有文本文件必须是「无 BOM 的合法 UTF-8，且不含 U+FFFD」。
 *
 * 为什么需要它：本项目的中文注释很多，一次「用 shell 读文件 → 改 → 写回」的
 * 失误就会把整份中文变成乱码，而代码仍然「语法正确」，问题要到运行时才暴露。
 * 所以把它放进 CI/提交前检查。
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(fileURLToPath(import.meta.url), '..', '..')
const SKIP_DIRS = new Set(['node_modules', '.git', '.plugin-manager', '.dsh'])
const EXTENSIONS = /\.(m?js|jsx|json|md|ya?ml|css|html)$/
/** 典型的 UTF-8 被当成 GBK/CP936 解码后再存回来的痕迹。
 *  用码点写，避免守卫文件自己含这些字符而被自己判为乱码。
 *  这些字是从中文常用字（的/是/一/，/。/插/订）被 GBK 误读后产生的高频产物。 */
const MOJIBAKE = /[\u951B\u9286\u63B6\u9428\u9225\u935C\u93C4\u6D63\u6D93\u12A5\u6451\u6B20\u93C8\u94BB\u5D4E\u93A4]/

/** 周知事实：本仓库所有中文文件都是 UTF-8。JSON 还必须能 parse——
 *  一次编码事故往往表现为「代码语法正确但 JSON 少了引号」。 */
function checkJson(text, where) {
  try {
    JSON.parse(text)
  } catch (error) {
    problems.push(`${where}: JSON 无法解析 —— ${error.message}`)
  }
}

const problems = []
let scanned = 0

function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.gitignore') {
      if (SKIP_DIRS.has(entry.name)) continue
    }
    const full = join(directory, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      walk(full)
      continue
    }
    if (!EXTENSIONS.test(entry.name)) continue
    if (statSync(full).size > 4 * 1024 * 1024) continue
    scanned += 1

    const bytes = readFileSync(full)
    const where = relative(root, full)

    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      problems.push(`${where}: 带 BOM`)
    }
    let text
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      problems.push(`${where}: 不是合法 UTF-8`)
      continue
    }
    if (text.includes('\uFFFD')) problems.push(`${where}: 含 U+FFFD 替换字符`)
    if (MOJIBAKE.test(text)) problems.push(`${where}: 疑似 UTF-8 被按 GBK 读坏的乱码`)
    if (where.endsWith('.json')) checkJson(text, where)
  }
}

walk(root)

if (problems.length > 0) {
  console.error(`编码检查失败（扫描 ${scanned} 个文件）：`)
  for (const problem of problems) console.error(`  ${problem}`)
  console.error('\n结论：不要用 shell 管道做中文文件的原位替换，改用编辑工具。')
  process.exit(1)
}

console.log(`编码检查通过（${scanned} 个文件，无 BOM / 无 U+FFFD / 无乱码）`)
