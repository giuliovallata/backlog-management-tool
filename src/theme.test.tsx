import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useThemePreference } from './theme'
import ThemeToggle from './ThemeToggle'

function Host(){const theme=useThemePreference();return <ThemeToggle {...theme}/>}
afterEach(()=>{cleanup();localStorage.clear();delete document.documentElement.dataset.theme})
describe('tema locale',()=>{
  it('consente di scegliere e conserva la preferenza dopo la riapertura',()=>{
    const first=render(<Host/>)
    const toggle=screen.getByRole('button',{name:'Tema scuro'})
    expect(toggle).toHaveAttribute('aria-pressed','false')
    fireEvent.click(toggle)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('backlog-theme')).toBe('dark')
    first.unmount();render(<Host/>)
    expect(screen.getByRole('button',{name:'Tema scuro'})).toHaveAttribute('aria-pressed','true')
    fireEvent.click(screen.getByRole('button',{name:'Tema scuro'}))
    expect(document.documentElement.dataset.theme).toBe('light')
  })
})
