export type PlanningSuggestion = {kind:'goal';text:string;reason:string} | {kind:'activity';activity_id:string;reason:string}
export type PlanningAdvice = { suggestions:PlanningSuggestion[] }
const forbidden=/\b(?:s\.?p\.?|story\s*points?|stim\w*|ora|ore|minut\w*|durat\w*|capacita|capacità|target)\b/i
export function parsePlanningAdvice(raw:unknown, allowedIds:Set<string>):PlanningAdvice {
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw new Error('Proposta Planning non valida')
  const value=raw as Record<string,unknown>
  if (Object.keys(value).some(key => key!=='suggestions') || !Array.isArray(value.suggestions) || value.suggestions.length>6) throw new Error('Proposta Planning non valida')
  const safe=(input:unknown,max:number) => {
    if (typeof input!=='string' || !input.trim() || input.length>max || forbidden.test(input)) throw new Error('Testo Planning non valido')
    return input.trim()
  }
  return {suggestions:value.suggestions.map((item):PlanningSuggestion => {
    if (!item || typeof item!=='object' || Array.isArray(item)) throw new Error('Suggerimento non valido')
    const row=item as Record<string,unknown>
    if (row.kind==='goal' && Object.keys(row).every(key => ['kind','text','reason'].includes(key)))
      return {kind:'goal',text:safe(row.text,500),reason:safe(row.reason,500)}
    if (row.kind==='activity' && Object.keys(row).every(key => ['kind','activity_id','reason'].includes(key)) &&
      typeof row.activity_id==='string' && allowedIds.has(row.activity_id))
      return {kind:'activity',activity_id:row.activity_id,reason:safe(row.reason,500)}
    throw new Error('Suggerimento Planning non autorizzato')
  })}
}
