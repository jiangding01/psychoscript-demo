// 浏览器（主线程与 Web Worker）都没有 setImmediate：psychoscript 0.4.0 的 driver（dist/runtime/driver.js:60，与 0.3.0 相同） 每跑完一个时间片（10,000 fuel）用它让出事件循环，
// 缺了它，超过一个时间片的运行会以 ExecutionFailure「setImmediate is not defined」结束，timeoutMs / AbortSignal 也就没机会生效。
// 用 MessageChannel 补上（宏任务、不受 setTimeout 4ms 钳制）。主线程与沙箱 Worker 共用这一份实现：
// - 主线程：main.tsx 第一行 import（必须在 psychoscript 任何运行之前执行）；
// - 沙箱 Worker：sandbox.worker.ts 第一行 import。
// 宿主已有（Node）时不动，所以不影响 build / hosts / 单测（Node 自带 setImmediate，见 tests/fixtures/browser-build.json）。
// makeImmediate / installImmediate 导出给单测：通道由调用方注入，方便在 Node 里测。

export type ChannelLike = { port1: { onmessage: ((e: never) => void) | null }; port2: { postMessage: (m: unknown) => void } }
type Job = { fn: () => void }

export const makeImmediate = (createChannel: () => ChannelLike) => {
  const queue: Job[] = []
  const channel = createChannel()
  // 一条消息对应队列里的一项，先进先出。
  channel.port1.onmessage = () => {
    queue.shift()?.fn()
  }
  const setImmediate = (fn: (...a: unknown[]) => void, ...args: unknown[]): unknown => {
    const job: Job = { fn: () => fn(...args) }
    queue.push(job)
    channel.port2.postMessage(0)
    return job
  }
  const clearImmediate = (h: unknown) => {
    const i = queue.indexOf(h as Job)
    // 不删项（会打乱「消息数 = 队列项数」），换成空操作
    if (i >= 0) queue[i] = { fn: () => {} }
  }
  return { setImmediate, clearImmediate }
}

type Host = { setImmediate?: unknown; clearImmediate?: unknown }

/** 宿主没有 setImmediate 时安装；已有则不动。 */
export const installImmediate = (host: Host, createChannel: () => ChannelLike) => {
  if (typeof host.setImmediate === 'function') return
  const { setImmediate, clearImmediate } = makeImmediate(createChannel)
  host.setImmediate = setImmediate
  host.clearImmediate = clearImmediate
}

if (typeof MessageChannel === 'function') installImmediate(globalThis, () => new MessageChannel())
