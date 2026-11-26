import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { useT } from '../i18n/index.ts'
import { Button } from './Button.tsx'
import styles from './RoomErrorBoundary.module.css'

const Fallback = () => {
  const t = useT()
  return (
    <main className={styles.main} id="main" tabIndex={-1}>
      <div className={styles.card} role="alert">
        <p className={styles.text}>{t.common.roomLoadError.text}</p>
        <Button size="m" variant="ghost" onClick={() => location.reload()}>
          {t.common.roomLoadError.reload}
        </Button>
      </div>
    </main>
  )
}

type State = { failed: boolean }

/**
 * 懒加载房间的错误边界：异步块加载失败（如发版后旧 hash 块 404）时给一句提示和「刷新页面」，不让整页白屏。
 * 与 RelayErrorBoundary 一样，错误边界只能用 class 组件实现。用 key={room} 挂载，切换房间即重置。
 */
export class RoomErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[room] 加载或渲染出错', error, info.componentStack)
  }

  render() {
    return this.state.failed ? <Fallback /> : this.props.children
  }
}
