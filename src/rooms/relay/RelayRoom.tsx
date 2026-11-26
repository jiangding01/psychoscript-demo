import { useId, useState } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import { rich, useT } from '../../i18n/index.ts'
import type { Dict } from '../../i18n/index.ts'
import { ATTACK_SUMMARY } from '../../vm/attacks.ts'
import { COLORS, WORDS } from '../../vm/choices.ts'
import { MAX_STARS } from '../../vm/relayProgram.ts'
import { RATE_LIMIT } from '../../../worker/relayCore.ts'
import { Badge } from '../../ui/Badge.tsx'
import { Button, ButtonLink, CatchIcon } from '../../ui/Button.tsx'
import { CodePanel, Hi, Kw } from '../../ui/CodePanel.tsx'
import type { CodeLine } from '../../ui/CodePanel.tsx'
import { ROOMS } from '../../ui/routes.ts'
import { Stat, StatGrid } from '../../ui/Stat.tsx'
import { useMediaQuery } from '../../ui/useMediaQuery.ts'
import text from '../../ui/text.module.css'
import { coloDevice, deviceLabel, failureMessage, formatBaton, formatCount, formatKB, formatMs, wordLabel } from './format.ts'
import { HistoryList } from './HistoryList.tsx'
import { RelayProgress } from './RelayProgress.tsx'
import { canStart, isBusy, isLocalOnly, isSelfExtended, lastHandoff } from './relayMachine.ts'
import type { Phase, RelayState } from './relayMachine.ts'
import { RelayErrorBoundary } from './RelayErrorBoundary.tsx'
import { Sky } from './Sky.tsx'
import { StarPicker } from './StarPicker.tsx'
import { useRelay } from './useRelay.ts'
import styles from './RelayRoom.module.css'

const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!

const CODE: CodeLine[] = [
  { content: <><Kw>const</Kw> sky = []</> },
  { content: <><Kw>while</Kw> (<Kw>true</Kw>) {'{'}</> },
  { content: <>  <Kw>const</Kw> v = <Kw>await</Kw> <Hi>nextVisitor</Hi>()</> },
  { content: <>  sky.push(star(v))</>, dim: true },
  { content: <>  connectNearest(sky)</>, dim: true },
  { content: <>{'}'}</>, dim: true },
]

type Look = { badge: ReactNode; line: number; tone: 'amber' | 'sage'; tag: ReactNode; chip: number }

const Pill = ({ children }: { children: ReactNode }) => <span className={styles.pill}>{children}</span>

const look = (phase: Phase, t: Dict): Look => {
  const st = t.relay.state
  const parked = <Pill key={phase}>{st.parked}</Pill>
  switch (phase) {
    case 'downloading':
    case 'resuming':
      return { badge: <Badge>{st.resuming}</Badge>, line: 3, tone: 'amber', tag: <span className={styles.waking}>{st.waking}</span>, chip: 1 }
    case 'landing':
      return { badge: <Badge tone="sage">{st.running}</Badge>, line: 4, tone: 'sage', tag: <span className={styles.running}>{st.running}</span>, chip: 2 }
    case 'suspending':
      return { badge: <Badge tone="amber" dot>{st.suspended}</Badge>, line: 3, tone: 'amber', tag: parked, chip: 0 }
    case 'uploading':
      return { badge: <Badge>{st.handingOff}</Badge>, line: 3, tone: 'amber', tag: parked, chip: 0 }
    case 'done':
      return { badge: <Badge tone="sage">{st.handedOff}</Badge>, line: 3, tone: 'amber', tag: parked, chip: 3 }
    case 'local-done':
      return { badge: <Badge tone="amber" dot>{st.suspended}</Badge>, line: 3, tone: 'amber', tag: parked, chip: 2 }
    case 'conflict-retry':
      return { badge: <Badge>{st.retrying}</Badge>, line: 3, tone: 'amber', tag: parked, chip: 0 }
    default:
      return { badge: <Badge tone="amber" dot>{st.suspended}</Badge>, line: 3, tone: 'amber', tag: parked, chip: 0 }
  }
}

const chips = (t: Dict) => [t.relay.state.suspended, t.relay.state.resuming, t.relay.state.running, t.relay.state.handedOff]

const ctaLabel = (s: RelayState, t: Dict): string => {
  const c = t.relay.cta
  if (s.phase === 'loading') return c.loading
  if (s.phase === 'conflict-retry') return s.conflict?.exhausted ? c.continueWith : c.working
  if (isBusy(s)) return c.working
  if (isSelfExtended(s)) return c.selfExtendRetry
  if (isLocalOnly(s)) return c.local
  if (s.phase === 'done' || s.phase === 'local-done') return c.again
  if (s.phase === 'error') return c.retry
  return c.catch
}

const otherRooms = ROOMS.filter((r) => r.id !== 'relay')

const RoomLinks = ({ className }: { className?: string }) => {
  const t = useT()
  return (
    <nav aria-label={t.relay.otherRoomsLabel} className={className}>
      {otherRooms.map((r, i) => (
        <span key={r.id} className={styles.roomLinkWrap}>
          {i > 0 && <span aria-hidden="true" className={styles.sep}>·</span>}
          <a href={r.href} className={styles.roomLink}>
            {t.nav.rooms[r.id].name}
          </a>
        </span>
      ))}
    </nav>
  )
}

const NEXT_VISITOR = 'await nextVisitor()'

/**
 * 可收起的状态卡：手机上（<640px）默认只显示标题行 + 关键数字，点「详情」展开正文，免得挡住星空；
 * 宽屏正文始终展开、不显示开关。actions 是必须一直可见的按钮。
 */
const FoldCard = ({ head, meta, children, actions, className }: { head: ReactNode; meta?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string }) => {
  const s = useT().relay.status
  const [open, setOpen] = useState(false)
  const bodyId = useId()
  return (
    <div className={`${styles.card} ${className ?? ''}`} data-open={open || undefined}>
      <div className={styles.cardTop}>
        <div className={styles.cardSum}>
          {head}
          {meta}
        </div>
        <button type="button" className={styles.cardToggle} aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((o) => !o)}>
          {open ? s.less : s.more}
        </button>
      </div>
      <div id={bodyId} className={styles.cardBody}>
        {children}
      </div>
      {actions}
    </div>
  )
}

/** 交接状态说明：进度、冲突、模式提示（坏链头 / 只读）、出错、交棒结果。播报统一走常驻的 role=status，卡片本身不带 live 角色。 */
const StatusPanel = ({ state, onSkip, onReload }: { state: RelayState; onSkip: () => void; onReload: () => void }) => {
  const t = useT()
  const s = t.relay.status
  const { phase } = state
  const modeCard = (extra?: ReactNode) =>
    state.mode === 'broken' ? (
      <FoldCard head={<span className={styles.cardHead}>{s.brokenHead}</span>}>
        <p className={styles.cardText}>{state.reported ? s.brokenText : s.brokenTextUnreported}</p>
        {extra}
      </FoldCard>
    ) : state.mode === 'read-only' ? (
      <FoldCard head={<span className={styles.cardHead}>{s.readOnlyHead}</span>}>
        <p className={styles.cardText}>{s.readOnlyText(RATE_LIMIT)}</p>
        {extra}
      </FoldCard>
    ) : null
  if (phase === 'downloading' || phase === 'resuming' || phase === 'landing' || phase === 'suspending' || phase === 'uploading') {
    return <RelayProgress state={state} />
  }
  if (phase === 'conflict-retry' && state.conflict) {
    const h = lastHandoff(state.conflict.meta)
    return (
      <FoldCard
        head={<span className={styles.cardHead}>{s.conflictHead}</span>}
        meta={
          <span className={`${text.mono} ${styles.cardMeta}`}>
            {formatBaton(state.conflict.meta.version, t)}
            {h ? s.conflictFrom(coloDevice(h, t)) : ''}
          </span>
        }
        actions={
          !state.conflict.exhausted && (
            <Button size="m" onClick={onSkip}>
              {t.relay.cta.continueWith}
            </Button>
          )
        }
      >
        <p className={styles.cardText}>{state.conflict.exhausted ? s.conflictExhausted : s.conflictRetrying}</p>
      </FoldCard>
    )
  }
  if (phase === 'incompatible') {
    return (
      <div className={styles.card} role="alert">
        <span className={styles.cardHead}>{s.incompatibleHead}</span>
        <p className={styles.cardText}>{t.relay.failure.incompatible}</p>
        <Button size="m" variant="ghost" onClick={() => location.reload()}>
          {t.relay.boundary.reload}
        </Button>
      </div>
    )
  }
  if ((phase === 'error' || phase === 'load-error') && state.error) {
    return (
      <div className={styles.card} role="alert">
        <span className={styles.cardHead}>{phase === 'load-error' ? s.loadErrorHead : s.sendErrorHead}</span>
        <p className={styles.cardText}>{failureMessage(state.error.kind, state.error.reason, t)}</p>
        {phase === 'load-error' && (
          <Button size="m" variant="ghost" onClick={onReload}>
            {s.reload}
          </Button>
        )}
      </div>
    )
  }
  if (phase === 'local-done' && state.local) {
    const local = <p className={styles.cardText}>{rich(s.localText, { n: formatCount(state.local.starId) })}</p>
    if (state.local.reason === 'self-extend') {
      return (
        <FoldCard head={<span className={styles.cardHead}>{s.selfExtendHead}</span>} meta={<span className={styles.cardShort}>{s.selfExtendShort}</span>}>
          <p className={styles.cardText}>{s.selfExtendText}</p>
          {local}
        </FoldCard>
      )
    }
    return modeCard(local)
  }
  if (phase === 'done' && state.result) {
    const r = state.result
    return (
      <FoldCard
        className={styles.result}
        head={<span className={`${text.mono} ${styles.resultBaton}`}>{formatBaton(r.version, t)}</span>}
        meta={
          <span className={`${text.mono} ${styles.cardMeta}`}>
            {s.resultMeta(formatKB(r.upGz), formatMs(r.resumeMs))}
            {r.attempts > 1 ? s.resultRetries(r.attempts - 1) : ''}
          </span>
        }
      >
        <p className={styles.cardText}>{rich(s.resultText, { n: formatCount(r.starId), code: <code className={styles.inlineCode}>{NEXT_VISITOR}</code> })}</p>
        <RoomLinks className={styles.resultLinks} />
      </FoldCard>
    )
  }
  if (phase === 'idle') return modeCard()
  return null
}

/** 常驻读屏播报的文案：只在阶段有意义地变化时更新。 */
const announcement = (state: RelayState, t: Dict): string => {
  const a = t.relay.announce
  const baton = state.meta ? formatBaton(state.meta.version, t) : t.relay.telemetry.batonUnknown
  switch (state.phase) {
    case 'loading':
      return t.relay.sky.loading
    case 'idle':
      return state.mode === 'broken' ? t.relay.status.brokenHead : state.mode === 'read-only' ? t.relay.status.readOnlyHead : a.loaded(baton)
    case 'downloading':
    case 'resuming':
    case 'landing':
    case 'suspending':
    case 'uploading':
      return a.working
    case 'conflict-retry':
      return t.relay.status.conflictHead
    case 'done':
      return a.done(state.result ? formatBaton(state.result.version, t) : baton)
    case 'local-done':
      return state.local?.reason === 'self-extend' ? a.selfExtend : a.local
    case 'incompatible':
      return t.relay.status.incompatibleHead
    case 'error':
    case 'load-error':
      return state.error ? failureMessage(state.error.kind, state.error.reason, t) : t.relay.status.sendErrorHead
  }
}

/** 房间 01：接力（外面包一层错误边界）。 */
export const RelayRoom = () => (
  <RelayErrorBoundary>
    <RelayRoomInner />
  </RelayErrorBoundary>
)

const RelayRoomInner = () => {
  const t = useT()
  const tr = t.relay
  const tm = tr.telemetry
  const { state, start, reload, skipWait } = useRelay()
  const [color, setColor] = useState<string>(() => pick(COLORS))
  const [word, setWord] = useState<string>(() => pick(WORDS))
  const [pickerOpen, setPickerOpen] = useState(false)
  const wide = useMediaQuery('(min-width: 640px)')
  // 640–1023 竖屏平板：星空压到 260 高（另一方案是底栏吸顶，但平板上选色 + 选词 + 按钮的底栏太高，会挡住一大块星空），首屏能看到「接住它」；≥1024 左文右图，保持 440。
  const desk = useMediaQuery('(min-width: 1024px)')

  const busy = isBusy(state)
  const loading = state.phase === 'loading'
  const report = state.report
  const meta = state.meta
  const last = lastHandoff(meta)
  const l = look(state.phase, t)
  const stars = report?.stars.length ?? 0

  const startable = canStart(state)
  const go = () => {
    // 「接住它」用 aria-disabled 而不是 disabled：忙碌时仍可聚焦、读屏能读到，点击在这里忽略。
    if (!startable) return
    setPickerOpen(false)
    const device = matchMedia('(pointer: coarse)').matches ? 'mobile' : 'desktop'
    void start({ color, word, device })
  }

  const toHow = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault()
    document.getElementById('how')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  const stepValues = [
    formatKB(state.run?.downGz || last?.gzBytes),
    state.lastResumeMs == null ? '—' : formatMs(state.lastResumeMs),
    `${loading ? '—' : stars} / ${MAX_STARS}`,
    meta ? formatBaton(meta.seq + 1, t) : '—',
  ]

  const fallingId = state.phase === 'landing' ? (state.run?.starId ?? null) : null
  const skyNotice = state.phase === 'load-error' ? tr.figure.notice : state.mode === 'broken' && !report ? tr.status.brokenHead : undefined

  return (
    <main className={styles.main} id="main" tabIndex={-1}>
      <p className="visually-hidden" role="status">
        {announcement(state, t)}
      </p>
      <section className={styles.hero} aria-labelledby="relay-title">
        <div className={styles.intro}>
          <span className={text.label}>{tr.roomLabel}</span>
          <h1 id="relay-title" className={styles.title}>
            {tr.title}
          </h1>
          <p className={`${styles.lead} ${styles.leadLong}`}>{rich(tr.leadLong, { code: <code className={styles.leadCode}>{NEXT_VISITOR}</code> })}</p>
          <p className={`${styles.lead} ${styles.leadShort}`}>{tr.leadShort}</p>
        </div>

        <figure className={styles.figure}>
          <div className={styles.figHead}>
            <span className={`${text.label} ${styles.figLabel}`}>
              sky<span className={styles.figLabelLong}>{tr.figure.labelLong}</span>
              <span className={styles.figLabelShort}>{tr.figure.labelShort(MAX_STARS)}</span>
            </span>
            <span className={`${text.mono} ${styles.figCount}`}>
              {tr.figure.count(MAX_STARS, loading ? '—' : String(stars))}
            </span>
          </div>
          <div className={styles.skyFrame}>
            <Sky
              report={report}
              history={meta?.history ?? []}
              fallingId={fallingId}
              width={wide ? 640 : 358}
              height={wide ? (desk ? 440 : 260) : 330}
              loading={loading}
              notice={skyNotice}
            />
          </div>
          <figcaption className={styles.caption}>
            {rich(tr.figure.caption, { sky: <code className={text.mono}>sky</code>, max: MAX_STARS })}
          </figcaption>
        </figure>

        <p className={`${text.mono} ${styles.metaLine}`}>
          <span className={styles.metaLabel}>{tm.label}</span>
          <span>
            <b>{meta ? formatBaton(meta.version, t) : tm.batonUnknown}</b>
          </span>
          {last && (
            <span>{rich(tm.lastHandoff, { colo: <b>{last.colo}</b>, device: deviceLabel(last.device, t) })}</span>
          )}
          {last && (
            <span>{rich(tm.snapshot, { size: <b>{formatKB(last.bytes)}</b>, gz: formatKB(last.gzBytes) })}</span>
          )}
          {state.lastResumeMs != null && (
            <span>{rich(tm.resume, { ms: <b>{formatMs(state.lastResumeMs)}</b> })}</span>
          )}
        </p>

        <div className={styles.codeLine} data-tone={l.tone} aria-hidden="true">
          <span className={styles.codeDot} />
          <span className={`${styles.codeText} ${styles.codeLong}`}>
            {l.line}  {l.line === 4 ? 'sky.push(star(v))' : <>const v = await <Hi>nextVisitor</Hi>()</>}
          </span>
          <span className={`${styles.codeText} ${styles.codeShort}`}>{l.line === 4 ? 'sky.push(star(v))' : <>await <Hi>nextVisitor</Hi>()</>}</span>
          <span className={styles.codeTag}>{l.tag}</span>
        </div>

        <div className={styles.dock}>
          <StatusPanel state={state} onSkip={skipWait} onReload={reload} />
          <div className={styles.pickerWrap} data-open={pickerOpen || undefined} id="star-picker">
            <StarPicker color={color} word={word} onColor={setColor} onWord={setWord} disabled={busy} />
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.choice}
              aria-expanded={pickerOpen}
              aria-controls="star-picker"
              aria-label={tr.picker.toggle(wordLabel(word, t), pickerOpen)}
              onClick={() => setPickerOpen((o) => !o)}
              disabled={busy}
            >
              <span className={styles.choiceDot} style={{ background: color }} />
              <span className={styles.choiceWord}>{wordLabel(word, t)}</span>
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className={styles.chev} data-open={pickerOpen || undefined}>
                <path d="M2 6.5 5 3.5 8 6.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <Button
              className={styles.cta}
              variant={isSelfExtended(state) ? 'ghost' : 'primary'}
              icon={busy || isSelfExtended(state) ? undefined : <CatchIcon />}
              onClick={go}
              aria-disabled={!startable || undefined}
              aria-busy={busy || undefined}
            >
              {ctaLabel(state, t)}
            </Button>
            <ButtonLink href="#how" className={styles.howLink} onClick={toHow}>
              {tr.howLink}
            </ButtonLink>
          </div>
          {state.phase !== 'done' && <RoomLinks className={styles.dockLinks} />}
        </div>

        <StatGrid className={styles.stats} aria-label={tm.label}>
          <Stat label={tm.current} value={meta ? formatBaton(meta.version, t) : '—'} />
          <Stat label={tm.lastHandoffAt} value={last ? last.colo : '—'} sub={last ? `· ${deviceLabel(last.device, t)}` : tm.nobodyYet} />
          <Stat label={tm.size} value={last ? formatKB(last.bytes) : '—'} sub={last ? `gzip ${formatKB(last.gzBytes)}` : undefined} />
          <Stat label={tm.resumeTime} value={formatMs(state.lastResumeMs)} sub={state.lastResumeMs == null ? tm.afterCatch : tm.resumePlusStep} />
        </StatGrid>
      </section>

      <section id="how" className={styles.how} aria-labelledby="how-title">
        <h2 id="how-title" className="visually-hidden">
          {tr.how.title}
        </h2>
        <div className={styles.howCode}>
          <CodePanel
            title={tr.how.codeTitle}
            status={l.badge}
            lines={CODE}
            activeLine={l.line}
            activeTone={l.tone}
            activeTag={l.tag}
            aria-label={tr.how.codeLabel}
            footer={chips(t).map((c, i) => (
              <Badge key={i} tone={i === l.chip ? (i >= 2 ? 'sage' : i === 1 ? 'neutral' : 'amber') : 'muted'}>
                {c}
              </Badge>
            ))}
          />
        </div>
        <div className={styles.howSide}>
          <span className={text.label}>{tr.how.stepsLabel}</span>
          <ol className={styles.steps}>
            {tr.how.steps.map((step, i) => (
              <li key={i} className={styles.step}>
                <span className={styles.stepN}>{String(i + 1).padStart(2, '0')}</span>
                <span>
                  <span className={styles.stepTitle}>{step.title}</span>
                  <br />
                  <span className={styles.stepText}>{step.text}</span>
                </span>
                <span className={styles.stepVal}>{stepValues[i]}</span>
              </li>
            ))}
          </ol>
          <div className={styles.why}>
            <span className={text.label}>{tr.how.whyLabel}</span>
            <p>{tr.how.why}</p>
          </div>
        </div>
      </section>

      <section className={styles.history} aria-labelledby="history-title">
        <div className={styles.sectionHead}>
          <h2 id="history-title" className={styles.h2}>
            {tr.history.title}
          </h2>
          <span className={text.label}>{tr.history.label}</span>
        </div>
        {meta ? <HistoryList history={meta.history} mine={state.result?.version ?? null} /> : <p className={styles.cardText}>{loading ? tr.history.loading : tr.history.unavailable}</p>}
      </section>

      <section className={styles.rooms} aria-labelledby="rooms-title">
        <h2 id="rooms-title" className={styles.h2}>
          {tr.rooms.title}
        </h2>
        <div className={styles.roomGrid}>
          {otherRooms.map((r) => (
            <a key={r.id} href={r.href} className={styles.roomCard}>
              <span className={text.label}>{tr.rooms.label(r.index)}</span>
              <span className={styles.roomName}>{t.nav.rooms[r.id].name}</span>
              <span className={styles.roomText}>{r.id === 'surgery' ? tr.rooms.surgery : tr.rooms.sandbox(ATTACK_SUMMARY)}</span>
              <span className={`${text.mono} ${styles.roomGo}`}>{tr.rooms.go}</span>
            </a>
          ))}
        </div>
      </section>
    </main>
  )
}
