// 证据脚本共用：收集输出行，写入 article/evidence/<名称>.txt（含命令、环境版本、日期）。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const psychoscriptVersion = (): string => {
  // 不读 node_modules，改读锁文件里锁定的版本
  const lock = JSON.parse(readFileSync(`${root}package-lock.json`, 'utf8')) as { packages: Record<string, { version?: string }> }
  return lock.packages['node_modules/psychoscript']?.version ?? 'unknown'
}

export const createReport = (name: string) => {
  const lines: string[] = []
  return {
    log: (s = '') => {
      lines.push(s)
      console.log(s)
    },
    save: () => {
      const cmd = ['node', ...process.execArgv, `scripts/evidence/${name.split('-')[0]}.ts`].join(' ')
      const head = [
        `命令: ${cmd}`,
        `Node: ${process.version}`,
        `psychoscript: ${psychoscriptVersion()}`,
        `日期: ${new Date().toISOString()}`,
        '---- 原始输出 ----',
      ]
      mkdirSync(`${root}article/evidence`, { recursive: true })
      writeFileSync(`${root}article/evidence/${name}.txt`, [...head, ...lines].join('\n') + '\n')
    },
  }
}
