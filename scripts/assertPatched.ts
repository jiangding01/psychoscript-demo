// 构建产物断言：node scripts/assertPatched.ts [目录，默认 dist/client]
// 扫描所有 .js：出现未打补丁的 `1n<<BigInt(` 即失败；含 psychoscript 运行时（以其报错文案识别）的文件必须带补丁标记。
import { readdirSync, readFileSync } from 'node:fs'
import { PATCH_MARKER } from '../vite/patchPsychoscript.ts'

const RUNTIME_SIGNATURE = 'Maximum BigInt size exceeded'
const UNPATCHED = /1n\s*<<\s*BigInt\(/

const listJs = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`
    if (e.isDirectory()) return listJs(p)
    return e.name.endsWith('.js') ? [p] : []
  })

export type PatchCheck = { files: number; runtimeFiles: string[]; problems: string[] }

/** 返回问题列表；problems 为空才算通过。 */
export const checkPatched = (dir: string): PatchCheck => {
  const files = listJs(dir)
  const runtimeFiles: string[] = []
  const problems: string[] = []
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    if (UNPATCHED.test(src)) problems.push(`${f}：仍含未打补丁的 1n<<BigInt(`)
    if (src.includes(RUNTIME_SIGNATURE)) {
      runtimeFiles.push(f)
      if (!src.includes(PATCH_MARKER)) problems.push(`${f}：含 psychoscript 运行时但缺少补丁标记 ${PATCH_MARKER}`)
    }
  }
  if (runtimeFiles.length === 0) problems.push(`${dir}：没找到任何含 psychoscript 运行时的文件，断言无从判断`)
  return { files: files.length, runtimeFiles, problems }
}

if (process.argv[1]?.endsWith('assertPatched.ts')) {
  const dir = process.argv[2] ?? 'dist/client'
  const r = checkPatched(dir)
  if (r.problems.length) {
    for (const p of r.problems) console.error('FAIL ', p)
    console.error(`assertPatched：${r.problems.length} 个问题，构建判为失败`)
    process.exit(1)
  }
  console.log(`assertPatched：扫描 ${r.files} 个 js，${r.runtimeFiles.length} 个含运行时且均已打补丁`)
}
