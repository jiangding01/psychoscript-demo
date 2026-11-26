// 跨引擎 build 一致性检查：升级 psychoscript 或改接力程序后跑一遍。
//
//   npm run parity                      Node 侧：输出 build / hosts / bytecode 等，并与 tests/fixtures/browser-build.json 比对
//   npm run parity -- --browser [--port 4174] [--api http://127.0.0.1:4173] [--timeout 180]
//                                       构建浏览器检查页（带 Safari 补丁）并在本地托管，打印网址；
//                                       用要测的浏览器打开（Safari：open -a Safari <网址>）。每收到一份结果打印一次，
//                                       第一份通过的结果写入 tests/fixtures/browser-build.json；--api 时把 /api/* 代理到本地 Worker，
//                                       页面加 ?relay 即真接力一棒。Ctrl+C 或超时后退出。
// 必须经 node --import ./scripts/noBuffer.ts 运行（npm run parity 已带上），否则 Node 侧 build 会多出 Buffer。
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { probeBuild } from './parity/probe.ts'
import type { BuildProbe } from './parity/probe.ts'

const FIXTURE = new URL('../tests/fixtures/browser-build.json', import.meta.url)
const KEYS = ['build', 'hosts', 'bytecode', 'sourceHash', 'limits', 'globalNames'] as const

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

const diff = (a: BuildProbe, b: BuildProbe) => KEYS.filter((k) => a[k] !== b[k]).map((k) => `${k}: ${a[k]} ≠ ${b[k]}`)

const readFixture = (): (BuildProbe & { ua?: string }) | null => {
  try {
    return JSON.parse(readFileSync(FIXTURE, 'utf8')) as BuildProbe & { ua?: string }
  } catch {
    return null
  }
}

const node = await probeBuild()
console.log('Node   ', JSON.stringify(node))

if (!process.argv.includes('--browser')) {
  const fx = readFixture()
  if (!fx) {
    console.log('还没有 tests/fixtures/browser-build.json，先跑 --browser 采一份浏览器结果。')
    process.exit(0)
  }
  const d = diff(node, fx)
  console.log('浏览器 ', JSON.stringify(fx), fx.ua ? `\n        (${fx.ua})` : '')
  if (d.length) {
    console.error('不一致：\n  ' + d.join('\n  '))
    process.exit(1)
  }
  console.log('一致')
  process.exit(0)
}

// ---- 浏览器模式 ----
const { build } = await import('vite')
const { patchPsychoscript } = await import('../vite/patchPsychoscript.ts')
const { checkPatched } = await import('./assertPatched.ts')
const rootDir = new URL('./parity/', import.meta.url).pathname
const outDir = mkdtempSync(`${tmpdir()}/psychoscript-parity-`)

await build({
  configFile: false,
  root: rootDir,
  base: './',
  logLevel: 'warn',
  plugins: [patchPsychoscript()],
  worker: { format: 'es', plugins: () => [patchPsychoscript()] },
  optimizeDeps: { exclude: ['psychoscript'] },
  build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: 4096 },
})
const pc = checkPatched(outDir)
if (pc.problems.length) {
  console.error('检查页产物未打补丁：\n  ' + pc.problems.join('\n  '))
  process.exit(1)
}
console.log(`检查页已构建：${pc.runtimeFiles.length} 个含运行时的文件均已打补丁（含沙箱 Worker 包）`)

const port = Number(arg('--port') ?? 4174)
const api = arg('--api')
const timeoutS = Number(arg('--timeout') ?? 180)
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }
let wroteFixture = false

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`)
  if (req.method === 'POST' && url.pathname === '/__result') {
    let body = ''
    req.on('data', (c) => (body += new TextDecoder().decode(c)))
    req.on('end', () => {
      res.end('ok')
      const r = JSON.parse(body) as { ua: string; probe: BuildProbe | null; rows: { name: string; ok: boolean; detail: string }[]; ok: boolean }
      console.log(`\n== ${r.ua}`)
      for (const row of r.rows) console.log(`  ${row.ok ? 'PASS' : 'FAIL'}  ${row.name}  ${row.detail}`)
      if (r.probe) {
        const d = diff(node, r.probe)
        console.log(d.length ? `  与 Node 不一致：${d.join('；')}` : '  与 Node 一致（build / hosts / bytecode / sourceHash / limits / globalNames）')
        if (r.ok && !d.length && !wroteFixture) {
          writeFileSync(FIXTURE, JSON.stringify({ ...r.probe, ua: r.ua }, null, 2) + '\n')
          wroteFixture = true
          console.log('  已写入 tests/fixtures/browser-build.json')
        }
      }
    })
    return
  }
  if (api && url.pathname.startsWith('/api/')) {
    const chunks: Uint8Array[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', async () => {
      const headers: Record<string, string> = {}
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string' && k !== 'host') headers[k] = v
      const len = chunks.reduce((n, c) => n + c.length, 0)
      const body = new Uint8Array(len)
      let o = 0
      for (const c of chunks) (body.set(c, o), (o += c.length))
      const up = await fetch(api + url.pathname + url.search, { method: req.method, headers, body: req.method === 'GET' ? undefined : body })
      res.writeHead(up.status, Object.fromEntries(up.headers))
      res.end(new Uint8Array(await up.arrayBuffer()))
    })
    return
  }
  const file = outDir + (url.pathname === '/' ? '/index.html' : url.pathname)
  if (!existsSync(file) || !statSync(file).isFile()) {
    res.statusCode = 404
    return res.end()
  }
  res.setHeader('content-type', TYPES[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream')
  res.end(readFileSync(file, 'utf8'))
})
server.listen(port, '127.0.0.1', () => {
  console.log(`\n用浏览器打开：http://127.0.0.1:${port}/${api ? '?relay' : ''}`)
  console.log(`（${timeoutS} 秒后自动退出）`)
})
setTimeout(() => {
  server.close()
  process.exit(0)
}, timeoutS * 1000)
