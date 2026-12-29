import { describe, expect, it } from 'vitest'
import { automaticValue, availableCurrentKrs, currentQuarter, inheritedLinks, krProgress, linkedKeyResults, objectiveProgress, validateNode, type StrategicLink, type StrategicNode } from './strategy'
import { applyOperation, emptySnapshot, makeOperation } from './offline/model'
import type { Activity } from './domain'
const owner='00000000-0000-0000-0000-000000000001'
const base: StrategicNode={ id:'v',owner_id:owner,kind:'vision',parent_id:null,title:'Visione',description:'',year:null,quarter:null,
  horizon:null,expected_result:null,metric:null,unit:null,baseline:null,target:null,current_value:null,qualitative:null,
  direction:null,mode:null,auto_metric:null,due_date:null,weight:1,weighted:false,archived_at:null,
  created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z',sync_version:1 }
const annual: StrategicNode={...base,id:'a',kind:'annual',parent_id:'v',year:2026,title:'Anno',expected_result:'Risultato'}
const objective: StrategicNode={...base,id:'o',kind:'objective',parent_id:'a',year:2026,quarter:1,title:'Trimestre'}
const kr: StrategicNode={...base,id:'k',kind:'kr',parent_id:'o',year:2026,quarter:1,title:'Ore',metric:'Ore effettive',unit:'h',
  baseline:0,target:10,current_value:5,direction:'increase',mode:'automatic',auto_metric:'hours',weight:2}
const story: Activity={id:'s',owner_id:owner,title:'Story',description:'',type:'story',parent_id:null,priority:'none',rank:1,status:'done',
  estimate_points:null,estimate_minutes:null,due_date:null,archived_at:null,legacy_wip:false,created_at:'',updated_at:'2026-01-20T00:00:00Z',status_changed_at:'2026-01-20T00:00:00Z',sync_version:1}
const subtask: Activity={...story,id:'sub',title:'Subtask',type:'subtask',parent_id:'s',status:'done',estimate_points:null,estimate_minutes:60}
const link: StrategicLink={id:'l',owner_id:owner,kr_id:'k',activity_id:'s',linked_at:'2026-01-10T00:00:00Z',removed_at:null,sync_version:1}
describe('strategia e OKR',()=>{
  it('calcola crescente, decrescente, binario, regressione e superamento',()=>{
    expect(krProgress(kr)?.raw).toBe(50)
    expect(krProgress({...kr,direction:'decrease',baseline:10,target:0,current_value:5})?.raw).toBe(50)
    expect(krProgress({...kr,direction:'binary',baseline:0,target:1,current_value:1})?.raw).toBe(100)
    expect(krProgress({...kr,current_value:12})?.capped).toBe(100)
    expect(krProgress({...kr,current_value:-1})?.raw).toBe(-10)
    expect(krProgress({...kr,current_value:null})).toBeNull()
    expect(validateNode({...kr,baseline:10,target:10},[base,annual,objective])).toContain('Baseline')
  })
  it('normalizza pesi e segnala copertura parziale',()=>{
    const other={...kr,id:'k2',weight:1,current_value:10}
    expect(objectiveProgress('o',[base,annual,{...objective,weighted:true},kr,other])).toMatchObject({value:66.66666666666667,measured:2,total:2,complete:true})
    expect(objectiveProgress('o',[base,annual,objective,kr,{...other,current_value:null}])).toMatchObject({value:50,measured:1,total:2,complete:false})
    expect(objectiveProgress('o',[base,annual,objective])).toMatchObject({value:null,total:0,complete:false})
  })
  it('eredita i link e conta una sola sessione dopo il collegamento',()=>{
    expect(inheritedLinks(subtask,[link])[0].inherited).toBe(true)
    const session={id:'time',owner_id:owner,activity_id:'sub',sprint_id:null,started_at:'2026-01-09T23:00:00Z',ended_at:'2026-01-10T01:00:00Z'}
    expect(automaticValue(kr,[link],[story,subtask],[session,session],true)).toBe(1)
    expect(automaticValue(kr,[link,{...link,id:'other',kr_id:'another'}],[story,subtask],[session],true)).toBe(1)
    expect(automaticValue(kr,[{...link,linked_at:'2026-01-11T00:00:00Z'}],[story,subtask],[session],true)).toBe(0)
    expect(automaticValue(kr,[{...link,removed_at:'2026-01-10T00:30:00Z'}],[story,subtask],[session],true)).toBe(0.5)
    expect(automaticValue(kr,[link],[story,subtask],[session],false)).toBeNull()
    expect(automaticValue({...kr,auto_metric:'done_count'},[link],[story,subtask],[],true)).toBe(2)
    expect(automaticValue({...kr,auto_metric:'done_count'},[link],[{...story,status_changed_at:'2026-01-01T00:00:00Z'},subtask],[],true)).toBe(1)
  })
  it('mostra ogni KR distinto, anche dello stesso Objective e con titolo uguale, ereditato dai Subtask',()=>{
    const secondObjective={...objective,id:'o2',title:'Secondo trimestre',quarter:2}
    const secondKr={...kr,id:'k2',parent_id:'o2',quarter:2,title:'Ore'}
    const anotherKr={...kr,id:'k3',title:'Ore'}
    const strategy={nodes:[base,annual,objective,secondObjective,kr,anotherKr,secondKr],
      strategicLinks:[link,{...link,id:'l2',kr_id:'k3'},
        {...link,id:'l3',kr_id:'k2'}, {...link,id:'duplicate',kr_id:'k3'},
        {...link,id:'removed',kr_id:'k2',removed_at:'2026-02-01T00:00:00Z'}],
      strategicUpdates:[]}
    expect(linkedKeyResults(story,strategy).map(node=>node.id)).toEqual(['k','k3','k2'])
    expect(linkedKeyResults(subtask,strategy).map(node=>node.id)).toEqual(['k','k3','k2'])
    expect(linkedKeyResults({...story,id:'unlinked'},strategy)).toEqual([])
    expect(linkedKeyResults(story,{...strategy,nodes:strategy.nodes.map(node=>node.id==='o' ? {...node,archived_at:'2026-02-01'} : node)}).map(node=>node.id)).toEqual(['k2'])
    expect(linkedKeyResults(story,{...strategy,strategicLinks:strategy.strategicLinks.map(item=>({...item,removed_at:'2026-02-01'}))})).toEqual([])
    expect(linkedKeyResults(story,{...strategy,nodes:strategy.nodes.map(node=>node.id==='k3' ? {...node,archived_at:'2026-02-01'} : node)}).map(node=>node.id)).toEqual(['k','k2'])
  })
  it('offre solo KR attivi del trimestre UTC corrente con Objective attivo e stesso owner',()=>{
    const date = new Date('2026-03-31T23:59:59Z')
    expect(currentQuarter(date)).toEqual({year:2026,quarter:1})
    expect(currentQuarter(new Date('2026-04-01T00:00:00Z'))).toEqual({year:2026,quarter:2})
    const nodes = [base,annual,objective,kr,
      {...kr,id:'other-quarter',quarter:2}, {...kr,id:'archived',archived_at:'2026-02-01'},
      {...kr,id:'other-owner',owner_id:'someone-else'},
      {...kr,id:'missing-parent',parent_id:'missing'}] as StrategicNode[]
    const snapshot = {nodes,strategicLinks:[],strategicUpdates:[]}
    expect(availableCurrentKrs(snapshot,owner,date).map(item=>item.id)).toEqual(['k'])
    expect(availableCurrentKrs({...snapshot,nodes:nodes.map(item=>item.id==='o' ? {...item,archived_at:'2026-02-01'} : item)},owner,date)).toEqual([])
  })
  it('conserva storico e blocca archivio con discendenti attivi nella proiezione offline',()=>{
    let snapshot=emptySnapshot(); snapshot.activities=[story]; snapshot.strategy={nodes:[base,{...annual,metric:'Risultati',unit:'numero',baseline:0,target:10},objective,kr],strategicLinks:[],strategicUpdates:[]}
    expect(()=>applyOperation(snapshot,makeOperation(snapshot,'strategy_archive',{id:'a'}))).toThrow('discendenti')
    expect(()=>applyOperation(snapshot,makeOperation(snapshot,'strategy_update',{id:'a',fields:{year:2027}}))).toThrow('periodo dei discendenti')
    const value=makeOperation(snapshot,'strategy_value',{id:'a',value:7,qualitative:'Avanza',origin:'manual'})
    snapshot=applyOperation(snapshot,value)
    expect(snapshot.strategy?.strategicUpdates).toHaveLength(1)
    expect(snapshot.strategy?.nodes.find(item=>item.id==='a')?.current_value).toBe(7)
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'strategy_value',{id:'a',value:7,qualitative:'Avanza',origin:'manual'}))
    expect(snapshot.strategy?.strategicUpdates).toHaveLength(1)
  })
})
