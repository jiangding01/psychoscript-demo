// 房间 03：沙箱靶场。每张卡点一下，在新建的 Web Worker 里真跑一次（vm/sandbox.ts）。
import { useRef } from 'react'
import { useT } from '../../i18n/index.ts'
import { ATTACKS } from '../../vm/sandbox.ts'
import { ATTACK_SUMMARY } from '../../vm/attacks.ts'
import { HARD_TIMEOUT_MS, VM_TIMEOUT_MS } from '../../vm/sandboxTypes.ts'
import type { Verdict } from '../../vm/sandboxTypes.ts'
import type { Attack } from '../../vm/attacks.ts'
import { Button } from '../../ui/Button.tsx'
import { RoomGuide } from '../../ui/RoomGuide.tsx'
import text from '../../ui/text.module.css'
import { AttackCard } from './AttackCard.tsx'
import { RunTimer } from './RunTimer.tsx'
import { StatusBadge } from './StatusBadge.tsx'
import { explainFor } from './explain.ts'
import { matchCard, useSandbox } from './useSandbox.ts'
import styles from './SandboxRoom.module.css'

const LEGEND: readonly Verdict[] = ['blocked', 'timeout', 'isolated', 'killed', 'allowed']

const fmtMs = (ms: number) => (ms < 10 ? ms.toFixed(1) : String(Math.round(ms)))

export const SandboxRoom = () => {
  const t = useT()
  const s = t.sandbox
  const { code, setCode, weather, setWeather, busy, last, results, runCard, runEditor } = useSandbox()
  const isBusy = busy !== null
  const selected = matchCard(code, weather)
  const runTitle = last ? (last.cardId ? s.cards[last.cardId].title : s.editor.custom) : ''
  const hitClass = last ? (last.seq % 2 === 0 ? styles.hitA : styles.hitB) : ''
  const editorRef = useRef<HTMLElement>(null)
  const explain = last ? explainFor(last, ATTACKS) : null
  const note = explain?.kind === 'note' ? s.cards[explain.id].note : null
  const explainText = explain ? (explain.kind === 'note' ? (typeof note === 'function' ? note(VM_TIMEOUT_MS / 1000) : note) : s.result.explain[explain.verdict]) : ''

  /** 点卡：照常运行；编辑器不在视口内时（手机上卡片在下面）滚到能看见它，不移动焦点。 */
  const onCard = (a: Attack) => {
    if (isBusy) return
    runCard(a)
    const el = editorRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    if (r.top >= 0 && r.bottom <= innerHeight) return
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
  }

  const runLabel = busy === 'loading' ? s.editor.loading : busy === 'running' ? s.editor.running : last ? s.editor.rerun : s.editor.run

  return (
    <main className={styles.main} id="main" tabIndex={-1} aria-labelledby="sandbox-title">
      <header className={styles.intro}>
        <span className={text.label}>{s.roomLabel}</span>
        <h1 id="sandbox-title" className={styles.title}>
          {s.title}
        </h1>
        <p className={styles.sub}>{s.sub}</p>
      </header>

      <RoomGuide scene={s.guide.scene} try={s.guide.try} meaning={s.guide.meaning} />

      <div className={styles.grid}>
        {/* 工作区：插座、编辑器、结果。宽屏吸顶，点哪张卡结果都在视口里。 */}
        <div className={styles.work}>
          <aside className={styles.socket} aria-labelledby="sandbox-socket">
            <h2 id="sandbox-socket" className={styles.socketTitle}>
              {s.socket.title}
            </h2>
            <p className={styles.socketDesc}>{s.socket.desc}</p>
            <label className={`${styles.plug} ${weather ? styles.plugOn : ''}`} aria-disabled={isBusy}>
              <span className={styles.plugText}>
                <span className={styles.fn}>weather.get</span>
                <span className={styles.plugState}>{weather ? s.socket.pluggedIn : s.socket.unplugged}</span>
              </span>
              <span className={styles.switchShort}>{s.socket.switchShort}</span>
              <input
                type="checkbox"
                role="switch"
                className={styles.switch}
                checked={weather}
                disabled={isBusy}
                aria-label={s.socket.switchLabel}
                onChange={(e) => setWeather(e.currentTarget.checked)}
              />
            </label>
            <div className={styles.none}>
              <span className={styles.fnMuted}>{s.socket.none}</span>
              <span className={styles.noneNote}>{s.socket.noneNote}</span>
            </div>
            <div className={styles.limits}>
              <span>
                {s.socket.vmLimit} <b>{VM_TIMEOUT_MS}</b>
              </span>
              <span>
                {s.socket.hardLimit} <b>{HARD_TIMEOUT_MS / 1000}s</b>
              </span>
            </div>
          </aside>

          <section ref={editorRef} className={styles.editor} aria-label={s.editor.codeLabel}>
            <div className={styles.editorHead}>
              <span className={text.label}>
                {s.editor.fileName}
                {selected ? ` · ${s.cards[selected.id].title}` : ` · ${s.editor.custom}`}
              </span>
              <Button size="m" aria-disabled={isBusy} className={styles.run} onClick={() => !isBusy && runEditor()}>
                {runLabel}
              </Button>
            </div>
            <label htmlFor="sandbox-code" className="visually-hidden">
              {s.editor.codeLabel}
            </label>
            <textarea
              id="sandbox-code"
              className={styles.textarea}
              value={code}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              rows={5}
              onChange={(e) => setCode(e.currentTarget.value)}
            />
          </section>

          {/* 宽屏结果区超高时内部滚动：tabIndex=0 让键盘也能聚焦后滚动。 */}
          <section
            className={`${styles.result} ${last && !isBusy ? hitClass : ''}`}
            role="status"
            tabIndex={0}
            aria-label={s.result.label}
            aria-busy={isBusy}
            data-verdict={isBusy || !last ? 'idle' : last.verdict}
          >
            {isBusy ? (
              <>
                <div className={styles.resultHead}>
                  <span className={styles.resultTitle}>{s.result.label}</span>
                </div>
                <p className={styles.explain}>{busy === 'loading' ? s.result.loading : s.result.running}</p>
              {busy === 'running' && <RunTimer />}
              </>
            ) : last ? (
              <>
                <div className={styles.resultHead}>
                  <span className={styles.resultTitle}>
                    {runTitle}
                    {last.verdict !== 'killed' && last.verdict !== 'loadfail' && <span className={styles.ms}> · {s.result.ms(fmtMs(last.ms))}</span>}
                  </span>
                  <StatusBadge verdict={last.verdict} look="solid" />
                </div>
                <pre className={styles.runCode}>{last.code}</pre>
                {last.output && (
                  <pre className={styles.output} aria-label={s.result.output}>
                    {last.output}
                  </pre>
                )}
                <p className={styles.explain}>{explainText}</p>
              {last.cardId === 'weather-on' && <p className={styles.explain}>{s.result.autoPlug}</p>}
              </>
            ) : (
              <p className={styles.idle}>{selected ? s.result.idle(s.cards[selected.id].title) : s.result.idleCustom}</p>
            )}
          </section>
        </div>

        <ul className={styles.legend} aria-label={s.legend.label}>
          {LEGEND.map((v) => (
            <li key={v} className={styles.legendItem}>
              <StatusBadge verdict={v} />
              {s.legend[v as keyof typeof s.legend]}
            </li>
          ))}
        </ul>
        <p className={styles.summary}>{s.summary(ATTACK_SUMMARY)}</p>

        <section className={styles.cards} aria-labelledby="sandbox-cards">
          <div className={styles.cardsHead}>
            <h2 id="sandbox-cards" className={text.label}>
              {s.cardsLabel} · {s.cardsHint}
            </h2>
          </div>
          <div className={styles.cardGrid}>
            {ATTACKS.map((a) => (
              <AttackCard
                key={a.id}
                attack={a}
                result={results[a.id]}
                selected={selected?.id === a.id}
                hitSeq={last && !isBusy && last.cardId === a.id ? last.seq : null}
                busy={isBusy}
                onRun={onCard}
              />
            ))}
          </div>
        </section>
      </div>
    </main>
  )
}
