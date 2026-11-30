import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { gzip } from '../src/vm/gzip.ts'
import { stepRelay } from '../src/vm/relay.ts'
import { genesisSnap } from '../src/vm/relayClient.ts'
import { checkWriteRequest, handleApi } from '../worker/api.ts'
import { createRelayService, memoryStorage } from '../worker/service.ts'
import type { ServiceOptions } from '../worker/service.ts'
import { COOLDOWN_MS } from '../worker/relayCore.ts'
import type { StateDTO } from '../worker/protocol.ts'
import { BASELINE } from '../worker/baseline.ts'

const BASE = 'https://relay.example'
const visitor = { color: '#f5a623', word: 'w02', device: 'mobile' } as const

/** 在 genesis 上走 n 步的快照（gzip）。 */
const gzAt = async (n: number) => {
  let b = genesisSnap().bytes
  for (let i = 0; i < n; i++) b = (await stepRelay(b, visitor)).bytes
  return gzip(b)
}

const sameOrigin = { 'x-relay': '1', 'sec-fetch-site': 'same-origin' }

const upload = (gz: Uint8Array, parent: number, headers: Record<string, string> = sameOrigin) =>
  new Request(`${BASE}/api/relay`, {
    method: 'POST',
    headers: { 'content-type': 'application/gzip', 'x-parent': String(parent), 'x-device': 'mobile', ...headers },
    body: gz as BodyInit,
  })

const reportReq = (v: number, headers: Record<string, string> = sameOrigin, contentType = 'application/json', body: unknown = { v, build: BASELINE.build }) =>
  new Request(`${BASE}/api/relay/report`, { method: 'POST', headers: { 'content-type': contentType, ...headers }, body: JSON.stringify(body) })

const setup = async (opts: ServiceOptions = {}) => {
  const svc = createRelayService(memoryStorage(), opts)
  await svc.load()
  return { svc, call: (req: Request, ip: string) => handleApi(req, svc, ip) }
}

describe('写接口的跨站防护（CSRF）', () => {
  it('第三方页面的 no-cors 简单请求（text/plain、无自定义头）被 403 拒绝，且不计数', async () => {
    const { svc, call } = await setup()
    await call(upload(await gzAt(1), 0), '1.1.1.1')
    // 旧实现会照常计数：这类请求能由任意网站替路人发出。
    for (const ip of ['2.2.2.2', '3.3.3.3']) {
      const res = await call(new Request(`${BASE}/api/relay/report`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"v":1}' }), ip)
      assert.equal(res.status, 403)
    }
    assert.equal(svc.chain().stack[0]!.failReports.length, 0)
    assert.equal(svc.chain().stack.length, 1, '好链头没有被回滚')
  })

  it('跨站：Sec-Fetch-Site 不是 same-origin、或 Origin 不同源 → 403；缺 Sec-Fetch-Site 时同源 Origin 放行', () => {
    const mk = (h: Record<string, string>, ct = 'application/json') => new Request(`${BASE}/api/relay/report`, { method: 'POST', headers: { 'content-type': ct, ...h } })
    assert.equal(checkWriteRequest(mk({ 'x-relay': '1', 'sec-fetch-site': 'cross-site' }), 'application/json'), 'cross-site')
    assert.equal(checkWriteRequest(mk({ 'x-relay': '1', 'sec-fetch-site': 'same-site' }), 'application/json'), 'cross-site')
    assert.equal(checkWriteRequest(mk({ 'x-relay': '1', origin: 'https://evil.example' }), 'application/json'), 'cross-site')
    assert.equal(checkWriteRequest(mk({ 'x-relay': '1' }), 'application/json'), 'missing-origin')
    assert.equal(checkWriteRequest(mk({ 'x-relay': '1', origin: BASE }), 'application/json'), null)
    assert.equal(checkWriteRequest(mk({ 'x-relay': '1', 'sec-fetch-site': 'same-origin' }), 'application/json'), null)
    assert.equal(checkWriteRequest(mk({ 'sec-fetch-site': 'same-origin' }), 'application/json'), 'missing-relay-header')
    assert.equal(checkWriteRequest(mk({ 'x-relay': '1', 'sec-fetch-site': 'same-origin' }, 'text/plain'), 'application/json'), 'bad-content-type')
  })

  it('上传接口同样要求 x-relay、application/gzip 与同源', async () => {
    const { call } = await setup()
    const gz = await gzAt(1)
    assert.equal((await call(upload(gz, 0, { 'sec-fetch-site': 'same-origin' }), '1.1.1.1')).status, 403)
    assert.equal((await call(upload(gz, 0, { 'x-relay': '1', 'sec-fetch-site': 'cross-site' }), '1.1.1.1')).status, 403)
    assert.equal((await call(upload(gz, 0), '1.1.1.1')).status, 200)
  })
})

describe('HTTP + 服务：上传、上报、回滚、冷却', () => {
  it('GET 一次返回 head、parent、history、seq；空栈时链头是 genesis', async () => {
    const { call } = await setup()
    const s = (await (await call(new Request(`${BASE}/api/relay`), '1.1.1.1')).json()) as StateDTO
    assert.equal(s.head.v, 0)
    assert.equal(s.parent, null)
    assert.equal(s.seq, 0)
  })

  it('坏链头：2 个不同前缀上报 → 回滚；上传者再上传得到 403 cooldown；冷却过后恢复', async () => {
    let t = 1_700_000_000_000
    const { call } = await setup({ now: () => t })
    assert.equal((await call(upload(await gzAt(1), 0), '1.1.1.1')).status, 200)
    assert.equal((await call(upload(await gzAt(2), 1), '9.9.9.9')).status, 200)
    const r1 = (await (await call(reportReq(2), '9.9.9.9')).json()) as { outcome: string }
    assert.equal(r1.outcome, 'uploader')
    assert.equal(((await (await call(reportReq(2), '3.3.3.3')).json()) as { outcome: string }).outcome, 'recorded')
    const r3 = (await (await call(reportReq(2), '4.4.4.4')).json()) as { outcome: string; head: number }
    assert.deepEqual(r3, { outcome: 'rolled-back', head: 1 })
    const s = (await (await call(new Request(`${BASE}/api/relay`), '5.5.5.5')).json()) as StateDTO
    assert.equal(s.head.v, 1)
    assert.equal(s.history.find((h) => h.n === 2)?.rolledBack, true)
    const cool = await call(upload(await gzAt(2), 1), '9.9.9.9')
    assert.equal(cool.status, 403)
    assert.equal(((await cool.json()) as { error: string }).error, 'cooldown')
    t += COOLDOWN_MS
    assert.equal((await call(upload(await gzAt(2), 1), '9.9.9.9')).status, 200)
  })

  it('409 conflict / self-extend 带最新 state；坏的请求体 400；超大 413', async () => {
    const { call } = await setup()
    await call(upload(await gzAt(1), 0), '1.1.1.1')
    const c = await call(upload(await gzAt(1), 0), '2.2.2.2')
    assert.equal(c.status, 409)
    const cj = (await c.json()) as { error: string; state: StateDTO }
    assert.equal(cj.error, 'conflict')
    assert.equal(cj.state.head.v, 1)
    const se = await call(upload(await gzAt(2), 1), '1.1.1.1')
    assert.equal(se.status, 409)
    assert.equal(((await se.json()) as { error: string }).error, 'self-extend')
    assert.equal((await call(upload(new Uint8Array([1, 2, 3]), 1), '2.2.2.2')).status, 400)
    assert.equal((await call(upload(new Uint8Array(70 * 1024), 1), '2.2.2.2')).status, 413)
  })

  it('gunzip / 校验期间链头被别人接走：await 之后重新检查，返回 409 而不是覆盖', async () => {
    const gzA = await gzAt(1)
    const gzB = await gzAt(1)
    let call!: (req: Request, ip: string) => Promise<Response>
    let once = true
    const env = await setup({
      afterValidate: async () => {
        if (!once) return
        once = false
        // 第一份上传校验完、提交前，另一个来源抢先接了同一棒。
        assert.equal((await call(upload(gzB, 0), '2.2.2.2')).status, 200)
      },
    })
    call = env.call
    const res = await call(upload(gzA, 0), '1.1.1.1')
    assert.equal(res.status, 409)
    assert.equal(env.svc.chain().stack.length, 1)
    assert.equal(env.svc.chain().stack[0]!.uploader, '2.2.2.2')
  })

  it('IPv6 同一 /56 下换 /64 上报不算第二个来源', async () => {
    const { call } = await setup()
    await call(upload(await gzAt(1), 0), '1.1.1.1')
    await call(upload(await gzAt(2), 1), '9.9.9.9')
    await call(reportReq(2), '2001:db8:1:100::1')
    const r = (await (await call(reportReq(2), '2001:db8:1:1ff::1')).json()) as { outcome: string }
    assert.equal(r.outcome, 'duplicate')
  })

  it('上报不带 build 或 build 与基准不同：409 build-mismatch，不计数、不回滚', async () => {
    const { svc, call } = await setup()
    await call(upload(await gzAt(1), 0), '1.1.1.1')
    await call(upload(await gzAt(2), 1), '9.9.9.9')
    const bodies = [{ v: 2 }, { v: 2, build: '0.3.0+283dbb58f6a79921' }, { v: 2, build: 1 }]
    for (const [i, body] of bodies.entries()) {
      const res = await call(reportReq(2, sameOrigin, 'application/json', body), `3.3.3.${i + 1}`)
      assert.equal(res.status, 409, JSON.stringify(body))
      assert.equal(((await res.json()) as { error: string }).error, 'build-mismatch')
    }
    const head = svc.chain().stack.at(-1)!
    assert.equal(head.failReports.length, 0)
    assert.equal(svc.chain().stack.length, 2, '链头没有被回滚')
    // 同 build 的上报照常计数
    assert.equal(((await (await call(reportReq(2), '3.3.3.9')).json()) as { outcome: string }).outcome, 'recorded')
  })
})
