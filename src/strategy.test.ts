import { describe, expect, it } from 'vitest'
import { automaticValue, inheritedLinks, krProgress, linkedObjectives, objectiveProgress, validateNode, type StrategicLink, type StrategicNode } from './strategy'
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
    expect(automaticValue(kr,[{...link,removed_at:'2026-01-10T00:30:00Z'}],[story,subtask],[session],true)).toBe(0.5)
    expect(automaticValue(kr,[link],[story,subtask],[session],false)).toBeNull()
    expect(automaticValue({...kr,auto_metric:'done_count'},[link],[story,subtask],[],true)).toBe(2)
    expect(automaticValue({...kr,auto_metric:'done_count'},[link],[{...story,status_changed_at:'2026-01-01T00:00:00Z'},subtask],[],true)).toBe(1)
  })
  it('mostra Objective trimestrali unici tramite KR attivi, anche per i Subtask',()=>{
    const secondObjective={...objective,id:'o2',title:'Secondo trimestre',quarter:2}
    const secondKr={...kr,id:'k2',parent_id:'o2',quarter:2}
    const anotherKr={...kr,id:'k3'}
    const strategy={nodes:[base,annual,objective,secondObjective,kr,anotherKr,secondKr],
      strategicLinks:[link,{...link,id:'l2',kr_id:'k3'},
        {...link,id:'l3',kr_id:'k2'}, {...link,id:'removed',kr_id:'k2',removed_at:'2026-02-01T00:00:00Z'}],
      strategicUpdates:[]}
    expect(linkedObjectives(story,strategy).map(node=>node.id)).toEqual(['o','o2'])
    expect(linkedObjectives(subtask,strategy).map(node=>node.id)).toEqual(['o','o2'])
    expect(linkedObjectives({...story,id:'unlinked'},strategy)).toEqual([])
    expect(linkedObjectives(story,{...strategy,nodes:strategy.nodes.map(node=>node.id==='o' ? {...node,archived_at:'2026-02-01'} : node)}).map(node=>node.id)).toEqual(['o2'])
    expect(linkedObjectives(story,{...strategy,strategicLinks:strategy.strategicLinks.map(item=>({...item,removed_at:'2026-02-01'}))})).toEqual([])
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
