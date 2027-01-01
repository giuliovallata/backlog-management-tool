import { expect,test,type Page } from '@playwright/test'
const owner='00000000-0000-0000-0000-000000000041'
const user={ id:owner,email:'owner@example.test',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-01-01T00:00:00Z' }
const token=`${Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url')}.${Buffer.from(JSON.stringify({sub:owner,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')}.signature`
const story={ id:'00000000-0000-0000-0000-000000000042',owner_id:owner,title:'Story esistente',description:'',type:'story',parent_id:null,priority:'high',rank:1024,status:'todo',estimate_points:5,estimate_minutes:null,due_date:null,archived_at:null,legacy_wip:false,created_at:'',updated_at:'',sync_version:1 }
async function setup(page: Page, withActive=false) {
  const active={...story,id:'00000000-0000-0000-0000-000000000043',title:'Task corrente',
    type:'task',status:'in_progress',estimate_points:null,estimate_minutes:60}
  const activeSession={id:'00000000-0000-0000-0000-000000000044',owner_id:owner,activity_id:active.id,
    sprint_id:withActive ? 's' : null,started_at:new Date(Date.now()-60000).toISOString(),ended_at:null as string|null}
  const state={ activities:withActive ? [{...story},active] : [{...story}], sprints:withActive ? [{id:'s',owner_id:owner,starts_on:'2026-01-01',ends_on:'2026-01-07',goal:null,capacity_minutes:480,capacity_sp:8,closed_at:null,closed_metrics:null,created_at:'',updated_at:'',sync_version:1,lifecycle_state:'active'}] : [] as unknown[],
    links:withActive ? [{sprint_id:'s',activity_id:story.id,owner_id:owner,added_at:'',closed_snapshot:null},{sprint_id:'s',activity_id:active.id,owner_id:owner,added_at:'',closed_snapshot:null}] : [] as unknown[],
    sessions:(withActive ? [activeSession] : []) as Array<typeof activeSession>,
    operations:[] as Array<{p_kind:string;p_data:Record<string,unknown>}>, turn:null as unknown,
    assistantCalls:0,transcripts:0,budgetExhausted:false }
  await page.route('https://example.supabase.co/**',async route => {
    const path=new URL(route.request().url()).pathname
    const reply=(body:unknown) => route.fulfill({ status:200,contentType:'application/json',body:JSON.stringify(body),headers:{'access-control-allow-origin':'*'} })
    if (path==='/auth/v1/token') return reply({access_token:token,refresh_token:'refresh-test',token_type:'bearer',expires_in:3600,user})
    if (path==='/auth/v1/user') return reply(user)
    if (path==='/rest/v1/rpc/is_authorized') return reply(true)
    if (path==='/rest/v1/activities') return reply(state.activities)
    if (path==='/rest/v1/sprints') return reply(state.sprints)
    if (path==='/rest/v1/sprint_activities') return reply(state.links)
    if (path==='/rest/v1/time_sessions') return reply(state.sessions)
    if (['/rest/v1/strategic_nodes','/rest/v1/strategic_links','/rest/v1/strategic_updates','/rest/v1/strategic_changes','/rest/v1/sprint_review_drafts','/rest/v1/sprint_reviews','/rest/v1/review_candidates','/rest/v1/sprint_planning_drafts','/rest/v1/sprint_plans','/rest/v1/sprint_replans','/rest/v1/sprint_retro_drafts','/rest/v1/sprint_retrospectives','/rest/v1/retro_improvements'].includes(path)) return reply([])
    if (path==='/rest/v1/rpc/apply_offline_operation') {
      const op=route.request().postDataJSON(); state.operations.push(op)
      if (op.p_kind==='activity_create') state.activities.push({ ...story,...op.p_data.fields,id:op.p_data.id,rank:1024+state.activities.length*1024 })
      if (op.p_kind==='activity_update') Object.assign(state.activities.find(item => item.id===op.p_data.id) ?? {},op.p_data.fields)
      if (op.p_kind==='transition') {
        const targetId=String(op.p_data.activity_id)
        const status=String(op.p_data.status)
        if (status==='in_progress') {
          state.activities.filter(item => item.status==='in_progress' && item.id!==targetId).forEach(item => { item.status='todo' })
          state.sessions.filter(item => !item.ended_at).forEach(item => { item.ended_at=String(op.p_data.at) })
          state.sessions.push({id:String(op.p_data.new_session_id),owner_id:owner,activity_id:targetId,
            sprint_id:null,started_at:String(op.p_data.at),ended_at:null})
        }
        Object.assign(state.activities.find(item => item.id===targetId) ?? {},{status})
      }
      return reply({status:'applied'})
    }
    return route.fulfill({status:404,body:'{}'})
  })
  await page.route('**/api/**',async route => {
    const path=new URL(route.request().url()).pathname
    const reply=(body:unknown,status=200) => route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)})
    if (path==='/api/usage') return reply({environment:'preview',limitMicrousd:1000000,usedMicrousd:1000,reservedMicrousd:0,remainingMicrousd:999000,enabled:!state.budgetExhausted,monthUtc:'2026-01'})
    if (path==='/api/transcribe') { state.transcripts++; return reply({text:'Crea un Task per la verifica'}) }
    if (path==='/api/assistant') {
      state.assistantCalls++
      if (state.budgetExhausted) return reply({error:'Budget AI esaurito per questo mese'},429)
      return reply({turn:state.turn ?? {kind:'answer',text:'Sprint attivo non disponibile.'}})
    }
    return route.continue()
  })
  await page.goto('/')
  await page.getByLabel('Email').fill('owner@example.test')
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button',{name:'Accedi'}).click()
  await expect(page.getByRole('button',{name:'Assistente AI'})).toBeVisible()
  return state
}

test('consultazione e creazione guidata richiedono conferma, Subtask selezionabili',async ({page}) => {
  const state=await setup(page)
  await page.getByRole('button',{name:'Assistente AI'}).click()
  await expect(page.getByText('Budget preview:')).toBeVisible()
  await page.getByLabel('Scrivi all’assistente').fill('Che cosa è in corso?')
  await page.getByRole('button',{name:'Invia'}).click()
  await expect(page.getByText('Sprint attivo non disponibile.')).toBeVisible()
  await page.getByRole('button',{name:'Chiudi assistente'}).click()
  await page.getByRole('button',{name:'Assistente AI'}).click()
  await expect(page.getByText('Sprint attivo non disponibile.')).toBeVisible()
  expect(state.assistantCalls).toBe(1)
  expect(state.operations).toHaveLength(0)
  state.turn={kind:'proposal',text:'Propongo una Story con due Subtask.',proposal:{id:'proposal-1',base:[],createdAt:new Date().toISOString(),action:{kind:'create',root:{title:'Story proposta',description:'Criteri di accettazione:\n- Risultato verificabile',type:'story',parent_id:null,priority:'none',status:'todo',estimate_points:null,estimate_minutes:null,due_date:null},children:[
    {title:'Primo figlio',description:'',type:'subtask',parent_id:'__NEW_STORY__',priority:'none',status:'todo',estimate_points:null,estimate_minutes:null,due_date:null},
    {title:'Secondo figlio',description:'',type:'subtask',parent_id:'__NEW_STORY__',priority:'none',status:'todo',estimate_points:null,estimate_minutes:null,due_date:null}]}}}
  await page.getByLabel('Scrivi all’assistente').fill('Crea Story proposta con due Subtask')
  await page.getByRole('button',{name:'Invia'}).click()
  await expect(page.getByRole('region',{name:'Proposta AI'})).toBeVisible()
  expect(state.operations).toHaveLength(0)
  await page.getByLabel('Titolo proposto').fill('Story corretta')
  await page.getByLabel('Includi Subtask 2').uncheck()
  await page.getByRole('button',{name:'Conferma proposta'}).click()
  await expect.poll(() => state.operations.filter(op => op.p_kind==='activity_create').length).toBe(2)
  const created=state.operations.filter(op => op.p_kind==='activity_create')
  expect((created[0].p_data.fields as {title:string}).title).toBe('Story corretta')
  expect((created[1].p_data.fields as {parent_id:string}).parent_id).toBe(created[0].p_data.id)
  await expect(page.getByRole('region',{name:'Proposta AI'})).toHaveCount(0)
})

test('richiesta naturale Daily Focus usa il ranking deterministico senza chiamate AI aggiuntive',async ({page}) => {
  const state=await setup(page)
  await page.getByRole('button',{name:'Assistente AI'}).click()
  await page.getByLabel('Scrivi all’assistente').fill('Ho 45 minuti, cosa posso fare?')
  await page.getByRole('button',{name:'Invia'}).click()
  const focus=page.locator('.assistant-focus')
  await expect(focus.getByLabel('Tempo disponibile')).toHaveValue('45 minuti')
  await focus.getByRole('button',{name:'Proponi attività'}).click()
  await expect(focus).toContainText('singola sessione')
  await focus.getByLabel('Durata indicativa').fill('30 minuti')
  await focus.getByRole('button',{name:'Proponi attività'}).click()
  await expect(focus.locator('.focus-proposal')).toContainText('Story esistente')
  expect(state.assistantCalls).toBe(0)
  expect(state.operations).toHaveLength(0)
  await focus.getByRole('button',{name:'Annulla'}).click()
  expect(state.operations).toHaveLength(0)
})

test('rifiuto, modifica esistente e budget esaurito non producono scritture implicite',async ({page}) => {
  const state=await setup(page)
  await page.getByRole('button',{name:'Assistente AI'}).click()
  state.turn={kind:'proposal',text:'Propongo modifica.',proposal:{id:'proposal-2',base:[{id:story.id,version:1}],createdAt:new Date().toISOString(),action:{kind:'update',activityId:story.id,fields:{title:'Titolo nuovo'}}}}
  await page.getByLabel('Scrivi all’assistente').fill('Modifica Story esistente')
  await page.getByRole('button',{name:'Invia'}).click()
  await page.getByRole('button',{name:'Rifiuta'}).click()
  expect(state.operations).toHaveLength(0)
  await page.getByLabel('Scrivi all’assistente').fill('Modifica Story esistente')
  await page.getByRole('button',{name:'Invia'}).click()
  await expect(page.getByText(/Story esistente/).first()).toBeVisible()
  await page.getByRole('button',{name:'Conferma proposta'}).click()
  await expect.poll(() => state.operations.filter(op => op.p_kind==='activity_update').length).toBe(1)
  state.budgetExhausted=true
  await page.getByLabel('Scrivi all’assistente').fill('Ciao')
  await page.getByRole('button',{name:'Invia'}).click()
  await expect(page.getByText('Budget AI esaurito per questo mese')).toBeVisible()
  expect(state.operations.filter(op => op.p_kind==='activity_update')).toHaveLength(1)
})

test('proposta obsoleta richiede una nuova conferma dopo la modifica remota',async ({page}) => {
  const state=await setup(page)
  await page.getByRole('button',{name:'Assistente AI'}).click()
  state.turn={kind:'proposal',text:'Aggiorna il titolo.',proposal:{id:'proposal-stale',base:[{id:story.id,version:1}],createdAt:new Date().toISOString(),action:{kind:'update',activityId:story.id,fields:{title:'Titolo proposto'}}}}
  await page.getByLabel('Scrivi all’assistente').fill('Aggiorna il titolo')
  await page.getByRole('button',{name:'Invia'}).click()
  await expect(page.getByRole('button',{name:'Conferma proposta'})).toBeEnabled()
  state.activities[0].sync_version=2
  state.activities[0].title='Titolo remoto'
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByRole('button',{name:'Conferma proposta'})).toBeDisabled()
  await expect(page.getByText('I dati dell’attività sono cambiati.')).toBeVisible()
  expect(state.operations).toHaveLength(0)
})

test('proposta di stato richiede conferma WIP e usa la transizione con timer',async ({page}) => {
  const state=await setup(page,true)
  await page.getByRole('button',{name:'Assistente AI'}).click()
  state.turn={kind:'proposal',text:'Propongo In Progress.',proposal:{id:'proposal-status',
    base:[{id:story.id,version:1}],createdAt:new Date().toISOString(),
    action:{kind:'status',activityId:story.id,status:'in_progress'}}}
  await page.getByLabel('Scrivi all’assistente').fill('Sposta "Story esistente" inprogress')
  await page.getByRole('button',{name:'Invia'}).click()
  await expect(page.getByRole('region',{name:'Proposta AI'})).toBeVisible()
  expect(state.operations.filter(op => op.p_kind==='transition')).toHaveLength(0)
  await page.getByRole('button',{name:'Conferma proposta'}).click()
  await expect(page.getByRole('alertdialog',{name:'Conferma cambio attività'})).toContainText('Task corrente')
  await page.getByRole('alertdialog').getByRole('button',{name:'Annulla'}).click()
  expect(state.operations.filter(op => op.p_kind==='transition')).toHaveLength(0)
  await page.getByRole('button',{name:'Conferma proposta'}).click()
  await page.getByRole('alertdialog').getByRole('button',{name:'Conferma cambio'}).click()
  await expect.poll(() => state.operations.filter(op => op.p_kind==='transition').length).toBe(1)
  expect(state.operations.find(op => op.p_kind==='transition')?.p_data).toMatchObject({activity_id:story.id,status:'in_progress'})
  expect(state.operations.find(op => op.p_kind==='transition')?.p_data.new_session_id).toBeTruthy()
  expect(state.activities.find(item => item.title==='Task corrente')?.status).toBe('todo')
  expect(state.sessions.filter(item => !item.ended_at)).toHaveLength(1)
  expect(state.sessions.find(item => !item.ended_at)?.activity_id).toBe(story.id)
})

test('voce simulata su viewport Android lascia trascrizione correggibile',async ({page}) => {
  await page.setViewportSize({width:390,height:844})
  await page.addInitScript(() => {
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async () => ({getTracks:() => [{stop:() => undefined}]})}})
    class FakeAudioContext {
      sampleRate=16000
      destination={}
      createMediaStreamSource() { return {connect:() => undefined,disconnect:() => undefined} }
      createScriptProcessor() {
        const samples=new Float32Array(1600)
        return {onaudioprocess:null as null|((event:{inputBuffer:{getChannelData:() => Float32Array};outputBuffer:{getChannelData:() => Float32Array}}) => void),
          connect() { this.onaudioprocess?.({inputBuffer:{getChannelData:() => samples},outputBuffer:{getChannelData:() => new Float32Array(1600)}}) },disconnect:() => undefined}
      }
      resume() { return Promise.resolve() }
      close() { return Promise.resolve() }
    }
    Object.defineProperty(window,'AudioContext',{value:FakeAudioContext})
  })
  const state=await setup(page)
  await page.getByRole('button',{name:'Assistente AI'}).click()
  await page.getByRole('button',{name:'Registra voce'}).click()
  await expect(page.getByRole('button',{name:'Termina registrazione'})).toBeVisible()
  await page.getByRole('button',{name:'Termina registrazione'}).click()
  await expect(page.getByLabel('Scrivi all’assistente')).toHaveValue('Crea un Task per la verifica')
  expect(state.transcripts).toBe(1)
  await page.getByLabel('Scrivi all’assistente').fill('Crea un Task per la verifica manuale')
  await page.getByRole('button',{name:'Invia'}).click()
  await expect.poll(() => state.assistantCalls).toBe(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('permesso microfono negato offre fallback testuale senza caricamento',async ({page}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async () => { throw new Error('Permesso microfono negato') }}})
    Object.defineProperty(window,'AudioContext',{value:class {}})
  })
  const state=await setup(page)
  await page.getByRole('button',{name:'Assistente AI'}).click()
  await page.getByRole('button',{name:'Registra voce'}).click()
  await expect(page.getByRole('alert')).toContainText('Permesso microfono negato')
  expect(state.transcripts).toBe(0)
  await page.getByLabel('Scrivi all’assistente').fill('Mostra lo Sprint')
  await page.getByRole('button',{name:'Invia'}).click()
  await expect.poll(() => state.assistantCalls).toBe(1)
})

test('acquisizione Web Audio reale genera WAV PCM verificabile',async ({page}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async () => {
      const capture=new AudioContext()
      const tone=capture.createOscillator()
      const destination=capture.createMediaStreamDestination()
      tone.connect(destination); tone.start()
      return destination.stream
    }}})
  })
  await setup(page)
  let uploaded: Buffer|null=null
  await page.route('**/api/transcribe',async route => {
    uploaded=route.request().postDataBuffer()
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({text:'Trascrizione simulata'})})
  })
  await page.getByRole('button',{name:'Assistente AI'}).click()
  await page.getByRole('button',{name:'Registra voce'}).click()
  await expect(page.getByRole('button',{name:'Termina registrazione'})).toBeVisible()
  await page.waitForTimeout(350)
  await page.getByRole('button',{name:'Termina registrazione'}).click()
  await expect(page.getByLabel('Scrivi all’assistente')).toHaveValue('Trascrizione simulata')
  expect(uploaded?.includes(Buffer.from('RIFF'))).toBe(true)
  expect(uploaded?.includes(Buffer.from('WAVE'))).toBe(true)
})

test('chiusura durante il permesso microfono non avvia registrazione nascosta',async ({page}) => {
  await page.addInitScript(() => {
    ;(window as Window & { stoppedTracks?: number }).stoppedTracks=0
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:() => new Promise(resolve => {
      setTimeout(() => resolve({getTracks:() => [{stop:() => { const state=window as Window & { stoppedTracks:number }; state.stoppedTracks+=1 }}]}),150)
    })}})
  })
  const state=await setup(page)
  await page.getByRole('button',{name:'Assistente AI'}).click()
  await page.getByRole('button',{name:'Registra voce'}).click()
  await page.getByRole('button',{name:'Chiudi assistente'}).click()
  await expect.poll(() => page.evaluate(() => (window as Window & { stoppedTracks?: number }).stoppedTracks)).toBe(1)
  expect(state.transcripts).toBe(0)
})

test('offline e aggiornamento PWA rispettano l’editor e non avviano AI',async ({page,context}) => {
  const state=await setup(page)
  await page.evaluate(() => window.dispatchEvent(new Event('pwa-update-available')))
  await expect(page.getByRole('button',{name:'Aggiorna ora'})).toBeEnabled()
  await page.getByRole('button',{name:'Product Backlog'}).click()
  await page.getByRole('button',{name:/Nuova attività/}).click()
  await expect(page.getByRole('button',{name:'Aggiorna ora'})).toBeDisabled()
  await page.getByRole('dialog',{name:'Nuova attività'}).getByRole('button',{name:'Chiudi'}).click()
  await expect(page.getByRole('button',{name:'Aggiorna ora'})).toBeEnabled()
  await page.getByRole('button',{name:'Più tardi'}).click()
  await context.setOffline(true)
  await page.getByRole('button',{name:'Assistente AI'}).click()
  await expect(page.getByText('Assistente non disponibile offline.')).toBeVisible()
  await expect(page.getByRole('button',{name:'Invia'})).toBeDisabled()
  expect(state.assistantCalls).toBe(0)
})
