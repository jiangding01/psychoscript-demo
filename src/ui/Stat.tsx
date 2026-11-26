import type { ReactNode } from 'react'
import styles from './Stat.module.css'

export type StatProps = {
  /** 等宽小标签，如「当前」。 */
  label: ReactNode
  /** 主数值（22px，tabular-nums）。 */
  value: ReactNode
  /** 主数值后的补充说明（14px，次要色）。 */
  sub?: ReactNode
}

/** 遥测格：放进 <StatGrid> 使用，渲染为 <dt>/<dd>。 */
export const Stat = ({ label, value, sub }: StatProps) => (
  <div className={styles.cell}>
    <dt className={styles.label}>{label}</dt>
    <dd className={styles.value}>
      {value}
      {sub != null && <span className={styles.sub}> {sub}</span>}
    </dd>
  </div>
)

export type StatGridProps = {
  /** 列数，默认 2。 */
  columns?: number
  /** 一组 <Stat>。 */
  children: ReactNode
  className?: string
  'aria-label'?: string
}

/** 遥测网格：1px 发丝线分隔的 <dl>。 */
export const StatGrid = ({ columns = 2, children, className, ...rest }: StatGridProps) => (
  <dl className={`${styles.grid} ${className ?? ''}`} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }} {...rest}>
    {children}
  </dl>
)
