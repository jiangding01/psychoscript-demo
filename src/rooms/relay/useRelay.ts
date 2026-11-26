import { useCallback, useEffect, useReducer, useRef } from 'react'
import type { Visitor } from '../../vm/relay.ts'
import type { HandoffEvent, Remote } from '../../vm/relayClient.ts'
import { actionFromHandoff, initialRelayState, MAX_ATTEMPTS, relayReducer } from './relayMachine.ts'
import type { RelayAction, RelayState } from './relayMachine.ts'

// 虚拟机（psychoscript）单独成块：页面骨架先出来，VM 与快照并行到达。
const vmModule = import('../../vm/relayClient.ts')

/**
 * 模块级的「正在接力」标记：StrictMode 双挂载、组件快速重挂或两个实例同时存在时，同一时刻只跑一次接力。
 * 卸载时 abort 会让进行中的那次尽快结束并在 finally 里释放它。
 */
let busy = false

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** 每个阶段至少停留的时间（ms），让读者看清；减少动效时全部为 0（冲突提示除外）。 */
const DWELL = { downloaded: 240, stepped: 1050, packed: 420, conflict: 1400 } as const

/** 接力房间：驱动状态机，把 relayClient 的阶段事件喂给 reducer。所有请求与恢复都挂在本次挂载的 AbortController 上。 */
export const useRelay = () => {
  const [state, rawDispatch] = useReducer(relayReducer, initialRelayState)
  const skip = useRef<(() => void) | null>(null)
  const ctrl = useRef<AbortController | null>(null)
  /** 首屏 GET 拿到的状态，接力复用；冲突与成功后换成最新的。 */
  const remote = useRef<Remote | null>(null)
  const stateRef = useRef<RelayState>(state)
  stateRef.current = state

  const signal = () => (ctrl.current ??= new AbortController()).signal

  const load = useCallback(async () => {
    const s = signal()
    const dispatch = (a: RelayAction) => {
      if (!s.aborted) rawDispatch(a)
    }
    const vm = await vmModule
    try {
      const r = await vm.loadRelay({ signal: s })
      remote.current = r.remote
      const meta = vm.metaOf(r.remote)
      if (r.status === 'ok') dispatch({ type: 'LOADED', report: r.report, meta, mode: 'online' })
      else if (r.status === 'broken') dispatch({ type: 'LOADED', report: r.report, meta, mode: 'broken', reported: r.reported })
      else if (r.status === 'incompatible') dispatch({ type: 'INCOMPATIBLE', meta })
      else dispatch({ type: 'LOAD_FAILED', kind: 'hidden', reason: 'hidden' })
    } catch (e) {
      const c = vm.classifyError(e)
      if (c.kind === 'aborted') return
      console.warn('[relay] 首屏加载失败', e)
      if (c.kind === 'read-only') {
        // 服务器限流或出错：降级只读，用内置 genesis 在本机跑。
        remote.current = vm.genesisRemote()
        dispatch({ type: 'LOAD_READ_ONLY', report: null, meta: null })
      } else dispatch({ type: 'LOAD_FAILED', kind: 'load', reason: c.reason })
    }
  }, [])

  useEffect(() => {
    ctrl.current = new AbortController()
    void load()
    return () => {
      ctrl.current?.abort()
      ctrl.current = null
      skip.current?.()
    }
  }, [load])

  const reload = useCallback(() => {
    rawDispatch({ type: 'RELOAD' })
    void load()
  }, [load])

  const wait = (ms: number, s: AbortSignal) =>
    new Promise<void>((resolve) => {
      const t = setTimeout(done, ms)
      s.addEventListener('abort', done, { once: true })
      function done() {
        clearTimeout(t)
        skip.current = null
        resolve()
      }
      skip.current = done
    })

  const start = useCallback(async (visitor: Visitor) => {
    if (busy || !remote.current) return
    busy = true
    const s = signal()
    const dispatch = (a: RelayAction) => {
      if (!s.aborted) rawDispatch(a)
    }
    const vm = await vmModule
    const rm = reducedMotion()
    const onEvent = async (e: HandoffEvent) => {
      if (s.aborted) return
      dispatch(actionFromHandoff(e))
      if (e.stage === 'conflict') {
        if (e.attempt < MAX_ATTEMPTS) await wait(rm ? 700 : DWELL.conflict, s)
        return
      }
      await wait(rm ? 0 : DWELL[e.stage], s)
      if (e.stage === 'packed') dispatch({ type: 'UPLOAD' })
    }
    /** 只在本机接一棒（链头坏了 / 只读）：从 base 恢复，不上传。 */
    const runLocal = async (reason: 'broken' | 'read-only', r: Remote) => {
      const base = reason === 'broken' ? vm.fallbackOf(r) : r.head
      await onEvent({ stage: 'downloaded', attempt: 1, meta: vm.metaOf(r), bytes: base.bytes.length, gzBytes: base.gzBytes })
      const out = await vm.localStep(visitor, base, { signal: s, onEvent })
      if (out.ok) dispatch({ type: 'LOCAL_DONE', reason, report: out.report, resumeMs: out.resumeMs })
      else if (out.failure === 'incompatible') dispatch({ type: 'INCOMPATIBLE', meta: null })
      else dispatch({ type: 'FAILED', kind: out.failure === 'hidden' ? 'hidden' : 'runtime', reason: out.failure })
    }
    dispatch({ type: 'START' })
    try {
      const r = remote.current
      const mode = stateRef.current.mode
      if (mode !== 'online') {
        await runLocal(mode, r)
        return
      }
      const out = await vm.handoff(visitor, r, { signal: s, onEvent })
      remote.current = out.remote
      const meta = vm.metaOf(out.remote)
      switch (out.kind) {
        case 'uploaded':
          dispatch({ type: 'SUCCEEDED', report: out.report, meta, resumeMs: out.resumeMs, attempts: out.attempts })
          break
        case 'self-extend':
          dispatch({ type: 'LOCAL_DONE', reason: 'self-extend', report: out.report, resumeMs: out.resumeMs, meta })
          break
        case 'broken':
          // 链头坏了：直接在父快照（或 genesis）上本机接一棒，这一次恢复的结果既是展示的星空也是本机这一棒。
          // 每位读者最多两次恢复：链头一次 + 父快照一次。
          dispatch({ type: 'HEAD_BROKEN', meta, reported: out.reported })
          await runLocal('broken', out.remote)
          break
        case 'conflict':
          dispatch({ type: 'EXHAUSTED', meta })
          break
        case 'incompatible':
          dispatch({ type: 'INCOMPATIBLE', meta })
          break
        case 'retry':
          dispatch({ type: 'FAILED', kind: 'hidden', reason: 'hidden' })
          break
      }
    } catch (e) {
      const c = vm.classifyError(e)
      if (c.kind === 'aborted') return
      console.warn('[relay] 接力失败', e)
      if (c.kind === 'read-only') dispatch({ type: 'READ_ONLY' })
      else dispatch({ type: 'FAILED', kind: c.kind, reason: c.reason })
    } finally {
      busy = false
    }
  }, [])

  /** 冲突自动重试的等待期间，读者点「用这一棒继续」可立即继续。 */
  const skipWait = useCallback(() => skip.current?.(), [])

  return { state, start, reload, skipWait }
}
