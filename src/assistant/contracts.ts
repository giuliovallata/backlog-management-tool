import { parseEstimatedDuration, parseStoryPoints, priorities, validateActivity, type Activity, type ActivityInput, type Priority, type Status } from '../domain'
import type { Snapshot } from '../offline/model'
import { answerQuery } from './consult'
import { validateNode, type StrategicNode } from '../strategy'

export type ProposedCreate = { kind: 'create'; root: ActivityInput; children: ActivityInput[] }
export type ProposedUpdate = { kind: 'update'; activityId: string; fields: Partial<ActivityInput> }
export type ProposedStatus = { kind: 'status'; activityId: string; status: Status }
export type ProposedStrategy = { kind: 'strategy'; operation: 'create' | 'update' | 'value' | 'link';
  node?: StrategicNode; nodeId?: string; fields?: Partial<StrategicNode>; value?: number | null;
  qualitative?: string | null; activityId?: string; linkAction?: 'add' | 'remove' }
export type ProposedAction = ProposedCreate | ProposedUpdate | ProposedStatus | ProposedStrategy
export type Proposal = { id: string; action: ProposedAction; base: { id: string; version: number }[]; createdAt: string }
export type AssistantTurn = { kind: 'message' | 'question' | 'answer' | 'suggestion'; text: string; proposal?: never }
  | { kind: 'proposal'; text: string; proposal: Proposal }
export type ChatLine = { role: 'user' | 'assistant'; text: string }
export type UsageStatus = { environment: 'preview' | 'production'; limitMicrousd: number; usedMicrousd: number;
  reservedMicrousd: number; remainingMicrousd: number; enabled: boolean; blockedByOverrun: boolean;
  blockedByUnverified: boolean; monthUtc: string }

export class AssistantOutputError extends Error {}

const record = (value: unknown): Record<string, unknown> | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
const str = (value: unknown, max: number): string | null => typeof value === 'string' && value.trim().length > 0 && value.length <= max ? value.trim() : null
const optional = (value: unknown, max: number): string => typeof value === 'string' && value.length <= max ? value.trim() : ''
const validDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0,10) === value
const statusPatterns: Record<Status,RegExp> = {
  todo:/\b(?:to[\s_-]*do|da[\s_-]+fare|da[\s_-]+iniziare)\b/i,
  in_progress:/\b(?:in[\s_-]*progress|in[\s_-]+corso|in[\s_-]+lavorazione|avvia|avviare|riprendi|riprendere)\b/i,
  blocked:/\b(?:blocked|blocca|bloccare|bloccato|bloccata|bloccati|bloccate|in[\s_-]+blocco)\b/i,
  done:/\b(?:done|completed|finished|completa|completare|completato|completata|completati|completate|termina|terminare|terminato|terminata|finisci|finire|finito|finita|concluso|conclusa)\b/i
}
function stateIntent(text: string, activity: Activity): Status[] {
  const escaped=activity.title.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
  const withoutQuotedTitle=text.replace(new RegExp(`["“«']\\s*${escaped}\\s*["”»']`,'gi'),' ')
  return (Object.keys(statusPatterns) as Status[]).filter(status => statusPatterns[status].test(withoutQuotedTitle))
}
function canonicalStatus(value: unknown): Status | null {
  if (typeof value!=='string') return null
  const normalized=value.trim().toLowerCase().replace(/[\s_-]+/g,'')
  if (normalized==='todo' || normalized==='dafare' || normalized==='dainiziare') return 'todo'
  if (normalized==='inprogress' || normalized==='incorso' || normalized==='inlavorazione') return 'in_progress'
  if (['blocked','bloccato','bloccata','bloccati','bloccate'].includes(normalized)) return 'blocked'
  if (['done','completed','finished','completato','completata','completati','completate','terminato','terminata','finito','finita'].includes(normalized)) return 'done'
  return null
}
function criteriaDescription(description: string, value: unknown): string {
  if (!Array.isArray(value) || !value.length) return description
  if (value.length > 10 || value.some(item => !str(item, 400))) throw new AssistantOutputError('Criteri di accettazione non validi')
  return `${description}${description ? '\n\n' : ''}Criteri di accettazione:\n${value.map(item => `- ${String(item).trim()}`).join('\n')}`
}
function explicitPriority(value: unknown, userText: string, fallback: Priority): Priority {
  if (typeof value !== 'string' || !priorities.includes(value as Priority)) return fallback
  const mentions: Record<Priority, RegExp> = {
    highest: /\bhighest\b|\bmassima\b|\bpiù alta\b/i,
    high: /\bhigh\b|\balta\b/i,
    medium: /\bmedium\b|\bmedia\b/i,
    low: /\blow\b|\bbassa\b/i,
    none: /\bnone\b|\bnessuna priorità\b|\bsenza priorità\b/i
  }
  return mentions[value as Priority].test(userText) ? value as Priority : fallback
}
function estimate(value: unknown, type: ActivityInput['type'], userText: string): { points: number | null; minutes: number | null } {
  if (value === null || value === undefined || value === '') return { points: null, minutes: null }
  const raw = String(value).trim()
  if (type === 'story') {
    if (!userText.includes(raw) && !userText.includes(raw.replace('.', ',')) && !userText.includes(raw.replace(',', '.'))) throw new AssistantOutputError('La stima non è stata dichiarata dall’utente')
    if (!/\bSP\b|story points?/i.test(userText)) throw new AssistantOutputError('Specificare esplicitamente gli SP')
    const parsed = parseStoryPoints(raw)
    if (parsed.error) throw new AssistantOutputError(parsed.error)
    return { points: parsed.points, minutes: null }
  }
  const phrases = [...userText.matchAll(/\b\d+(?:[,.]\d+)?\s*(?:h|ora|ore)(?:\s+(?:e\s+)?\d+\s*(?:minuto|minuti|min))?\b|\b\d+\s*(?:minuto|minuti|min)\b/gi)]
    .map(match => match[0])
  const parsed = parseEstimatedDuration(raw)
  if (!parsed.error && parsed.minutes !== null && phrases.some(phrase => parseEstimatedDuration(phrase).minutes === parsed.minutes)) {
    return { points: null, minutes: parsed.minutes }
  }
  if (/^\d+(?:[,.]\d{1,2})?$/.test(raw)) {
    const declared = phrases.filter(phrase => !/^\d+(?:[,.]\d+)?\s*(?:h|ora|ore)\s+(?:e\s+)?\d/.test(phrase) &&
      Number(/^\d+(?:[,.]\d+)?/.exec(phrase)?.[0].replace(',', '.')) === Number(raw.replace(',', '.')))
      .map(phrase => parseEstimatedDuration(phrase).minutes).filter((minutes): minutes is number => minutes !== null)
    if (new Set(declared).size === 1) return { points: null, minutes: declared[0] }
  }
  throw new AssistantOutputError('La stima in minuti o ore deve essere dichiarata esplicitamente dall’utente')
}
function createInput(raw: unknown, snapshot: Snapshot, userText: string, parentOverride?: string): ActivityInput {
  const value = record(raw)
  if (!value) throw new AssistantOutputError('Proposta di attività non valida')
  const type = value.type
  if (type !== 'story' && type !== 'task' && type !== 'subtask') throw new AssistantOutputError('Tipo attività non valido')
  const title = str(value.title, 200)
  if (!title) throw new AssistantOutputError('Titolo mancante')
  if (typeof value.description === 'string' && value.description.length > 5000) throw new AssistantOutputError('Descrizione troppo lunga')
  if (value.due_date != null && (!str(value.due_date,10) || !validDate(value.due_date as string) || !userText.includes(value.due_date as string))) throw new AssistantOutputError('Scadenza non valida o non dichiarata')
  const parentId = parentOverride ?? (typeof value.parent_id === 'string' ? value.parent_id : null)
  const parsed = estimate(value.estimate, type, userText)
  const input: ActivityInput = { title, description: criteriaDescription(optional(value.description, 5000), value.acceptance_criteria),
    type, parent_id: parentId, priority: explicitPriority(value.priority, userText, 'none'), status: 'todo',
    estimate_points: parsed.points, estimate_minutes: parsed.minutes,
    due_date: typeof value.due_date === 'string' && userText.includes(value.due_date) ? value.due_date : null }
  const error = validateActivity(input, snapshot.activities.filter(item => item.type === 'story' && !item.archived_at))
  if (error && !(type === 'subtask' && parentOverride === '__NEW_STORY__')) throw new AssistantOutputError(error)
  return input
}
function target(snapshot: Snapshot, value: unknown): Activity {
  const id = str(value, 100)
  const activity = snapshot.activities.find(item => item.id === id && !item.archived_at)
  if (!activity) throw new AssistantOutputError('Attività non disponibile; specifica quale intendi')
  return activity
}
function strategicTarget(snapshot: Snapshot, value: unknown): StrategicNode {
  const node = snapshot.strategy?.nodes.find(item => item.id === value && !item.archived_at)
  if (!node) throw new AssistantOutputError('Obiettivo non disponibile; specifica quale intendi')
  return node
}
function declared(value: unknown, userText: string): boolean {
  if (value === null || value === undefined || value === '') return true
  const raw = String(value)
  if (typeof value === 'number') return [...userText.matchAll(/(?:^|[^\p{L}\p{N}])(-?\d+(?:[.,]\d+)?)(?=$|[^\p{L}\p{N}])/gu)]
    .some(match => Number(match[1].replace(',','.')) === value)
  return userText.includes(raw) || userText.includes(raw.replace('.', ','))
}
function declaredMetricValue(key: 'baseline'|'target', value: unknown, userText: string): boolean {
  if (value === null || value === undefined) return true
  const expected=Number(value)
  if (!Number.isFinite(expected) || !declared(expected,userText)) return false
  const label=key==='baseline' ? /\b(?:baseline|valore iniziale|partenza)\s*(?::|=|di)?\s*(-?\d+(?:[.,]\d+)?)/gi :
    /\b(?:target|traguardo|obiettivo|arrivare\s+a|raggiungere)\s*(?::|=|di|a)?\s*(-?\d+(?:[.,]\d+)?)/gi
  if ([...userText.matchAll(label)].some(match=>Number(match[1].replace(',','.'))===expected)) return true
  return [...userText.matchAll(/\bda\s+(-?\d+(?:[.,]\d+)?)\s+a\s+(-?\d+(?:[.,]\d+)?)/gi)]
    .some(match=>Number(match[key==='baseline' ? 1 : 2].replace(',','.'))===expected)
}
function krChoiceQuestion(raw: Record<string,unknown>, userText: string): string | null {
  const directions: Record<string,RegExp> = {
    increase:/\b(?:crescent[ei]|deve\s+(?:aumentare|crescere)|direzione\s+in\s+aumento)\b/i,
    decrease:/\b(?:decrescent[ei]|deve\s+(?:diminuire|ridursi)|direzione\s+in\s+diminuzione)\b/i,
    binary:/\b(?:binari[oa]|sì\s*\/\s*no|raggiunto\s*\/\s*non raggiunto)\b/i
  }
  const explicit=Object.entries(directions).filter(([,pattern]) => pattern.test(userText)).map(([direction]) => direction)
  if (!explicit.length) return 'La metrica del Key Result deve crescere, diminuire o essere binaria?'
  if (explicit.length>1) return 'Quale direzione scegli per questo Key Result: crescente, decrescente o binaria?'
  if (raw.direction !== explicit[0]) return 'Quale direzione scegli per questo Key Result: crescente, decrescente o binaria?'
  const modes: Record<string,RegExp> = { manual:/\bmanual[ei]\b/i, conversational:/\bconversazional[ei]\b/i, automatic:/\bautomatic[oa]\b/i }
  const chosen=Object.entries(modes).filter(([,pattern]) => pattern.test(userText)).map(([mode]) => mode)
  if (!chosen.length || chosen.length>1 || raw.mode!==chosen[0]) return 'Come vuoi aggiornare il Key Result: manualmente, in modo conversazionale o automatico?'
  return null
}
function strategyAction(operation: Record<string, unknown>, snapshot: Snapshot, userText: string): { action: ProposedStrategy; base: Proposal['base'] } {
  if (operation.kind === 'strategy_create') {
    const raw = record(operation.fields)
    if (!raw || !['vision','annual','objective','kr'].includes(String(raw.kind))) throw new AssistantOutputError('Tipo strategico non valido')
    const kind = raw.kind as StrategicNode['kind']
    const title = str(raw.title,200)
    if (!title) throw new AssistantOutputError('Titolo mancante')
    const parent = kind === 'vision' ? null : strategicTarget(snapshot,raw.parent_id)
    if (kind === 'kr' || kind === 'objective') {
      if (raw.year != null && raw.year !== parent?.year || kind === 'kr' && raw.quarter != null && raw.quarter !== parent?.quarter)
        throw new AssistantOutputError('Periodo non coerente con l’obiettivo padre')
    }
    if (['year','quarter','baseline','target','weight','due_date'].some(key => raw[key] != null &&
      !(key === 'year' && (kind === 'objective' || kind === 'kr')) && !(key === 'quarter' && kind === 'kr') &&
      !(key === 'weight' && raw.weight === 1) &&
      !(key === 'baseline' || key === 'target' ? declaredMetricValue(key,raw[key],userText) : declared(raw[key],userText))))
      throw new AssistantOutputError('Periodo o valore non dichiarato dall’utente')
    if (raw.mode === 'automatic' &&
      (raw.auto_metric === 'hours' && !/or[ea]|tempo/i.test(userText) ||
       raw.auto_metric === 'done_count' && !/done|completat/i.test(userText))) throw new AssistantOutputError('Regola automatica non dichiarata')
    const node: StrategicNode = { id: crypto.randomUUID(), owner_id: parent?.owner_id ?? snapshot.activities[0]?.owner_id ?? '', kind,
      parent_id: parent?.id ?? null,title,description:optional(raw.description,5000),year:raw.year == null ? parent?.year ?? null : Number(raw.year),
      quarter:raw.quarter == null ? parent?.quarter ?? null : Number(raw.quarter),
      horizon:typeof raw.horizon === 'string' ? raw.horizon : null, expected_result:typeof raw.expected_result === 'string' ? raw.expected_result : null,
      metric:typeof raw.metric === 'string' ? raw.metric : null,unit:typeof raw.unit === 'string' ? raw.unit : null,
      baseline:raw.baseline == null ? null : Number(raw.baseline),target:raw.target == null ? null : Number(raw.target),
      current_value:null,qualitative:null,direction:kind === 'kr' ? raw.direction as StrategicNode['direction'] : null,
      mode:kind === 'kr' ? raw.mode as StrategicNode['mode'] : null,
      auto_metric:raw.mode === 'automatic' ? raw.auto_metric as StrategicNode['auto_metric'] : null,
      due_date:typeof raw.due_date === 'string' ? raw.due_date : null,weight:raw.weight == null ? 1 : Number(raw.weight),
      weighted:Boolean(raw.weighted),archived_at:null,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),sync_version:1 }
    const issue=validateNode(node,snapshot.strategy?.nodes ?? [])
    if (issue) throw new AssistantOutputError(issue)
    return {action:{kind:'strategy',operation:'create',node},base:parent ? [{id:parent.id,version:parent.sync_version}] : []}
  }
  const node=strategicTarget(snapshot,operation.node_id)
  const base=[{id:node.id,version:node.sync_version}]
  if (operation.kind === 'strategy_update') {
    const raw=record(operation.fields)
    const allowed=['title','description','parent_id','year','quarter','horizon','expected_result','metric','unit','baseline','target','direction','mode','auto_metric','due_date','weight','weighted']
    if (!raw || !Object.keys(raw).length || Object.keys(raw).some(key => !allowed.includes(key))) throw new AssistantOutputError('Modifica strategica non valida')
    if (['year','quarter','baseline','target','weight','due_date'].some(key => key in raw &&
      !(key === 'baseline' || key === 'target' ? declaredMetricValue(key,raw[key],userText) : declared(raw[key],userText))))
      throw new AssistantOutputError('Valore non dichiarato dall’utente')
    if ('auto_metric' in raw && !/automatic|ore|done|completat/i.test(userText)) throw new AssistantOutputError('Regola automatica non dichiarata')
    const fields=raw as Partial<StrategicNode>
    if ((fields.year !== undefined && fields.year !== node.year || fields.quarter !== undefined && fields.quarter !== node.quarter) &&
      snapshot.strategy?.nodes.some(item => item.parent_id === node.id)) throw new AssistantOutputError('Modifica prima il periodo dei discendenti')
    const issue=validateNode({...node,...fields},snapshot.strategy?.nodes.filter(item => item.id!==node.id) ?? [])
    if (issue) throw new AssistantOutputError(issue)
    return {action:{kind:'strategy',operation:'update',nodeId:node.id,fields},base}
  }
  if (operation.kind === 'strategy_value') {
    if (!['annual','kr'].includes(node.kind) || node.kind === 'kr' && node.mode === 'automatic') throw new AssistantOutputError('Il valore derivato non può essere inserito manualmente')
    if (!declared(operation.value,userText)) throw new AssistantOutputError('Valore non dichiarato dall’utente')
    const value=operation.value === null ? null : Number(operation.value)
    if (value !== null && !Number.isFinite(value) || node.direction === 'binary' && value !== null && ![0,1].includes(value)) throw new AssistantOutputError('Valore non valido')
    return {action:{kind:'strategy',operation:'value',nodeId:node.id,value,qualitative:typeof operation.qualitative==='string' ? operation.qualitative : null},base}
  }
  if (operation.kind === 'strategy_link') {
    if (node.kind !== 'kr' || !['add','remove'].includes(String(operation.link_action))) throw new AssistantOutputError('Collegamento non valido')
    if (!/colleg|associ|scolleg|rimuovi.*link/i.test(userText)) throw new AssistantOutputError('Collegamento non richiesto esplicitamente')
    const activity=target(snapshot,operation.activity_id)
    if (activity.type === 'subtask') throw new AssistantOutputError('Collega la User Story: i Subtask ereditano il link')
    return {action:{kind:'strategy',operation:'link',nodeId:node.id,activityId:activity.id,linkAction:operation.link_action as 'add'|'remove'},base}
  }
  throw new AssistantOutputError('Operazione strategica non consentita')
}
export function parseAssistantTurn(raw: unknown, snapshot: Snapshot, userText: string, queryText=userText): AssistantTurn {
  const value = record(raw)
  if (!value) throw new AssistantOutputError('Risposta AI non valida')
  const text = optional(value.text, 1200)
  if (value.kind === 'question' || value.kind === 'message' || value.kind === 'suggestion') {
    if (!text) throw new AssistantOutputError('Risposta AI vuota')
    if (value.kind==='question' && (text.match(/\?/g)?.length ?? 0)>1) throw new AssistantOutputError('Fai una sola domanda alla volta')
    if (value.kind==='suggestion') {
      const reason=str(value.reason,400)
      if (!reason) throw new AssistantOutputError('Motivo del suggerimento mancante')
      return { kind:'suggestion',text:`${text}\nMotivo: ${reason}` }
    }
    return { kind: value.kind, text }
  }
  if (value.kind === 'query') {
    if (!['overview','current','blocked','incomplete','capacity','history','sessions','priorities','activity','strategy','strategy_history'].includes(String(value.topic))) throw new AssistantOutputError('Consultazione non valida')
    return { kind: 'answer', text: answerQuery(String(value.topic), snapshot,
      typeof (String(value.topic).startsWith('strategy') ? value.node_id : value.activity_id) === 'string' ? String(String(value.topic).startsWith('strategy') ? value.node_id : value.activity_id) : undefined,
      queryText) }
  }
  if (value.kind !== 'proposal') throw new AssistantOutputError('Tipo di risposta AI non valido')
  const operation = record(value.operation)
  if (!operation) throw new AssistantOutputError('Proposta non valida')
  let action: ProposedAction
  let base: Proposal['base'] = []
  if (operation.kind === 'create') {
    const root = createInput(operation.root, snapshot, userText)
    if (!Array.isArray(operation.children) || operation.children.length > 5 ||
      (root.type !== 'story' && operation.children.length)) throw new AssistantOutputError('Subtask proposti non validi')
    const children = operation.children.map(child => {
      const input = createInput(child, snapshot, userText, '__NEW_STORY__')
      if (input.type !== 'subtask') throw new AssistantOutputError('Un figlio deve essere un Subtask')
      return input
    })
    if (root.type === 'subtask') base = [{ id: root.parent_id as string, version: snapshot.activities.find(item => item.id === root.parent_id)?.sync_version ?? 1 }]
    action = { kind: 'create', root, children }
  } else if (operation.kind === 'update') {
    const activity = target(snapshot, operation.activity_id)
    const rawFields = record(operation.fields)
    if (!rawFields || !Object.keys(rawFields).length || Object.keys(rawFields).some(key => !['title','description','priority','estimate','due_date'].includes(key))) throw new AssistantOutputError('Campi proposti non validi')
    const fields: Partial<ActivityInput> = {}
    if ('title' in rawFields) { const title = str(rawFields.title, 200); if (!title) throw new AssistantOutputError('Titolo non valido'); fields.title = title }
    if ('description' in rawFields) {
      if (typeof rawFields.description !== 'string' || rawFields.description.length>5000) throw new AssistantOutputError('Descrizione non valida')
      fields.description = rawFields.description.trim()
    }
    if ('priority' in rawFields) { const priority = explicitPriority(rawFields.priority, userText, activity.priority); if (priority === activity.priority && rawFields.priority !== activity.priority) throw new AssistantOutputError('Priorità non dichiarata'); fields.priority = priority }
    if ('estimate' in rawFields) {
      const parsed = estimate(rawFields.estimate, activity.type, userText)
      fields.estimate_points = parsed.points; fields.estimate_minutes = parsed.minutes
    }
    if ('due_date' in rawFields) {
      if (rawFields.due_date !== null && (typeof rawFields.due_date !== 'string' || !validDate(rawFields.due_date) || !userText.includes(rawFields.due_date))) throw new AssistantOutputError('Scadenza non valida o non dichiarata')
      fields.due_date = rawFields.due_date as string | null
    }
    const next = { ...activity, ...fields }
    const error = validateActivity(next, snapshot.activities.filter(item => item.type === 'story' && !item.archived_at))
    if (error) throw new AssistantOutputError(error)
    base = [{ id: activity.id, version: activity.sync_version ?? 1 }]
    action = { kind: 'update', activityId: activity.id, fields }
  } else if (operation.kind === 'status') {
    const activity = target(snapshot, operation.activity_id)
    const proposed=canonicalStatus(operation.status)
    if (!proposed) throw new AssistantOutputError('Stato non valido')
    const mentioned=stateIntent(userText,activity)
    if (!mentioned.includes(proposed)) throw new AssistantOutputError('Stato non dichiarato dall’utente')
    if (mentioned.length>1 && (/(?:^|\s)(?:o|oppure)(?:\s|$)/i.test(userText) ||
      !(mentioned.length===2 && proposed!==activity.status && mentioned.includes(activity.status) &&
        /\bda\b.*\b(?:a|in)\b/i.test(userText)))) {
      throw new AssistantOutputError('Stato ambiguo: indica un solo stato di destinazione')
    }
    base = [{ id: activity.id, version: activity.sync_version ?? 1 }]
    action = { kind: 'status', activityId: activity.id, status: proposed }
  } else if (String(operation.kind).startsWith('strategy_')) {
    if (operation.kind==='strategy_create') {
      const fields=record(operation.fields)
      if (fields?.kind==='kr') {
        const question=krChoiceQuestion(fields,userText)
        if (question) return {kind:'question',text:question}
      }
    }
    const result=strategyAction(operation,snapshot,userText)
    action=result.action; base=result.base
  } else throw new AssistantOutputError('Operazione AI non consentita')
  return { kind: 'proposal', text: text || 'Controlla la proposta prima di applicarla.',
    proposal: { id: crypto.randomUUID(), action, base, createdAt: new Date().toISOString() } }
}
