import { useEffect, useState } from 'react'

export type RoomId = 'relay' | 'surgery' | 'sandbox'

/** 房间的名称、标题等文案在字典 nav.rooms.<id> 里。 */
export type Room = { id: RoomId; href: string; index: string }

/** 三个房间的元信息：导航、房间卡片、页面标题共用。 */
export const ROOMS: readonly Room[] = [
  { id: 'relay', href: '#/', index: '01' },
  { id: 'surgery', href: '#/surgery', index: '02' },
  { id: 'sandbox', href: '#/sandbox', index: '03' },
]

const parse = (hash: string): RoomId => {
  if (hash.startsWith('#/surgery')) return 'surgery'
  if (hash.startsWith('#/sandbox')) return 'sandbox'
  return 'relay'
}

/** hash 路由：#/、#/surgery、#/sandbox；其他 hash 一律落到接力。 */
export const useHashRoute = (): RoomId => {
  const [room, setRoom] = useState<RoomId>(() => parse(location.hash))
  useEffect(() => {
    // 只更新状态；滚动到顶与焦点移动放在 App 的 effect 里（setState 的 updater 必须是纯函数）。
    const onChange = () => setRoom(parse(location.hash))
    addEventListener('hashchange', onChange)
    return () => removeEventListener('hashchange', onChange)
  }, [])
  return room
}
