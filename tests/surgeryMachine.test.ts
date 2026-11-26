import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { en } from '../src/i18n/en.ts'
import { zh } from '../src/i18n/zh.ts'
import { canResume, emptyNoteKey, initialSurgeryState, surgeryReducer, validateTotal, verdictOf } from '../src/rooms/surgery/surgeryMachine.ts'
import type { Outcome, Run, SnapInfo, SurgeryAction, SurgeryState } from '../src/rooms/surgery/surgeryMachine.ts'

const snap: SnapInfo = {
  format: 3,
  size: 6000,
  gzipSize: 1700,
  build: '0.3.0+x',
  hosts: 'h',
  runId: 'r',
  sourceCount: 1,
  rootCount: 3,
  recordCount: 91,
  orderIndex: 81,
  orderEntries: ['budget', 100, 7, 'total', 80, 7],
  vars: { budget: 100, total: 80 },
  sig: 'abcd…ef01',
}
const paid = (over: Partial<Extract<Outcome, { kind: 'paid' }>> = {}): Outcome => ({ kind: 'paid', orderId: 1, paid: 1, key: 'r:7', deduped: false, ...over })
const run = (s: SurgeryState, ...actions: SurgeryAction[]) => actions.reduce(surgeryReducer, s)

const ready = run(initialSurgeryState, { type: 'BOOTED', snap })

describe('手术台状态机：启动', () => {
  it('booting → ready，输入框填快照原值（80，等用户自己改），开关全关', () => {
    assert.equal(initialSurgeryState.phase, 'booting')
    assert.equal(ready.phase, 'ready')
    assert.equal(ready.input, '80')
    assert.equal(ready.hmac, false)
    assert.equal(ready.idem, false)
    assert.equal(ready.snap, snap)
  })

  it('启动失败 → failed 并带错误；ready 之后再收到 BOOTED / BOOT_FAILED 被忽略', () => {
    const failed = run(initialSurgeryState, { type: 'BOOT_FAILED', message: 'boom' })
    assert.equal(failed.phase, 'failed')
    assert.equal(failed.error, 'boom')
    assert.equal(run(ready, { type: 'BOOT_FAILED', message: 'x' }), ready)
    assert.equal(run(ready, { type: 'BOOTED', snap }), ready)
  })

  it('booting / failed 时输入、开关、恢复、还原都不生效', () => {
    for (const s of [initialSurgeryState, run(initialSurgeryState, { type: 'BOOT_FAILED', message: 'x' })]) {
      assert.equal(run(s, { type: 'INPUT', value: '5' }), s)
      assert.equal(run(s, { type: 'SET_HMAC', on: true }), s)
      assert.equal(run(s, { type: 'SET_IDEM', on: true }), s)
      assert.equal(run(s, { type: 'RESUME' }), s)
      assert.equal(run(s, { type: 'RESET' }), s)
    }
  })
})

describe('手术台状态机：编辑与开关', () => {
  it('INPUT 保存原文（含非法值），并清掉旧结果', () => {
    const withRun = run(ready, { type: 'RESUME' }, { type: 'RESUMED', outcome: paid() })
    assert.equal(withRun.runs.length, 1)
    const edited = run(withRun, { type: 'INPUT', value: 'abc' })
    assert.equal(edited.input, 'abc')
    assert.deepEqual(edited.runs, [])
  })

  it('SET_HMAC / SET_IDEM 切换：当前结果挪进「上一轮」灰显保留，新结果出来后清掉上一轮', () => {
    const withRun = run(ready, { type: 'RESUME' }, { type: 'RESUMED', outcome: paid() })
    const a = run(withRun, { type: 'SET_HMAC', on: true })
    assert.equal(a.hmac, true)
    assert.deepEqual(a.runs, [])
    assert.deepEqual(a.prev, withRun.runs)
    const b = run(withRun, { type: 'SET_IDEM', on: true })
    assert.equal(b.idem, true)
    assert.deepEqual(b.runs, [])
    assert.deepEqual(b.prev, withRun.runs)
    // 连切两次开关、中间没有新结果：保留原来那一轮，不被空结果覆盖（最多一轮）
    const c = run(a, { type: 'SET_IDEM', on: true })
    assert.deepEqual(c.prev, withRun.runs)
    // 新结果出来后上一轮清掉
    const d = run(a, { type: 'RESUME' }, { type: 'RESUMED', outcome: paid() })
    assert.deepEqual(d.prev, [])
    assert.equal(d.runs.length, 1)
  })

  it('INPUT 与 RESET 连上一轮一起清掉；RESET 还清掉 tamperSeen', () => {
    const edited = run(ready, { type: 'INPUT', value: '1' }, { type: 'RESUME' }, { type: 'RESUMED', outcome: paid() }, { type: 'SET_HMAC', on: true })
    assert.equal(edited.prev.length, 1)
    assert.equal(edited.tamperSeen, true)
    assert.deepEqual(run(edited, { type: 'INPUT', value: '2' }).prev, [])
    const reset = run(edited, { type: 'RESET' })
    assert.deepEqual(reset.prev, [])
    assert.equal(reset.tamperSeen, false)
  })

  it('tamperSeen：只有用改过的价恢复且结果不是 error 才置位', () => {
    assert.equal(run(ready, { type: 'RESUME' }, { type: 'RESUMED', outcome: paid({ paid: 80 }) }).tamperSeen, false)
    const edited = run(ready, { type: 'INPUT', value: '1' })
    assert.equal(run(edited, { type: 'RESUME' }, { type: 'RESUMED', outcome: { kind: 'error', message: 'x' } }).tamperSeen, false)
    assert.equal(run(edited, { type: 'RESUME' }, { type: 'RESUMED', outcome: paid() }).tamperSeen, true)
  })

  it('恢复中不接受输入与开关变化', () => {
    const busy = run(ready, { type: 'RESUME' })
    assert.equal(busy.phase, 'resuming')
    assert.equal(run(busy, { type: 'INPUT', value: '9' }), busy)
    assert.equal(run(busy, { type: 'SET_HMAC', on: true }), busy)
    assert.equal(run(busy, { type: 'SET_IDEM', on: true }), busy)
    assert.equal(run(busy, { type: 'RESET' }), busy)
  })
})

describe('手术台状态机：恢复', () => {
  it('RESUME → resuming → RESUMED 记一条结果，序号递增，并记下当时的开关与金额', () => {
    const s = run(
      ready,
      { type: 'SET_HMAC', on: true },
      { type: 'INPUT', value: '12.5' },
      { type: 'RESUME' },
      { type: 'RESUMED', outcome: paid({ paid: 12.5 }) },
      { type: 'RESUME' },
      { type: 'RESUMED', outcome: paid({ deduped: true }) },
    )
    assert.equal(s.phase, 'ready')
    assert.deepEqual(s.runs.map((r) => [r.n, r.hmac, r.idem, r.total]), [[1, true, false, 12.5], [2, true, false, 12.5]])
  })

  it('输入非法时 RESUME 不生效；恢复中重复 RESUME 也不生效', () => {
    const bad = run(ready, { type: 'INPUT', value: '' })
    assert.equal(canResume(bad), false)
    assert.equal(run(bad, { type: 'RESUME' }), bad)
    const busy = run(ready, { type: 'RESUME' })
    assert.equal(run(busy, { type: 'RESUME' }), busy)
  })

  it('RESUME 带 fresh 时先清空旧结果', () => {
    const one = run(ready, { type: 'RESUME' }, { type: 'RESUMED', outcome: paid() })
    assert.equal(run(one, { type: 'RESUME' }).runs.length, 1)
    assert.equal(run(one, { type: 'RESUME', fresh: true }).runs.length, 0)
  })

  it('没有在恢复时收到 RESUMED 被忽略', () => {
    assert.equal(run(ready, { type: 'RESUMED', outcome: paid() }), ready)
  })

  it('RESET 把输入还原为原快照的 total，清空结果，保留开关', () => {
    const s = run(ready, { type: 'SET_IDEM', on: true }, { type: 'INPUT', value: '3' }, { type: 'RESUME' }, { type: 'RESUMED', outcome: paid() }, { type: 'RESET' })
    assert.equal(s.input, '80')
    assert.deepEqual(s.runs, [])
    assert.equal(s.idem, true)
    assert.equal(s.phase, 'ready')
  })
})

describe('输入校验', () => {
  it('合法值', () => {
    for (const [s, v] of [['1', 1], ['80', 80], [' 12.5 ', 12.5], ['0', 0], ['-0', 0], ['-5', -5], ['0.01', 0.01], ['1000000', 1_000_000], ['007', 7]] as const) {
      assert.deepEqual(validateTotal(s), { ok: true, value: v }, s)
    }
  })

  it('空：empty', () => {
    assert.deepEqual(validateTotal(''), { ok: false, reason: 'empty' })
    assert.deepEqual(validateTotal('   '), { ok: false, reason: 'empty' })
  })

  it('不是纯数字：format', () => {
    for (const s of ['abc', '1e3', '0x10', '1,000', '.5', '5.', '+5', '--5', '１２', 'Infinity', 'NaN', '1 2', '１']) {
      assert.deepEqual(validateTotal(s), { ok: false, reason: 'format' }, s)
    }
  })

  it('超过两位小数：decimals', () => {
    assert.deepEqual(validateTotal('1.234'), { ok: false, reason: 'decimals' })
    assert.deepEqual(validateTotal('0.001'), { ok: false, reason: 'decimals' })
  })

  it('超出范围：range', () => {
    assert.deepEqual(validateTotal('1000001'), { ok: false, reason: 'range' })
    assert.deepEqual(validateTotal('-1000000.01'), { ok: false, reason: 'range' })
    assert.deepEqual(validateTotal('99999999999999999999999'), { ok: false, reason: 'range' })
  })
})

const mk = (n: number, total: number, outcome: Outcome, flags: { hmac?: boolean; idem?: boolean } = {}): Run => ({ n, hmac: flags.hmac ?? false, idem: flags.idem ?? false, total, outcome })
const rejected: Outcome = { kind: 'bad-signature', expected: 'a…b', got: 'c…d' }

describe('结果归纳 verdictOf', () => {
  it('没有恢复过：null', () => {
    assert.equal(verdictOf([], 80), null)
  })

  it('签名拒绝：rejected / sage / 0 单', () => {
    const v = verdictOf([mk(1, 1, rejected, { hmac: true }), mk(2, 1, rejected, { hmac: true })], 80)
    assert.deepEqual(v && [v.code, v.tone, v.orders, v.total], ['rejected', 'sage', 0, 0])
  })

  it('篡改被照单全收', () => {
    const v = verdictOf([mk(1, 1, paid())], 80)
    assert.deepEqual(v && [v.code, v.tone, v.orders, v.paid], ['tamperPaid', 'coral', 1, 1])
  })

  it('篡改 + 重放：两单', () => {
    const v = verdictOf([mk(1, 1, paid({ orderId: 1 })), mk(2, 1, paid({ orderId: 2 }))], 80)
    assert.deepEqual(v && [v.code, v.orders, v.total], ['tamperDouble', 2, 2])
  })

  it('篡改 + 幂等：只一单，但金额仍是篡改的', () => {
    const v = verdictOf([mk(1, 1, paid(), { idem: true }), mk(2, 1, paid({ deduped: true }), { idem: true })], 80)
    assert.deepEqual(v && [v.code, v.tone, v.orders, v.total], ['tamperDedup', 'coral', 1, 1])
  })

  it('未篡改：单次 paid、重放 double、幂等 dedup', () => {
    assert.equal(verdictOf([mk(1, 80, paid({ paid: 80 }))], 80)?.code, 'paid')
    assert.equal(verdictOf([mk(1, 80, paid({ paid: 80, orderId: 1 })), mk(2, 80, paid({ paid: 80, orderId: 2 }))], 80)?.code, 'double')
    const d = verdictOf([mk(1, 80, paid({ paid: 80 })), mk(2, 80, paid({ paid: 80, deduped: true }))], 80)
    assert.deepEqual(d && [d.code, d.tone, d.orders], ['dedup', 'sage', 1])
  })

  it('恢复 3 次、幂等关：orders 为 3，文案带真实数量', () => {
    const runs = [1, 2, 3].map((n) => mk(n, 1, paid({ orderId: n })))
    const v = verdictOf(runs, 80)
    assert.deepEqual(v && [v.code, v.orders, v.total], ['tamperDouble', 3, 3])
    assert.match(zh.surgery.verdict.text.tamperDouble('¥1', 3), /3 次.*3 单/)
    assert.match(en.surgery.verdict.text.tamperDouble('¥1', 3), /3 times.*3 orders/)
    const clean = verdictOf([1, 2, 3].map((n) => mk(n, 80, paid({ paid: 80, orderId: n }))), 80)
    assert.deepEqual(clean && [clean.code, clean.orders], ['double', 3])
    assert.match(zh.surgery.verdict.text.double('¥80', 3), /3 次.*3 单/)
  })

  it('改大 total（200）+ 幂等：tamperDedup，文案不说「只付了」而说付的是篡改后的金额', () => {
    const v = verdictOf([mk(1, 200, paid({ paid: 200 }), { idem: true }), mk(2, 200, paid({ paid: 200, deduped: true }), { idem: true })], 80)
    assert.deepEqual(v && [v.code, v.orders, v.paid], ['tamperDedup', 1, 200])
    assert.match(zh.surgery.verdict.text.tamperDedup('¥200'), /篡改后的 ¥200/)
    assert.doesNotMatch(zh.surgery.verdict.text.tamperDedup('¥200'), /只付了/)
    assert.match(en.surgery.verdict.text.tamperDedup('¥200'), /tampered ¥200/)
  })

  it('全是错误：error', () => {
    assert.equal(verdictOf([mk(1, 1, { kind: 'error', message: 'x' })], 80)?.code, 'error')
  })
})

describe('结果区空态文案', () => {
  it('只剩上一轮时用 shelved，彻底没结果才用 empty；中英非空', () => {
    const r = mk(1, 80, paid({ paid: 80 }))
    assert.equal(emptyNoteKey([r]), 'shelved')
    assert.equal(emptyNoteKey([]), 'empty')
    for (const d of [zh, en]) assert.ok(d.surgery.results.shelved.trim().length > 0)
  })
})
