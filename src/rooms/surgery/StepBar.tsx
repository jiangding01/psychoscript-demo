import { useT } from '../../i18n/index.ts'
import type { Guide } from './guideStep.ts'
import styles from './StepBar.module.css'

const STEPS = [1, 2, 3, 4] as const

/**
 * 手术台步骤条：宽屏圆点带编号和短标签，窄屏 4 个小圆点 + 一句提示。
 * 不做 aria-live（结果区已有播报），当前步用 aria-current="step"。
 */
export const StepBar = ({ guide, total, className }: { guide: Guide; total: number; className?: string }) => {
  const t = useT().surgery.steps
  const done = guide.step === 'done'
  const current = guide.step === 'done' ? STEPS.length + 1 : guide.step
  const hint = t.hints[guide.hint]
  const text = typeof hint === 'function' ? hint(total) : hint
  return (
    <section className={`${styles.bar} ${className ?? ''}`} aria-label={t.label} data-done={done}>
      <ol className={styles.list}>
        {STEPS.map((n) => {
          const state = n < current ? 'done' : n === current ? 'current' : 'todo'
          return (
            <li key={n} className={styles.step} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
              <span className={styles.dot} aria-hidden="true">
                {state === 'done' ? (
                  <svg width="12" height="12" viewBox="0 0 12 12">
                    <path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : (
                  n
                )}
              </span>
              <span className={styles.name}>
                {t.short[n - 1]}
                {state === 'done' && <span className="visually-hidden">{t.completed}</span>}
              </span>
            </li>
          )
        })}
      </ol>
      <p className={styles.hint}>
        <span className={styles.count}>{done ? t.allDone : `${current} / ${STEPS.length}`}</span>
        {text}
        {guide.hint === 'sign' && <span className={styles.extra}> {t.signExtra}</span>}
      </p>
    </section>
  )
}
