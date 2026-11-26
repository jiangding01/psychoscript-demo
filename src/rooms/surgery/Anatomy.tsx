import { useId } from 'react'
import type { ReactNode } from 'react'
import { rich, useT } from '../../i18n/index.ts'
import { Badge } from '../../ui/Badge.tsx'
import guideCss from '../../ui/guide.module.css'
import text from '../../ui/text.module.css'
import { formatCount, formatKB } from './format.ts'
import { validateTotal } from './surgeryMachine.ts'
import type { SnapInfo } from './surgeryMachine.ts'
import styles from './Anatomy.module.css'

const Line = ({ depth, children, className }: { depth: number; children: ReactNode; className?: string }) => (
  <li className={`${styles.line} ${className ?? ''}`} style={{ paddingLeft: `calc(var(--indent) * ${depth})` }}>
    {children}
  </li>
)

const Str = ({ children }: { children: ReactNode }) => <span className={styles.str}>{children}</span>
const Cm = ({ children }: { children: ReactNode }) => <span className={styles.cm}>{children}</span>

export type AnatomyProps = {
  snap: SnapInfo
  input: string
  onInput: (v: string) => void
  disabled: boolean
  /** 步骤条指向输入框：加引导高亮。 */
  guided?: boolean
}

/** build 指纹太长：保留版本号和前 6 位哈希。 */
const shortBuild = (b: string) => (b.length > 10 ? `${b.slice(0, 10)}…` : b)

/** 快照解剖（紧凑）：一行真实摘要 + 可编辑的 order 记录（total 就地可改）。签名状态与完整结构见 AnatomyMore。 */
export const Anatomy = ({ snap, input, onInput, disabled, guided = false }: AnatomyProps) => {
  const t = useT().surgery
  const inputId = useId()
  const errId = useId()
  const check = validateTotal(input)
  const origTotal = snap.vars.total
  const changed = check.ok && check.value !== origTotal
  const entries = snap.orderEntries ?? []
  const totalAt = entries.findIndex((x, i) => i % 3 === 0 && x === 'total') + 1

  // 记录分四行：{"t":"Obj", …, "o": [ / 前面的键值 / "total", 原值 [输入框] 徽章 / 后面的键值 ]}。
  // 输入框和徽章同在一行且不换行，窄屏和宽屏都不会出现孤立的 ,7]} 或单独掉行的徽章。
  const keyAt = totalAt - 1
  const before = keyAt > 0 ? entries.slice(0, keyAt) : []
  const after = totalAt > 0 ? entries.slice(totalAt + 1) : []
  const list = (xs: readonly unknown[]) =>
    xs.map((v, i) => (
      <span key={i}>
        <Str>{JSON.stringify(v)}</Str>,
      </span>
    ))
  const tail = after.map((v, i) => (
    <span key={i}>
      {i > 0 && ','}
      <Str>{JSON.stringify(v)}</Str>
    </span>
  ))

  return (
    <section className={styles.wrap} aria-labelledby={`${inputId}-h`}>
      <div className={styles.head}>
        <h2 id={`${inputId}-h`} className={styles.h2}>{t.anatomy.title}</h2>
        <span className={`${text.mono} ${styles.size}`}>
          {t.anatomy.summary(snap.format, shortBuild(snap.build), formatCount(snap.recordCount), formatKB(snap.size), formatKB(snap.gzipSize))}
        </span>
      </div>

      <ul className={styles.tree} aria-label={t.anatomy.treeLabel}>
        <li className={styles.hot}>
          <span className={styles.row}>
            {'{'}"t": <Str>"Obj"</Str>, …, "o": [
          </span>
          {before.length > 0 && <span className={`${styles.row} ${styles.indent}`}>{list(before)}</span>}
          <span className={`${styles.row} ${styles.indent} ${styles.editRow}`}>
            <span>
              <Str>{JSON.stringify(entries[keyAt] ?? 'total')}</Str>,
            </span>
            <s className={styles.was} aria-label={`${t.anatomy.original} ${origTotal}`}>{JSON.stringify(entries[totalAt] ?? origTotal)}</s>
            <input
              id={inputId}
              className={`${styles.input} ${guided ? guideCss.target : ''}`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              value={input}
              disabled={disabled}
              aria-invalid={!check.ok}
              aria-describedby={errId}
              onChange={(e) => onInput(e.target.value)}
            />
            {after.length > 0 && ','}
            <Badge tone={changed ? 'amber' : 'muted'} mono={false}>{changed ? t.anatomy.edited : t.anatomy.unchanged}</Badge>
          </span>
          <span className={`${styles.row} ${styles.indent}`}>
            {tail}
            {']}'}
          </span>
        </li>
      </ul>

      {/* 输入框就在记录里、步骤条也点明了要改什么：标签只给读屏，省一行高度。 */}
      <label htmlFor={inputId} className="visually-hidden">
        {rich(t.anatomy.inputLabel, { code: 'total' })}
      </label>
      <p id={errId} className={styles.err} aria-live="polite">
        {check.ok ? '' : t.validation[check.reason]}
      </p>
    </section>
  )
}

/** 签名状态 + 完整结构（默认折叠，<details> 原生可键盘操作）：header、sources、roots、records 概览。 */
export const AnatomyMore = ({ snap, hmac }: { snap: SnapInfo; hmac: boolean }) => {
  const t = useT().surgery
  const skippedTo = snap.orderIndex - 1
  const rest = snap.recordCount - snap.orderIndex - 1
  return (
    <>
      <p className={`${text.mono} ${styles.sig}`} data-on={hmac}>
        {hmac ? t.anatomy.signedAs(snap.sig) : t.anatomy.noSignature}
      </p>
      <details className={styles.more}>
        <summary className={styles.moreSum}>{t.anatomy.expand}</summary>
        <ul className={styles.tree} aria-label={t.anatomy.treeLabel}>
          <Line depth={0}>{'{'}</Line>
          <Line depth={1}>format: <Str>{snap.format}</Str>,</Line>
          <Line depth={1}>header: {'{'}</Line>
          <Line depth={2}>build: <Str>{JSON.stringify(snap.build)}</Str>,</Line>
          <Line depth={2}>
            hosts: <Str>{JSON.stringify(snap.hosts)}</Str>, runId: <Str>{JSON.stringify(snap.runId)}</Str>,
          </Line>
          <Line depth={2}>
            sources: [{'{'} id: <Str>"main"</Str>, code: <Cm>"…"</Cm> {'}'}] <Cm>// {t.anatomy.sourceNote}</Cm>
          </Line>
          <Line depth={2}><Cm>… // {t.anatomy.moreHeader}</Cm></Line>
          <Line depth={1}>{'},'}</Line>
          <Line depth={1}>roots: […], <Cm>// {t.anatomy.rootsNote(snap.rootCount)}</Cm></Line>
          <Line depth={1}>records: [</Line>
          {skippedTo >= 0 && <Line depth={2}><Cm>{t.anatomy.recordsSkipped(0, skippedTo)}</Cm></Line>}
          <Line depth={2}><Cm>{t.anatomy.hotHere(snap.orderIndex)}</Cm></Line>
          {rest > 0 && <Line depth={2}><Cm>{t.anatomy.recordsRest(rest)}</Cm></Line>}
          <Line depth={1}>]</Line>
          <Line depth={0}>{'}'}</Line>
        </ul>
      </details>
    </>
  )
}
