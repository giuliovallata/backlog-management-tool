import { useEffect, useState } from 'react'

export type Theme = 'light' | 'dark'
const storageKey = 'backlog-theme'
function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved === 'dark' || saved === 'light') return saved
  } catch { /* A storage restriction must not prevent use of the app. */ }
  return 'light'
}

export function useThemePreference() {
  const [theme, setTheme] = useState<Theme>(readTheme)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem(storageKey, theme) } catch { /* Theme still works for this session. */ }
  },[theme])
  return { theme, toggle: () => setTheme(previous => previous === 'dark' ? 'light' : 'dark') }
}
