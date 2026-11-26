import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { rich, useT } from '../../i18n/index.ts'
import { Badge } from '../../ui/Badge.tsx'
import { Button } from '../../ui/Button.tsx'
import { CodePanel, Hi, Kw, Str } from '../../ui/CodePanel.tsx'
import type { CodeLine } from '../../ui/CodePanel.tsx'
import guideCss from '../../ui/guide.module.css'
import { RoomGuide } from '../../ui/RoomGuide.tsx'
import text from '../../ui/text.module.css'
import { useMediaQuery } from '../../ui/useMediaQuery.ts'
import { CART, SURGERY_CODE } from '../../vm/surgery.ts'
import { Anatomy, AnatomyMore } from './Anatomy.tsx'
import { Results } from './Results.tsx'
import { StepBar } from './StepBar.tsx'
import { guideStep } from './guideStep.ts'
import { canResume } from './surgeryMachine.ts'
import { useSurgery } from './useSurgery.ts'
import styles from './SurgeryRoom.module.css'

// 把脚本逐行做轻量高亮：关键字、字符串、数字、approve。脚本本身来自 vm/surgery.ts，页面不另存一份。
const highlight = (line: string): ReactNode[] =>
  line.split(/(\b(?:const|if|return|await)\b|'[^']*'|\b\d+\b|\bapprove\b)/).map((p, i) => {
    if (/^(const|if|return|await)$/.test(p)) return <Kw key={i}>{p}</Kw>
    if (p === 'approve') return <Hi key={i}>{p}</Hi>
    if (/^'.*'$|^\d+$/.test(p)) return <Str key={i}>{p}</Str>
    return p
  })

const SCRIPT = SURGERY_CODE.trim().split('\n')
const APPROVE_LINE = SCRIPT.findIndex((l) => l.includes('await approve')) + 1
const CODE: CodeLine[] = SCRIPT.map((l, i) => ({ content: highlight(l), dim: i + 1 > APPROVE_LINE }))

type SwitchProps = { label: string; hint: string; checked: boolean; disabled: boolean; guided?: boolean; onChange: (on: boolean) => void }

const Switch = ({ label, hint, checked, disabled, guided = false, onChange }: SwitchProps) => (
  <label className={`${styles.sw} ${guided ? guideCss.target : ''}`}>
    <span className={styles.swText}>
      <span className={styles.swLabel}>{label}</span>
      <span className={styles.swHint}>{hint}</span>
    </span>
    <input type="checkbox" role="switch" className={styles.swInput} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
  </label>
)

export const SurgeryRoom = () => {
  const t = useT()
  const tr = t.surgery
  const sg = useSurgery()
  const { state } = sg
  const snap = state.snap
  const busy = state.phase === 'resuming'
  const ready = state.phase === 'ready' || busy
  const go = canResume(state)
  const guide = guideStep(state)
  // ≥960px 两栏并排：快照在右边；否则在下面。
  const wide = useMediaQuery('(min-width: 960px)')
  const resultsRef = useRef<HTMLElement>(null)
  // 点了恢复才置位：结果出来后若小票不在视口内，滚到能看见；不移动焦点。
  const scrollPending = useRef(false)

  useEffect(() => {
    if (state.phase !== 'ready' || state.runs.length === 0 || !scrollPending.current) return
    scrollPending.current = false
    const el = resultsRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    if (matchMedia('(min-width: 960px)').matches) {
      // 宽屏：结果在左栏、右栏吸顶。只往下滚到小票底部露出来为止（滚动量小，操作区不动）。
      if (r.bottom > innerHeight) el.scrollIntoView({ block: 'nearest', behavior })
      return
    }
    // 窄屏：结果区顶部已在视口上半部就不动，否则滚到结果区顶部（scroll-margin 留出吸顶步骤条）。
    if (r.top >= 0 && r.top < innerHeight / 2) return
    el.scrollIntoView({ block: 'start', behavior })
  }, [state.phase, state.runs])

  const resume = (twice: boolean) => {
    scrollPending.current = true
    void (twice ? sg.resumeTwice() : sg.resumeOnce())
  }

  const badge =
    state.phase === 'booting' || busy ? (
      <Badge>{busy ? tr.state.resuming : tr.state.booting}</Badge>
    ) : (
      <Badge tone="amber" dot mono={false}>{tr.state.parked}</Badge>
    )

  const code = <code>await approve()</code>
  const nums = { code, budget: snap?.vars.budget ?? '…', total: snap?.vars.total ?? '…' }

  return (
    <main className={styles.main} id="main" tabIndex={-1}>
      <div className={styles.intro}>
        <span className={text.label}>{tr.roomLabel}</span>
        <h1 className={styles.title}>{tr.title}</h1>
      </div>

      <RoomGuide scene={rich(wide ? tr.guide.scene : tr.guide.sceneNarrow, nums)} try={rich(tr.guide.try, nums)} meaning={tr.guide.meaning} />

      {state.phase === 'failed' && <p className={styles.fail} role="alert">{tr.bootFailed(state.error ?? '')}</p>}

      {/* 宽屏：左栏 代码 + 结果，右栏 步骤条 + 操作区（点恢复后小票就出在左边，同屏可见）。
          窄屏两栏容器 display: contents，按 步骤条 → 代码 → 操作区 → 结果 排列。 */}
      <div className={styles.cols}>
        <div className={styles.left}>
          <div className={styles.code}>
            <CodePanel
              title="shopper.js"
              status={badge}
              lines={CODE}
              activeLine={APPROVE_LINE}
              activeTag={<span className={styles.pill}>{tr.state.stoppedHere}</span>}
              aria-label={tr.codeLabel}
              footer={
                snap && (
                  <div className={`${text.mono} ${styles.facts}`}>
                    <span>budget <b>{snap.vars.budget}</b></span>
                    <span>
                      {CART.map((i, k) => (
                        <span key={i.id}>
                          {k > 0 && ' + '}
                          {tr.items[i.id]} <b>{i.price}</b>
                        </span>
                      ))}
                    </span>
                    <span>total <b>{snap.vars.total}</b></span>
                  </div>
                )
              }
            />
          </div>
          <Results ref={resultsRef} className={styles.results} runs={state.runs} prev={state.prev} originalTotal={snap?.vars.total ?? null} />
        </div>

        <div className={styles.side}>
          {guide && snap && <StepBar guide={guide} total={snap.vars.total ?? 0} className={styles.steps} />}
          <div className={styles.lab}>
            {snap ? (
              <>
                <Anatomy snap={snap} input={state.input} onInput={sg.setInput} disabled={!ready || busy} guided={guide?.target === 'input'} />
                <div className={styles.switches}>
                  <Switch label={tr.switches.hmac.label} hint={tr.switches.hmac.hint} checked={state.hmac} disabled={busy} guided={guide?.target === 'hmac'} onChange={sg.setHmac} />
                  <Switch label={tr.switches.idem.label} hint={tr.switches.idem.hint} checked={state.idem} disabled={busy} onChange={sg.setIdem} />
                </div>
                <div className={styles.actions}>
                  <Button onClick={() => resume(false)} disabled={!go} className={guide?.target === 'resume' ? guideCss.target : undefined}>
                    {tr.actions.resume}
                  </Button>
                  <Button variant="ghost" size="m" onClick={() => resume(true)} disabled={!go}>{tr.actions.resumeTwice}</Button>
                  <button type="button" className={styles.reset} onClick={sg.reset} disabled={busy}>{tr.actions.reset}</button>
                </div>
                <AnatomyMore snap={snap} hmac={state.hmac} />
                <p className={styles.hostNote}>{tr.hostNote}</p>
              </>
            ) : (
              <p className={styles.booting} aria-busy={state.phase === 'booting'}>{state.phase === 'booting' ? tr.state.booting : ''}</p>
            )}
          </div>
        </div>
      </div>
    </main>
  )
}
