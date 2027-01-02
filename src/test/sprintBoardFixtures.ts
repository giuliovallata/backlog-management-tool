import type { Activity } from '../domain'
import type { StrategicNode, StrategicLink, StrategySnapshot } from '../strategy'

export function activity(id: string, fields: Partial<Activity> = {}): Activity {
  return { id, owner_id:'u', title:id, description:'Descrizione\nAcceptance Criteria:\n- Risultato verificato', type:'story', parent_id:null, priority:'high', rank:1, status:'todo', estimate_points:3, estimate_minutes:null, due_date:'2027-01-20', archived_at:null, legacy_wip:false, created_at:'', updated_at:'', ...fields }
}
export function child(id:string, parent_id:string, fields:Partial<Activity>={}):Activity {
  return activity(id,{type:'subtask',parent_id,estimate_points:null,estimate_minutes:30,...fields})
}
export function task(id:string, fields:Partial<Activity>={}):Activity {
  return activity(id,{type:'task',estimate_points:null,estimate_minutes:30,...fields})
}
export function node(id:string, kind:StrategicNode['kind'], fields:Partial<StrategicNode>={}):StrategicNode {
  return {id,owner_id:'u',kind,parent_id:null,title:id,description:'',year:2027,quarter:1,horizon:null,expected_result:null,metric:'iscritti',unit:'persone',baseline:0,target:100,current_value:25,qualitative:null,direction:'increase',mode:'manual',auto_metric:null,due_date:null,weight:1,weighted:false,archived_at:null,created_at:'',updated_at:'',sync_version:1,...fields}
}
export function link(id:string,activity_id:string,kr_id:string,fields:Partial<StrategicLink>={}):StrategicLink {
  return {id,owner_id:'u',activity_id,kr_id,linked_at:'2027-01-01',removed_at:null,sync_version:1,...fields}
}
export function strategyFixture(fields:Partial<StrategySnapshot>={}):StrategySnapshot {
  return {nodes:[node('Objective','objective'),node('KR A','kr',{parent_id:'Objective'}),node('KR B','kr',{parent_id:'Objective',current_value:null}),node('KR vecchio','kr',{parent_id:'Objective',year:2026,quarter:4})],strategicLinks:[link('1','Story A','KR A'),link('2','Story A','KR A'),link('3','Story A','KR B'),link('4','Task B','KR vecchio')],strategicUpdates:[],...fields}
}
