import type { Theme } from './theme'

export default function ThemeToggle({theme, toggle}: {theme: Theme; toggle: () => void}) {
  return <button type="button" className="secondary theme-toggle" aria-pressed={theme === 'dark'} aria-label="Tema scuro" onClick={toggle}>
    <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span> {theme === 'dark' ? 'Tema chiaro' : 'Tema scuro'}
  </button>
}
