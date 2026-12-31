// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onRequestPost } from '../../functions/api/review'
import type { Env } from '../../functions/_lib/shared'

const owner='00000000-0000-0000-0000-000000000221'
const sprintId='20000000-0000-0000-0000-000000000221'
const activityId='30000000-0000-0000-0000-000000000221'
const env: Env={SUPABASE_URL:'https://example.supabase.co',SUPABASE_ANON_KEY:'public-test',
  SUPABASE_SERVICE_ROLE_KEY:'server-only-test',OPENAI_API_KEY:'provider-test',AI_ENABLED:'true',AI_ENV:'preview',
  AI_TEXT_MODEL:'gpt-6-luna',AI_TRANSCRIBE_MODEL:'gpt-transcribe',AI_TEXT_INPUT_USD_PER_MILLION:'0.1',
  AI_TEXT_CACHED_INPUT_USD_PER_MILLION:'0.01',AI_TEXT_CACHE_WRITE_USD_PER_MILLION:'0.125',
  AI_TEXT_OUTPUT_USD_PER_MILLION:'0.5',AI_TRANSCRIBE_USD_PER_MINUTE:'0.0045'}
const request=(id=sprintId)=>new Request('https://app.test/api/review',{method:'POST',headers:{authorization:'Bearer user-token',
  'content-type':'application/json'},body:JSON.stringify({sprintId:id})})
function mockNetwork(directive: unknown, reservation='reserved') {
  const calls:string[]=[]
  vi.stubGlobal('fetch',vi.fn(async (input:string|URL|Request)=>{
    const url=String(input); calls.push(url)
    const response=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}})
    if(url.endsWith('/auth/v1/user'))return response({id:owner})
    if(url.endsWith('/rpc/is_authorized'))return response(true)
    if(url.endsWith('/rpc/reserve_ai_usage'))return response({status:reservation})
    if(url.endsWith('/rpc/finish_ai_usage'))return new Response(null,{status:204})
    if(url.includes('/activities?'))return response([{id:activityId,owner_id:owner,title:'Story',description:'Risultato',
      type:'story',parent_id:null,status:'todo',estimate_points:5,estimate_minutes:null,archived_at:null}])
    if(url.includes('/sprints?'))return response([{id:sprintId,owner_id:owner,starts_on:'2026-01-01',ends_on:'2026-01-07',
      goal:'Consegna',capacity_minutes:480,capacity_sp:5,closed_at:null,closed_metrics:null,lifecycle_state:'active'}])
    if(url.includes('/sprint_activities?'))return response([{sprint_id:sprintId,activity_id:activityId,owner_id:owner}])
    if(url.includes('/sprint_review_drafts?'))return response([{sprint_id:sprintId,content:{decisions:{[activityId]:{action:'keep'}}}}])
    if(url.includes('/time_sessions?')||url.includes('/strategic_nodes?')||url.includes('/strategic_links?')||
      url.includes('/strategic_updates?')||url.includes('/strategic_changes?'))return response([])
    if(url.endsWith('/v1/chat/completions'))return response({choices:[{message:{content:JSON.stringify(directive)}}],
      usage:{prompt_tokens:100,completion_tokens:50}})
    return response({},404)
  }))
  return calls
}
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks()})
describe('Pages Function Sprint Review con API simulate',()=>{
  it('usa solo il contesto autorizzato e budget atomico, senza scritture autonome',async()=>{
    const calls=mockNetwork({reflections:['Osservazione: lavoro ancora aperto.'],suggestions:[
      {kind:'create',type:'task',title:'Verificare dipendenza',description:'Chiarire il blocco'}]})
    const response=await onRequestPost({request:request(),env})
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({suggestions:[{kind:'create'}]})
    expect(calls.findIndex(item=>item.endsWith('/rpc/reserve_ai_usage'))).toBeLessThan(calls.findIndex(item=>item.endsWith('/v1/chat/completions')))
    expect(calls.some(item=>item.endsWith('/rpc/finish_ai_usage'))).toBe(true)
    expect(calls.some(item=>item.includes('apply_offline_operation'))).toBe(false)
  })
  it('rifiuta stime nella risposta e budget esaurito senza applicare proposte',async()=>{
    const calls=mockNetwork({reflections:[],suggestions:[{kind:'create',type:'task',title:'Azione',description:'2 ore'}]})
    expect((await onRequestPost({request:request(),env})).status).toBe(422)
    expect(calls.some(item=>item.endsWith('/rpc/finish_ai_usage'))).toBe(true)
    const exhausted=mockNetwork({reflections:[],suggestions:[]},'budget_exhausted')
    expect((await onRequestPost({request:request(),env})).status).toBe(429)
    expect(exhausted.some(item=>item.includes('api.openai.com'))).toBe(false)
  })
})
