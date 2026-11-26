// Promise.withResolvers（Chrome 119 / Safari 17.4 起才有）：psychoscript 的 runtime/execute.ts 在每次运行时都会调用。
// 语义简单、可安全补齐；必须在 psychoscript 任何运行之前执行（main.tsx 顶部 import）。宿主已有时不动。
type WithResolvers = <T>() => { promise: Promise<T>; resolve: (v: T | PromiseLike<T>) => void; reject: (e?: unknown) => void }

const P = Promise as unknown as { withResolvers?: WithResolvers }

if (typeof P.withResolvers !== 'function') {
  P.withResolvers = <T,>() => {
    let resolve!: (v: T | PromiseLike<T>) => void
    let reject!: (e?: unknown) => void
    const promise = new Promise<T>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }
}

export {}
