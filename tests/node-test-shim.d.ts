// 未安装 @types/node，这里只声明测试用到的 node:test / node:assert/strict 子集。
declare module 'node:test' {
  type Fn = () => void | Promise<void>
  export function describe(name: string, fn: Fn): void
  export function it(name: string, fn: Fn): void
}
declare module 'node:assert/strict' {
  type Assert = {
    ok(value: unknown, message?: string): asserts value
    equal<T>(actual: unknown, expected: T, message?: string): asserts actual is T
    deepEqual<T>(actual: unknown, expected: T, message?: string): asserts actual is T
    match(value: string, re: RegExp, message?: string): void
    rejects(p: Promise<unknown>, error?: unknown, message?: string): Promise<void>
    throws(fn: () => unknown, error?: unknown, message?: string): void
  }
  const assert: Assert
  export default assert
}
