// @vitest-environment node
import { afterEach,describe,expect,it,vi } from 'vitest'
import { onRequestPost as assistant } from '../../functions/api/assistant'
import { onRequestPost as transcribe } from '../../functions/api/transcribe'
import { onRequestGet as usage } from '../../functions/api/usage'
import { inspectPcmWav } from '../../functions/_lib/audio'
import { encodePcmWav } from './audio'
import type { Env } from '../../functions/_lib/shared'

const env: Env = { SUPABASE_URL:'https://example.supabase.co',SUPABASE_ANON_KEY:'anon-test',
  SUPABASE_SERVICE_ROLE_KEY:'server-only-test',OPENAI_API_KEY:'provider-test',AI_ENABLED:'true',AI_ENV:'preview',
  AI_TEXT_MODEL:'gpt-6-luna',AI_TRANSCRIBE_MODEL:'gpt-transcribe',AI_TEXT_INPUT_USD_PER_MILLION:'0.1',
  AI_TEXT_CACHED_INPUT_USD_PER_MILLION:'0.01',AI_TEXT_CACHE_WRITE_USD_PER_MILLION:'0.125',
  AI_TEXT_OUTPUT_USD_PER_MILLION:'0.5',AI_TRANSCRIBE_USD_PER_MINUTE:'0.0045' }
const userId='00000000-0000-0000-0000-000000000091'
const baseActivity={ id:'00000000-0000-0000-0000-000000000092',owner_id:userId,title:'Story reale',description:'',
  type:'story',parent_id:null,priority:'high',rank:1024,status:'in_progress',estimate_points:5,estimate_minutes:null,
  due_date:null,created_at:'',updated_at:'',archived_at:null,legacy_wip:false,sync_version:1 }
function mockNetwork(directive: unknown, reservation='reserved', allowed=true,
  tokens={prompt_tokens:100,completion_tokens:50}, overrun=false,
  audioUsage: unknown={type:'duration',seconds:2}, billingUnverified=false,
  strategicNodes: unknown[]=[] ) {
  const calls:string[]=[]
  const handler=vi.fn(async (input: string|URL|Request) => {
    const url=String(input); calls.push(url)
    const response=(value:unknown,status=200) => new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}})
    if (url.endsWith('/auth/v1/user')) return response({ id:userId })
    if (url.endsWith('/rpc/is_authorized')) return response(allowed)
    if (url.endsWith('/rpc/reserve_ai_usage')) return reservation==='no_content'
      ? new Response(null,{status:204}) : reservation==='invalid_payload'
        ? response({ unexpected:true }) : response({ status:reservation })
    if (url.endsWith('/rpc/finish_ai_usage')) return new Response(null,{status:204})
    if (url.endsWith('/rpc/flag_ai_usage_unverified')) return new Response(null,{status:204})
    if (url.includes('/activities?')) return response([baseActivity,{...baseActivity,id:'other',owner_id:'other',title:'Private other'}])
    if (url.includes('/strategic_nodes?')) return response(strategicNodes)
    if (url.includes('/sprints?') || url.includes('/sprint_activities?') || url.includes('/time_sessions?') ||
      url.includes('/strategic_links?') || url.includes('/strategic_updates?') ||
      url.includes('/strategic_changes?')) return response([])
    if (url.includes('/ai_usage?')) return response([{state:'completed',reserved_microusd:1000,actual_microusd:500,overrun,billing_unverified:billingUnverified}])
    if (url.endsWith('/v1/chat/completions')) return response({ choices:[{message:{content:JSON.stringify(directive)}}],usage:tokens })
    if (url.endsWith('/v1/audio/transcriptions')) return response({text:'Crea un task per la verifica',usage:audioUsage})
    return response({},404)
  })
  vi.stubGlobal('fetch',handler)
  return calls
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
function pcmFile(seconds: number): File {
  const blob=encodePcmWav([new Float32Array(16000*seconds)],16000)
  return new File([blob],'clip.wav',{type:'audio/wav'})
}
function rpcBody(name: string): Record<string,number> {
  const call=vi.mocked(fetch).mock.calls.find(([input]) => String(input).endsWith(`/rpc/${name}`))
  return JSON.parse(String(call?.[1]?.body)) as Record<string,number>
}
describe('Pages Functions AI con API simulate',() => {
  it('mantiene i valori dichiarati nei turni utente e non usa quelli dei messaggi AI',async()=>{
    const node=(id:string,kind:string,parent_id:string|null,year:number|null,quarter:number|null)=>({id,owner_id:userId,kind,parent_id,
      title:id,description:'',year,quarter,horizon:null,expected_result:null,metric:null,unit:null,baseline:null,target:null,
      current_value:null,qualitative:null,direction:null,mode:null,auto_metric:null,due_date:null,weight:1,weighted:false,
      archived_at:null,created_at:'',updated_at:'',sync_version:1})
    const nodes=[node('vision','vision',null,null,null),node('annual','annual','vision',2028,null),node('objective','objective','annual',2028,2)]
    const fields={kind:'kr',parent_id:'objective',title:'Contenuti',metric:'Pubblicazioni',unit:'contenuti',baseline:0,target:10,
      year:2028,quarter:2,weight:1,direction:'increase',mode:'conversational'}
    mockNetwork({kind:'proposal',operation:{kind:'strategy_create',fields}},'reserved',true,undefined,false,undefined,false,nodes)
    const send=(history:unknown[],text:string)=>assistant({request:new Request('https://app.test/api/assistant',{method:'POST',
      headers:{authorization:'Bearer user-token','content-type':'application/json'},body:JSON.stringify({text,history})}),env})
    const original='Crea un KR Contenuti con baseline 0, target 10 e modalità conversazionale'
    const missing=await send([{role:'user',text:original},{role:'assistant',text:'È crescente.'}],'Procedi')
    expect(await missing.json()).toMatchObject({turn:{kind:'question',text:expect.stringContaining('crescere')}})
    const answered=await send([{role:'user',text:original},{role:'assistant',text:'La metrica deve crescere?'}],'Crescente')
    expect(await answered.json()).toMatchObject({turn:{kind:'proposal',proposal:{action:{kind:'strategy',operation:'create',node:{year:2028,quarter:2,weight:1,target:10}}}}})
    expect(vi.mocked(fetch).mock.calls.some(([input])=>String(input).includes('apply_strategic_operation'))).toBe(false)
  })
  it('restituisce la risposta testuale dopo una finish_ai_usage con HTTP 204',async () => {
    const calls=mockNetwork({kind:'query',topic:'current'})
    const response=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',
      headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Cosa è In Progress?',history:[]})}),env })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({turn:{kind:'answer',text:'In Progress: Story reale.'}})
    expect(calls.some(url => url.endsWith('/rpc/finish_ai_usage'))).toBe(true)
  })
  it('propone In Progress per inprogress e mantiene la conferma in UI',async () => {
    mockNetwork({kind:'proposal',text:'Passa a In Progress dopo conferma.',
      operation:{kind:'status',activity_id:baseActivity.id,status:'in_progress'}})
    const response=await assistant({request:new Request('https://app.test/api/assistant',{method:'POST',
      headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Sposta questa user story "Story reale" inprogress',history:[]})}),env})
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({turn:{kind:'proposal',proposal:{action:{kind:'status',status:'in_progress'}}}})
    expect(vi.mocked(fetch).mock.calls.some(([input]) => String(input).includes('apply_offline_operation'))).toBe(false)
  })
  it('spiega una validazione di stato fallita dopo il costo, senza errore di disponibilità',async () => {
    mockNetwork({kind:'proposal',operation:{kind:'status',activity_id:baseActivity.id,status:'done'}})
    const response=await assistant({request:new Request('https://app.test/api/assistant',{method:'POST',
      headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Sposta questa user story "Story reale"',history:[]})}),env})
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({error:'Stato non dichiarato dall’utente'})
    expect(vi.mocked(fetch).mock.calls.some(([input]) => String(input).endsWith('/rpc/finish_ai_usage'))).toBe(true)
  })
  it('non contatta OpenAI se reserve_ai_usage restituisce HTTP 204 senza JSON',async () => {
    const log=vi.spyOn(console,'error').mockImplementation(() => undefined)
    const calls=mockNetwork({kind:'query',topic:'current'},'no_content')
    const response=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',
      headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Cosa è In Progress?',history:[]})}),env })
    expect(response.status).toBe(502)
    expect(calls.some(url => url.includes('api.openai.com'))).toBe(false)
    expect(log).toHaveBeenCalledWith('AI_BUDGET_RPC_ERROR',
      {rpc:'reserve_ai_usage',category:'empty_response',status:204})
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/user-token|provider-test|server-only-test|Cosa è In Progress/)
  })
  it('rifiuta un payload RPC non valido prima della chiamata a pagamento',async () => {
    const log=vi.spyOn(console,'error').mockImplementation(() => undefined)
    const calls=mockNetwork({kind:'query',topic:'current'},'invalid_payload')
    const response=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',
      headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Cosa è In Progress?',history:[]})}),env })
    expect(response.status).toBe(502)
    expect(calls.some(url => url.includes('api.openai.com'))).toBe(false)
    expect(log).toHaveBeenCalledWith('AI_BUDGET_RPC_ERROR',
      {rpc:'reserve_ai_usage',category:'invalid_payload'})
  })
  it('usa la Secret Key Supabase solo su apikey e conserva il percorso JWT legacy',async () => {
    mockNetwork({kind:'query',topic:'current'})
    const newKeys={...env,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',SUPABASE_SECRET_KEY:'sb_secret_test',
      SUPABASE_ANON_KEY:undefined,SUPABASE_SERVICE_ROLE_KEY:undefined}
    const response=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Cosa è In Progress?',history:[]})}),env:newKeys })
    expect(response.status).toBe(200)
    const calls=vi.mocked(fetch).mock.calls
    const authorized=calls.find(([input]) => String(input).endsWith('/rpc/is_authorized'))?.[1]?.headers as Record<string,string>
    const reserved=calls.find(([input]) => String(input).endsWith('/rpc/reserve_ai_usage'))?.[1]?.headers as Record<string,string>
    expect(authorized).toMatchObject({apikey:'sb_publishable_test',authorization:'Bearer user-token'})
    expect(reserved.apikey).toBe('sb_secret_test')
    expect(reserved.authorization).toBeUndefined()
    mockNetwork({kind:'query',topic:'current'})
    const legacy=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Cosa è In Progress?',history:[]})}),env })
    expect(legacy.status).toBe(200)
    const legacyHeaders=vi.mocked(fetch).mock.calls.find(([input]) => String(input).endsWith('/rpc/reserve_ai_usage'))?.[1]?.headers as Record<string,string>
    expect(legacyHeaders).toMatchObject({apikey:'server-only-test',authorization:'Bearer server-only-test'})
  })
  it('richiede token e allowlist prima di usare il provider',async () => {
    const calls=mockNetwork({kind:'query',topic:'current'})
    const response=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',body:'{}'}),env })
    expect(response.status).toBe(401)
    expect(calls).toHaveLength(0)
    const deniedCalls=mockNetwork({kind:'query',topic:'current'},'reserved',false)
    const denied=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',headers:{authorization:'Bearer denied-token','content-type':'application/json'},
      body:JSON.stringify({text:'Cosa è In Progress?',history:[]})}),env })
    expect(denied.status).toBe(403)
    expect(deniedCalls.some(item => item.includes('api.openai.com') || item.endsWith('/rpc/reserve_ai_usage'))).toBe(false)
  })
  it('riserva prima della chiamata e calcola la consultazione dai dati RLS',async () => {
    const calls=mockNetwork({kind:'query',topic:'current',text:'Falso risultato'})
    const response=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Cosa è In Progress?',history:[]})}),env })
    expect(response.status).toBe(200)
    const body=await response.json() as {turn:{text:string}}
    expect(body.turn.text).toBe('In Progress: Story reale.')
    expect(calls.findIndex(item => item.endsWith('/rpc/reserve_ai_usage'))).toBeLessThan(calls.findIndex(item => item.endsWith('/v1/chat/completions')))
    expect(calls.some(item => item.endsWith('/rpc/finish_ai_usage'))).toBe(true)
    expect(JSON.stringify(body)).not.toContain('Private other')
  })
  it('blocca budget esaurito senza chiamare OpenAI',async () => {
    const calls=mockNetwork({kind:'message',text:'ok'},'budget_exhausted')
    const response=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Ciao',history:[]})}),env })
    expect(response.status).toBe(429)
    expect(calls.some(item => item.includes('api.openai.com'))).toBe(false)
    const blockedCalls=mockNetwork({kind:'message',text:'ok'},'budget_blocked')
    const blocked=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Ciao',history:[]})}),env })
    expect(blocked.status).toBe(429)
    expect(blockedCalls.some(item => item.includes('api.openai.com'))).toBe(false)
  })
  it('riserva il testo prima del provider e registra il consumo reale anche oltre la riserva',async () => {
    mockNetwork({kind:'query',topic:'current'},'reserved',true,{prompt_tokens:500000,completion_tokens:700})
    const response=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Cosa è In Progress?',history:[]})}),env })
    expect(response.status).toBe(200)
    const providerCall=vi.mocked(fetch).mock.calls.find(([input]) => String(input).endsWith('/v1/chat/completions'))
    const providerBody=JSON.parse(String(providerCall?.[1]?.body)) as { messages: unknown }
    const inputBytes=new TextEncoder().encode(JSON.stringify(providerBody.messages)).length
    expect(rpcBody('reserve_ai_usage').p_max_microusd).toBe(Math.ceil((inputBytes*4+4096)*0.125+700*0.5))
    expect(rpcBody('finish_ai_usage').p_actual_microusd).toBeGreaterThan(rpcBody('reserve_ai_usage').p_max_microusd)
    expect(rpcBody('finish_ai_usage').p_actual_microusd).toBe(Math.ceil(500000*0.1+700*0.5))
  })
  it('rifiuta azioni AI fuori allowlist dopo la fatturazione simulata',async () => {
    mockNetwork({kind:'proposal',operation:{kind:'archive',activity_id:baseActivity.id}})
    const response=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Archivia',history:[]})}),env })
    expect(response.status).toBe(422)
  })
  it('mostra costo e blocca audio vuoto prima del provider',async () => {
    const calls=mockNetwork({kind:'message',text:'ok'})
    const current=await usage({ request:new Request('https://app.test/api/usage',{headers:{authorization:'Bearer user-token'}}),env })
    expect((await current.json() as {usedMicrousd:number}).usedMicrousd).toBe(500)
    const form=new FormData()
    const response=await transcribe({request:new Request('https://app.test/api/transcribe',{method:'POST',headers:{authorization:'Bearer user-token'},body:form}),env})
    expect(response.status).toBe(400)
    expect(calls.some(item => item.includes('api.openai.com'))).toBe(false)
    mockNetwork({kind:'message',text:'ok'},'reserved',true,{prompt_tokens:100,completion_tokens:50},true)
    const blocked=await usage({ request:new Request('https://app.test/api/usage',{headers:{authorization:'Bearer user-token'}}),env })
    expect(await blocked.json()).toMatchObject({usedMicrousd:500,blockedByOverrun:true,enabled:false})
  })
  it('trascrive audio simulato senza conservarlo',async () => {
    const calls=mockNetwork({kind:'message',text:'ok'})
    const form=new FormData()
    form.set('duration_seconds','999')
    form.set('audio',pcmFile(2))
    const response=await transcribe({request:new Request('https://app.test/api/transcribe',{method:'POST',headers:{authorization:'Bearer user-token'},body:form}),env})
    expect(response.status).toBe(200)
    expect((await response.json() as {text:string}).text).toContain('Crea un task')
    expect(calls.some(item => item.endsWith('/v1/audio/transcriptions'))).toBe(true)
    expect(calls.findIndex(item => item.endsWith('/rpc/reserve_ai_usage'))).toBeLessThan(calls.findIndex(item => item.endsWith('/v1/audio/transcriptions')))
    expect(rpcBody('reserve_ai_usage').p_max_microusd).toBe(750)
    expect(rpcBody('finish_ai_usage').p_actual_microusd).toBe(150)
    const provider=vi.mocked(fetch).mock.calls.find(([input]) => String(input).endsWith('/v1/audio/transcriptions'))?.[1]?.body as FormData
    expect(provider.get('model')).toBe('gpt-transcribe')
    expect(provider.get('response_format')).toBe('json')
    expect(provider.get('languages[]')).toBe('it')
  })
  it('consente una trascrizione dopo testo fatturato se il residuo Preview copre la riserva',async () => {
    mockNetwork({kind:'query',topic:'current'},'reserved',true,{prompt_tokens:100,completion_tokens:50},false,
      {type:'duration',seconds:20})
    const textResponse=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',
      headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Cosa è In Progress?',history:[]})}),env })
    expect(textResponse.status).toBe(200)
    const textActual=rpcBody('finish_ai_usage').p_actual_microusd
    expect(textActual).toBeGreaterThan(0)
    const form=new FormData(); form.set('audio',pcmFile(20))
    const voiceResponse=await transcribe({request:new Request('https://app.test/api/transcribe',{
      method:'POST',headers:{authorization:'Bearer user-token'},body:form}),env})
    expect(voiceResponse.status).toBe(200)
    const reservations=vi.mocked(fetch).mock.calls.filter(([input]) => String(input).endsWith('/rpc/reserve_ai_usage'))
      .map(([,options]) => JSON.parse(String(options?.body)) as {p_max_microusd:number})
    expect(reservations).toHaveLength(2)
    expect(reservations[1].p_max_microusd).toBe(1875)
    expect(textActual+reservations[1].p_max_microusd).toBeLessThan(1_000_000)
  })
  it('blocca il budget per un consumo audio inatteso senza inventare un consuntivo',async () => {
    const calls=mockNetwork({kind:'message',text:'ok'},'reserved',true,{prompt_tokens:100,completion_tokens:50},false,
      {type:'tokens',input_tokens:100,output_tokens:20},true)
    const form=new FormData(); form.set('audio',pcmFile(2))
    const response=await transcribe({request:new Request('https://app.test/api/transcribe',{
      method:'POST',headers:{authorization:'Bearer user-token'},body:form}),env})
    expect(response.status).toBe(502)
    expect(await response.json()).toMatchObject({error:'Consumo della trascrizione non verificabile: budget AI bloccato per controllo'})
    expect(calls.some(item => item.endsWith('/rpc/flag_ai_usage_unverified'))).toBe(true)
    expect(calls.some(item => item.endsWith('/rpc/finish_ai_usage'))).toBe(false)
    const current=await usage({ request:new Request('https://app.test/api/usage',
      {headers:{authorization:'Bearer user-token'}}),env })
    expect(await current.json()).toMatchObject({blockedByUnverified:true,enabled:false})
  })
  it('rifiuta file oltre 20 secondi anche se il client dichiara una durata inferiore',async () => {
    const calls=mockNetwork({kind:'message',text:'ok'})
    const valid=pcmFile(20)
    expect(await inspectPcmWav(valid)).toBe(20)
    const bytes=await valid.arrayBuffer()
    const forged=new DataView(bytes)
    forged.setUint32(4,bytes.byteLength-8,true)
    forged.setUint32(40,bytes.byteLength-44,true)
    const overlong=new File([bytes,new Uint8Array(32000)],'forged.wav',{type:'audio/wav'})
    const form=new FormData(); form.set('audio',overlong); form.set('duration_seconds','1')
    const response=await transcribe({request:new Request('https://app.test/api/transcribe',{method:'POST',headers:{authorization:'Bearer user-token'},body:form}),env})
    expect(response.status).toBe(413)
    expect(calls.some(item => item.endsWith('/rpc/reserve_ai_usage') || item.includes('api.openai.com'))).toBe(false)
    const malformed=new FormData(); malformed.set('audio',new File([new Uint8Array(256)],'fake.wav',{type:'audio/wav'})); malformed.set('duration_seconds','0.1')
    const rejected=await transcribe({request:new Request('https://app.test/api/transcribe',{method:'POST',headers:{authorization:'Bearer user-token'},body:malformed}),env})
    expect(rejected.status).toBe(415)
  })
})
