import { Suspense, lazy, useEffect, useRef } from 'react'
import { Footer } from './ui/Footer.tsx'
import { useHashRoute } from './ui/routes.ts'
import { RoomErrorBoundary } from './ui/RoomErrorBoundary.tsx'
import { TopNav } from './ui/TopNav.tsx'
import { RelayRoom } from './rooms/relay/RelayRoom.tsx'
import { useT } from './i18n/index.ts'
import styles from './App.module.css'

// 另外两个房间懒加载：首页包不含手术台与沙箱（含 Web Worker）的代码。
const SurgeryRoom = lazy(() => import('./rooms/surgery/SurgeryRoom.tsx').then((m) => ({ default: m.SurgeryRoom })))
const SandboxRoom = lazy(() => import('./rooms/sandbox/SandboxRoom.tsx').then((m) => ({ default: m.SandboxRoom })))

// 放在 Suspense 里、与房间并列：懒加载的房间还在加载时，Suspense 不提交这一组子树，effect 不会跑；
// 等新房间真正挂载后才执行，这时 document 里的 <main> 已是新房间的，而不是加载中的占位。
// key 随房间变，每次切换都重新挂载一次。
const FocusMain = ({ enabled }: { enabled: boolean }) => {
  useEffect(() => {
    if (!enabled) return
    const main = document.querySelector('main')
    if (!main) return
    // 各房间的 main 自带 tabIndex={-1}，这里兜底。
    if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1')
    main.focus({ preventScroll: true })
  }, [enabled])
  return null
}

export const App = () => {
  const room = useHashRoute()
  const t = useT()

  // 路由切换（不含首屏）：回到顶部；焦点由 FocusMain 在新房间挂载后移到它的 <main>，读屏从新内容开始读。
  // 用上一次的房间判断而不是「首次执行」标记：StrictMode 会把挂载时的 effect 执行两次。
  const prevRoom = useRef(room)
  useEffect(() => {
    if (prevRoom.current === room) return
    prevRoom.current = room
    scrollTo(0, 0)
  }, [room])
  // 首屏不抢焦点；一旦切换过房间，之后每次（包括切回首屏房间）都移焦点。只会从 false 变 true，渲染时写入是幂等的。
  const firstRoom = useRef(room)
  const navigated = useRef(false)
  if (room !== firstRoom.current) navigated.current = true

  // og:image 随语言切换（src/i18n/index.ts 只同步文字类 meta）。爬虫不执行 JS，静态 HTML 里仍是中文版。
  useEffect(() => {
    document.querySelector('meta[property="og:image"]')?.setAttribute('content', t.common.meta.ogImage)
    document.querySelector('meta[property="og:image:alt"]')?.setAttribute('content', t.common.meta.ogImageAlt)
  }, [t])

  useEffect(() => {
    document.title = room === 'relay' ? t.common.meta.title : t.common.pageTitle(t.nav.rooms[room].title, t.common.siteName)
  }, [room, t])

  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#main" onClick={(e) => {
          e.preventDefault()
          const main = document.querySelector('main')
          if (!main) return
          // 没有 tabIndex 的 <main> 无法接收焦点；各房间的 main 应自带 tabIndex={-1}，这里兜底。
          if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1')
          main.focus()
        }}>
        {t.common.skipToContent}
      </a>
      <TopNav current={room} />
      <RoomErrorBoundary key={room}>
        <Suspense fallback={<main className={styles.fallback} aria-busy="true" />}>
          <FocusMain key={room} enabled={navigated.current} />
          {room === 'surgery' ? <SurgeryRoom /> : room === 'sandbox' ? <SandboxRoom /> : <RelayRoom />}
        </Suspense>
      </RoomErrorBoundary>
      <Footer />
    </div>
  )
}
