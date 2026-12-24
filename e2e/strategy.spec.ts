import { expect,test,type Page } from '@playwright/test'
const owner='00000000-0000-0000-0000-000000000151'
const user={id:owner,email:'strategy@example.test',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-01-01T00:00:00Z'}
const token=`${Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url')}.${Buffer.from(JSON.stringify({sub:owner,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')}.signature`
const story={id:'30000000-0000-0000-0000-000000000151',owner_id:owner,title:'Story strategica',description:'',type:'story',parent_id:null,priority:'high',rank:1024,status:'todo',estimate_points:3,estimate_minutes:null,due_date:null,archived_at:null,legacy_wip:false,created_at:'',updated_at:'',sync_version:1}
async function open(page: Page) {
  const state={nodes:[] as Record<string,unknown>[],links:[] as Record<string,unknown>[],updates:[] as Record<string,unknown>[],
    changes:[] as Record<string,unknown>[],ops:[] as string[],assistantTurn:null as unknown,assistantCalls:0}
  await page.route('https://example.supabase.co/**',async route=>{
    const path=new URL(route.request().url()).pathname
    const reply=(body:unknown)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body),headers:{'access-control-allow-origin':'*'}})
    if(path==='/auth/v1/token')return reply({access_token:token,refresh_token:'refresh-test',token_type:'bearer',expires_in:3600,user})
    if(path==='/auth/v1/user')return reply(user)
    if(path==='/rest/v1/rpc/is_authorized')return reply(true)
    if(path==='/rest/v1/activities')return reply([story])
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
  await page.locator('.strategy-node').filter({has:page.getByRole('heading',{name:'Dieci consegne'})}).getByRole('button',{name:'Apri'}).click()
  const edit=page.getByRole('dialog',{name:'Modifica Key Result'})
  expect(await edit.locator('.linked-activities').evaluate(element => Boolean(element.compareDocumentPosition(element.closest('.sheet')?.querySelector('.strategy-extra:not(.linked-activities)') ?? element) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
  await edit.getByLabel('Attività da collegare').selectOption(story.id)
  await edit.getByRole('button',{name:'Collega'}).click()
  await expect.poll(()=>state.links.length).toBe(1)
  await edit.getByRole('button',{name:'Chiudi'}).click()
  await expect(page.getByText('Attività correlate: 0 Done / 1 totali')).toBeVisible()
  expect(state.ops).toEqual(['strategy_create','strategy_create','strategy_create','strategy_create','strategy_link_add'])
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
  await page.locator('.strategy-node').filter({has:page.getByRole('heading',{name:'Visione storica'})}).getByRole('button',{name:'Apri'}).click()
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('dialog',{name:'Modifica Visione'}).getByRole('button',{name:'Archivia'}).click()
  await expect.poll(()=>state.nodes[0]?.archived_at).not.toBeNull()
  await expect(page.getByRole('heading',{name:'Visione storica'})).toBeHidden()
  await page.getByLabel('Includi archiviati').check()
  await expect(page.getByRole('heading',{name:'Visione storica'})).toBeVisible()
  await page.locator('.strategy-node').filter({has:page.getByRole('heading',{name:'Visione storica'})}).getByRole('button',{name:'Apri'}).click()
  await expect(page.getByRole('dialog',{name:'Modifica Visione'}).getByLabel('Titolo *')).toBeDisabled()
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('dialog',{name:'Modifica Visione'}).getByRole('button',{name:'Riattiva'}).click()
  await expect.poll(()=>state.nodes[0]?.archived_at).toBeNull()
})
