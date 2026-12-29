import { describe, expect, it } from 'vitest'
import { acceptanceCriteria, descriptionSections, formatRefinedDescription, missingReadyCriteria, readyIssue } from './readiness'

describe('Definition of Ready', () => {
  it('richiede descrizione, almeno un criterio non vuoto e SP valido', () => {
    expect(missingReadyCriteria({ description: '', estimate_points: null })).toHaveLength(3)
    expect(missingReadyCriteria({ description: 'Descrizione\n\nAcceptance Criteria:\n-  \n2. ', estimate_points: 3 }))
      .toEqual(['almeno un Acceptance Criterion'])
    expect(missingReadyCriteria({ description: 'Descrizione\nCriteri di accettazione: esito verificabile', estimate_points: 0.25 })).toEqual([])
    expect(readyIssue({ description: 'Descrizione', estimate_points: 2 })).toContain('Acceptance Criterion')
    expect(missingReadyCriteria({ description: 'Descrizione\nAcceptance Criteria: ok', estimate_points: 0 })).toEqual(['stima Story Point valida'])
  })
  it('serializza criteri separati nella descrizione esistente', () => {
    const text = formatRefinedDescription('  Risultato  ', [' Criterio A ', '', 'Criterio B'])
    expect(descriptionSections(text)).toEqual({ summary: 'Risultato', criteria: '- Criterio A\n- Criterio B' })
    expect(acceptanceCriteria(text)).toEqual(['Criterio A', 'Criterio B'])
    expect(formatRefinedDescription('Risultato', [])).toBe('Risultato')
  })
})
