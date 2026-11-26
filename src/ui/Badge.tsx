import type { ReactNode } from 'react'
import styles from './Badge.module.css'

export type BadgeProps = {
  /** amber：当前/挂起；sage：成功/运行；coral：拦下；neutral：进行中的中性态；muted：未激活。默认 neutral。 */
  tone?: 'amber' | 'sage' | 'coral' | 'neutral' | 'muted'
  /** 前置小圆点。 */
  dot?: boolean
  /** mono 字体（状态码类标签），默认 true。 */
  mono?: boolean
  children: ReactNode
}

/** 胶囊徽章：状态、标签。 */
export const Badge = ({ tone = 'neutral', dot, mono = true, children }: BadgeProps) => (
  <span className={`${styles.badge} ${styles[tone]} ${mono ? styles.mono : ''}`}>
    {dot && (
      <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
        <circle cx="4" cy="4" r="3.5" fill="currentColor" />
      </svg>
    )}
    {children}
  </span>
)
