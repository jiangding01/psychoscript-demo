// 收集 worker/knownStrings.ts 的内容：跑一遍真实快照，收集所有「非访客数据」的字符串与对象键。
// 由 scripts/genGenesis.ts 调用写文件（npm run gen:genesis）；verify 用它检查文件是否过期。
import { COLORS, DEVICES, WORDS } from '../src/vm/choices.ts'
import { createInitialSnapshot, stepRelay } from '../src/vm/relay.ts'

const visitorSet = new Set<string>([...COLORS, ...WORDS, ...DEVICES])
const strings = new Set<string>()
const keys = new Set<string>()
const runIdPat = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(:\d+)?$/
const walk = (v: unknown) => {
  if (typeof v === 'string') {
    if (!visitorSet.has(v) && !runIdPat.test(v)) strings.add(v)
  } else if (Array.isArray(v)) v.forEach(walk)
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      keys.add(k)
      walk(x)
    }
}
const collect = (b: Uint8Array) => walk((JSON.parse(new TextDecoder().decode(b)) as { records: unknown }).records)

export const collectKnown = async () => {
  let b = await createInitialSnapshot()
  collect(b)
  for (let i = 0; i < 135; i++) {
    b = (await stepRelay(b, { color: COLORS[i % COLORS.length], word: WORDS[i % WORDS.length], device: DEVICES[i % 2] })).bytes
    if (i < 4 || i % 10 === 0 || i > 118) collect(b)
  }
  return { strings: [...strings].sort(), keys: [...keys].sort() }
}

export const render = (k: { strings: string[]; keys: string[] }) =>
  `// 由 scripts/genKnown.ts 生成，勿手改。快照 records 中允许出现的「非访客」字符串与对象键。\n` +
  `export const KNOWN_STRINGS: ReadonlySet<string> = new Set(${JSON.stringify(k.strings)})\n` +
  `export const KNOWN_KEYS: ReadonlySet<string> = new Set(${JSON.stringify(k.keys)})\n`
