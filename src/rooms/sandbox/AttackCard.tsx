import { useT } from '../../i18n/index.ts'
import type { Attack } from '../../vm/attacks.ts'
import { expectedVerdict } from '../../vm/sandboxTypes.ts'
import { StatusBadge } from './StatusBadge.tsx'
import type { Finished } from './useSandbox.ts'
import styles from './AttackCard.module.css'

export type AttackCardProps = {
  attack: Attack
  /** 这张卡最近一次真实运行的结果；没跑过为空。 */
  result: Finished | undefined
  /** 编辑区当前内容就是这张卡。 */
  selected: boolean
  /** 这张卡刚刚出结果：播一次命中动效（seq 奇偶交替以重启动画）。 */
  hitSeq: number | null
  /** 有 Worker 在跑：卡片 aria-disabled、点击无效。 */
  busy: boolean
  onRun: (a: Attack) => void
}

/** 一张攻击卡：只有标题 + 徽章（跑之前是预期，跑之后是真实结果）；代码、输出和说明都在结果区看。 */
export const AttackCard = ({ attack, result, selected, hitSeq, busy, onRun }: AttackCardProps) => {
  const t = useT()
  const s = t.sandbox
  const card = s.cards[attack.id]
  const verdict = result?.verdict ?? expectedVerdict(attack.expect, attack.okAs)
  const gap = attack.expect === 'killed'
  const hit = hitSeq === null ? '' : hitSeq % 2 === 0 ? styles.hitA : styles.hitB
  return (
    <button
      type="button"
      className={`${styles.card} ${gap ? styles.gap : ''} ${selected ? styles.selected : ''} ${result ? styles[result.verdict] : ''} ${hit}`}
      aria-disabled={busy}
      aria-pressed={selected}
      onClick={() => {
        if (!busy) onRun(attack)
      }}
    >
      <span className={styles.title}>
        {card.title}
        {gap && <span className={styles.tag}> {s.knownGap}</span>}
      </span>
      <StatusBadge verdict={verdict} look={result ? 'solid' : 'ghost'} />
    </button>
  )
}
