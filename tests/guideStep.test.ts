// 手术台步骤条：状态 → 当前步骤（v4.1 规则），含乱序路径。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { guideStep } from '../src/rooms/surgery/guideStep.ts'
import { initialSurgeryState, surgeryReducer } from '../src/rooms/surgery/surgeryMachine.ts'
import type { Outcome, SnapInfo, SurgeryAction, SurgeryState } from '../src/rooms/surgery/surgeryMachine.ts'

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
const paid = (p: number, deduped = false): Outcome => ({ kind: 'paid', orderId: 1, paid: p, key: 'r:7', deduped })
const rejected: Outcome = { kind: 'bad-signature', expected: 'aaaa…bbbb', got: 'cccc…dddd' }
const run = (s: SurgeryState, ...actions: SurgeryAction[]) => actions.reduce(surgeryReducer, s)
const resumed = (outcome: Outcome): SurgeryAction[] => [{ type: 'RESUME' }, { type: 'RESUMED', outcome }]

const ready = run(initialSurgeryState, { type: 'BOOTED', snap })
const edited = run(ready, { type: 'INPUT', value: '1' })

describe('guideStep：主线', () => {
  it('开局：输入框是原值 80 → ①，高亮输入框', () => {
    assert.equal(ready.input, '80')
    assert.deepEqual(guideStep(ready), { step: 1, target: 'input', hint: 'edit' })
  })

  it('改价后、未恢复 → ②，高亮恢复按钮', () => {
    assert.deepEqual(guideStep(edited), { step: 2, target: 'resume', hint: 'resume' })
  })

  it('恢复出结果、签名未开 → ③ 算完成，直接高亮 ④ 的签名开关', () => {
    const s = run(edited, ...resumed(paid(1)))
    assert.deepEqual(guideStep(s), { step: 4, target: 'hmac', hint: 'sign' })
  })

  it('开签名：小票挪进上一轮，步骤仍停在 ④（不倒退回 ②），改为高亮恢复按钮', () => {
    const s = run(edited, ...resumed(paid(1)), { type: 'SET_HMAC', on: true })
    assert.deepEqual(s.runs, [])
    assert.equal(s.prev.length, 1)
    assert.deepEqual(guideStep(s), { step: 4, target: 'resume', hint: 'signResume' })
  })

  it('开幂等键（不开签名）也会把小票挪走：③ 仍算完成，停在 ④ 指向签名开关', () => {
    const s = run(edited, ...resumed(paid(1)), { type: 'SET_IDEM', on: true })
    assert.deepEqual(s.runs, [])
    assert.deepEqual(guideStep(s), { step: 4, target: 'hmac', hint: 'sign' })
  })

  it('开签名后又关掉：③ 已完成，回到 ④ 指向签名开关', () => {
    const s = run(edited, ...resumed(paid(1)), { type: 'SET_HMAC', on: true }, { type: 'SET_HMAC', on: false })
    assert.deepEqual(guideStep(s), { step: 4, target: 'hmac', hint: 'sign' })
  })

  it('签名开 + 已改价 + 恢复被签名拒绝 → done', () => {
    const s = run(edited, ...resumed(paid(1)), { type: 'SET_HMAC', on: true }, ...resumed(rejected))
    assert.deepEqual(guideStep(s), { step: 'done', target: null, hint: 'done' })
  })

  it('恢复两次都被拒也是 done', () => {
    const s = run(edited, { type: 'SET_HMAC', on: true }, ...resumed(rejected), ...resumed(rejected))
    assert.equal(guideStep(s)?.step, 'done')
  })
})

describe('guideStep：乱序与边界', () => {
  it('只开幂等键、恢复两次：不算 done，仍停在 ④ 指向签名开关', () => {
    const s = run(edited, { type: 'SET_IDEM', on: true }, ...resumed(paid(1)), ...resumed(paid(1, true)))
    assert.deepEqual(guideStep(s), { step: 4, target: 'hmac', hint: 'sign' })
  })

  it('未改价直接恢复（付原价 80）：停在 ① 并提示先改价', () => {
    const s = run(ready, ...resumed(paid(80)))
    assert.deepEqual(guideStep(s), { step: 1, target: 'input', hint: 'unchanged' })
  })

  it('先开签名、未改价：停在 ①；再改价 → ④ 高亮恢复；恢复被拒 → done', () => {
    const a = run(ready, { type: 'SET_HMAC', on: true })
    assert.deepEqual(guideStep(a), { step: 1, target: 'input', hint: 'edit' })
    const b = run(a, { type: 'INPUT', value: '1' })
    assert.deepEqual(guideStep(b), { step: 4, target: 'resume', hint: 'signResume' })
    assert.equal(guideStep(run(b, ...resumed(rejected)))?.step, 'done')
  })

  it('先开签名、未改价就恢复（签名有效，正常付 80）：停在 ① 并提示先改价', () => {
    const s = run(ready, { type: 'SET_HMAC', on: true }, ...resumed(paid(80)))
    assert.deepEqual(guideStep(s), { step: 1, target: 'input', hint: 'unchanged' })
  })

  it('输入不合法（空、字母）视同未改价：停在 ①', () => {
    assert.equal(guideStep(run(ready, { type: 'INPUT', value: '' }))?.step, 1)
    assert.equal(guideStep(run(ready, { type: 'INPUT', value: 'abc' }))?.step, 1)
  })

  it('还原快照：回到 80 → ①', () => {
    const s = run(edited, ...resumed(paid(1)), { type: 'RESET' })
    assert.equal(s.input, '80')
    assert.deepEqual(guideStep(s), { step: 1, target: 'input', hint: 'edit' })
  })

  it('runs 为 [paid, error]：出错停在当前步 ④，不倒退回 ②', () => {
    const err: Outcome = { kind: 'error', message: 'boom' }
    const s = run(edited, ...resumed(paid(1)), ...resumed(err))
    assert.deepEqual(guideStep(s), { step: 4, target: null, hint: 'error' })
  })

  it('与原值数值等价的输入（"80.0"、" 80"、"080"）算未改价，停在 ①', () => {
    for (const v of ['80.0', ' 80', '80 ', '080', '80.00']) {
      assert.deepEqual(guideStep(run(ready, { type: 'INPUT', value: v })), { step: 1, target: 'input', hint: 'edit' }, v)
    }
    // 等价输入恢复后同样提示「先改价」
    assert.equal(guideStep(run(ready, { type: 'INPUT', value: '80.0' }, ...resumed(paid(80))))?.hint, 'unchanged')
  })

  it('最后一次结果是 error：停在当前步、不高亮控件、提示看错误', () => {
    const err: Outcome = { kind: 'error', message: 'boom' }
    assert.deepEqual(guideStep(run(edited, ...resumed(err))), { step: 2, target: null, hint: 'error' })
    assert.deepEqual(guideStep(run(ready, ...resumed(err))), { step: 1, target: null, hint: 'error' })
    assert.deepEqual(guideStep(run(edited, { type: 'SET_HMAC', on: true }, ...resumed(err))), { step: 4, target: null, hint: 'error' })
  })

  it('开签名 → 改价 → 恢复被拒（done）→ 关签名：回到 ②，不是 ④（还没看过它照单全收）', () => {
    const s = run(edited, { type: 'SET_HMAC', on: true }, ...resumed(rejected))
    assert.equal(guideStep(s)?.step, 'done')
    assert.equal(s.tamperSeen, false)
    assert.deepEqual(guideStep(run(s, { type: 'SET_HMAC', on: false })), { step: 2, target: 'resume', hint: 'resume' })
  })

  it('phase 为 failed 或还在 booting：隐藏步骤条（null）', () => {
    assert.equal(guideStep(run(initialSurgeryState, { type: 'BOOT_FAILED', message: 'x' })), null)
    assert.equal(guideStep(initialSurgeryState), null)
  })

  it('恢复中（resuming）沿用恢复前的步骤', () => {
    assert.equal(guideStep(run(edited, { type: 'RESUME' }))?.step, 2)
  })
})
