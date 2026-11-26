import { useCallback, useEffect, useReducer, useRef } from 'react'
import { resetLedger } from '../../vm/surgery.ts'
import { attemptResume, prepareKit } from './resume.ts'
import type { SurgeryKit } from './resume.ts'
import { initialSurgeryState, surgeryReducer, validateTotal } from './surgeryMachine.ts'

/** 手术台的状态与动作：状态在 reducer 里，这里只做异步副作用（真跑 VM、真验签）。 */
export const useSurgery = () => {
  const [state, dispatch] = useReducer(surgeryReducer, initialSurgeryState)
  const kit = useRef<SurgeryKit | null>(null)
  const latest = useRef(state)
  latest.current = state

  useEffect(() => {
    let dead = false
    prepareKit().then(
      (r) => {
        if (dead) return
        kit.current = r.kit
        dispatch({ type: 'BOOTED', snap: r.snap })
      },
      (e: unknown) => {
        if (!dead) dispatch({ type: 'BOOT_FAILED', message: e instanceof Error ? e.message : String(e) })
      },
    )
    return () => {
      dead = true
    }
  }, [])

  /** 恢复 times 次；fresh 时先清空结果与宿主账本（新一轮实验）。 */
  const resume = useCallback(async (times: 1 | 2, fresh = false) => {
    const s = latest.current
    const check = validateTotal(s.input)
    if (s.phase !== 'ready' || !kit.current || !s.snap || !check.ok) return
    if (fresh || s.runs.length === 0) resetLedger()
    const cfg = { hmac: s.hmac, idem: s.idem, total: check.value }
    for (let i = 0; i < times; i++) {
      dispatch({ type: 'RESUME', fresh: fresh && i === 0 })
      const outcome = await attemptResume(kit.current, cfg, s.snap.vars.total)
      dispatch({ type: 'RESUMED', outcome })
    }
  }, [])

  return {
    state,
    setInput: (value: string) => dispatch({ type: 'INPUT', value }),
    setHmac: (on: boolean) => dispatch({ type: 'SET_HMAC', on }),
    setIdem: (on: boolean) => dispatch({ type: 'SET_IDEM', on }),
    resumeOnce: () => resume(1),
    resumeTwice: () => resume(2, true),
    reset: () => dispatch({ type: 'RESET' }),
  }
}
