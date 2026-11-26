// 零依赖多语言：zh（基准）/ en。
// 用法：
//   const t = useT();  t.relay.title;  t.relay.format.baton('1,285')
//   rich(t.relay.leadLong, { code: <code>await nextVisitor()</code> })   // 字符串里的 {code} 换成元素
// 加键：先在 zh.ts 加，再在 en.ts 加同名键（缺了 typecheck 会报错）；各房间只在自己的命名空间下加。
// 语言来源优先级：?lang= → localStorage → navigator.languages；切换时写 localStorage、同步 <html lang> 与 meta。
import { Fragment, createElement, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { en } from './en.ts'
import { zh } from './zh.ts'
import type { Dict } from './zh.ts'

export type { Dict }
export type Lang = 'zh' | 'en'

export const LANGS: readonly Lang[] = ['zh', 'en']
export const DICTS: Readonly<Record<Lang, Dict>> = { zh, en }

const STORAGE_KEY = 'psychoscript-demo.lang'

/** "zh" / "zh-CN" / "EN" → Lang；其他返回 null。 */
export const parseLang = (v: string | null | undefined): Lang | null => {
  const s = v?.trim().toLowerCase()
  if (!s) return null
  if (s === 'zh' || s.startsWith('zh-')) return 'zh'
  if (s === 'en' || s.startsWith('en-')) return 'en'
  return null
}

/** 从 location.search 里读 ?lang=。 */
export const langFromSearch = (search: string): Lang | null => parseLang(new URLSearchParams(search).get('lang'))

/** 浏览器语言列表 → Lang：按顺序找第一个中文或英文；都不是则用英文；列表为空用中文（站点默认）。 */
export const langFromNavigator = (languages: readonly string[]): Lang => {
  if (languages.length === 0) return 'zh'
  for (const tag of languages) {
    const l = parseLang(tag)
    if (l) return l
  }
  return 'en'
}

/** 纯函数：按优先级决定语言。 */
export const resolveLang = (src: { search: string; stored: string | null; languages: readonly string[] }): Lang =>
  langFromSearch(src.search) ?? parseLang(src.stored) ?? langFromNavigator(src.languages)

const readStored = (): string | null => {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

const detect = (): Lang => {
  if (typeof window === 'undefined') return 'zh'
  const nav = window.navigator
  return resolveLang({ search: location.search, stored: readStored(), languages: nav.languages?.length ? nav.languages : nav.language ? [nav.language] : [] })
}

const setMeta = (selector: string, value: string) => document.querySelector(selector)?.setAttribute('content', value)

/** 把当前语言写到 <html lang> 与 description / og:* meta（index.html 里构建期写入的是中文）。 */
const applyDocument = (lang: Lang) => {
  if (typeof document === 'undefined') return
  const m = DICTS[lang].common.meta
  document.documentElement.lang = m.htmlLang
  setMeta('meta[name="description"]', m.description)
  setMeta('meta[property="og:title"]', m.ogTitle)
  setMeta('meta[property="og:description"]', m.ogDescription)
  setMeta('meta[property="og:locale"]', m.ogLocale)
  setMeta('meta[property="og:site_name"]', DICTS[lang].common.siteName)
}

let current: Lang = detect()
applyDocument(current)
const listeners = new Set<() => void>()

export const getLang = (): Lang => current

/** 切换语言：记住选择；地址栏里有 ?lang= 时一并改掉，免得刷新又切回去。 */
export const setLang = (lang: Lang) => {
  if (lang === current) return
  current = lang
  try {
    localStorage.setItem(STORAGE_KEY, lang)
  } catch {
    // 隐私模式等情况下写不进去，只影响下次打开
  }
  const url = new URL(location.href)
  if (url.searchParams.has('lang')) {
    url.searchParams.set('lang', lang)
    history.replaceState(history.state, '', url)
  }
  applyDocument(lang)
  for (const l of listeners) l()
}

const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

export const useLang = (): Lang => useSyncExternalStore(subscribe, getLang, getLang)

/** 当前语言的字典。 */
export const useT = (): Dict => DICTS[useLang()]

/** 把字符串里的 {name} 换成 slots 里的节点（文字或元素）；没提供的占位原样保留。 */
export const rich = (template: string, slots: Record<string, ReactNode>): ReactNode =>
  template.split(/(\{\w+\})/).map((part, i) => {
    const m = /^\{(\w+)\}$/.exec(part)
    const node = m && m[1]! in slots ? slots[m[1]!] : part
    return createElement(Fragment, { key: i }, node)
  })
