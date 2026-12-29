export type RefinementSuggestion = { kind: 'description' | 'criterion' | 'subtask'; text: string }
export type RefinementAdvice = { suggestions: RefinementSuggestion[]; warnings: string[] }

const estimatePattern = /\b(?:s\.?p|story\s*points?|stim\w*|ora|ore|minut\w*|durat\w*|\d+(?:[,.]\d+)?\s*h)\b/i

export function parseRefinementAdvice(raw: unknown): RefinementAdvice {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Proposte di Refinement non valide')
  const value = raw as Record<string, unknown>
  if (Object.keys(value).some(key => !['suggestions', 'warnings'].includes(key)) ||
    !Array.isArray(value.suggestions) || value.suggestions.length > 8 ||
    !Array.isArray(value.warnings) || value.warnings.length > 5) throw new Error('Proposte di Refinement non valide')
  const suggestions = value.suggestions.map((item): RefinementSuggestion => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Proposta di Refinement non valida')
    const proposal = item as Record<string, unknown>
    if (Object.keys(proposal).some(key => !['kind', 'text'].includes(key)) ||
      !['description', 'criterion', 'subtask'].includes(String(proposal.kind)) ||
      typeof proposal.text !== 'string' || !proposal.text.trim() || proposal.text.length > 1200 ||
      estimatePattern.test(proposal.text)) throw new Error('Proposta di Refinement non valida: stime e campi non richiesti sono vietati')
    return { kind: proposal.kind as RefinementSuggestion['kind'], text: proposal.text.trim() }
  })
  const warnings = value.warnings.map(item => {
    if (typeof item !== 'string' || !item.trim() || item.length > 500 || estimatePattern.test(item)) {
      throw new Error('Segnalazione di Refinement non valida')
    }
    return item.trim()
  })
  return { suggestions, warnings }
}
