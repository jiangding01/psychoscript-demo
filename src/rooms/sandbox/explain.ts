// 结果区的大白话：判定与该卡预期一致时用该卡的 note，否则（自定义代码、加载失败、意外泄漏等）退回通用解释。
import type { Attack, AttackId } from '../../vm/attacks.ts'
import { expectedVerdict } from '../../vm/sandboxTypes.ts'
import type { Verdict } from '../../vm/sandboxTypes.ts'

export type Explain = { kind: 'note'; id: AttackId } | { kind: 'verdict'; verdict: Verdict }

export const explainFor = (run: { cardId: AttackId | null; verdict: Verdict }, attacks: readonly Attack[]): Explain => {
  const card = run.cardId ? attacks.find((a) => a.id === run.cardId) : undefined
  if (card && run.verdict === expectedVerdict(card.expect, card.okAs)) return { kind: 'note', id: card.id }
  return { kind: 'verdict', verdict: run.verdict }
}
