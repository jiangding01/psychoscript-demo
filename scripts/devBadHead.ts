// 本地验证「坏链头 → 上报 → 回滚」用的小工具（只对本地 dev 服务器有效：来源前缀靠 x-dev-ip 伪造，生产构建里没有这个请求头）。
//
//   node --import ./scripts/noBuffer.ts scripts/devBadHead.ts post   [--base http://localhost:5181] [--ip 10.9.9.9]
//       取当前链头，本机接一棒后把程序变量 wakes 改成已知字符串 'Object'（结构损坏、但能通过服务端校验），以 --ip 作为来源上传。
//   node --import ./scripts/noBuffer.ts scripts/devBadHead.ts report [--base …] --ip 10.0.0.5 [--v 4]
//       以 --ip 作为来源上报当前链头（或 --v 指定的版本）恢复失败。
//   node --import ./scripts/noBuffer.ts scripts/devBadHead.ts state  [--base …]
import { gzip } from '../src/vm/gzip.ts'
import { stepRelay } from '../src/vm/relay.ts'
import { decodeState } from '../src/vm/relayClient.ts'
import { validateSnapshot } from '../worker/validate.ts'
import { BASELINE } from '../worker/baseline.ts'
import type { StateDTO } from '../worker/protocol.ts'

const arg = (name: string, def?: string) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : def
}
const base = arg('--base', 'http://localhost:5181')!
const ip = arg('--ip', '10.9.9.9')!
const cmd = process.argv[2]

const state = async () => decodeState((await (await fetch(`${base}/api/relay`)).json()) as StateDTO)

/** 把寄存器里的 wakes 与交给 nextVisitor 的星空对象里的 wakes 换成已知字符串。 */
export const corruptWakes = (bytes: Uint8Array): string => {
  const s = JSON.parse(new TextDecoder().decode(bytes)) as { records: { t?: string; e?: unknown[]; v?: unknown[] }[] }
  const isRef = (x: unknown) => Array.isArray(x) && x[0] === 'r'
  for (const r of s.records) {
    if (r.t === 'Object' && r.e?.[0] === 'wakes') r.e[1] = 'Object'
    if (r.t === 'Array' && r.v && r.v.length > 4 && isRef(r.v[0]) && isRef(r.v[1]) && typeof r.v[2] === 'number' && isRef(r.v[3])) r.v[2] = 'Object'
  }
  return JSON.stringify(s)
}

if (cmd === 'state') {
  const s = await state()
  console.log(JSON.stringify({ head: s.head.v, parent: s.parent?.v ?? null, seq: s.seq, history: s.history.map((h) => `${h.n}${h.rolledBack ? '(rolled back)' : ''}`) }))
} else if (cmd === 'post') {
  const s = await state()
  const next = await stepRelay(s.head.bytes, { color: '#ff6b6b', word: 'w03', device: 'desktop' })
  const bad = corruptWakes(next.bytes)
  console.log('服务端校验：', JSON.stringify(validateSnapshot(bad)))
  const res = await fetch(`${base}/api/relay`, {
    method: 'POST',
    headers: { 'x-parent': String(s.head.v), 'x-device': 'desktop', 'content-type': 'application/gzip', 'x-dev-ip': ip, 'x-relay': '1', origin: base },
    body: (await gzip(new TextEncoder().encode(bad))) as BodyInit,
  })
  console.log('POST', res.status, (await res.text()).slice(0, 200))
} else if (cmd === 'report') {
  const v = Number(arg('--v') ?? (await state()).head.v)
  const res = await fetch(`${base}/api/relay/report`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-dev-ip': ip, 'x-relay': '1', origin: base }, body: JSON.stringify({ v, build: BASELINE.build }) })
  console.log('REPORT', v, res.status, await res.text())
} else {
  console.log('用法见文件头注释')
  process.exit(1)
}
