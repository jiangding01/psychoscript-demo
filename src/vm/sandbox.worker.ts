// 必须最先执行：浏览器 Worker 没有 setImmediate，不补的话死循环、无限递归、撑爆数组会报 "setImmediate is not defined"。
import './polyfillSetImmediate.ts'
import { executeSandbox } from './sandboxCore.ts'
import type { FromWorker, ToWorker } from './sandboxTypes.ts'

const post = (m: FromWorker) => self.postMessage(m)

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const { hostClean: _unused, ...outcome } = await executeSandbox(e.data.code, { weather: e.data.weather })
  try {
    post({ type: 'result', outcome })
  } catch {
    // 返回值无法结构化克隆（如函数）：退成字符串
    post({ type: 'result', outcome: { ...outcome, result: String(outcome.result) } })
  }
}

// 模块与 psychoscript 都加载完才发 ready；主线程收到它之后才开始 3 秒计时。
post({ type: 'ready' })
