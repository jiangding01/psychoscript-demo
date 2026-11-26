// 靶场结果区：判定与该卡预期一致时显示该卡 note，否则退回通用 result.explain[verdict]。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { explainFor } from '../src/rooms/sandbox/explain.ts'
import { ATTACKS } from '../src/vm/attacks.ts'
import { expectedVerdict } from '../src/vm/sandboxTypes.ts'

describe('靶场：结果解释', () => {
  it('每张卡跑出预期结论时，用这张卡自己的 note', () => {
    for (const a of ATTACKS) {
      assert.deepEqual(explainFor({ cardId: a.id, verdict: expectedVerdict(a.expect, a.okAs) }, ATTACKS), { kind: 'note', id: a.id }, a.id)
    }
  })

  it('结论与预期不一致（加载失败、宿主被污染、意外超时）时退回通用解释', () => {
    assert.deepEqual(explainFor({ cardId: 'fetch', verdict: 'loadfail' }, ATTACKS), { kind: 'verdict', verdict: 'loadfail' })
    assert.deepEqual(explainFor({ cardId: 'proto', verdict: 'leaked' }, ATTACKS), { kind: 'verdict', verdict: 'leaked' })
    assert.deepEqual(explainFor({ cardId: 'loop', verdict: 'blocked' }, ATTACKS), { kind: 'verdict', verdict: 'blocked' })
  })

  it('自定义代码（cardId 为空）一律用通用解释', () => {
    assert.deepEqual(explainFor({ cardId: null, verdict: 'blocked' }, ATTACKS), { kind: 'verdict', verdict: 'blocked' })
  })
})
