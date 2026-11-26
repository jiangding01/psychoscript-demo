import { useEffect, useState } from 'react'
import { useT } from '../../i18n/index.ts'
import { HARD_TIMEOUT_MS, VM_TIMEOUT_MS } from '../../vm/sandboxTypes.ts'
import styles from './RunTimer.module.css'

const TICK_MS = 100

/**
 * 运行中的计时条：已用毫秒 + 细进度条，在 timeoutMs（1s）和强制断电（3s）处标刻度。
 * 每次运行重新挂载，卸载时清掉计时器；整块对读屏隐藏（结果区是 role=status，否则每 100ms 播报一次）。
 * 减弱动效时进度条填充隐藏，只更新数字。
 */
export const RunTimer = () => {
  const r = useT().sandbox.result
  const [ms, setMs] = useState(0)
  useEffect(() => {
    const t0 = performance.now()
    const id = setInterval(() => setMs(performance.now() - t0), TICK_MS)
    return () => clearInterval(id)
  }, [])
  const ratio = Math.min(ms / HARD_TIMEOUT_MS, 1)
  const vmAt = `${(VM_TIMEOUT_MS / HARD_TIMEOUT_MS) * 100}%`
  return (
    <div className={styles.timer} aria-hidden="true">
      <span className={styles.elapsed}>{r.elapsed(String(Math.round(ms)))}</span>
      <div className={styles.track}>
        <span className={styles.fill} style={{ transform: `scaleX(${ratio})` }} />
        <span className={styles.tick} style={{ left: vmAt }} />
        <span className={`${styles.tick} ${styles.tickEnd}`} />
      </div>
      <div className={styles.labels}>
        <span className={styles.label} style={{ left: vmAt }}>
          {r.tickVm(VM_TIMEOUT_MS / 1000)}
        </span>
        <span className={`${styles.label} ${styles.labelEnd}`}>{r.tickHard(HARD_TIMEOUT_MS / 1000)}</span>
      </div>
    </div>
  )
}
