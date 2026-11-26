import type { Ref } from 'react'
import { useT } from '../../i18n/index.ts'
import { Badge } from '../../ui/Badge.tsx'
import text from '../../ui/text.module.css'
import { CART } from '../../vm/surgery.ts'
import { formatMoney, shortKey } from './format.ts'
import { emptyNoteKey, verdictOf } from './surgeryMachine.ts'
import type { Run } from './surgeryMachine.ts'
import styles from './Results.module.css'

const Receipt = ({ run, tampered }: { run: Run; tampered: boolean }) => {
  const t = useT().surgery
  if (run.outcome.kind !== 'paid') return null
  const o = run.outcome
  return (
    <div className={`${styles.receipt} ${text.mono}`}>
      <span className={styles.rHead}>{t.results.order(o.orderId)}</span>
      {CART.map((i) => (
        <span key={i.id} className={styles.rRow}>
          <span>{t.items[i.id]}</span>
          <span>{i.price}</span>
        </span>
      ))}
      <span className={`${styles.rRow} ${styles.rTotal}`}>
        <span>{t.results.paid}</span>
        <span className={tampered ? styles.forged : undefined}>{formatMoney(o.paid)}</span>
      </span>
      {run.idem && (
        <span className={styles.rKey}>
          {t.results.key} {shortKey(o.key)}
        </span>
      )}
    </div>
  )
}

const RunCard = ({ run, originalTotal }: { run: Run; originalTotal: number | null }) => {
  const t = useT().surgery
  const o = run.outcome
  const tampered = run.total !== originalTotal
  return (
    <li className={styles.run}>
      <span className={`${text.label} ${styles.runLabel}`}>{t.results.runLabel(run.n)}</span>
      {o.kind === 'paid' && !o.deduped && <Receipt run={run} tampered={tampered} />}
      {o.kind === 'paid' && o.deduped && <p className={styles.note}>{t.results.skipped(o.orderId, shortKey(o.key))}</p>}
      {o.kind === 'bad-signature' && (
        <div className={styles.reject}>
          <span className={styles.rejectTitle}>{t.results.rejected}</span>
          <span className={`${text.mono} ${styles.rejectSig}`}>
            {t.results.expected} {o.expected} · {t.results.got} {o.got}
          </span>
        </div>
      )}
      {o.kind === 'error' && (
        <div className={styles.reject}>
          <span className={styles.rejectTitle}>{t.results.failed}</span>
          <span className={`${text.mono} ${styles.rejectSig}`}>{o.message}</span>
        </div>
      )}
    </li>
  )
}

/** 一轮实验的结论卡：结论徽章 + 每次恢复的小票 + 总结句。 */
const RoundCard = ({ runs, originalTotal, label }: { runs: readonly Run[]; originalTotal: number | null; label?: string }) => {
  const t = useT().surgery
  const v = verdictOf(runs, originalTotal)
  if (!v) return null
  const verdictText =
    v.code === 'rejected' || v.code === 'error'
      ? t.verdict.text[v.code]
      : v.code === 'tamperDouble' || v.code === 'double'
        ? t.verdict.text[v.code](formatMoney(v.paid), v.orders)
        : t.verdict.text[v.code](formatMoney(v.paid))
  return (
    <article className={`${styles.card} ${label ? styles.prev : ''}`} data-tone={v.tone}>
      <div className={styles.cardHead}>
        {label && <span className={`${text.label} ${styles.prevLabel}`}>{label}</span>}
        <Badge tone={v.tone === 'sage' ? 'sage' : 'coral'}>{t.verdict.badge[v.code]}</Badge>
      </div>
      <ul className={styles.runs}>
        {runs.map((r) => (
          <RunCard key={r.n} run={r} originalTotal={originalTotal} />
        ))}
      </ul>
      <p className={styles.verdict}>{verdictText}</p>
    </article>
  )
}

export type ResultsProps = {
  runs: readonly Run[]
  /** 切开关前的那一轮（灰显对照）；当前有结果时不显示。 */
  prev?: readonly Run[]
  originalTotal: number | null
  ref?: Ref<HTMLElement>
  className?: string
}

export const Results = ({ runs, prev = [], originalTotal, ref, className }: ResultsProps) => {
  const t = useT().surgery
  const v = verdictOf(runs, originalTotal)
  const shelf = !v && prev.length > 0 ? prev : null
  return (
    <section ref={ref} className={`${styles.section} ${className ?? ''}`} aria-labelledby="surgery-results">
      <div className={styles.head}>
        <h2 id="surgery-results" className={styles.h2}>{t.results.title}</h2>
        {v && <span className={`${text.label}`}>{t.results.ledger(v.orders, formatMoney(v.total))}</span>}
      </div>
      {/* 只播报当前这一轮；「上一轮」在播报区外，切开关时不会被整段念出来。 */}
      <div aria-live="polite" className={styles.live}>
        {v ? <RoundCard runs={runs} originalTotal={originalTotal} /> : <p className={styles.empty}>{t.results[emptyNoteKey(prev)]}</p>}
      </div>
      {shelf && <RoundCard runs={shelf} originalTotal={originalTotal} label={t.results.prevLabel(shelf[0]!.hmac, shelf[0]!.idem)} />}
    </section>
  )
}
