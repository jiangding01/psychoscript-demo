import { useT } from '../../i18n/index.ts'
import type { Verdict } from '../../vm/sandboxTypes.ts'
import styles from './StatusBadge.module.css'

export type StatusBadgeProps = {
  verdict: Verdict
  /** solid：实心（本次运行的结果）；soft：浅底（图例）；ghost：未运行，只给预期。默认 soft。 */
  look?: 'solid' | 'soft' | 'ghost'
}

/** 结论徽章：拦下 / 超时掐断 / 隔离 / 强制断电（虚线描边）/ 放行 / 加载失败 / 宿主被污染。 */
export const StatusBadge = ({ verdict, look = 'soft' }: StatusBadgeProps) => {
  const t = useT()
  return <span className={`${styles.badge} ${styles[verdict]} ${styles[look]}`}>{t.sandbox.verdict[verdict]}</span>
}
