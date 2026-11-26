import { BASELINE } from '../../worker/baseline.ts'

/** 页面实际运行的 psychoscript 版本（取自构建期固化的 genesis 基准，例如 "0.3.0"）。 */
export const RUNTIME_VERSION: string = BASELINE.build.split('+')[0]!
