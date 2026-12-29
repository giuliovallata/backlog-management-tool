import { expect,test,type Page } from '@playwright/test'
const owner='00000000-0000-0000-0000-000000000151'
const user={id:owner,email:'strategy@example.test',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-01-01T00:00:00Z'}
const token=`${Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url')}.${Buffer.from(JSON.stringify({sub:owner,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')}.signature`
const story={id:'30000000-0000-0000-0000-000000000151',owner_id:owner,title:'Story strategica',description:'',type:'story',parent_id:null,priority:'high',rank:1024,status:'todo',estimate_points:3,estimate_minutes:null,due_date:null,archived_at:null,legacy_wip:false,created_at:'',updated_at:'',sync_version:1}
async function open(page: Page) {
  const state={nodes:[] as Record<string,unknown>[],links:[] as Record<string,unknown>[],activities:[story] as Array<typeof story>,updates:[] as Record<string,unknown>[],
    changes:[] as Record<string,unknown>[],ops:[] as string[],assistantTurn:null as unknown,assistantCalls:0}
  await page.route('https://example.supabase.co/**',async route=>{
    const path=new URL(route.request().url()).pathname
    const reply=(body:unknown)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body),headers:{'access-control-allow-origin':'*'}})
    if(path==='/auth/v1/token')return reply({access_token:token,refresh_token:'refresh-test',token_type:'bearer',expires_in:3600,user})
    if(path==='/auth/v1/user')return reply(user)
    if(path==='/rest/v1/rpc/is_authorized')return reply(true)
    if(path==='/rest/v1/activities')return reply(state.activities)
    if(path==='/rest/v1/sprints'||path==='/rest/v1/sprint_activities'||path==='/rest/v1/time_sessions')return reply([])
    if(path==='/rest/v1/strategic_nodes')return reply(state.nodes)
    if(path==='/rest/v1/strategic_links')return reply(state.links)
    if(path==='/rest/v1/strategic_updates')return reply(state.updates)
    if(path==='/rest/v1/strategic_changes')return reply(state.changes)
    if(path==='/rest/v1/rpc/apply_strategic_operation'){
      const op=route.request().postDataJSON();state.ops.push(op.p_kind)
      if(op.p_kind==='strategy_create')state.nodes.push({...op.p_data.fields,id:op.p_data.id,owner_id:owner,archived_at:null,
        created_at:new Date().toISOString(),updated_at:new Date().toISOString(),sync_version:1})
      if(op.p_kind==='strategy_update'){
        const node=state.nodes.find(item=>item.id===op.p_data.id)
        if(node){Object.assign(node,op.p_data.fields);node.sync_version=Number(node.sync_version)+1}
      }
      if(op.p_kind==='strategy_link_add')state.links.push({id:op.p_data.id,owner_id:owner,kr_id:op.p_data.kr_id,activity_id:op.p_data.activity_id,
        linked_at:new Date().toISOString(),removed_at:null,sync_version:1})
      if(op.p_kind==='strategy_link_remove'){
        const link=state.links.find(item=>item.id===op.p_data.id)
        if(link){link.removed_at=new Date().toISOString();link.sync_version=Number(link.sync_version)+1}
      }
      if(op.p_kind==='strategy_archive'||op.p_kind==='strategy_restore'){
        const node=state.nodes.find(item=>item.id===op.p_data.id)
        if(node){node.archived_at=op.p_kind==='strategy_archive'?new Date().toISOString():null;node.sync_version=Number(node.sync_version)+1}
      }
      if(op.p_kind==='strategy_value'){
        const node=state.nodes.find(item=>item.id===op.p_data.id);if(node){node.current_value=op.p_data.value;node.sync_version=Number(node.sync_version)+1}
        state.updates.push({id:op.p_operation_id,owner_id:owner,node_id:op.p_data.id,value:op.p_data.value,qualitative:op.p_data.qualitative,
          origin:op.p_data.origin,at:new Date().toISOString(),operation_id:op.p_operation_id})
      }
      return reply({status:'applied'})
    }
    return route.fulfill({status:404,body:'{}'})
  })
  await page.route('**/api/**',async route=>{
    const path=new URL(route.request().url()).pathname
    const reply=(body:unknown)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)})
    if(path==='/api/usage')return reply({environment:'preview',limitMicrousd:1000000,usedMicrousd:0,reservedMicrousd:0,
      remainingMicrousd:1000000,enabled:true,blockedByOverrun:false,blockedByUnverified:false,monthUtc:'2026-12'})
    if(path==='/api/assistant'){state.assistantCalls++;return reply({turn:state.assistantTurn ?? {kind:'message',text:'Nessuna proposta'}})}
    return route.continue()
  })
  await page.goto('/')
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password').fill('mock-password')
  await page.getByRole('button',{name:'Accedi'}).click()
  await expect(page.getByRole('button',{name:'Obiettivi'})).toBeVisible()
  await page.getByRole('button',{name:'Obiettivi'}).click()
  await expect(page.getByRole('heading',{name:'Obiettivi'})).toBeVisible()
  return state
}
function seedNodes(state: Awaited<ReturnType<typeof open>>) {
  const year = new Date().getUTCFullYear(), quarter = Math.floor(new Date().getUTCMonth() / 3) + 1
  const make = (id: string, kind: string, parent_id: string | null, title: string, periodQuarter: number | null) => ({
    id, owner_id: owner, kind, parent_id, title, description: '', year: kind === 'vision' ? null : year, quarter: periodQuarter,
    horizon: null, expected_result: null, metric: kind === 'kr' ? 'Risultati' : null, unit: kind === 'kr' ? 'numero' : null,
    baseline: kind === 'kr' ? 0 : null, target: kind === 'kr' ? 10 : null, current_value: null, qualitative: null,
    direction: kind === 'kr' ? 'increase' : null, mode: kind === 'kr' ? 'automatic' : null, auto_metric: kind === 'kr' ? 'done_count' : null,
    due_date: null, weight: 1, weighted: false, archived_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), sync_version: 1
  })
  const vision = make('40000000-0000-0000-0000-000000000001','vision',null,'Visione test',null)
  const annual = make('40000000-0000-0000-0000-000000000002','annual',vision.id,'Anno test',null)
  const objective = make('40000000-0000-0000-0000-000000000003','objective',annual.id,'Objective corrente',quarter)
  const krOne = make('40000000-0000-0000-0000-000000000004','kr',objective.id,'KR consegne',quarter)
  const krTwo = make('40000000-0000-0000-0000-000000000005','kr',objective.id,'KR qualità',quarter)
  const priorQuarter = quarter === 1 ? 4 : quarter - 1
  const priorYear = quarter === 1 ? year - 1 : year
  const oldObjective = { ...make('40000000-0000-0000-0000-000000000006','objective',annual.id,'Objective precedente',priorQuarter), year: priorYear }
  const oldKr = { ...make('40000000-0000-0000-0000-000000000007','kr',oldObjective.id,'KR precedente',priorQuarter), year: priorYear }
  const archivedKr = { ...make('40000000-0000-0000-0000-000000000008','kr',objective.id,'KR archiviato',quarter), archived_at: new Date().toISOString() }
  state.nodes.push(vision, annual, objective, krOne, krTwo, oldObjective, oldKr, archivedKr)
  return { vision, annual, objective, krOne, krTwo, oldKr }
}
async function create(page: Page,kind: string,title: string) {
  const dialog=page.getByRole('dialog',{name:`Crea ${kind}`})
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Titolo *').fill(title)
  await dialog.getByRole('button',{name:'Salva'}).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('heading',{name:title})).toBeVisible()
}
test('gerarchia e collegamenti OKR su desktop con API simulate',async({page})=>{
  await page.setViewportSize({width:1440,height:900})
  const state=await open(page)
  await page.getByRole('button',{name:'+ Definisci visione'}).click()
  await create(page,'Visione','Direzione personale')
  await page.getByRole('button',{name:'Espandi Direzione personale'}).click()
  await page.getByRole('button',{name:'+ Obiettivo annuale'}).click()
  await create(page,'Obiettivo annuale','Risultato annuale')
  await page.getByRole('button',{name:'Espandi Risultato annuale'}).click()
  await page.getByRole('button',{name:'+ Objective'}).click()
  await create(page,'Objective','Trimestre efficace')
  await page.getByRole('button',{name:'Espandi Trimestre efficace'}).click()
  await page.getByRole('button',{name:'+ Key Result'}).click()
  const dialog=page.getByRole('dialog',{name:'Crea Key Result'})
  await expect(dialog.getByText('Salva il Key Result per collegare le attività.')).toBeVisible()
  await dialog.getByLabel('Titolo *').fill('Dieci consegne')
  await dialog.getByLabel('Metrica *').fill('Consegne')
  await dialog.getByLabel('Unità *').fill('numero')
  await dialog.getByRole('button',{name:'Salva'}).click()
  await expect(page.getByRole('heading',{name:'Dieci consegne'})).toBeVisible()
  await expect.poll(()=>state.nodes.length).toBe(4)
  await page.getByRole('button',{name:'Espandi Dieci consegne'}).click()
  await expect(page.getByText('Attività correlate: 0 Done / 0 totali')).toBeVisible()
  await page.getByRole('button',{name:'Apri dettaglio Dieci consegne'}).click()
  const edit=page.getByRole('dialog',{name:'Modifica Key Result'})
  expect(await edit.locator('.linked-activities').evaluate(element => Boolean(element.compareDocumentPosition(element.closest('.sheet')?.querySelector('.strategy-extra:not(.linked-activities)') ?? element) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
  await edit.getByLabel('Seleziona Story strategica').check()
  page.once('dialog',dialog=>dialog.accept())
  await edit.getByRole('button',{name:'Conferma collegamenti'}).click()
  await expect.poll(()=>state.links.length).toBe(1)
  await edit.getByRole('button',{name:'Chiudi'}).click()
  await expect(page.getByText('Attività correlate: 0 Done / 1 totali')).toBeVisible()
  expect(state.ops).toEqual(['strategy_create','strategy_create','strategy_create','strategy_create','strategy_link_add'])
})
test('ENH-011 scheda attività seleziona più KR correnti, conserva storico ed ereditarietà Subtask',async({page})=>{
  const state=await open(page)
  const {krOne,krTwo,oldKr}=seedNodes(state)
  const oldStart = new Date(Date.UTC(Number(oldKr.year), (Number(oldKr.quarter) - 1) * 3, 10)).toISOString()
  const oldEnd = new Date(Date.UTC(Number(oldKr.year), (Number(oldKr.quarter) - 1) * 3 + 1, 1)).toISOString()
  state.links.push({id:'50000000-0000-0000-0000-000000000001',owner_id:owner,kr_id:oldKr.id,activity_id:story.id,
    linked_at:oldStart,removed_at:oldEnd,sync_version:2})
  state.activities.push({...story,id:'30000000-0000-0000-0000-000000000152',title:'Figlio strategico',type:'subtask',parent_id:story.id,estimate_points:null,estimate_minutes:30})
  await page.reload()
  await page.getByRole('button',{name:'Product Backlog'}).click()
  await page.getByRole('button',{name:'Apri dettaglio Story strategica'}).click()
  const editor=page.getByRole('dialog',{name:'Modifica attività'})
  await expect(editor.getByLabel('Seleziona Objective corrente → KR consegne')).toBeVisible()
  await expect(editor.getByLabel('Seleziona Objective corrente → KR qualità')).toBeVisible()
  await expect(editor.getByLabel(/KR precedente/)).toHaveCount(0)
  await expect(editor.getByLabel(/KR archiviato/)).toHaveCount(0)
  await expect(editor.getByText(/KR precedente · rimosso/)).toBeVisible()
  await editor.getByLabel('Seleziona Objective corrente → KR consegne').check()
  await editor.getByLabel('Seleziona Objective corrente → KR qualità').check()
  await editor.getByRole('button',{name:'Annulla selezione'}).click()
  expect(state.ops).toHaveLength(0)
  await editor.getByLabel('Seleziona Objective corrente → KR consegne').check()
  await editor.getByLabel('Seleziona Objective corrente → KR qualità').check()
  page.once('dialog',dialog=>dialog.dismiss())
  await editor.getByRole('button',{name:'Conferma collegamenti (2)'}).click()
  expect(state.ops).toHaveLength(0)
  page.once('dialog',dialog=>dialog.accept())
  await editor.getByRole('button',{name:'Conferma collegamenti (2)'}).click()
  await expect.poll(()=>state.links.length).toBe(3)
  expect(state.links.filter(link=>!link.removed_at).map(link=>link.kr_id).sort()).toEqual([krOne.id,krTwo.id].sort())
  await editor.getByRole('button',{name:'Chiudi'}).click()
  const parentCard=page.locator('.card').filter({hasText:'Story strategica'}).first()
  await expect(parentCard.locator('.objective-label')).toHaveCount(1)
  await page.getByRole('button',{name:'Espandi Story strategica'}).click()
  const childCard=page.locator('.card').filter({hasText:'Figlio strategico'}).last()
  await expect(childCard.locator('.objective-label')).toHaveCount(1)
  await childCard.getByRole('button',{name:'Apri dettaglio Figlio strategico'}).click()
  const childEditor=page.getByRole('dialog',{name:'Modifica attività'})
  await expect(childEditor.getByText('ereditato dalla Story').first()).toBeVisible()
  await expect(childEditor.getByLabel(/Seleziona Objective corrente/)).toHaveCount(0)
  await childEditor.getByRole('button',{name:'Chiudi'}).click()
  await page.getByRole('button',{name:'Apri dettaglio Story strategica'}).click()
  const linkRow=editor.getByRole('listitem').filter({hasText:'KR consegne'})
  page.once('dialog',dialog=>dialog.accept())
  await linkRow.getByRole('button',{name:'Rimuovi'}).click()
  await expect.poll(()=>state.links.find(link=>link.kr_id===krOne.id)?.removed_at).not.toBeNull()
  await expect(editor.getByText(/KR consegne · rimosso/)).toBeVisible()
  await expect(editor.getByText(/KR qualità · attivo/)).toBeVisible()
})
test.describe('ENH-011 schede strategiche Android',()=>{
  test.use({viewport:{width:390,height:844},hasTouch:true})
  test('tocco apre il dettaglio, espansione resta indipendente e le metriche rimangono visibili',async({page})=>{
    const state=await open(page)
    seedNodes(state)
    await page.reload()
    await page.getByRole('button',{name:'Obiettivi'}).click()
    await page.getByRole('button',{name:'Espandi Visione test'}).tap()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.getByRole('button',{name:'Apri dettaglio Anno test'}).tap()
    await expect(page.getByRole('dialog',{name:'Modifica Obiettivo annuale'})).toBeVisible()
    await page.getByRole('dialog',{name:'Modifica Obiettivo annuale'}).getByRole('button',{name:'Chiudi'}).tap()
    await page.getByRole('button',{name:'Espandi Anno test'}).tap()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.getByRole('button',{name:'Apri dettaglio Objective corrente'}).tap()
    await expect(page.getByRole('dialog',{name:'Modifica Objective'})).toBeVisible()
    await page.getByRole('dialog',{name:'Modifica Objective'}).getByRole('button',{name:'Chiudi'}).tap()
    await page.getByRole('button',{name:'Espandi Objective corrente'}).tap()
    await expect(page.getByRole('button',{name:'Apri dettaglio KR consegne'})).toBeVisible()
    await page.getByRole('button',{name:'Apri dettaglio KR consegne'}).tap()
    await expect(page.getByRole('dialog',{name:'Modifica Key Result'})).toBeVisible()
    await expect(page.locator('.strategy-node').getByRole('button',{name:'Apri',exact:true})).toHaveCount(0)
  })
})
test('ENH-011 selettore KR ricercabile, multiplo e offline senza duplicati',async({page,context})=>{
  const state=await open(page)
  seedNodes(state)
  state.activities[0]={...story,description:'Sintesi della Story\nAcceptance Criteria: consegna verificata'}
  state.activities.push({...story,id:'30000000-0000-0000-0000-000000000153',title:'Task eseguibile',type:'task',parent_id:null,
    priority:'medium',estimate_points:null,estimate_minutes:75,description:'Dettaglio Task\nAcceptance Criteria: esito verificabile'},
    {...story,id:'30000000-0000-0000-0000-000000000154',title:'Subtask operativo',type:'subtask',parent_id:story.id,
      estimate_points:null,estimate_minutes:25})
  await page.reload()
  await page.getByRole('button',{name:'Obiettivi'}).click()
  await page.getByRole('button',{name:'Espandi Visione test'}).click()
  await page.getByRole('button',{name:'Espandi Anno test'}).click()
  await page.getByRole('button',{name:'Espandi Objective corrente'}).click()
  await page.getByRole('button',{name:'Apri dettaglio KR consegne'}).click()
  const editor=page.getByRole('dialog',{name:'Modifica Key Result'})
  await editor.getByLabel('Cerca attività').fill('eseguibile')
  await expect(editor.getByLabel('Seleziona Task eseguibile')).toBeVisible()
  await expect(editor.getByLabel('Seleziona Story strategica')).toHaveCount(0)
  await editor.getByLabel('Cerca attività').fill('')
  await editor.getByText('Subtask (1)').click()
  await expect(editor.getByText('Subtask operativo')).toBeVisible()
  await expect(editor.getByText('Collegabile tramite la Story')).toBeVisible()
  await expect(editor.getByLabel('Seleziona Subtask operativo')).toHaveCount(0)
  await editor.locator('.strategy-activity-card').filter({hasText:'Task eseguibile'}).first().getByText('Descrizione e Acceptance Criteria').click()
  await expect(editor.getByText('esito verificabile')).toBeVisible()
  await editor.getByLabel('Seleziona Story strategica').check()
  await editor.getByLabel('Seleziona Task eseguibile').check()
  await editor.getByRole('button',{name:'Annulla selezione'}).click()
  expect(state.ops).not.toContain('strategy_link_add')
  await editor.getByLabel('Seleziona Story strategica').check()
  await editor.getByLabel('Seleziona Task eseguibile').check()
  await context.setOffline(true)
  page.once('dialog',dialog=>dialog.accept())
  await editor.getByRole('button',{name:'Conferma collegamenti'}).click()
  await expect(page.locator('.sync-indicator')).toContainText('2 in attesa')
  expect(state.ops).not.toContain('strategy_link_add')
  await context.setOffline(false)
  await expect.poll(()=>state.links.length).toBe(2)
  expect(state.ops.filter(kind=>kind==='strategy_link_add')).toHaveLength(2)
  await expect(editor.getByLabel('Seleziona Story strategica')).toBeDisabled()
  await expect(editor.getByLabel('Seleziona Task eseguibile')).toBeDisabled()
  await page.reload()
  await page.getByRole('button',{name:'Obiettivi'}).click()
  await page.getByRole('button',{name:'Espandi Visione test'}).click()
  await page.getByRole('button',{name:'Espandi Anno test'}).click()
  await page.getByRole('button',{name:'Espandi Objective corrente'}).click()
  await page.getByRole('button',{name:'Apri dettaglio KR consegne'}).click()
  expect(state.ops.filter(kind=>kind==='strategy_link_add')).toHaveLength(2)
  await expect(page.getByRole('dialog',{name:'Modifica Key Result'}).getByText('Già collegata')).toHaveCount(2)
})
test('navigazione Obiettivi e coda offline su viewport Android',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  const state=await open(page)
  await page.getByRole('button',{name:'+ Definisci visione'}).click()
  const dialog=page.getByRole('dialog',{name:'Crea Visione'})
  await expect(dialog).toBeVisible()
  const width=await dialog.evaluate(element=>element.getBoundingClientRect().width)
  expect(width).toBeLessThanOrEqual(390)
  await dialog.getByLabel('Titolo *').fill('Visione mobile')
  await dialog.getByRole('button',{name:'Salva'}).click()
  await expect(page.getByRole('heading',{name:'Visione mobile'})).toBeVisible()
  await expect.poll(()=>state.nodes.length).toBe(1)
  await page.context().setOffline(true)
  await page.getByRole('button',{name:'Espandi Visione mobile'}).click()
  await page.getByRole('button',{name:'+ Obiettivo annuale'}).click()
  await create(page,'Obiettivo annuale','Anno offline')
  expect(state.nodes).toHaveLength(1)
  await expect(page.locator('.sync-indicator')).toContainText('in attesa')
  await page.context().setOffline(false)
  await expect.poll(()=>state.nodes.length).toBe(2)
})
test('proposta AI strategica simulata richiede conferma esplicita',async({page})=>{
  const state=await open(page)
  state.assistantTurn={kind:'proposal',text:'Propongo una visione.',proposal:{id:'proposal-vision',base:[],createdAt:new Date().toISOString(),
    action:{kind:'strategy',operation:'create',node:{id:'60000000-0000-0000-0000-000000000151',owner_id:owner,kind:'vision',parent_id:null,
      title:'Visione confermata',description:'',year:null,quarter:null,horizon:null,expected_result:null,metric:null,unit:null,
      baseline:null,target:null,current_value:null,qualitative:null,direction:null,mode:null,auto_metric:null,due_date:null,weight:1,
      weighted:false,archived_at:null,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),sync_version:1}}}}
  await page.locator('.topbar').getByRole('button',{name:'Assistente AI'}).click()
  await page.getByLabel('Scrivi all’assistente').fill('Definisci la visione confermata')
  await page.getByRole('button',{name:'Invia'}).click()
  await expect(page.getByRole('heading',{name:'Gestione strategica'})).toBeVisible()
  expect(state.ops).toHaveLength(0)
  await page.getByRole('button',{name:'Conferma proposta'}).click()
  await expect.poll(()=>state.ops).toContain('strategy_create')
  await expect(page.getByRole('heading',{name:'Visione confermata'})).toBeVisible()
})
test('KR ereditato proposto richiede conferma e la risposta strategica resta leggibile su Android',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  const state=await open(page)
  await page.getByRole('button',{name:'+ Definisci visione'}).click()
  await create(page,'Visione','Direzione')
  await page.getByRole('button',{name:'Espandi Direzione'}).click()
  await page.getByRole('button',{name:'+ Obiettivo annuale'}).click()
  await create(page,'Obiettivo annuale','Crescita')
  await page.getByRole('button',{name:'Espandi Crescita'}).click()
  await page.getByRole('button',{name:'+ Objective'}).click()
  await create(page,'Objective','Visibilità')
  await expect.poll(()=>state.nodes.length).toBe(3)
  const objective=state.nodes.find(node=>node.kind==='objective')
  expect(objective).toBeTruthy()
  const before=state.ops.length
  const proposal={kind:'proposal',text:'Propongo il KR con periodo ereditato.',proposal:{id:'proposal-kr',base:[{id:objective!.id,version:objective!.sync_version}],createdAt:new Date().toISOString(),
    action:{kind:'strategy',operation:'create',node:{id:'60000000-0000-0000-0000-000000000152',owner_id:owner,kind:'kr',parent_id:objective!.id,
      title:'Pubblicare contenuti',description:'',year:objective!.year,quarter:objective!.quarter,horizon:null,expected_result:null,
      metric:'Contenuti pubblicati',unit:'contenuti',baseline:0,target:10,current_value:null,qualitative:null,direction:'increase',
      mode:'conversational',auto_metric:null,due_date:null,weight:1,weighted:false,archived_at:null,created_at:new Date().toISOString(),
      updated_at:new Date().toISOString(),sync_version:1}}}}
  await page.locator('.topbar').getByRole('button',{name:'Assistente AI'}).click()
  state.assistantTurn={kind:'question',text:'La metrica del Key Result deve crescere, diminuire o essere binaria?'}
  await page.getByLabel('Scrivi all’assistente').fill('Crea KR Pubblicare contenuti con baseline 0, target 10 e modalità conversazionale')
  await page.getByRole('button',{name:'Invia'}).click()
  await expect(page.locator('.assistant-messages')).toContainText('La metrica del Key Result deve crescere')
  expect(state.ops).toHaveLength(before)
  state.assistantTurn=proposal
  await page.getByLabel('Scrivi all’assistente').fill('Crescente')
  await page.getByRole('button',{name:'Invia'}).click()
  await expect(page.getByRole('heading',{name:'Gestione strategica'})).toBeVisible()
  expect(state.ops).toHaveLength(before)
  await page.getByRole('button',{name:'Conferma proposta'}).click()
  await expect.poll(()=>state.ops.length).toBe(before+1)
  expect(state.ops.at(-1)).toBe('strategy_create')
  state.assistantTurn={kind:'answer',text:'Objective 2028 · Q2: Visibilità — progresso non disponibile · copertura parziale: 0/1 KR misurati.\n  KR: Pubblicare contenuti — non misurato contenuti / 10 contenuti · progresso non disponibile.'}
  await page.getByLabel('Scrivi all’assistente').fill('Quali Objective trimestrali ho?')
  await page.getByRole('button',{name:'Invia'}).click()
  await expect(page.locator('.assistant-messages')).toContainText('Objective 2028 · Q2: Visibilità')
  await expect(page.locator('.assistant-messages')).toContainText('KR: Pubblicare contenuti')
  const width=await page.locator('.assistant-panel').evaluate(element=>element.getBoundingClientRect().width)
  expect(width).toBeLessThanOrEqual(390)
})
test('scheda AI strategica su Android: modifica, valore e link con conferma singola',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  const state=await open(page)
  await page.getByRole('button',{name:'+ Definisci visione'}).click()
  await create(page,'Visione','Direzione mobile')
  await page.getByRole('button',{name:'Espandi Direzione mobile'}).click()
  await page.getByRole('button',{name:'+ Obiettivo annuale'}).click()
  await create(page,'Obiettivo annuale','Crescita mobile')
  await page.getByRole('button',{name:'Espandi Crescita mobile'}).click()
  await page.getByRole('button',{name:'+ Objective'}).click()
  await create(page,'Objective','Visibilità mobile')
  await page.getByRole('button',{name:'Espandi Visibilità mobile'}).click()
  await page.getByRole('button',{name:'+ Key Result'}).click()
  const editor=page.getByRole('dialog',{name:'Crea Key Result'})
  await editor.getByLabel('Titolo *').fill('Dieci contenuti')
  await editor.getByLabel('Metrica *').fill('Contenuti')
  await editor.getByLabel('Unità *').fill('contenuti')
  await editor.getByRole('button',{name:'Salva'}).click()
  await expect.poll(()=>state.nodes.length).toBe(4)
  const kr=state.nodes.find(node=>node.kind==='kr')!
  await page.locator('.topbar').getByRole('button',{name:'Assistente AI'}).click()
  async function ask(turn:unknown,message:string){
    state.assistantTurn=turn
    await page.getByLabel('Scrivi all’assistente').fill(message)
    await page.getByRole('button',{name:'Invia'}).click()
    await expect(page.getByRole('heading',{name:'Gestione strategica'})).toBeVisible()
  }
  const proposal=(id:string,action:Record<string,unknown>)=>({kind:'proposal',text:'Verifica la modifica.',proposal:{id,createdAt:new Date().toISOString(),base:[{id:kr.id,version:kr.sync_version}],action:{kind:'strategy',...action}}})
  await ask(proposal('update',{operation:'update',nodeId:kr.id,fields:{target:12}}),'Porta il target a 12')
  const card=page.locator('.strategy-proposal-card')
  await expect(card).toContainText('Modifica Key Result: Dieci contenuti')
  await expect(card).toContainText(`${kr.target} contenuti → 12 contenuti`)
  await expect(card).not.toContainText('parent_id')
  await expect(card.getByLabel('Dati della proposta')).toHaveCount(0)
  expect(await card.evaluate(element=>element.getBoundingClientRect().width)).toBeLessThanOrEqual(390)
  const before=state.ops.length
  const calls=state.assistantCalls
  await card.getByLabel('Target').fill('numero errato')
  await card.getByRole('button',{name:'Conferma proposta'}).click()
  await expect(card.getByRole('alert')).toContainText('numero valido')
  expect(state.ops).toHaveLength(before)
  await card.getByLabel('Target').fill('14')
  await card.getByRole('button',{name:'Conferma proposta'}).click()
  await expect.poll(()=>state.ops.length).toBe(before+1)
  expect(kr.target).toBe(14)
  expect(state.assistantCalls).toBe(calls)
  await ask(proposal('value',{operation:'value',nodeId:kr.id,value:4,qualitative:null}),'Il valore è 4')
  await expect(card).toContainText('Valore corrente:')
  await expect(card).toContainText('Target: 14 contenuti')
  await card.getByLabel('Nuovo valore').fill('4,5')
  await card.getByRole('button',{name:'Conferma proposta'}).click()
  await expect.poll(()=>state.ops.at(-1)).toBe('strategy_value')
  expect(kr.current_value).toBe(4.5)
  await ask(proposal('link',{operation:'link',nodeId:kr.id,activityId:story.id,linkAction:'add'}),'Collega la Story al KR')
  await expect(card).toContainText('Dieci contenuti')
  await expect(card).toContainText('Story strategica')
  expect(state.links).toHaveLength(0)
  await card.getByRole('button',{name:'Conferma proposta'}).click()
  await expect.poll(()=>state.links.length).toBe(1)
  await ask(proposal('unlink',{operation:'link',nodeId:kr.id,activityId:story.id,linkAction:'remove'}),'Rimuovi il collegamento')
  await expect(card).toContainText('Rimuovere il collegamento')
  await card.getByRole('button',{name:'Rifiuta'}).click()
  expect(state.links[0].removed_at).toBeNull()
  expect(state.ops.at(-1)).toBe('strategy_link_add')
  await ask(proposal('unlink-confirmed',{operation:'link',nodeId:kr.id,activityId:story.id,linkAction:'remove'}),'Rimuovi il collegamento confermato')
  await card.getByRole('button',{name:'Conferma proposta'}).click()
  await expect.poll(()=>state.ops.at(-1)).toBe('strategy_link_remove')
  expect(state.links[0].removed_at).not.toBeNull()
})
test('archiviazione conserva la visione nello storico e richiede riattivazione',async({page})=>{
  const state=await open(page)
  await page.getByRole('button',{name:'+ Definisci visione'}).click()
  await create(page,'Visione','Visione storica')
  await page.getByRole('button',{name:'Apri dettaglio Visione storica'}).click()
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('dialog',{name:'Modifica Visione'}).getByRole('button',{name:'Archivia'}).click()
  await expect.poll(()=>state.nodes[0]?.archived_at).not.toBeNull()
  await expect(page.getByRole('heading',{name:'Visione storica'})).toBeHidden()
  await page.getByLabel('Includi archiviati').check()
  await expect(page.getByRole('heading',{name:'Visione storica'})).toBeVisible()
  await page.getByRole('button',{name:'Apri dettaglio Visione storica'}).click()
  await expect(page.getByRole('dialog',{name:'Modifica Visione'}).getByLabel('Titolo *')).toBeDisabled()
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('dialog',{name:'Modifica Visione'}).getByRole('button',{name:'Riattiva'}).click()
  await expect.poll(()=>state.nodes[0]?.archived_at).toBeNull()
})
