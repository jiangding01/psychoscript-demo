import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_ATTEMPTS, actionFromHandoff, canStart, initialRelayState, isBusy, isLocalOnly, isSelfExtended, lastHandoff, relayReducer } from '../src/rooms/relay/relayMachine.ts'
import type { RelayAction, RelayState } from '../src/rooms/relay/relayMachine.ts'
import type { Report } from '../src/vm/relay.ts'
import type { RelayMeta } from '../src/vm/relayClient.ts'

const star = (id: number) => ({ id, x: 0.5, y: 0.5, color: '#f5a623' as const, word: 'w02', device: 'mobile' as const })
const sky = (n: number): Report => ({ wakes: n, stars: Array.from({ length: n }, (_, i) => star(i + 1)), edges: [] })
const meta = (version: number): RelayMeta => ({
  version,
  seq: version,
  history: version ? [{ n: version, colo: 'HKG', device: 'mobile', bytes: 50_000, gzBytes: 7_000, at: 1 }] : [],
})
const run = (s: RelayState, ...actions: RelayAction[]) => actions.reduce(relayReducer, s)

const idle = run(initialRelayState, { type: 'LOADED', report: sky(5), meta: meta(5), mode: 'online' })
const uploading = run(
  idle,
  { type: 'START' },
  { type: 'DOWNLOADED', attempt: 1, meta: meta(5), bytes: 50_000, gzBytes: 7_000 },
  { type: 'STEPPED', attempt: 1, report: sky(6), resumeMs: 2.5, bytes: 51_000 },
  { type: 'PACKED', attempt: 1, gzBytes: 7_100 },
  { type: 'UPLOAD' },
)

describe('接力状态机：首屏', () => {
  it('loading → idle，带上星空与元数据', () => {
    assert.equal(initialRelayState.phase, 'loading')
    assert.equal(idle.phase, 'idle')
    assert.equal(idle.report?.stars.length, 5)
    assert.equal(idle.meta?.version, 5)
    assert.ok(canStart(idle))
  })

  it('空服务器：report 为 null 也进入 idle', () => {
    const s = relayReducer(initialRelayState, { type: 'LOADED', report: null, meta: meta(0), mode: 'online' })
    assert.equal(s.phase, 'idle')
    assert.equal(s.report, null)
  })

  it('加载失败 → load-error，RELOAD 回到 loading', () => {
    const failed = relayReducer(initialRelayState, { type: 'LOAD_FAILED', kind: 'load', reason: 'TypeError' })
    assert.equal(failed.phase, 'load-error')
    assert.deepEqual(failed.error, { kind: 'load', reason: 'TypeError' })
    assert.ok(!canStart(failed))
    const again = relayReducer(failed, { type: 'RELOAD' })
    assert.equal(again.phase, 'loading')
    assert.equal(again.error, null)
  })
})

describe('接力状态机：一次完整交接', () => {
  it('idle → downloading → resuming → landing → suspending → uploading → done', () => {
    const s1 = relayReducer(idle, { type: 'START' })
    assert.equal(s1.phase, 'downloading')
    assert.ok(isBusy(s1) && !canStart(s1))
    const s2 = relayReducer(s1, { type: 'DOWNLOADED', attempt: 1, meta: meta(5), bytes: 50_000, gzBytes: 7_000 })
    assert.equal(s2.phase, 'resuming')
    assert.equal(s2.run?.downGz, 7_000)
    assert.equal(s2.run?.downRaw, 50_000)
    const s3 = relayReducer(s2, { type: 'STEPPED', attempt: 1, report: sky(6), resumeMs: 2.5, bytes: 51_000 })
    assert.equal(s3.phase, 'landing')
    assert.equal(s3.report?.stars.length, 6)
    assert.equal(s3.run?.starId, 6)
    assert.equal(s3.run?.resumeMs, 2.5)
    assert.equal(s3.lastResumeMs, 2.5)
    const s4 = relayReducer(s3, { type: 'PACKED', attempt: 1, gzBytes: 7_100 })
    assert.equal(s4.phase, 'suspending')
    assert.equal(s4.run?.upGz, 7_100)
    const s5 = relayReducer(s4, { type: 'UPLOAD' })
    assert.equal(s5.phase, 'uploading')
    const done = relayReducer(s5, { type: 'SUCCEEDED', report: sky(6), meta: meta(6), resumeMs: 2.5, attempts: 1 })
    assert.equal(done.phase, 'done')
    assert.deepEqual(done.result, { version: 6, starId: 6, resumeMs: 2.5, upGz: 7_100, attempts: 1 })
    assert.equal(done.meta?.version, 6)
    assert.equal(done.baseReport, done.report)
    assert.ok(canStart(done))
  })

  it('done 后可以再接一棒，结果清空', () => {
    const done = relayReducer(uploading, { type: 'SUCCEEDED', report: sky(6), meta: meta(6), resumeMs: 2.5, attempts: 1 })
    const again = relayReducer(done, { type: 'START' })
    assert.equal(again.phase, 'downloading')
    assert.equal(again.result, null)
    assert.equal(again.baseReport?.stars.length, 6)
  })

  it('乱序 action 被忽略（状态不变）', () => {
    assert.equal(relayReducer(idle, { type: 'UPLOAD' }), idle)
    assert.equal(relayReducer(idle, { type: 'STEPPED', attempt: 1, report: sky(6), resumeMs: 1, bytes: 1 }), idle)
    assert.equal(relayReducer(idle, { type: 'SUCCEEDED', report: sky(6), meta: meta(6), resumeMs: 1, attempts: 1 }), idle)
    assert.equal(relayReducer(idle, { type: 'FAILED', kind: 'runtime', reason: 'x' }), idle)
    assert.equal(relayReducer(idle, { type: 'LOADED', report: null, meta: meta(0), mode: 'online' }), idle)
    const busy = relayReducer(idle, { type: 'START' })
    assert.equal(relayReducer(busy, { type: 'START' }), busy, '忙时不能重复开始')
  })
})

describe('接力状态机：409 冲突', () => {
  it('冲突 → conflict-retry，星空回退、元数据换成最新，仍算忙（自动重试中）', () => {
    const c = relayReducer(uploading, { type: 'CONFLICT', attempt: 1, meta: meta(7) })
    assert.equal(c.phase, 'conflict-retry')
    assert.equal(c.report?.stars.length, 5, '没被收下的星要撤掉')
    assert.equal(c.meta?.version, 7)
    assert.deepEqual(c.conflict, { meta: meta(7), attempt: 1, exhausted: false })
    assert.ok(isBusy(c) && !canStart(c))
  })

  it('自动重试：conflict-retry 收到下一次 DOWNLOADED 回到 resuming，attempt 递增', () => {
    const c = relayReducer(uploading, { type: 'CONFLICT', attempt: 1, meta: meta(7) })
    const r = relayReducer(c, { type: 'DOWNLOADED', attempt: 2, meta: meta(7), bytes: 52_000, gzBytes: 7_200 })
    assert.equal(r.phase, 'resuming')
    assert.equal(r.run?.attempt, 2)
    assert.equal(r.conflict, null)
  })

  it('CONFLICT 永远不是 exhausted，即使 attempt 已到上限；exhausted 只在 EXHAUSTED 后成立', () => {
    const c = relayReducer(uploading, { type: 'CONFLICT', attempt: MAX_ATTEMPTS, meta: meta(9) })
    assert.equal(c.conflict?.exhausted, false)
    assert.ok(isBusy(c) && !canStart(c))
    const out = relayReducer(c, { type: 'EXHAUSTED', meta: meta(9) })
    assert.equal(out.phase, 'conflict-retry')
    assert.equal(out.conflict?.exhausted, true)
    assert.equal(out.conflict?.meta.version, 9)
    assert.ok(!isBusy(out) && canStart(out))
    const again = relayReducer(out, { type: 'START' })
    assert.equal(again.phase, 'downloading')
    assert.equal(again.conflict, null)
  })
})

describe('接力状态机：降级、本机接棒与失败', () => {
  it('429 / 5xx → 只读模式：撤回星星，回到 idle，之后接棒只在本机跑', () => {
    const s = relayReducer(uploading, { type: 'READ_ONLY' })
    assert.equal(s.phase, 'idle')
    assert.equal(s.mode, 'read-only')
    assert.equal(s.report?.stars.length, 5)
    assert.ok(canStart(s) && isLocalOnly(s))
  })

  it('首屏 GET 就 429 / 5xx：进入只读，星空为空', () => {
    const s = relayReducer(initialRelayState, { type: 'LOAD_READ_ONLY', report: null, meta: null })
    assert.equal(s.phase, 'idle')
    assert.equal(s.mode, 'read-only')
    assert.ok(canStart(s))
  })

  it('self-extend：本机接一棒展示（local-done），服务器状态不变，可再接', () => {
    const s = relayReducer(uploading, { type: 'LOCAL_DONE', reason: 'self-extend', report: sky(6), resumeMs: 1, meta: meta(5) })
    assert.equal(s.phase, 'local-done')
    assert.equal(s.mode, 'online')
    assert.deepEqual(s.local, { reason: 'self-extend', starId: 6 })
    assert.equal(s.report?.stars.length, 6)
    assert.equal(s.baseReport?.stars.length, 5, '基线仍是服务器的星空')
    assert.equal(s.result, null)
    assert.ok(canStart(s))
    assert.ok(isSelfExtended(s), '同网段被拒：主按钮降为次要样式')
    assert.ok(!isSelfExtended(idle))
    assert.ok(!isSelfExtended(relayReducer(uploading, { type: 'LOCAL_DONE', reason: 'read-only', report: sky(6), resumeMs: 1 })))
    assert.ok(!isSelfExtended(relayReducer(s, { type: 'START' })), '再次开始后不再算')
    // 再接一棒失败（如 503）时回退到服务器的星空，而不是本机那一棒
    const again = relayReducer(relayReducer(s, { type: 'START' }), { type: 'READ_ONLY' })
    assert.equal(again.report?.stars.length, 5)
  })

  it('接力中链头坏了 → broken 模式（记下上报是否成功），随后在父快照上本机接一棒', () => {
    const busy = relayReducer(idle, { type: 'START' })
    const b = relayReducer(busy, { type: 'HEAD_BROKEN', meta: meta(5), reported: false })
    assert.equal(b.mode, 'broken')
    assert.equal(b.reported, false)
    assert.ok(isBusy(b))
    const d = relayReducer(b, { type: 'STEPPED', attempt: 1, report: sky(5), resumeMs: 1, bytes: 1 })
    const done = relayReducer(d, { type: 'LOCAL_DONE', reason: 'broken', report: sky(5), resumeMs: 1 })
    assert.equal(done.phase, 'local-done')
    assert.equal(done.local?.reason, 'broken')
    assert.ok(isLocalOnly(done))
  })

  it('首屏链头坏了：LOADED 带 broken 模式', () => {
    const s = relayReducer(initialRelayState, { type: 'LOADED', report: sky(3), meta: meta(4), mode: 'broken', reported: true })
    assert.equal(s.mode, 'broken')
    assert.equal(s.reported, true)
    assert.ok(isLocalOnly(s))
  })

  it('build 不一致 → incompatible：不能再开始', () => {
    const s = relayReducer(relayReducer(idle, { type: 'START' }), { type: 'INCOMPATIBLE', meta: null })
    assert.equal(s.phase, 'incompatible')
    assert.ok(!canStart(s))
    assert.equal(relayReducer(s, { type: 'START' }), s)
    assert.equal(relayReducer(initialRelayState, { type: 'INCOMPATIBLE', meta: meta(3) }).phase, 'incompatible')
  })

  it('服务器拒收 / 冷却 → error(rejected)；页面在后台超时 → error(hidden)', () => {
    const s = relayReducer(uploading, { type: 'FAILED', kind: 'rejected', reason: 'cooldown' })
    assert.equal(s.phase, 'error')
    assert.deepEqual(s.error, { kind: 'rejected', reason: 'cooldown' })
    const h = relayReducer(uploading, { type: 'FAILED', kind: 'hidden', reason: 'hidden' })
    assert.deepEqual(h.error, { kind: 'hidden', reason: 'hidden' })
    assert.ok(canStart(h))
  })

  it('网络失败（任一忙碌阶段）→ error(network)，可重试并清掉错误', () => {
    for (const s0 of [relayReducer(idle, { type: 'START' }), uploading]) {
      const s = relayReducer(s0, { type: 'FAILED', kind: 'network', reason: 'fetch failed' })
      assert.equal(s.phase, 'error')
      assert.equal(s.error?.kind, 'network')
      assert.equal(s.report?.stars.length, 5)
      const retry = relayReducer(s, { type: 'START' })
      assert.equal(retry.phase, 'downloading')
      assert.equal(retry.error, null)
    }
  })

  it('非忙碌时的失败被忽略', () => {
    assert.equal(relayReducer(idle, { type: 'FAILED', kind: 'network', reason: 'x' }), idle)
    assert.equal(relayReducer(idle, { type: 'READ_ONLY' }), idle)
  })
})

describe('handoff 事件翻译与辅助函数', () => {
  it('actionFromHandoff 覆盖四种阶段', () => {
    assert.equal(actionFromHandoff({ stage: 'downloaded', attempt: 1, meta: meta(1), bytes: 1, gzBytes: 1 }).type, 'DOWNLOADED')
    assert.equal(actionFromHandoff({ stage: 'stepped', attempt: 1, report: sky(1), resumeMs: 1, bytes: 1 }).type, 'STEPPED')
    assert.equal(actionFromHandoff({ stage: 'packed', attempt: 1, gzBytes: 1 }).type, 'PACKED')
    assert.deepEqual(actionFromHandoff({ stage: 'conflict', attempt: 2, meta: meta(3) }), { type: 'CONFLICT', attempt: 2, meta: meta(3) })
  })

  it('lastHandoff 取当前链头那一棒；回滚后链头回到旧版本时取旧的那条', () => {
    assert.equal(lastHandoff(null), null)
    assert.equal(lastHandoff(meta(0)), null)
    assert.equal(lastHandoff(meta(4))?.n, 4)
    const rolled: RelayMeta = {
      version: 1,
      seq: 2,
      history: [
        { n: 1, colo: 'HKG', device: 'mobile', bytes: 1, gzBytes: 1, at: 1 },
        { n: 2, colo: 'LAX', device: 'desktop', bytes: 1, gzBytes: 1, at: 2, rolledBack: true },
      ],
    }
    assert.equal(lastHandoff(rolled)?.colo, 'HKG')
  })
})
