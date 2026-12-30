import { describe, expect, it } from 'vitest'
import { parseRefinementAdvice } from './refinement'

describe('proposte di Refinement', () => {
  it('accetta solo testo indipendente per descrizione, AC e Subtask', () => {
    expect(parseRefinementAdvice({ suggestions: [
      { kind: 'description', text: 'Risultato osservabile' },
      { kind: 'criterion', text: 'Il risultato è verificato' },
      { kind: 'subtask', text: 'Preparare la verifica' }
    ], warnings: ['Chiarire il contesto'] }).suggestions).toHaveLength(3)
  })
  it('rifiuta stime, campi extra e azioni non ammesse', () => {
    expect(() => parseRefinementAdvice({ suggestions: [{ kind: 'subtask', text: 'Test', estimate_minutes: 30 }], warnings: [] })).toThrow()
    expect(() => parseRefinementAdvice({ suggestions: [{ kind: 'criterion', text: 'Completare in 2 ore' }], warnings: [] })).toThrow()
    expect(() => parseRefinementAdvice({ suggestions: [{ kind: 'criterion', text: 'SP: 3' }], warnings: [] })).toThrow()
    expect(() => parseRefinementAdvice({ suggestions: [{ kind: 'subtask', text: 'Durata prevista da definire' }], warnings: [] })).toThrow()
    expect(() => parseRefinementAdvice({ suggestions: [{ kind: 'priority', text: 'High' }], warnings: [] })).toThrow()
  })
})
