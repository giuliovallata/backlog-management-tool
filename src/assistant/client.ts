import { offlineClient, supabase } from '../api'
import type { AssistantTurn, ChatLine, UsageStatus } from './contracts'
import type { RefinementAdvice } from './refinement'
import type { ReviewAdvice } from './review'
import type { PlanningAdvice } from './planning'
import type { PlanningContent } from '../sprintPlanning'
import type { RetroContent } from '../retrospective'
import type { RetroAdvice } from './retro'
export type { PlanningAdvice } from './planning'
export type { RetroAdvice } from './retro'

async function token(): Promise<string> {
  if (!supabase) throw new Error('Accesso non disponibile')
  const { data, error } = await supabase.auth.getSession()
  if (error || !data.session?.access_token) throw new Error('Sessione scaduta: accedi di nuovo')
  return data.session.access_token
}
async function result<T>(response: Response): Promise<T> {
  let body: Record<string, unknown> = {}
  try { body = await response.json() as Record<string, unknown> } catch { /* Network HTML error */ }
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Servizio AI non disponibile')
  return body as T
}
export async function askAssistant(text: string, history: ChatLine[], signal?: AbortSignal): Promise<AssistantTurn> {
  if (!navigator.onLine) throw new Error('Assistente non disponibile offline')
  await offlineClient?.sync()
  if (offlineClient?.status().phase === 'offline' || offlineClient?.status().phase === 'locked') throw new Error('Riconnetti e verifica la sessione prima di usare l’assistente')
  const response = await fetch('/api/assistant', { method:'POST', headers: {
    authorization:`Bearer ${await token()}`,'content-type':'application/json'
  }, body:JSON.stringify({ text,history }), signal, cache:'no-store' })
  return (await result<{ turn: AssistantTurn }>(response)).turn
}
export async function askRefinement(activityId: string): Promise<RefinementAdvice> {
  if (!navigator.onLine) throw new Error('Refinement assistito non disponibile offline')
  await offlineClient?.sync()
  if (offlineClient?.status().phase !== 'online') throw new Error('Sincronizza prima di usare il Refinement assistito')
  const response = await fetch('/api/refine', { method:'POST', headers: {
    authorization:`Bearer ${await token()}`,'content-type':'application/json'
  }, body:JSON.stringify({ activityId }), cache:'no-store' })
  return result<RefinementAdvice>(response)
}
export async function askReview(sprintId: string): Promise<ReviewAdvice> {
  if (!navigator.onLine) throw new Error('Assistente Review non disponibile offline')
  await offlineClient?.sync()
  if (offlineClient?.status().phase !== 'online') throw new Error('Sincronizza prima di usare l’assistente Review')
  const response = await fetch('/api/review',{method:'POST',headers:{authorization:`Bearer ${await token()}`,'content-type':'application/json'},
    body:JSON.stringify({sprintId}),cache:'no-store'})
  return result<ReviewAdvice>(response)
}
export async function askPlanning(content:PlanningContent):Promise<PlanningAdvice> {
  if (!navigator.onLine) throw new Error('Assistente Planning non disponibile offline')
  await offlineClient?.sync()
  if (offlineClient?.status().phase!=='online') throw new Error('Sincronizza prima di usare l’assistente Planning')
  const response=await fetch('/api/planning',{method:'POST',headers:{authorization:`Bearer ${await token()}`,'content-type':'application/json'},
    body:JSON.stringify({goal:content.goal,capacity_minutes:content.capacity_minutes,capacity_sp:content.capacity_sp,
      selected_ids:content.selected_ids}),cache:'no-store'})
  return result<PlanningAdvice>(response)
}
export async function askRetro(sprintId:string,content:RetroContent):Promise<RetroAdvice> {
  if(!navigator.onLine)throw new Error('Assistente Retro non disponibile offline')
  await offlineClient?.sync()
  if(offlineClient?.status().phase!=='online')throw new Error('Sincronizza prima di usare l’assistente Retro')
  const response=await fetch('/api/retro',{method:'POST',headers:{authorization:`Bearer ${await token()}`,'content-type':'application/json'},
    body:JSON.stringify({sprintId,answers:content.answers.map(item=>item.none?'Nessun elemento da segnalare':item.text),unrecorded:content.unrecorded}),cache:'no-store'})
  return result<RetroAdvice>(response)
}
export async function transcribe(audio: Blob, signal?: AbortSignal): Promise<string> {
  if (!navigator.onLine) throw new Error('Trascrizione non disponibile offline')
  const form = new FormData()
  form.set('audio',audio,'registrazione.wav')
  const response = await fetch('/api/transcribe', { method:'POST',headers:{ authorization:`Bearer ${await token()}` },
    body:form,signal,cache:'no-store' })
  return (await result<{ text:string }>(response)).text
}
export async function fetchUsage(): Promise<UsageStatus> {
  if (!navigator.onLine) throw new Error('Consumo AI disponibile online')
  return result<UsageStatus>(await fetch('/api/usage', { headers:{ authorization:`Bearer ${await token()}` },cache:'no-store' }))
}
