// 构建产物断言：生产 Worker 里不能留着 dev 专用的来源伪造请求头（worker/protocol.ts 的 DEV_IP_HEADER）。
// 用法：node scripts/assertProdWorker.ts [Worker 产物，默认 dist/psychoscript_relay/index.js]（npm run build 末尾自动执行）。
import { readFileSync } from 'node:fs'
import { DEV_IP_HEADER } from '../worker/protocol.ts'

export const findDevBackdoor = (src: string): boolean => src.includes(`"${DEV_IP_HEADER}"`) || src.includes(`'${DEV_IP_HEADER}'`)

if (process.argv[1]?.endsWith('assertProdWorker.ts')) {
  const file = process.argv[2] ?? 'dist/psychoscript_relay/index.js'
  const src = readFileSync(file, 'utf8')
  if (!src.includes('cf-connecting-ip')) {
    console.error(`assertProdWorker：${file} 里没找到 cf-connecting-ip，断言无从判断`)
    process.exit(1)
  }
  if (findDevBackdoor(src)) {
    console.error(`assertProdWorker：${file} 仍含 dev 专用请求头 ${DEV_IP_HEADER}，生产环境可伪造来源前缀，构建判为失败`)
    process.exit(1)
  }
  console.log(`assertProdWorker：${file} 不含 ${DEV_IP_HEADER}`)
}
