import { describe,expect,it } from 'vitest'
import { answerQuery } from './consult'
import type { Snapshot } from '../offline/model'
import type { StrategicNode } from '../strategy'

const base: StrategicNode={id:'vision',owner_id:'owner',kind:'vision',parent_id:null,title:'Direzione',description:'',year:null,quarter:null,
  horizon:null,expected_result:null,metric:null,unit:null,baseline:null,target:null,current_value:null,qualitative:null,direction:null,
  mode:null,auto_metric:null,due_date:null,weight:1,weighted:false,archived_at:null,created_at:'',updated_at:'',sync_version:1}
const annual: StrategicNode={...base,id:'annual',kind:'annual',parent_id:'vision',title:'Crescita',year:2028}
const first: StrategicNode={...base,id:'first',kind:'objective',parent_id:'annual',title:'Visibilità',year:2028,quarter:1}
const second: StrategicNode={...base,id:'second',kind:'objective',parent_id:'annual',title:'Qualità',year:2028,quarter:2}
const result=(id:string,parent_id:string,title:string,current_value:number|null,target:number): StrategicNode =>
  ({...base,id,kind:'kr',parent_id,title,year:2028,quarter:parent_id==='first'?1:2,metric:'Contenuti',unit:'contenuti',baseline:0,target,
    current_value,direction:'increase',mode:'conversational'})
const activity=(id:string,title:string): Snapshot['activities'][number] => ({id,owner_id:'owner',title,description:'',type:'task',parent_id:null,
  priority:'none',rank:1,status:'todo',estimate_points:null,estimate_minutes:null,due_date:null,created_at:'',updated_at:'',archived_at:null,
  legacy_wip:false,sync_version:1})
const snapshot: Snapshot={activities:[activity('a','Scrivere articoli'),activity('b','Pubblicare video')],sprints:[],links:[],sessions:[],
  strategy:{nodes:[base,annual,first,second,result('r1','first','Articoli',12,10),result('r2','first','Video',null,5),
    result('r3','second','Revisioni',2,4)],strategicLinks:[
      {id:'l1',owner_id:'owner',kr_id:'r1',activity_id:'a',linked_at:'2028-01-01',removed_at:null,sync_version:1},
      {id:'l2',owner_id:'owner',kr_id:'r1',activity_id:'a',linked_at:'2028-01-01',removed_at:null,sync_version:1},
      {id:'l3',owner_id:'owner',kr_id:'r1',activity_id:'b',linked_at:'2028-01-01',removed_at:null,sync_version:1}],
    strategicUpdates:[{id:'u',owner_id:'owner',node_id:'r1',value:12,qualitative:null,origin:'manual',at:'2028-03-01T10:00:00Z',operation_id:'u'}]}}

describe('consultazione strategica leggibile',()=>{
  it('raggruppa Objective e KR, mostra copertura, link distinti e progresso oltre target',()=>{
    const text=answerQuery('strategy',snapshot,undefined,'Quali sono i miei Objective trimestrali e quali attività contribuiscono?')
    expect(text.indexOf('Objective 2028 · Q2: Qualità')).toBeLessThan(text.indexOf('Objective 2028 · Q1: Visibilità'))
    expect(text.indexOf('Objective 2028 · Q1: Visibilità')).toBeLessThan(text.indexOf('KR: Articoli'))
    expect(text).toContain('copertura parziale: 1/2 KR misurati')
    expect(text).toContain('12 contenuti / 10 contenuti · progresso 120% (oltre il target)')
    expect(text).toContain('attività collegate: Scrivere articoli, Pubblicare video')
    expect(text).not.toMatch(/(?:^|\n)(?:kr|annual|objective|vision):|2028-03-01T/)
    expect(text).not.toContain('Direzione')
  })
  it('mostra annuale solo se richiesto, data locale nello storico e assenza di dati',()=>{
    expect(answerQuery('strategy',snapshot,undefined,'Mostra anche gli obiettivi annuali')).toContain('Obiettivo annuale 2028: Crescita')
    expect(answerQuery('strategy_history',snapshot)).toContain('aggiornato 1 marzo 2028')
    expect(answerQuery('strategy',{...snapshot,strategy:{nodes:[],strategicLinks:[],strategicUpdates:[]}})).toContain('Nessuna visione')
  })
  it('segnala i record troncati senza inventare progressi',()=>{
    const many={...snapshot,strategy:{...snapshot.strategy!,nodes:[...snapshot.strategy!.nodes,...Array.from({length:13},(_,index)=>({...first,id:`extra-${index}`,title:`Altro ${index}`}))]}}
    expect(answerQuery('strategy',many)).toContain('Objective non elencati')
    expect(answerQuery('strategy',snapshot)).toContain('progresso non disponibile')
  })
})
