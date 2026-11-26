import { useCallback, useEffect, useRef, useState } from 'react'
import { ATTACKS, runSandbox } from '../../vm/sandbox.ts'
import type { SandboxRun } from '../../vm/sandbox.ts'
import { classifyRun, createGate, formatResult } from '../../vm/sandboxTypes.ts'
import type { Verdict } from '../../vm/sandboxTypes.ts'
import type { Attack, AttackId } from '../../vm/attacks.ts'

export type Busy = null | 'loading' | 'running'

/** 一次已完成的运行。cardId 为空表示用户改过代码（自定义）。 */
export type Finished = {
  cardId: AttackId | null
  code: string
  weather: boolean
  verdict: Verdict
  ms: number
  output: string
  /** 第几次运行，用来重启命中动效。 */
  seq: number
}

const FIRST = ATTACKS[0]!

/** 与卡片完全一致（代码 + 插座）的那张卡；改过代码或切了插座就是自定义。 */
export const matchCard = (code: string, weather: boolean): Attack | undefined =>
  ATTACKS.find((a) => a.code === code && a.weather === weather)

export const useSandbox = () => {
  const [code, setCode] = useState(FIRST.code)
  const [weather, setWeather] = useState(FIRST.weather)
  const [busy, setBusy] = useState<Busy>(null)
  const [last, setLast] = useState<Finished | null>(null)
  const [results, setResults] = useState<Partial<Record<AttackId, Finished>>>({})
  // 同步的忙标记：state 更新是异步的，快速连点要靠它挡住第二次启动。
  const gateRef = useRef(createGate())
  const seqRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => () => abortRef.current?.abort(), [])

  const start = useCallback((src: string, plug: boolean) => {
    if (!gateRef.current.tryEnter()) return
    const seq = ++seqRef.current
    const ac = new AbortController()
    abortRef.current = ac
    setBusy('loading')
    void runSandbox(src, { weather: plug, signal: ac.signal, onReady: () => setBusy('running') }).then((run: SandboxRun) => {
      gateRef.current.leave()
      setBusy(null)
      const card = matchCard(src, plug)
      const finished: Finished = {
        cardId: card?.id ?? null,
        code: src,
        weather: plug,
        verdict: classifyRun(run.status, { okAs: card?.okAs, polluted: run.polluted }),
        ms: run.ms,
        output: formatResult(run.status, run.result),
        seq,
      }
      setLast(finished)
      if (card) setResults((m) => ({ ...m, [card.id]: finished }))
    })
  }, [])

  /** 点卡片：把它的代码和插座状态放进编辑区并立刻运行。 */
  const runCard = useCallback(
    (a: Attack) => {
      if (gateRef.current.isBusy()) return
      setCode(a.code)
      setWeather(a.weather)
      start(a.code, a.weather)
    },
    [start],
  )

  const runEditor = useCallback(() => start(code, weather), [start, code, weather])

  return { code, setCode, weather, setWeather, busy, last, results, runCard, runEditor }
}
