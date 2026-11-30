// 真跑 VM：四种开关组合 + findOrder 精确匹配 + 篡改的字节层面检查。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { attemptResume, prepareKit } from '../src/rooms/surgery/resume.ts'
import type { AttemptConfig } from '../src/rooms/surgery/resume.ts'
import { verdictOf } from '../src/rooms/surgery/surgeryMachine.ts'
import type { Outcome, Run } from '../src/rooms/surgery/surgeryMachine.ts'
import { findOrder, getOrders, inspectSnapshot, patchVar, resetLedger } from '../src/vm/surgery.ts'
import type { Snap, SnapRecord } from '../src/vm/surgery.ts'
import { BASELINE } from '../worker/baseline.ts'

/** 一轮实验：新账本，对同一份快照按同一设置恢复 times 次。 */
const experiment = async (flags: { hmac: boolean; idem: boolean }, total: number, times: number) => {
  const { kit, snap } = await prepareKit()
  const cfg: AttemptConfig = { ...flags, total }
  const outcomes: Outcome[] = []
  for (let i = 0; i < times; i++) outcomes.push(await attemptResume(kit, cfg, snap.vars.total))
  const runs: Run[] = outcomes.map((outcome, i) => ({ n: i + 1, ...cfg, outcome }))
  return { outcomes, runs, ledger: getOrders(), verdict: verdictOf(runs, snap.vars.total), snap }
}

describe('手术台：四种开关组合（total 改成 1，恢复两次）', () => {
  it('两个都关：改过的总价被照单全收，下了两单各 ¥1', async () => {
    const r = await experiment({ hmac: false, idem: false }, 1, 2)
    assert.deepEqual(r.outcomes.map((o) => o.kind === 'paid' && [o.paid, o.deduped]), [[1, false], [1, false]])
    assert.equal(r.ledger.length, 2)
    assert.deepEqual(r.ledger.map((o) => o.total), [1, 1])
    assert.equal(r.verdict?.code, 'tamperDouble')
  })

  it('只开 HMAC：签名不符，两次都被拒，账本为空', async () => {
    const r = await experiment({ hmac: true, idem: false }, 1, 2)
    assert.deepEqual(r.outcomes.map((o) => o.kind), ['bad-signature', 'bad-signature'])
    const o = r.outcomes[0]!
    assert.ok(o.kind === 'bad-signature' && o.expected !== o.got && /^[0-9a-f]{4}…[0-9a-f]{4}$/.test(o.expected))
    assert.equal(r.ledger.length, 0)
    assert.equal(r.verdict?.code, 'rejected')
  })

  it('只开幂等键：只下一单，但金额仍是篡改的 ¥1', async () => {
    const r = await experiment({ hmac: false, idem: true }, 1, 2)
    const [a, b] = r.outcomes
    assert.ok(a?.kind === 'paid' && b?.kind === 'paid')
    assert.equal(a.deduped, false)
    assert.equal(b.deduped, true)
    assert.equal(a.orderId, b.orderId)
    assert.equal(r.ledger.length, 1)
    assert.equal(r.ledger[0]?.total, 1)
    assert.equal(r.verdict?.code, 'tamperDedup')
  })

  it('两个都开：篡改被拒，账本为空', async () => {
    const r = await experiment({ hmac: true, idem: true }, 1, 2)
    assert.deepEqual(r.outcomes.map((o) => o.kind), ['bad-signature', 'bad-signature'])
    assert.equal(r.ledger.length, 0)
    assert.equal(r.verdict?.code, 'rejected')
  })
})

describe('手术台：恢复 3 次与改大 total', () => {
  it('两个都关、恢复 3 次：账本 3 单，结论按 3 单', async () => {
    const r = await experiment({ hmac: false, idem: false }, 1, 3)
    assert.equal(r.ledger.length, 3)
    assert.deepEqual([r.verdict?.code, r.verdict?.orders], ['tamperDouble', 3])
  })

  it('total 改成 200 + 幂等：只一单，金额是 ¥200', async () => {
    const r = await experiment({ hmac: false, idem: true }, 200, 2)
    assert.equal(r.ledger.length, 1)
    assert.equal(r.ledger[0]?.total, 200)
    assert.deepEqual([r.verdict?.code, r.verdict?.paid], ['tamperDedup', 200])
  })
})

describe('手术台：原样快照（total 不改，恢复两次）', () => {
  it('两个都开：签名通过，只付一次 ¥80', async () => {
    const r = await experiment({ hmac: true, idem: true }, 80, 2)
    assert.equal(r.ledger.length, 1)
    assert.equal(r.ledger[0]?.total, 80)
    assert.equal(r.verdict?.code, 'dedup')
  })

  it('只开 HMAC：签名通过，但重放照样下两单', async () => {
    const r = await experiment({ hmac: true, idem: false }, 80, 2)
    assert.equal(r.ledger.length, 2)
    assert.equal(r.verdict?.code, 'double')
  })

  it('两个都关：一次恢复下一单 ¥80', async () => {
    const r = await experiment({ hmac: false, idem: false }, 80, 1)
    assert.equal(r.ledger.length, 1)
    assert.equal(r.verdict?.code, 'paid')
  })

  it('开 HMAC 时，把 total 改成与原值相同不算篡改，签名通过', async () => {
    const r = await experiment({ hmac: true, idem: false }, 80, 1)
    assert.equal(r.outcomes[0]?.kind, 'paid')
  })
})

describe('手术台：快照解剖是真数据', () => {
  it('inspectSnapshot 读出真实结构，patchVar 只改 order.total', async () => {
    resetLedger()
    const { kit, snap } = await prepareKit()
    assert.equal(snap.format, BASELINE.format)
    assert.equal(snap.vars.budget, 100)
    assert.equal(snap.vars.total, 80)
    assert.ok(snap.orderIndex > 0 && snap.recordCount > snap.orderIndex)
    assert.ok(snap.runId.length > 0 && snap.hosts.length > 0 && snap.build.includes('+'))
    assert.ok(snap.gzipSize < snap.size)
    const forged = await inspectSnapshot(patchVar(kit.original, 'total', 7))
    assert.equal(forged.vars.total, 7)
    assert.equal(forged.vars.budget, 100)
    assert.equal(forged.recordCount, snap.recordCount)
  })
})

const obj = (...o: unknown[]): SnapRecord => ({ t: 'Obj', o })
const snapOf = (...records: SnapRecord[]): Pick<Snap, 'records'> => ({ records })

describe('findOrder：键集合恰好是 budget、total', () => {
  const real = obj('budget', 100, 7, 'total', 80, 7)

  it('找到真正的 order 对象', () => {
    assert.equal(findOrder(snapOf(real)), real)
    assert.equal(findOrder(snapOf(obj('total', 80, 7, 'budget', 100, 7))) !== undefined, true, '键顺序无关')
  })

  it('多一个键的对象不算', () => {
    assert.equal(findOrder(snapOf(obj('budget', 100, 7, 'total', 80, 7, 'tip', 5, 7))), undefined)
  })

  it('少一个键的对象不算', () => {
    assert.equal(findOrder(snapOf(obj('budget', 100, 7))), undefined)
    assert.equal(findOrder(snapOf(obj('total', 80, 7))), undefined)
  })

  it('budget / total 只出现在值里的对象不算（旧实现用 includes 会误中）', () => {
    assert.equal(findOrder(snapOf(obj('a', 'budget', 7, 'b', 'total', 7))), undefined)
    assert.equal(findOrder(snapOf(obj('budget', 'total', 7))), undefined)
  })

  it('键重复（两个 budget）不算', () => {
    assert.equal(findOrder(snapOf(obj('budget', 1, 7, 'budget', 2, 7))), undefined)
  })

  it('其他 t 类型、o 不是数组、长度不是 3 的倍数都不算', () => {
    assert.equal(findOrder(snapOf({ t: 'Object', o: ['budget', 100, 7, 'total', 80, 7] })), undefined)
    assert.equal(findOrder(snapOf({ t: 'Obj' })), undefined)
    assert.equal(findOrder(snapOf(obj('budget', 100, 'total', 80))), undefined)
  })

  it('干扰对象在前，仍然返回真正的那个', () => {
    const decoys = [obj('budget', 1, 7, 'total', 2, 7, 'x', 3, 7), obj('budget', 1, 7), { t: 'Object', o: ['budget', 1, 'total', 2] }]
    assert.equal(findOrder(snapOf(...decoys, real)), real)
  })

  it('patchVar 在找不到 order 时报错而不是乱改', () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ format: 3, header: { build: 'x', sources: [] }, records: [obj('budget', 1, 7, 'total', 2, 7, 'x', 3, 7)] }))
    assert.throws(() => patchVar(bytes, 'total', 1), /order record not found/)
  })
})
