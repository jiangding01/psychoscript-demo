import type { ReactNode } from 'react'
import styles from './CodePanel.module.css'

export type CodeLine = {
  /** 这一行的内容，可含 <Kw> 等高亮片段。 */
  content: ReactNode
  /** 弱化显示（尚未执行到的行）。 */
  dim?: boolean
}

export type CodePanelProps = {
  /** 左上角文件名，如 relay.js。 */
  title: ReactNode
  /** 右上角状态（通常是 <Badge>）。 */
  status?: ReactNode
  lines: CodeLine[]
  /** 当前行（1 起）。 */
  activeLine?: number
  /** 当前行色调：amber 挂起/等待，sage 运行。默认 amber。 */
  activeTone?: 'amber' | 'sage'
  /** 当前行右侧的标注（如「停在这里」胶囊）。 */
  activeTag?: ReactNode
  /** 底部区域（如状态序列）。 */
  footer?: ReactNode
  /** 屏幕阅读器用的整段说明。 */
  'aria-label'?: string
}

/** 代码面板：行号 + 当前行高亮 + 行尾标注。 */
export const CodePanel = ({ title, status, lines, activeLine, activeTone = 'amber', activeTag, footer, ...rest }: CodePanelProps) => (
  <section className={styles.panel} aria-label={rest['aria-label']}>
    <div className={styles.head}>
      <span className={styles.title}>{title}</span>
      {status}
    </div>
    <pre className={styles.code}>
      {lines.map((l, i) => {
        const active = i + 1 === activeLine
        return (
          <span
            key={i}
            className={`${styles.line} ${active ? styles.active : ''} ${l.dim && !active ? styles.dim : ''}`}
            data-tone={active ? activeTone : undefined}
            aria-current={active ? 'step' : undefined}
          >
            <span className={styles.num}>{i + 1}</span>
            <span className={styles.text}>{l.content}</span>
            {active && activeTag && <span className={styles.tag}>{activeTag}</span>}
          </span>
        )
      })}
    </pre>
    {footer && <div className={styles.foot}>{footer}</div>}
  </section>
)

/** 关键字高亮片段。 */
export const Kw = ({ children }: { children: ReactNode }) => <span className={styles.kw}>{children}</span>
/** 强调（琥珀）片段。 */
export const Hi = ({ children }: { children: ReactNode }) => <span className={styles.hi}>{children}</span>
/** 字符串片段。 */
export const Str = ({ children }: { children: ReactNode }) => <span className={styles.str}>{children}</span>
/** 注释片段。 */
export const Cm = ({ children }: { children: ReactNode }) => <span className={styles.cm}>{children}</span>
