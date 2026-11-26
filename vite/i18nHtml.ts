// 构建期把 index.html 里的 {{i18n:路径}} 换成中文字典里的文案（爬虫与首屏看到的默认语言）；
// 运行时切换语言由 src/i18n/index.ts 更新 <html lang> 与 meta。路径不存在或不是字符串时直接报错。
import type { Plugin } from 'vite'
import { zh } from '../src/i18n/zh.ts'

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const fillI18n = (html: string): string =>
  html.replace(/\{\{i18n:([\w.]+)\}\}/g, (_m, path: string) => {
    const v = path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), zh)
    if (typeof v !== 'string') throw new Error(`[i18n-html] index.html 引用了不存在的文案键 ${path}`)
    return escapeHtml(v)
  })

export const i18nHtml = (): Plugin => ({ name: 'i18n-html', transformIndexHtml: { order: 'pre', handler: fillI18n } })
