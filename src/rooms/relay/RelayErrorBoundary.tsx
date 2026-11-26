import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { useT } from '../../i18n/index.ts'
import { Button } from '../../ui/Button.tsx'
import styles from './RelayRoom.module.css'

const Fallback = () => {
  const t = useT()
  return (
    <main className={styles.main} id="main" tabIndex={-1}>
      <div className={styles.card} role="alert">
        <span className={styles.cardHead}>{t.relay.boundary.head}</span>
        <p className={styles.cardText}>{t.relay.boundary.text}</p>
        <Button size="m" variant="ghost" onClick={() => location.reload()}>
          {t.relay.boundary.reload}
        </Button>
      </div>
    </main>
  )
}

type State = { failed: boolean }

/**
 * 接力房间的错误边界：快照里的数据来自别人的浏览器，万一渲染时出了意外，只替换这个房间，不让整页白屏。
 * React 的错误边界只能用 class 组件实现（没有对应的 Hook），这是本项目里唯一的例外。
 */
export class RelayErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[relay] 渲染出错', error, info.componentStack)
  }

  render() {
    return this.state.failed ? <Fallback /> : this.props.children
  }
}
