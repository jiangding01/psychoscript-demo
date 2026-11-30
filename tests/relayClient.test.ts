import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Host, Runtime, toBytes } from 'psychoscript'
import { gunzip, gzip } from '../src/vm/gzip.ts'
import { stepRelay } from '../src/vm/relay.ts'
import type { Visitor } from '../src/vm/relay.ts'
import {
  RESUME_TIMEOUTS, abortError, classifyError, genesisSnap, handoff, httpError, isAbortError, isCompatible, loadRelay, localStep,
  networkError, runChecked,
} from '../src/vm/relayClient.ts'
import type { FetchLike, HandoffEvent, Remote, ResumeEnv } from '../src/vm/relayClient.ts'
import { validateSnapshot } from '../worker/validate.ts'
import { BASELINE } from '../worker/baseline.ts'
import { missingFeatures } from '../src/vm/features.ts'
import { toBase64 } from '../worker/http.ts'
import type { Handoff, StateDTO } from '../worker/protocol.ts'
import { findDevBackdoor } from '../scripts/assertProdWorker.ts'

const visitor: Visitor = { color: '#f5a623', word: 'w02', device: 'mobile' }
const dec = (b: Uint8Array) => new TextDecoder().decode(b)
const enc = (s: string) => new TextEncoder().encode(s)

/** 从 genesis 走 n 步后的快照（原始字节）。 */
const snapshotAt = async (n: number): Promise<Uint8Array> => {
  let bytes = genesisSnap().bytes
  for (let i = 0; i < n; i++) bytes = (await stepRelay(bytes, visitor)).bytes
  return bytes
}

/**
 * 结构损坏但能通过服务端校验的快照：把程序变量 wakes（寄存器数组里紧跟 sky、edges 两个引用之后的数字）
 * 和交给 nextVisitor 的星空对象里的 wakes 都换成一个已知字符串。peek 与 step 都会交出不合规的数据。
 */
const corrupt = (bytes: Uint8Array): Uint8Array => {
  const s = JSON.parse(dec(bytes)) as { records: { t?: string; e?: unknown[]; v?: unknown[] }[] }
  const isRef = (x: unknown) => Array.isArray(x) && x[0] === 'r'
  for (const r of s.records) {
    if (r.t === 'Object' && r.e?.[0] === 'wakes') r.e[1] = 'Object'
    if (r.t === 'Array' && r.v && r.v.length > 4 && isRef(r.v[0]) && isRef(r.v[1]) && typeof r.v[2] === 'number' && isRef(r.v[3])) r.v[2] = 'Object'
  }
  return enc(JSON.stringify(s))
}

/** 恢复后进入死循环、但 build / hosts 与接力程序一致的快照（模拟恶意链头）。 */
const loopSnapshot = async (): Promise<Uint8Array> => {
  let parked!: () => void
  const p = new Promise<void>((r) => (parked = r))
  const rt = Runtime.make({
    limits: {},
    globals: () => ({
      nextVisitor: Host.fn(() => (parked(), new Promise(() => {})), { type: 'async', idempotent: true }),
      report: Host.fn(() => {}),
    }),
  })
  const program = rt.program('await nextVisitor()\nwhile (true) {}')
  const running = program.run()
  await p
  const out = await program.suspend()
  await running
  if (!('state' in out)) throw new Error('did not suspend')
  return toBytes(out.state)
}

const history = (n: number): Handoff[] => Array.from({ length: n }, (_, i) => ({ n: i + 1, colo: 'HKG', device: 'mobile', bytes: 1, gzBytes: 1, at: i }))
const snapDto = async (v: number, bytes: Uint8Array) => ({ v, gz: toBase64(await gzip(bytes)) })
const stateDto = async (head: [number, Uint8Array], parent: [number, Uint8Array] | null, seq = head[0]): Promise<StateDTO> => ({
  head: await snapDto(...head),
  parent: parent ? await snapDto(...parent) : null,
  history: history(seq),
  seq,
})

type Call = { url: string; method: string; headers: Headers; body: Uint8Array | null; signal: AbortSignal | null }

/** 按顺序回放预设响应的 fetch mock，并记录每次请求。 */
const mockFetch = (responses: (() => Response | Promise<Response>)[]) => {
  const calls: Call[] = []
  const impl: FetchLike = async (url, init) => {
    const raw = init?.body
    const body = raw == null ? null : typeof raw === 'string' ? enc(raw) : new Uint8Array(raw as Uint8Array)
    calls.push({ url, method: init?.method ?? 'GET', headers: new Headers(init?.headers), body, signal: init?.signal ?? null })
    const next = responses.shift()
    if (!next) throw new Error('unexpected fetch ' + url)
    return next()
  }
  return { impl, calls }
}

/** 可控的恢复环境：可见性可切换，超时信号由测试手动触发。 */
const fakeEnv = (visible = true) => {
  const timers: { ms: number; ctl: AbortController }[] = []
  const hiddenCbs = new Set<() => void>()
  let vis = visible
  const env: ResumeEnv = {
    visible: () => vis,
    onHidden: (cb) => (hiddenCbs.add(cb), () => hiddenCbs.delete(cb)),
    timeout: (ms) => {
      const ctl = new AbortController()
      timers.push({ ms, ctl })
      return ctl.signal
    },
  }
  return {
    env,
    timers,
    fire: (i: number) => timers[i]!.ctl.abort(new DOMException('timed out', 'TimeoutError')),
    hide: () => {
      vis = false
      for (const cb of hiddenCbs) cb()
    },
  }
}

/** 模拟 VM：一直跑，直到 signal 被打断时以 AbortError reject。 */
const hang = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('The run was aborted.', 'AbortError')), { once: true }))

const tick = () => new Promise((r) => setTimeout(r, 0))
const okReport = (url: string) => url.endsWith('/report')

describe('runChecked：恢复失败的判定', () => {
  const good = genesisSnap().bytes

  it(`默认两次超时 ${RESUME_TIMEOUTS.join(' + ')} ms`, () => {
    assert.deepEqual([...RESUME_TIMEOUTS], [1500, 5000])
  })

  it('第一次 1.5 s 超时、第二次 5 s 内完成 → 成功，不算失败', async () => {
    const f = fakeEnv()
    let n = 0
    const p = runChecked(good, (s) => (++n === 1 ? hang(s) : Promise.resolve('ok')), { env: f.env })
    await tick()
    f.fire(0)
    assert.deepEqual(await p, { ok: true, value: 'ok' })
    assert.deepEqual(f.timers.map((t) => t.ms), [1500, 5000])
  })

  it('页面全程可见、两次都超时 → timeout（可上报）', async () => {
    const f = fakeEnv()
    const p = runChecked(good, hang, { env: f.env })
    await tick()
    f.fire(0)
    await tick()
    f.fire(1)
    const r = await p
    assert.ok(!r.ok && r.failure === 'timeout')
  })

  it('后台标签页超时 → hidden（不上报）：超时期间切到后台，或开始时就不可见', async () => {
    const f = fakeEnv()
    const p = runChecked(good, hang, { env: f.env })
    await tick()
    f.hide()
    f.fire(0)
    const r = await p
    assert.ok(!r.ok && r.failure === 'hidden')
    const g = fakeEnv(false)
    const p2 = runChecked(good, hang, { env: g.env })
    await tick()
    g.fire(0)
    const r2 = await p2
    assert.ok(!r2.ok && r2.failure === 'hidden')
  })

  it('VM 抛出非 SnapshotError 异常 → vm-error；SnapshotError → incompatible', async () => {
    const r = await runChecked(good, () => Promise.reject(new TypeError('boom')), { env: fakeEnv().env })
    assert.ok(!r.ok && r.failure === 'vm-error')
    const snapErr = Object.assign(new Error('bad'), { name: 'SnapshotError' })
    const r2 = await runChecked(good, () => Promise.reject(snapErr), { env: fakeEnv().env })
    assert.ok(!r2.ok && r2.failure === 'incompatible')
  })

  it('旧浏览器缺 API（如 AbortSignal.any、Promise.withResolvers）：归为 incompatible，不当成 vm-error 上报', async () => {
    let ran = false
    const r = await runChecked(good, async () => ((ran = true), 1), { env: fakeEnv().env, features: () => ['Promise.withResolvers'] })
    assert.ok(!r.ok && r.failure === 'incompatible')
    assert.equal(ran, false)
    const missing = missingFeatures({ Promise: {}, Object, AbortSignal: {}, Array })
    for (const f of ['Promise.withResolvers', 'AbortSignal.any', 'AbortSignal.timeout', 'CompressionStream', 'setImmediate', 'DataView.prototype.setFloat64', 'ArrayBuffer.prototype.slice']) assert.ok(missing.includes(f), f)
    assert.deepEqual(missingFeatures(), [], 'Node（含补丁）环境齐全')
  })

  it('handoff 遇到缺 API：incompatible，不上报不上传', async () => {
    const { impl, calls } = mockFetch([])
    const out = await handoff(visitor, await remoteOf(1, await snapshotAt(1)), { fetch: impl, env: fakeEnv().env, features: () => ['AbortSignal.any'] })
    assert.equal(out.kind, 'incompatible')
    assert.equal(calls.length, 0)
  })

  it('build 不一致：不恢复，直接 incompatible', async () => {
    const other = enc(dec(good).replace(/"build":"[^"]+"/, '"build":"0.0.0+deadbeef"'))
    assert.ok(!isCompatible(other))
    let ran = false
    const r = await runChecked(other, async () => ((ran = true), 1), { env: fakeEnv().env })
    assert.ok(!r.ok && r.failure === 'incompatible')
    assert.equal(ran, false)
  })

  it('卸载（外部 signal）引起的 abort：抛 AbortError，不算失败', async () => {
    const ctl = new AbortController()
    const p = runChecked(good, hang, { env: fakeEnv().env, signal: ctl.signal })
    await tick()
    ctl.abort()
    await assert.rejects(p, (e: unknown) => isAbortError(e))
  })

  it('真实 VM：恶意链头恢复后死循环，被超时 signal 打断，两次超时 → timeout', async () => {
    const bytes = await loopSnapshot()
    assert.ok(isCompatible(bytes), '与接力程序 build / hosts 一致')
    const { stepRelay: step } = await import('../src/vm/relay.ts')
    const t0 = performance.now()
    const r = await runChecked(bytes, (s) => step(bytes, visitor, s), { timeouts: [60, 120], env: { ...fakeEnv().env, timeout: (ms) => AbortSignal.timeout(ms) } })
    assert.ok(!r.ok && r.failure === 'timeout', JSON.stringify(r))
    assert.ok(performance.now() - t0 < 2000)
  })
})

describe('loadRelay：首屏一次 GET', () => {
  it('正常：读出链头星空', async () => {
    const head = await snapshotAt(3)
    const { impl, calls } = mockFetch([async () => Response.json(await stateDto([3, head], [2, await snapshotAt(2)]))])
    const r = await loadRelay({ fetch: impl, env: fakeEnv().env })
    assert.equal(r.status, 'ok')
    assert.ok(r.status === 'ok' && r.report.wakes === 3)
    assert.equal(r.remote.parent?.v, 2)
    assert.equal(calls.length, 1)
  })

  it('坏链头（能过服务端校验）：上报 {v, build}，并用父快照展示星空', async () => {
    const parent = await snapshotAt(2)
    const bad = corrupt(await snapshotAt(3))
    assert.deepEqual(validateSnapshot(dec(bad)), { ok: true }, '服务端校验放行')
    const { impl, calls } = mockFetch([async () => Response.json(await stateDto([3, bad], [2, parent])), () => Response.json({ outcome: 'recorded', head: 3 })])
    const r = await loadRelay({ fetch: impl, env: fakeEnv().env })
    assert.equal(r.status, 'broken')
    assert.ok(r.status === 'broken' && r.report?.wakes === 2)
    assert.equal(calls[1]!.url, '/api/relay/report')
    assert.equal(calls[1]!.method, 'POST')
    assert.deepEqual(JSON.parse(dec(calls[1]!.body!)), { v: 3, build: BASELINE.build })
    assert.equal(calls[1]!.headers.get('x-relay'), '1')
    assert.equal(calls[1]!.headers.get('content-type'), 'application/json')
    assert.ok(r.status === 'broken' && r.reported)
  })

  it('坏链头且没有父快照：回落到 genesis', async () => {
    const bad = corrupt(await snapshotAt(1))
    const { impl } = mockFetch([async () => Response.json(await stateDto([1, bad], null)), () => Response.json({ outcome: 'recorded', head: 1 })])
    const r = await loadRelay({ fetch: impl, env: fakeEnv().env })
    assert.ok(r.status === 'broken' && r.report?.wakes === 0)
  })

  it('build 不一致：incompatible，不上报', async () => {
    const other = enc(dec(await snapshotAt(1)).replace(/"build":"[^"]+"/, '"build":"0.0.0+deadbeef"'))
    const { impl, calls } = mockFetch([async () => Response.json(await stateDto([1, other], [0, genesisSnap().bytes]))])
    const r = await loadRelay({ fetch: impl, env: fakeEnv().env })
    assert.equal(r.status, 'incompatible')
    assert.equal(calls.length, 1)
  })

  it('上报请求本身失败（网络）不影响页面，并记下「没报上去」', async () => {
    const bad = corrupt(await snapshotAt(2))
    const { impl } = mockFetch([async () => Response.json(await stateDto([2, bad], [1, await snapshotAt(1)])), () => Promise.reject(new TypeError('fetch failed'))])
    const r = await loadRelay({ fetch: impl, env: fakeEnv().env })
    assert.ok(r.status === 'broken' && !r.reported)
  })

  it('浏览器缺恢复所需的 API：直接 incompatible，不发请求、不上报', async () => {
    const { impl, calls } = mockFetch([])
    const r = await loadRelay({ fetch: impl, env: fakeEnv().env, features: () => ['AbortSignal.any'] })
    assert.equal(r.status, 'incompatible')
    assert.equal(calls.length, 0)
  })

  it('GET 非 2xx 抛 HttpError，fetch 失败抛 NetworkError', async () => {
    const a = mockFetch([() => Response.json({ error: 'rate-limited' }, { status: 429 })])
    await assert.rejects(loadRelay({ fetch: a.impl }), (e: unknown) => classifyError(e).kind === 'read-only')
    const b = mockFetch([() => Promise.reject(new TypeError('fetch failed'))])
    await assert.rejects(loadRelay({ fetch: b.impl }), (e: unknown) => classifyError(e).kind === 'network')
  })

  it('卸载取消：signal 传给 fetch；已 abort 时抛 AbortError，不发上报', async () => {
    const ctl = new AbortController()
    const { impl, calls } = mockFetch([
      () => {
        ctl.abort()
        return Promise.reject(new DOMException('aborted', 'AbortError'))
      },
    ])
    await assert.rejects(loadRelay({ fetch: impl, signal: ctl.signal }), (e: unknown) => isAbortError(e))
    assert.equal(calls[0]!.signal, ctl.signal)
    assert.equal(calls.length, 1)
  })
})

const remoteOf = async (v: number, bytes: Uint8Array, parent: Remote['parent'] = null): Promise<Remote> => ({
  head: { v, bytes, gzBytes: (await gzip(bytes)).length },
  parent,
  history: history(v),
  seq: v,
})

describe('handoff：上传与 409', () => {
  it('成功：x-parent = 链头版本，上传 gzip 快照，复用首屏状态不再 GET；新状态以自己的快照为链头', async () => {
    const r0 = await remoteOf(2, await snapshotAt(2))
    const { impl, calls } = mockFetch([() => Response.json({ v: 3, seq: 3, history: history(3) })])
    const events: HandoffEvent['stage'][] = []
    const out = await handoff(visitor, r0, { fetch: impl, env: fakeEnv().env, onEvent: (e) => void events.push(e.stage) })
    assert.equal(out.kind, 'uploaded')
    assert.ok(out.kind === 'uploaded' && out.report.wakes === 3 && out.attempts === 1)
    assert.equal(out.remote.head.v, 3)
    assert.equal(out.remote.parent?.v, 2)
    assert.deepEqual(events, ['downloaded', 'stepped', 'packed'])
    assert.equal(calls.length, 1)
    const post = calls[0]!
    assert.equal(post.method, 'POST')
    assert.equal(post.headers.get('x-parent'), '2')
    assert.equal(post.headers.get('x-device'), 'mobile')
    assert.equal(post.headers.get('x-relay'), '1', '写接口带自定义头（跨站会触发预检）')
    assert.equal(post.headers.get('content-type'), 'application/gzip')
    assert.ok(dec(await gunzip(post.body!)).includes('nextVisitor'))
  })

  it('409 conflict：用响应里的最新状态重跑，第二次带新链头版本成功', async () => {
    const r0 = await remoteOf(2, await snapshotAt(2))
    const latest = await stateDto([3, await snapshotAt(3)], [2, await snapshotAt(2)])
    const { impl, calls } = mockFetch([() => Response.json({ error: 'conflict', state: latest }, { status: 409 }), () => Response.json({ v: 4, seq: 4, history: history(4) })])
    const events: HandoffEvent[] = []
    const out = await handoff(visitor, r0, { fetch: impl, env: fakeEnv().env, onEvent: (e) => void events.push(e) })
    assert.ok(out.kind === 'uploaded' && out.attempts === 2 && out.report.wakes === 4)
    assert.equal(calls[1]!.headers.get('x-parent'), '3')
    assert.deepEqual(events.map((e) => `${e.stage}#${e.attempt}`), ['downloaded#1', 'stepped#1', 'packed#1', 'conflict#1', 'downloaded#2', 'stepped#2', 'packed#2'])
  })

  it('连续 409 到上限（3 次）后返回 conflict', async () => {
    const r0 = await remoteOf(1, await snapshotAt(1))
    const st = await stateDto([1, await snapshotAt(1)], null)
    const c = () => Response.json({ error: 'conflict', state: st }, { status: 409 })
    const { impl, calls } = mockFetch([c, c, c])
    const out = await handoff(visitor, r0, { fetch: impl, env: fakeEnv().env })
    assert.equal(out.kind, 'conflict')
    assert.equal(calls.length, 3)
  })

  it('409 self-extend：不重试，返回本机这一棒（只展示）与最新状态', async () => {
    const r0 = await remoteOf(2, await snapshotAt(2))
    const st = await stateDto([2, await snapshotAt(2)], [1, await snapshotAt(1)])
    const { impl, calls } = mockFetch([() => Response.json({ error: 'self-extend', state: st }, { status: 409 })])
    const out = await handoff(visitor, r0, { fetch: impl, env: fakeEnv().env })
    assert.equal(out.kind, 'self-extend')
    assert.ok(out.kind === 'self-extend' && out.report.wakes === 3)
    assert.equal(calls.length, 1)
  })

  it('坏链头：不上传，上报后返回 broken，调用方改用父快照本机接一棒', async () => {
    const parent = await snapshotAt(1)
    const r0 = await remoteOf(2, corrupt(await snapshotAt(2)), { v: 1, bytes: parent, gzBytes: 1 })
    const { impl, calls } = mockFetch([() => Response.json({ outcome: 'recorded', head: 2 })])
    const out = await handoff(visitor, r0, { fetch: impl, env: fakeEnv().env })
    assert.equal(out.kind, 'broken')
    assert.equal(calls.length, 1)
    assert.equal(calls[0]!.url, '/api/relay/report')
    const local = await localStep(visitor, r0.parent!, { env: fakeEnv().env })
    assert.ok(local.ok && local.report.wakes === 2)
  })

  it('build 不一致：不上报不上传，返回 incompatible', async () => {
    const other = enc(dec(await snapshotAt(1)).replace(/"hosts":"[^"]+"/, '"hosts":"0000000000000000"'))
    const { impl, calls } = mockFetch([])
    const out = await handoff(visitor, await remoteOf(1, other), { fetch: impl, env: fakeEnv().env })
    assert.equal(out.kind, 'incompatible')
    assert.equal(calls.length, 0)
  })

  it('429 / 5xx / 400 / 403 抛 HttpError；网络失败抛 NetworkError；都不上报', async () => {
    const r0 = await remoteOf(1, await snapshotAt(1))
    for (const [res, kind] of [
      [() => Response.json({ error: 'rate-limited' }, { status: 429 }), 'read-only'],
      [() => new Response('oops', { status: 503 }), 'read-only'],
      [() => Response.json({ error: 'bad-header' }, { status: 400 }), 'rejected'],
      [() => Response.json({ error: 'cooldown', until: 1 }, { status: 403 }), 'rejected'],
      [() => Promise.reject(new TypeError('fetch failed')), 'network'],
    ] as const) {
      const { impl, calls } = mockFetch([res])
      await assert.rejects(handoff(visitor, r0, { fetch: impl, env: fakeEnv().env }), (e: unknown) => classifyError(e).kind === kind)
      assert.equal(calls.filter((c) => okReport(c.url)).length, 0)
    }
  })

  it('卸载取消：上传途中 abort → AbortError，不上报', async () => {
    const ctl = new AbortController()
    const r0 = await remoteOf(1, await snapshotAt(1))
    const { impl, calls } = mockFetch([
      () => {
        ctl.abort()
        return Promise.reject(new DOMException('aborted', 'AbortError'))
      },
    ])
    await assert.rejects(handoff(visitor, r0, { fetch: impl, env: fakeEnv().env, signal: ctl.signal }), (e: unknown) => isAbortError(e))
    assert.equal(calls.length, 1)
  })
})

describe('classifyError：409 / 429 / 5xx / 网络失败分类', () => {
  it('分类', () => {
    assert.deepEqual(classifyError(abortError()), { kind: 'aborted' })
    assert.deepEqual(classifyError(networkError(new TypeError('x'))), { kind: 'network', reason: 'x' })
    assert.deepEqual(classifyError(httpError(429, { error: 'rate-limited' })), { kind: 'read-only', status: 429 })
    assert.deepEqual(classifyError(httpError(500, null)), { kind: 'read-only', status: 500 })
    assert.deepEqual(classifyError(httpError(409, { error: 'conflict' })), { kind: 'rejected', reason: 'conflict' })
    assert.deepEqual(classifyError(httpError(403, { error: 'cooldown' })), { kind: 'rejected', reason: 'cooldown' })
    assert.deepEqual(classifyError(httpError(418, null)), { kind: 'rejected', reason: 'http-418' })
    // VM 抛出的 TypeError 不再被当作网络错误
    assert.deepEqual(classifyError(new TypeError('x')), { kind: 'runtime', reason: 'TypeError' })
  })

  it('生产 Worker 产物断言能识别 dev 专用请求头', () => {
    assert.equal(findDevBackdoor('h.get("x-dev-ip")'), true)
    assert.equal(findDevBackdoor('h.get("cf-connecting-ip")'), false)
  })
})
