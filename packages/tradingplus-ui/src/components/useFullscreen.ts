import { useEffect, useState } from 'react'
import { useStore } from '../state/store'

// True while the app is fullscreen: the store override (appFullscreen) wins, else the browser state (Fullscreen API or an F11 size match).
export function useFullscreen(): boolean {
  const [browserFs, setBrowserFs] = useState(false)
  const appFs = useStore((s) => s.appFullscreen)
  useEffect(() => {
    let prev: boolean | null = null
    const check = () => {
      const now =
        !!document.fullscreenElement ||
        // phones always fill the screen, so the size match only means F11 from md up
        (window.innerWidth >= 768 &&
          window.innerWidth === window.screen.width &&
          window.innerHeight === window.screen.height)
      setBrowserFs(now)
      if (prev !== null && prev !== now) useStore.getState().setAppFullscreen(null)
      prev = now
    }
    check()
    document.addEventListener('fullscreenchange', check)
    window.addEventListener('resize', check)
    return () => {
      document.removeEventListener('fullscreenchange', check)
      window.removeEventListener('resize', check)
    }
  }, [])
  return appFs ?? browserFs
}
