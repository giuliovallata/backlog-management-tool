import type { Snapshot } from '../../src/offline/model'
import type { UsageStatus } from '../../src/assistant/contracts'

export type Env = {
  SUPABASE_URL?: string; SUPABASE_PUBLISHABLE_KEY?: string; SUPABASE_ANON_KEY?: string;
  SUPABASE_SECRET_KEY?: string; SUPABASE_SERVICE_ROLE_KEY?: string;
  OPENAI_API_KEY?: string; AI_ENABLED?: string; AI_ENV?: string;
  AI_TEXT_MODEL?: string; AI_TRANSCRIBE_MODEL?: string;
  AI_TEXT_INPUT_USD_PER_MILLION?: string; AI_TEXT_OUTPUT_USD_PER_MILLION?: string;
  AI_TEXT_CACHED_INPUT_USD_PER_MILLION?: string; AI_TEXT_CACHE_WRITE_USD_PER_MILLION?: string;
  AI_TRANSCRIBE_USD_PER_MINUTE?: string
}
export type PageContext = { request: Request; env: Env }
export function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
}
export class ApiError extends Error { constructor(public status: number, message: string) { super(message) } }
export function environment(env: Env): 'preview' | 'production' {
  if (env.AI_ENV !== 'preview' && env.AI_ENV !== 'production') throw new ApiError(503,'Ambiente AI non configurato')
  return env.AI_ENV
}
export function enabled(env: Env): boolean {
  const rates=[env.AI_TEXT_INPUT_USD_PER_MILLION,env.AI_TEXT_CACHED_INPUT_USD_PER_MILLION,
    env.AI_TEXT_CACHE_WRITE_USD_PER_MILLION,env.AI_TEXT_OUTPUT_USD_PER_MILLION,
    env.AI_TRANSCRIBE_USD_PER_MINUTE]
  return env.AI_ENABLED === 'true' && Boolean(env.OPENAI_API_KEY && (env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY) &&
    env.AI_TEXT_MODEL === 'gpt-6-luna' && env.AI_TRANSCRIBE_MODEL === 'gpt-transcribe' &&
    rates.every(rate => rate !== undefined && Number.isFinite(Number(rate)) && Number(rate)>0 && Number(rate)<=100))
}
function base(env: Env): string {
  if (!env.SUPABASE_URL || !(env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY) || !/^https:\/\//.test(env.SUPABASE_URL)) throw new ApiError(503,'Supabase server non configurato')
  return env.SUPABASE_URL.replace(/\/$/,'')
}
function publicKey(env: Env): string { return (env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY) as string }
function serviceHeaders(env: Env): Record<string,string> {
  if (env.SUPABASE_SECRET_KEY) return { apikey:env.SUPABASE_SECRET_KEY }
  if (env.SUPABASE_SERVICE_ROLE_KEY) return { apikey:env.SUPABASE_SERVICE_ROLE_KEY,
    authorization:`Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` }
  throw new ApiError(503,'Budget server non configurato')
}
export async function authenticate(request: Request, env: Env): Promise<{ id: string; token: string }> {
  const match = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')
  if (!match) throw new ApiError(401,'Sessione richiesta')
  const url = base(env)
  const headers = { apikey: publicKey(env), authorization: `Bearer ${match[1]}` }
  const user = await fetch(`${url}/auth/v1/user`, { headers, cache: 'no-store' })
  if (!user.ok) throw new ApiError(401,'Sessione non valida o scaduta')
  const identity = await user.json() as { id?: string }
  if (!identity.id) throw new ApiError(401,'Sessione non valida')
  const allowed = await fetch(`${url}/rest/v1/rpc/is_authorized`, { method:'POST', headers: { ...headers, 'content-type':'application/json' }, body:'{}', cache:'no-store' })
  if (!allowed.ok || await allowed.json() !== true) throw new ApiError(403,'Account non autorizzato')
  return { id: identity.id, token: match[1] }
}
export async function userRows<T>(env: Env, token: string, table: string): Promise<T[]> {
  const url = base(env)
  const results: T[] = []
  for (let offset=0; offset<5000; offset+=1000) {
    const response = await fetch(`${url}/rest/v1/${table}?select=*&offset=${offset}&limit=1000`,
      { headers: { apikey: publicKey(env), authorization: `Bearer ${token}` }, cache:'no-store' })
    if (!response.ok) throw new ApiError(response.status,'Lettura dati autorizzati non riuscita')
    const rows = await response.json() as T[]
    if (!Array.isArray(rows)) throw new ApiError(502,'Dati Supabase non validi')
    results.push(...rows)
    if (rows.length<1000) return results
  }
  throw new ApiError(413,'Troppi dati per la consultazione AI')
}
export async function loadSnapshot(env: Env, token: string, ownerId: string): Promise<Snapshot> {
  const [activities,sprints,links,sessions,nodes,strategicLinks,strategicUpdates,strategicChanges] = await Promise.all([
    userRows<Snapshot['activities'][number]>(env,token,'activities'),
    userRows<Snapshot['sprints'][number]>(env,token,'sprints'),
    userRows<Snapshot['links'][number]>(env,token,'sprint_activities'),
    userRows<Snapshot['sessions'][number]>(env,token,'time_sessions'),
    userRows<NonNullable<Snapshot['strategy']>['nodes'][number]>(env,token,'strategic_nodes'),
    userRows<NonNullable<Snapshot['strategy']>['strategicLinks'][number]>(env,token,'strategic_links'),
    userRows<NonNullable<Snapshot['strategy']>['strategicUpdates'][number]>(env,token,'strategic_updates'),
    userRows<NonNullable<NonNullable<Snapshot['strategy']>['strategicChanges']>[number]>(env,token,'strategic_changes')
  ])
  return { activities:activities.filter(row => row.owner_id===ownerId),
    sprints:sprints.filter(row => row.owner_id===ownerId),
    links:links.filter(row => row.owner_id===ownerId),
    sessions:sessions.filter(row => row.owner_id===ownerId),
    strategy:{ nodes:nodes.filter(row => row.owner_id===ownerId),
      strategicLinks:strategicLinks.filter(row => row.owner_id===ownerId),
      strategicUpdates:strategicUpdates.filter(row => row.owner_id===ownerId),
      strategicChanges:strategicChanges.filter(row => row.owner_id===ownerId) } }
}
type BudgetRpc = 'reserve_ai_usage' | 'finish_ai_usage' | 'flag_ai_usage_unverified'
export async function serviceRpc(env: Env, name: BudgetRpc, data: unknown, result: 'json' | 'void'): Promise<unknown> {
  const url = base(env)
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, { method:'POST', headers: {
    ...serviceHeaders(env),
    'content-type':'application/json'
  }, body: JSON.stringify(data), cache:'no-store' })
  if (!response.ok) {
    console.error('AI_BUDGET_RPC_ERROR',{ rpc:name, category:'http', status:response.status })
    throw new ApiError(502,'Registro del budget non disponibile')
  }
  if (result==='void') return undefined
  if (response.status===204) {
    console.error('AI_BUDGET_RPC_ERROR',{ rpc:name, category:'empty_response', status:response.status })
    throw new ApiError(502,'Risposta del registro budget non valida')
  }
  try { return await response.json() }
  catch {
    console.error('AI_BUDGET_RPC_ERROR',{ rpc:name, category:'invalid_json', status:response.status })
    throw new ApiError(502,'Risposta del registro budget non valida')
  }
}
export function price(raw: string | undefined): number {
  const value = Number(raw)
  if (!raw || !Number.isFinite(value) || value <= 0 || value > 100) throw new ApiError(503,'Tariffe AI da verificare')
  return value
}
export async function reserve(env: Env, ownerId: string, kind: 'text'|'transcription', model: string, maxMicrousd: number): Promise<string> {
  const id = crypto.randomUUID()
  const raw = await serviceRpc(env,'reserve_ai_usage', { p_request_id:id,p_owner:ownerId,
    p_environment:environment(env),p_kind:kind,p_model:model,p_max_microusd:maxMicrousd },'json')
  if (!raw || typeof raw!=='object' || Array.isArray(raw) || typeof (raw as Record<string,unknown>).status!=='string') {
    console.error('AI_BUDGET_RPC_ERROR',{ rpc:'reserve_ai_usage', category:'invalid_payload' })
    throw new ApiError(502,'Risposta del registro budget non valida')
  }
  const result=raw as {status:string}
  if (result.status === 'budget_exhausted') throw new ApiError(429,'Budget AI esaurito per questo mese')
  if (result.status === 'budget_blocked') throw new ApiError(429,'Budget AI bloccato: consumo da verificare; verifica amministrativa necessaria')
  if (result.status === 'rate_limited') throw new ApiError(429,'Troppe richieste AI: attendi un minuto')
  if (result.status !== 'reserved') {
    console.error('AI_BUDGET_RPC_ERROR',{ rpc:'reserve_ai_usage', category:'unexpected_status' })
    throw new ApiError(502,'Riserva budget non riuscita')
  }
  return id
}
export async function settle(env: Env, id: string, actualMicrousd: number | null, notSent = false): Promise<void> {
  await serviceRpc(env,'finish_ai_usage', { p_request_id:id,p_actual_microusd:actualMicrousd,p_not_sent:notSent },'void')
}
export async function flagUnverifiedUsage(env: Env, id: string): Promise<void> {
  await serviceRpc(env,'flag_ai_usage_unverified',{ p_request_id:id },'void')
}
export async function usage(env: Env): Promise<UsageStatus> {
  const current = environment(env)
  const limitMicrousd = current === 'preview' ? 1000000 : 4000000
  const monthUtc = new Date().toISOString().slice(0,7)
  const url = base(env)
  const response = await fetch(`${url}/rest/v1/ai_usage?select=state,reserved_microusd,actual_microusd,overrun,billing_unverified&environment=eq.${current}&month_utc=eq.${monthUtc}-01`, {
    headers: serviceHeaders(env), cache:'no-store' })
  if (!response.ok) throw new ApiError(502,'Consumo AI non disponibile')
  const rows = await response.json() as Array<{ state:string; reserved_microusd:number; actual_microusd:number|null; overrun:boolean; billing_unverified:boolean }>
  const usedMicrousd = rows.reduce((sum,row) => sum+(row.state==='completed' ? row.actual_microusd ?? row.reserved_microusd : 0),0)
  const reservedMicrousd = rows.reduce((sum,row) => sum+(row.state==='reserved' ? row.reserved_microusd : 0),0)
  const blockedByOverrun=rows.some(row => row.overrun)
  const blockedByUnverified=rows.some(row => row.billing_unverified)
  return { environment:current,limitMicrousd,usedMicrousd,reservedMicrousd,blockedByOverrun,blockedByUnverified,
    remainingMicrousd:Math.max(0,limitMicrousd-usedMicrousd-reservedMicrousd),enabled:enabled(env) && !blockedByOverrun && !blockedByUnverified,monthUtc }
}
export function failure(cause: unknown): Response {
  if (!(cause instanceof ApiError)) {
    console.error('AI_FUNCTION_ERROR',{category:cause instanceof SyntaxError ? 'invalid_json' :
      cause instanceof TypeError ? 'type_error' : 'unexpected'})
  }
  return json({ error: cause instanceof ApiError ? cause.message : 'Servizio AI temporaneamente non disponibile' },
    cause instanceof ApiError ? cause.status : 503)
}
