import { useSyncExternalStore } from 'react'

/** 订阅一条媒体查询，返回当前是否命中。 */
export const useMediaQuery = (query: string): boolean =>
  useSyncExternalStore(
    (cb) => {
      const m = matchMedia(query)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => matchMedia(query).matches,
    () => false,
  )
