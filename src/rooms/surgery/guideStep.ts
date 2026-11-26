// 手术台步骤条：当前步骤完全由状态推导，不记录点击顺序（乱序操作也能落到合理的一步）。
import { validateTotal } from './surgeryMachine.ts'
import type { SurgeryState } from './surgeryMachine.ts'

/** ① 改价 → ② 恢复 → ③ 看小票 → ④ 开签名再恢复；③ 是「看」，结果一出现就算完成，所以不会停在 3。 */
export type GuideStep = 1 | 2 | 3 | 4 | 'done'

/** 当前要高亮的控件。 */
export type GuideTarget = 'input' | 'resume' | 'hmac' | null

/** 提示句：对应字典 surgery.guide.hints 的键。 */
export type GuideHint = 'edit' | 'resume' | 'sign' | 'signResume' | 'unchanged' | 'error' | 'done'

export type Guide = { step: GuideStep; target: GuideTarget; hint: GuideHint }

/** 输入框里是否是一个合法且数值上不同于原值的总价（按数值比较："80.0"、" 80" 与 80 等价，算未改价）。 */
const isEdited = (s: SurgeryState): boolean => {
  const check = validateTotal(s.input)
  return check.ok && s.snap !== null && check.value !== s.snap.vars.total
}

/** 状态 → 当前步骤；还没生成快照或生成失败时返回 null（隐藏步骤条）。 */
export const guideStep = (s: SurgeryState): Guide | null => {
  if (s.phase === 'failed' || !s.snap) return null
  const edited = isEdited(s)
  // ③「看小票」是否已完成看 tamperSeen（用改过的价恢复过且没出错），不看当前 runs：
  // 切开关会把 runs 挪进「上一轮」，步骤不能因此倒退。
  const base: Guide = !edited
    ? { step: 1, target: 'input', hint: s.runs.length > 0 ? 'unchanged' : 'edit' }
    : s.hmac
      ? { step: 4, target: 'resume', hint: 'signResume' }
      : s.tamperSeen
        ? { step: 4, target: 'hmac', hint: 'sign' }
        : { step: 2, target: 'resume', hint: 'resume' }
  const last = s.runs.at(-1)
  // 最后一次恢复出错：停在当前步，不高亮控件，提示看错误原文。
  if (last?.outcome.kind === 'error') return { step: base.step, target: null, hint: 'error' }
  // 开签名 + 已改价 + 恢复被签名拒绝：四步走完。
  if (edited && s.hmac && last?.outcome.kind === 'bad-signature') return { step: 'done', target: null, hint: 'done' }
  return base
}
