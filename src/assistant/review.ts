export type ReviewSuggestion = { kind: 'create' | 'update' | 'archive'; activity_id?: string; type?: 'story' | 'task'; title: string; description: string }
export type ReviewAdvice = { reflections: string[]; suggestions: ReviewSuggestion[] }
const forbidden = /\b(?:s\.?p\.?|story\s*points?|stim\w*|ora|ore|minut\w*|durat\w*|raggiunt\w*|non\s+raggiunt\w*|target|key\s*result|\bkr\b)\b/i
export function parseReviewAdvice(raw: unknown, allowedActivityIds: Set<string>): ReviewAdvice {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Analisi Review non valida')
  const value = raw as Record<string, unknown>
  if (Object.keys(value).some(key => !['reflections','suggestions'].includes(key)) || !Array.isArray(value.reflections) ||
    value.reflections.length > 5 || !Array.isArray(value.suggestions) || value.suggestions.length > 6) throw new Error('Analisi Review non valida')
  const safe = (text: unknown, max: number): string => {
    if (typeof text !== 'string' || !text.trim() || text.length > max || forbidden.test(text)) throw new Error('Proposta AI non ammessa')
    return text.trim()
  }
  return { reflections: value.reflections.map(item => safe(item,500)), suggestions: value.suggestions.map((item): ReviewSuggestion => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Proposta AI non valida')
    const proposal = item as Record<string, unknown>
    if (Object.keys(proposal).some(key => !['kind','activity_id','type','title','description'].includes(key)) ||
      !['create','update','archive'].includes(String(proposal.kind))) throw new Error('Proposta AI non valida')
    if (proposal.kind === 'create' ? !['story','task'].includes(String(proposal.type)) || proposal.activity_id !== undefined :
      typeof proposal.activity_id !== 'string' || !allowedActivityIds.has(proposal.activity_id) || proposal.type !== undefined) throw new Error('Proposta AI non autorizzata')
    return { kind: proposal.kind as ReviewSuggestion['kind'], activity_id: proposal.activity_id as string | undefined,
      type: proposal.type as 'story' | 'task' | undefined, title: safe(proposal.title,200), description: safe(proposal.description,1200) }
  }) }
}
