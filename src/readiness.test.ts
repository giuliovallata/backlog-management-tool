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
  it('BUG-010 esclude whitespace e marcatori senza testo in descrizione e AC', () => {
    const emptyCriteria = ['\t', '  \r\n\t ', '- ', '*\t', '•\u00a0', '1.\t', '2)\r', '- * • 3. ', '\u2003\uFEFF']
    for (const criterion of emptyCriteria) {
      expect(missingReadyCriteria({ description: `Descrizione\nAcceptance Criteria:\n${criterion}`, estimate_points: 3 }))
        .toContain('almeno un Acceptance Criterion')
    }
    const emptySummaries = [' \t\r\n', '\u00a0\u2003\uFEFF', '- * 2)\r\n• 3.']
    for (const summary of emptySummaries) {
      expect(missingReadyCriteria({ description: `${summary}\nAcceptance Criteria:\n- Risultato verificabile`, estimate_points: 3 }))
        .toContain('Descrizione')
    }
    expect(acceptanceCriteria('Descrizione\nAcceptance Criteria:\n- * • 3. \n2) Valido')).toEqual(['Valido'])
    expect(formatRefinedDescription('Descrizione', ['-', ' 1. ', 'Risultato']))
      .toBe('Descrizione\n\nAcceptance Criteria:\n- Risultato')
  })
  it('BUG-010 mantiene validi AC reali, intestazioni italiane/inglesi e SP legacy', () => {
    for (const header of ['Acceptance Criteria', 'Criteri di accettazione']) {
      const description = `Descrizione\r\n${header}:\r\n- \t\r\n2) Esito verificato`
      expect(missingReadyCriteria({ description, estimate_points: 0.25 })).toEqual([])
      expect(missingReadyCriteria({ description, estimate_points: null })).toEqual(['stima Story Point valida'])
    }
    expect(missingReadyCriteria({ description: 'Descrizione legacy\nCriteri di accettazione: esito verificato', estimate_points: 3 })).toEqual([])
  })
})
