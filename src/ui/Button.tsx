import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react'
import styles from './Button.module.css'

type Look = {
  /** primary：琥珀实心，只给关键动作；ghost：描边次要动作。默认 primary。 */
  variant?: 'primary' | 'ghost'
  /** l：52px 高（首屏主按钮）；m：44px 高。默认 l。 */
  size?: 'l' | 'm'
  /** 按钮前的图标（会自动 aria-hidden）。 */
  icon?: ReactNode
  /** 撑满父容器宽度。 */
  block?: boolean
}

const cls = ({ variant = 'primary', size = 'l', block }: Look, extra?: string) =>
  [styles.btn, styles[variant], styles[size], block ? styles.block : '', extra ?? ''].join(' ')

export type ButtonProps = Look & ButtonHTMLAttributes<HTMLButtonElement>

/** 真实 <button>。默认 type="button"。 */
export const Button = ({ variant, size, icon, block, className, children, type = 'button', ...rest }: ButtonProps) => (
  <button type={type} className={cls({ variant, size, block }, className)} {...rest}>
    {icon && <span className={styles.icon} aria-hidden="true">{icon}</span>}
    {children}
  </button>
)

export type ButtonLinkProps = Look & AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }

/** 长得像按钮的链接 <a>，用于跳转。 */
export const ButtonLink = ({ variant = 'ghost', size, icon, block, className, children, ...rest }: ButtonLinkProps) => (
  <a className={cls({ variant, size, block }, className)} {...rest}>
    {icon && <span className={styles.icon} aria-hidden="true">{icon}</span>}
    {children}
  </a>
)

/** 「接住它」用的下载箭头图标。 */
export const CatchIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16">
    <path d="M8 2v9M4 7.5 8 11.5 12 7.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M3 14h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
)
