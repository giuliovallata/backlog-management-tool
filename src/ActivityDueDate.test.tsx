import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import ActivityDueDate from './ActivityDueDate'

afterEach(cleanup)
describe('scadenza sulle schede', () => {
  it('mostra la data civile in italiano e mantiene il valore machine-readable', () => {
    const { rerender } = render(<ActivityDueDate date="2028-02-29"/>)
    expect(screen.getByText('Scadenza 29/02/2028')).toHaveAttribute('datetime', '2028-02-29')
    rerender(<ActivityDueDate date="2027-01-01"/>)
    expect(screen.getByText('Scadenza 01/01/2027')).toBeInTheDocument()
    rerender(<ActivityDueDate date={null}/>)
    expect(screen.queryByText(/Scadenza/)).not.toBeInTheDocument()
  })
})
