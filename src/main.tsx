// 必须最先执行：给浏览器补 setImmediate，psychoscript 的长运行与 AbortSignal 打断都依赖它。
import './vm/polyfillSetImmediate.ts'
import './vm/polyfillWithResolvers.ts'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-600.css'
import './styles/tokens.css'
import { App } from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
