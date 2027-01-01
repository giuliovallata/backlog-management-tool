import type { Snapshot } from './offline/model'
import type { Activity, Priority } from './domain'
import type { FinalReview } from './review'
import type { Sprint,TimeSession } from './sprint'
import type { InitialPlan,SprintReplan } from './sprintPlanning'

export type RetroAnswer={text:string;none:boolean}
export type RetroAssessment='effective'|'partial'|'ineffective'|'not_evaluable'
export type RetroDecision='keep'|'close'|'replace'
export type RetroVerification={result:RetroAssessment;evidence:string;decision:RetroDecision}
export type RetroActionInput={problem:string;title:string;expected_result:string;criterion:string;priority:Priority;estimate_minutes:number|null}
export type RetroBaseline={review_finalized_at:string|null;previous_action:{id:string;version:number;task_version:number;task_status:string;task_archived_at:string|null}|null}
export type RetroContent={baseline:RetroBaseline;answers:RetroAnswer[];unrecorded:string;verification:RetroVerification|null;new_action:RetroActionInput|null;no_action_reason:string}
export type RetroDraft={sprint_id:string;owner_id:string;content:RetroContent;revision:number;updated_at:string}
export type FinalRetro={sprint_id:string;owner_id:string;content:RetroContent;evidence:RetroEvidence;previous_action:{action:RetroImprovement;task:Activity}|null;created_action_id:string|null;finalized_at:string}
export type RetroImprovement={id:string;owner_id:string;source_sprint_id:string;problem:string;action_title:string;expected_result:string;verification_criterion:string;cycle_state:'current'|'closed';version:number;created_at:string;ended_at:string|null}
export type RetroEvidence={review:FinalReview;plan:InitialPlan|null;replans:SprintReplan[]}
export const questions=['Che cosa ha funzionato bene?','Che cosa non ha funzionato?','Che cosa voglio migliorare nel prossimo Sprint?'] as const
export const assessmentLabels:Record<RetroAssessment,string>={effective:'Efficace',partial:'Parzialmente efficace',ineffective:'Inefficace',not_evaluable:'Non ancora valutabile'}
export const decisionLabels:Record<RetroDecision,string>={keep:'Mantieni e verifica dopo',close:'Concludi il ciclo',replace:'Sostituisci con un nuovo miglioramento'}

export function currentImprovement(snapshot:Snapshot):RetroImprovement|null {return snapshot.retroImprovements?.find(item=>item.cycle_state==='current')??null}
export function retroPending(snapshot:Snapshot):FinalReview|null {return [...(snapshot.reviews??[])].filter(item=>item.retro_required && !snapshot.retrospectives?.some(retro=>retro.sprint_id===item.sprint_id))
  .sort((a,b)=>b.finalized_at.localeCompare(a.finalized_at)||b.sprint_id.localeCompare(a.sprint_id))[0]??null}
export function retroBaseline(snapshot:Snapshot,sprintId:string):RetroBaseline {
  const action=currentImprovement(snapshot),task=snapshot.activities.find(item=>item.id===action?.id)
  return {review_finalized_at:snapshot.reviews?.find(item=>item.sprint_id===sprintId)?.finalized_at??null,
    previous_action:action&&task?{id:action.id,version:action.version,task_version:task.sync_version??1,task_status:task.status,task_archived_at:task.archived_at}:null}
}
export function sameRetroBaseline(a:RetroBaseline,b:RetroBaseline):boolean {return a.review_finalized_at===b.review_finalized_at &&
  (a.previous_action===null&&b.previous_action===null || Boolean(a.previous_action&&b.previous_action&&
    a.previous_action.id===b.previous_action.id&&a.previous_action.version===b.previous_action.version&&
    a.previous_action.task_version===b.previous_action.task_version&&a.previous_action.task_status===b.previous_action.task_status&&
    a.previous_action.task_archived_at===b.previous_action.task_archived_at))}
function canonical(value:unknown):unknown {if(Array.isArray(value))return value.map(canonical)
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)]))
  return value}
export function sameRetroContent(a:RetroContent,b:RetroContent):boolean{return JSON.stringify(canonical(a))===JSON.stringify(canonical(b))}
export function newRetro(snapshot:Snapshot,sprintId:string):RetroContent {return {baseline:retroBaseline(snapshot,sprintId),answers:questions.map(()=>({text:'',none:false})),unrecorded:'',verification:null,new_action:null,no_action_reason:''}}
export function retroEvidence(snapshot:Snapshot,sprintId:string):RetroEvidence|null {
  const review=snapshot.reviews?.find(item=>item.sprint_id===sprintId)
  if(!review)return null
  return {review:structuredClone(review),plan:structuredClone(snapshot.initialPlans?.find(item=>item.sprint_id===sprintId)??null),
    replans:structuredClone(snapshot.replans?.filter(item=>item.sprint_id===sprintId)??[])}
}
export function retroTimeBreakdown(review:FinalReview):{task:number;story:number;subtask:number;unclassified:number}|null {
  const activities=new Map(((review.before_snapshot.activities??[]) as Activity[]).map(item=>[item.id,item.type]))
  const sessions=(review.before_snapshot.sessions??[]) as TimeSession[]
  if(!Array.isArray(sessions)||review.metrics.actual_seconds>0&&sessions.length===0)return null
  const seen=new Set<string>(),intervals:Array<{start:number;end:number;type:'task'|'story'|'subtask'|'unclassified'}>=[]
  for(const session of sessions){
    if(session.sprint_id!==review.sprint_id||seen.has(session.id))continue
    seen.add(session.id)
    const start=Date.parse(session.started_at),end=Date.parse(session.ended_at??'')
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)return null
    intervals.push({start,end,type:activities.get(session.activity_id)??'unclassified'})
  }
  intervals.sort((a,b)=>a.start-b.start||a.end-b.end)
  if(intervals.some((item,index)=>index>0&&item.start<intervals[index-1].end))return null
  const result={task:0,story:0,subtask:0,unclassified:0}
  for(const item of intervals)result[item.type]+=(item.end-item.start)/1000
  return result
}
export function retroIssue(snapshot:Snapshot,sprint:Sprint,content:RetroContent):string|null {
  if(sprint.lifecycle_state!=='closed'||!snapshot.reviews?.some(item=>item.sprint_id===sprint.id))return 'La Retrospective richiede uno Sprint concluso con Review finalizzata.'
  if(snapshot.retrospectives?.some(item=>item.sprint_id===sprint.id))return 'Retrospective già conclusa.'
  if(!sameRetroBaseline(content.baseline,retroBaseline(snapshot,sprint.id)))return 'Review o azione precedente cambiate: rivedi e conferma di nuovo.'
  if(content.answers.length!==3||content.answers.some(item=>!item.none&&!item.text.trim()))return 'Rispondi esplicitamente a tutte e tre le domande.'
  const previous=currentImprovement(snapshot),check=content.verification,action=content.new_action
  if(previous){
    if(!check||!['effective','partial','ineffective','not_evaluable'].includes(check.result)||!check.evidence.trim()||
      !['keep','close','replace'].includes(check.decision))return 'Valuta l’azione precedente e motiva la scelta.'
    if(check.result==='effective'&&check.decision!=='close')return 'Se l’azione è efficace, concludi esplicitamente il ciclo.'
    if(check.decision==='keep'&&action||check.decision==='replace'&&!action||check.decision==='close'&&action)return 'La scelta sull’azione precedente non è coerente con il nuovo Task.'
  }else if(check)return 'Non esiste un’azione precedente da verificare.'
  if(action){
    if(!action.problem.trim()||!action.title.trim()||!action.expected_result.trim()||!action.criterion.trim())return 'Problema, azione, risultato atteso e criterio di verifica sono obbligatori.'
    if(action.title.length>200||!['highest','high','medium','low','none'].includes(action.priority)||
      action.estimate_minutes!==null&&(!Number.isSafeInteger(action.estimate_minutes)||action.estimate_minutes<=0))return 'Priorità o stima del Task non valida.'
  }else if((!previous||check?.decision!=='keep')&&!content.no_action_reason.trim())return 'Motiva la scelta esplicita di non introdurre un nuovo miglioramento.'
  return null
}
