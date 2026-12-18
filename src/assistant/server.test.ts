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
  AI_TEXT_MODEL:'mock-text',AI_TRANSCRIBE_MODEL:'whisper-1',AI_TEXT_INPUT_USD_PER_MILLION:'0.2',
  AI_TEXT_OUTPUT_USD_PER_MILLION:'0.8',AI_TRANSCRIBE_USD_PER_MINUTE:'0.01' }
const userId='00000000-0000-0000-0000-000000000091'
const baseActivity={ id:'00000000-0000-0000-0000-000000000092',owner_id:userId,title:'Story reale',description:'',
  type:'story',parent_id:null,priority:'high',rank:1024,status:'in_progress',estimate_points:5,estimate_minutes:null,
  due_date:null,created_at:'',updated_at:'',archived_at:null,legacy_wip:false,sync_version:1 }
function mockNetwork(directive: unknown, reservation='reserved', allowed=true,
  tokens={prompt_tokens:100,completion_tokens:50}, overrun=false) {
  const calls:string[]=[]
  const handler=vi.fn(async (input: string|URL|Request) => {
    const url=String(input); calls.push(url)
    const response=(value:unknown,status=200) => new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}})
    if (url.endsWith('/auth/v1/user')) return response({ id:userId })
    if (url.endsWith('/rpc/is_authorized')) return response(allowed)
    if (url.endsWith('/rpc/reserve_ai_usage')) return response({ status:reservation })
    if (url.endsWith('/rpc/finish_ai_usage')) return response(null)
    if (url.includes('/activities?')) return response([baseActivity,{...baseActivity,id:'other',owner_id:'other',title:'Private other'}])
    if (url.includes('/sprints?') || url.includes('/sprint_activities?') || url.includes('/time_sessions?')) return response([])
    if (url.includes('/ai_usage?')) return response([{state:'completed',reserved_microusd:1000,actual_microusd:500,overrun}])
    if (url.endsWith('/v1/chat/completions')) return response({ choices:[{message:{content:JSON.stringify(directive)}}],usage:tokens })
    if (url.endsWith('/v1/audio/transcriptions')) return response({text:'Crea un task per la verifica',duration:2})
    return response({},404)
  })
  vi.stubGlobal('fetch',handler)
  return calls
}
afterEach(() => vi.unstubAllGlobals())
function pcmFile(seconds: number): File {
  const blob=encodePcmWav([new Float32Array(16000*seconds)],16000)
  return new File([blob],'clip.wav',{type:'audio/wav'})
}
function rpcBody(name: string): Record<string,number> {
  const call=vi.mocked(fetch).mock.calls.find(([input]) => String(input).endsWith(`/rpc/${name}`))
  return JSON.parse(String(call?.[1]?.body)) as Record<string,number>
}
describe('Pages Functions AI con API simulate',() => {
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
    expect(rpcBody('reserve_ai_usage').p_max_microusd).toBe(Math.ceil((inputBytes*4+4096)*0.2+700*0.8))
    expect(rpcBody('finish_ai_usage').p_actual_microusd).toBeGreaterThan(rpcBody('reserve_ai_usage').p_max_microusd)
    expect(rpcBody('finish_ai_usage').p_actual_microusd).toBe(Math.ceil(500000*0.2+700*0.8))
  })
  it('rifiuta azioni AI fuori allowlist dopo la fatturazione simulata',async () => {
    mockNetwork({kind:'proposal',operation:{kind:'archive',activity_id:baseActivity.id}})
    const response=await assistant({ request:new Request('https://app.test/api/assistant',{method:'POST',headers:{authorization:'Bearer user-token','content-type':'application/json'},
      body:JSON.stringify({text:'Archivia',history:[]})}),env })
    expect(response.status).toBe(503)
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
    expect(rpcBody('reserve_ai_usage').p_max_microusd).toBe(10000)
    expect(rpcBody('finish_ai_usage').p_actual_microusd).toBe(Math.ceil(2*0.01*1_000_000/60))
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
