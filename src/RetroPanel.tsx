import { useCallback,useEffect,useRef,useState } from 'react'
import { abandonRetro,finalizeRetro,saveRetro } from './api'
import type { Snapshot } from './offline/model'
import type { SyncStatus } from './offline/client'
import type { Sprint } from './sprint'
import { formatDuration } from './sprint'
import { priorities,statusLabels,type Activity } from './domain'
import { assessmentLabels,currentImprovement,decisionLabels,newRetro,questions,retroBaseline,retroEvidence,retroIssue,retroTimeBreakdown,
  sameRetroBaseline,type RetroActionInput,type RetroContent,type FinalRetro } from './retrospective'
import { askRetro,type RetroAdvice } from './assistant/client'

export function RetroHistory({retro,snapshot}:{retro:FinalRetro;snapshot:Snapshot}) {
  const review=retro.evidence.review,plan=retro.evidence.plan
  const time=retroTimeBreakdown(review)
  const checks=(snapshot.retrospectives??[]).filter(item=>item.previous_action?.action.id===retro.created_action_id)
  const action=snapshot.retroImprovements?.find(item=>item.id===retro.created_action_id)
  return <section className="review-history" aria-label="Storico Retrospective"><h2>Sprint Retrospective</h2>
    <p>Finalizzata il {new Date(retro.finalized_at).toLocaleString('it-IT')} · Goal {String((review.before_snapshot.sprint as {goal?:string|null})?.goal??'Non definito')} · Esito {review.content.assessment??'Non definito'}.</p>
    <p>Capacità iniziale {plan?String(plan.snapshot.capacity_minutes):'non disponibile'} minuti · capacità residua dichiarata {retro.evidence.replans.at(-1)?.remaining_minutes??'non disponibile'} minuti · tempo effettivo {formatDuration(review.metrics.actual_seconds)}.</p>
    <p>SP iniziali {plan?((plan.snapshot.activities??[]) as Activity[]).filter(item=>item.type==='story').reduce((n,item)=>n+(item.estimate_points??0),0):'non disponibili'} · finali {review.metrics.planned_sp} · Done {review.metrics.completed_sp}.</p>
    <p>Tempo effettivo distinto: {time?`Task ${formatDuration(time.task)} · Story ${formatDuration(time.story)} · Subtask ${formatDuration(time.subtask)}${time.unclassified?` · non classificato ${formatDuration(time.unclassified)}`:''}`:'dettaglio non disponibile'}.</p>
    <details><summary>Evidenze e risposte</summary><p>Attività Done {review.metrics.completed_count}; non Done {review.metrics.total_count-review.metrics.completed_count}. Task stimati {review.metrics.independent_task_estimate_minutes} minuti.</p>
      <p>Ripianificazioni registrate: {retro.evidence.replans.length}; adattamenti Review: {review.applied_adaptations.length}. Imprevisti annotati: {retro.content.unrecorded||'nessuno'}.</p>
      {questions.map((question,index)=><p key={question}><strong>{question}</strong> {retro.content.answers[index]?.none?'Nessun elemento da segnalare':retro.content.answers[index]?.text}</p>)}
      {retro.content.verification&&<p>Verifica precedente: {assessmentLabels[retro.content.verification.result]} · {decisionLabels[retro.content.verification.decision]} · {retro.content.verification.evidence}</p>}
      {action?<p>Miglioramento Retro: {action.action_title} · origine Sprint {action.source_sprint_id} · problema {action.problem} · risultato atteso {action.expected_result} · criterio {action.verification_criterion}.</p>:<p>Nessun nuovo Task: {retro.content.no_action_reason||'azione corrente mantenuta'}.</p>}
      {checks.length>0&&<ul>{checks.map(item=><li key={item.sprint_id}>Sprint {item.sprint_id}: {item.content.verification?assessmentLabels[item.content.verification.result]:'non valutata'} · {item.content.verification?.evidence}</li>)}</ul>}
    </details></section>
}

const emptyAction:RetroActionInput={problem:'',title:'',expected_result:'',criterion:'',priority:'none',estimate_minutes:null}
export default function RetroPanel({sprint,snapshot,status,refresh,report,onExit}:{sprint:Sprint;snapshot:Snapshot;status:SyncStatus;refresh:()=>Promise<void>;report:(message:string)=>void;onExit:()=>void}) {
  const draft=snapshot.retroDrafts?.find(item=>item.sprint_id===sprint.id)
  const [content,setContent]=useState<RetroContent>(()=>structuredClone(draft?.content??newRetro(snapshot,sprint.id)))
  const [step,setStep]=useState(0),[busy,setBusy]=useState(false),[aiBusy,setAiBusy]=useState(false)
  const [advice,setAdvice]=useState<RetroAdvice|null>(null)
  const saved=useRef(JSON.stringify(draft?.content??null)),queued=useRef(JSON.stringify(draft?.content??null))
  const task=useRef<Promise<void>|null>(null),leaving=useRef(false),current=useRef(content)
  useEffect(()=>{current.current=content},[content])
  const queueSave=useCallback((value:RetroContent)=>{const serialized=JSON.stringify(value)
    const pending=(task.current??Promise.resolve()).catch(()=>undefined).then(async()=>{await saveRetro(sprint.id,value);saved.current=serialized})
    task.current=pending;return pending},[sprint.id])
  useEffect(()=>{const serialized=JSON.stringify(content);if(serialized===queued.current||leaving.current)return
    const timer=window.setTimeout(()=>{if(leaving.current)return;queued.current=serialized;void queueSave(content).then(refresh).catch(cause=>{queued.current='';report(cause instanceof Error?cause.message:'Bozza Retro non salvata')})},350)
    return()=>window.clearTimeout(timer)},[content,queueSave,refresh,report])
  useEffect(()=>{const warn=(event:BeforeUnloadEvent)=>{if(JSON.stringify(current.current)!==saved.current){event.preventDefault();event.returnValue=''}}
    window.addEventListener('beforeunload',warn);return()=>{window.removeEventListener('beforeunload',warn);if(!leaving.current&&JSON.stringify(current.current)!==saved.current)void queueSave(current.current).catch(()=>undefined)}},[queueSave])
  const baseline=retroBaseline(snapshot,sprint.id),stale=!sameRetroBaseline(content.baseline,baseline)
  const issue=retroIssue(snapshot,sprint,content),evidence=retroEvidence(snapshot,sprint.id)
  const time=evidence?retroTimeBreakdown(evidence.review):null
  const previous=currentImprovement(snapshot),priorTask=snapshot.activities.find(item=>item.id===previous?.id)
  function patch(changes:Partial<RetroContent>){setContent(old=>({...old,...changes}))}
  async function flush(){await task.current;if(JSON.stringify(content)!==saved.current)await queueSave(content)}
  async function exit(){leaving.current=true;setBusy(true);try{await flush();await refresh();onExit()}catch(cause){leaving.current=false;report(cause instanceof Error?cause.message:'Bozza non salvata')}finally{setBusy(false)}}
  async function abandon(){if(!window.confirm('Abbandonare la bozza Retrospective senza modificare Sprint, Task e timer?'))return
    leaving.current=true;setBusy(true);try{await task.current;await abandonRetro(sprint.id);await refresh();onExit()}catch(cause){leaving.current=false;report(cause instanceof Error?cause.message:'Abbandono non riuscito')}finally{setBusy(false)}}
  async function finish(){if(issue){report(issue);return}if(!window.confirm('Finalizzare la Retrospective e applicare soltanto la verifica e il miglioramento confermati?'))return
    leaving.current=true;setBusy(true);try{await flush();await finalizeRetro(sprint.id,content,crypto.randomUUID());await refresh();
      if(status.phase!=='online')report('Retrospective salvata localmente: attende conferma remota.');onExit()}
    catch(cause){leaving.current=false;report(cause instanceof Error?cause.message:'Finalizzazione non riuscita')}finally{setBusy(false)}}
  async function askAi(){if(status.phase!=='online'){report('Assistente disponibile solo online.');return}
    setAiBusy(true);try{setAdvice(await askRetro(sprint.id,content))}catch(cause){report(cause instanceof Error?cause.message:'Assistente Retro non disponibile: continua manualmente.')}finally{setAiBusy(false)}}
  const steps=['Evidenze',...questions,'Azione precedente','Miglioramento','Conferma']
  return <section className="review-panel" aria-label="Sprint Retrospective"><div className="heading"><div><p className="eyebrow">RETROSPECTIVE · {draft?`BOZZA #${draft.revision}`:'NUOVA'}</p><h2>Imparare dallo Sprint</h2></div>
    <div className="actions"><button className="secondary" disabled={busy} onClick={()=>void exit()}>Esci e riprendi dopo</button><button className="secondary" disabled={busy} onClick={()=>void abandon()}>Abbandona bozza</button></div></div>
    <p role="status">{status.phase==='online'?'Bozza sincronizzabile tra dispositivi.':'Bozza locale o pendente: nessuna finalizzazione remota confermata.'}</p>
    {stale&&<div className="warning" role="alert"><p>Review o azione precedente cambiate. Rivedi le risposte prima di confermare.</p><button onClick={()=>patch({baseline})}>Aggiorna evidenze</button></div>}
    <nav className="review-steps" aria-label="Fasi della Retrospective">{steps.map((label,index)=><button type="button" key={label} className={index===step?'':'secondary'} onClick={()=>setStep(index)}>{index+1}. {label}</button>)}</nav>
    {step===0&&<section><h3>Evidenze congelate</h3>{evidence?<><p>Periodo: {sprint.starts_on} → {sprint.ends_on} · Goal: {String((evidence.review.before_snapshot.sprint as {goal?:string|null})?.goal??'Non definito')} · Esito: {evidence.review.content.assessment??'Non definito'}.</p>
      <p>Capacità iniziale: {evidence.plan?String(evidence.plan.snapshot.capacity_minutes):'non disponibile'} minuti; residua dichiarata: {evidence.replans.at(-1)?.remaining_minutes??'non disponibile'} minuti; tempo effettivo: {formatDuration(evidence.review.metrics.actual_seconds)}.</p>
      <p>SP iniziali: {evidence.plan?((evidence.plan.snapshot.activities??[]) as Activity[]).filter(item=>item.type==='story').reduce((sum,item)=>sum+(item.estimate_points??0),0):'non disponibili'}; finali: {evidence.review.metrics.planned_sp}; Done: {evidence.review.metrics.completed_sp}. Nessun credito parziale.</p>
      <p>Tempo effettivo distinto: {time?`Task ${formatDuration(time.task)} · Story ${formatDuration(time.story)} · Subtask ${formatDuration(time.subtask)}${time.unclassified?` · non classificato ${formatDuration(time.unclassified)}`:''}`:'dettaglio non disponibile'}; ogni sessione conclusa conta una volta.</p>
      <p>Attività Done: {evidence.review.metrics.completed_count}; non Done: {evidence.review.metrics.total_count-evidence.review.metrics.completed_count}. Task indipendenti stimati: {evidence.review.metrics.independent_task_estimate_minutes} minuti.</p>
      <details><summary>Attività, adattamenti e imprevisti registrati</summary><ul>{((evidence.review.before_snapshot.activities??[]) as Activity[]).map(item=><li key={item.id}>{item.title} · {statusLabels[item.status]} · {item.type==='story'?`${item.estimate_points??'—'} SP`:`${item.estimate_minutes??'—'} minuti`}</li>)}</ul>
        <p>{evidence.review.applied_adaptations.length} adattamenti Review; {evidence.replans.length} ripianificazioni.</p></details></>:<p>Review non disponibile.</p>}
      <label>Imprevisti non registrati (annotazione facoltativa)<textarea value={content.unrecorded} onChange={event=>patch({unrecorded:event.target.value})}/></label><button onClick={()=>setStep(1)}>Continua</button></section>}
    {step>=1&&step<=3&&<section><h3>{questions[step-1]}</h3><label>Risposta<textarea value={content.answers[step-1]?.text??''} onChange={event=>{const answers=structuredClone(content.answers);answers[step-1]={text:event.target.value,none:false};patch({answers})}}/></label>
      <label className="retro-none"><input type="checkbox" checked={content.answers[step-1]?.none??false} onChange={event=>{const answers=structuredClone(content.answers);answers[step-1]={text:'',none:event.target.checked};patch({answers})}}/> Nessun elemento da segnalare</label>
      <div className="actions"><button className="secondary" onClick={()=>setStep(step-1)}>Indietro</button><button onClick={()=>setStep(step+1)}>Continua</button></div></section>}
    {step===4&&<section><h3>Verifica dell’azione precedente</h3>{previous?<><p><strong>{previous.action_title}</strong> · problema: {previous.problem} · risultato atteso: {previous.expected_result} · criterio: {previous.verification_criterion} · Sprint {previous.source_sprint_id}.</p>
      <p>Task: {priorTask?.title??'non disponibile'} · stato {priorTask?statusLabels[priorTask.status]:'non disponibile'}. Done non significa efficace.</p>
      <label>Valutazione manuale<select value={content.verification?.result??''} onChange={event=>patch({verification:{result:event.target.value as NonNullable<RetroContent['verification']>['result'],evidence:content.verification?.evidence??'',decision:content.verification?.decision??'keep'}})}><option value="">Scegli</option>{Object.entries(assessmentLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      <label>Motivazione ed evidenza<textarea value={content.verification?.evidence??''} onChange={event=>patch({verification:{result:content.verification?.result??'not_evaluable',evidence:event.target.value,decision:content.verification?.decision??'keep'}})}/></label>
      <label>Scelta sul ciclo<select value={content.verification?.decision??''} onChange={event=>patch({verification:{result:content.verification?.result??'not_evaluable',evidence:content.verification?.evidence??'',decision:event.target.value as NonNullable<RetroContent['verification']>['decision']},new_action:event.target.value==='keep'||event.target.value==='close'?null:content.new_action})}><option value="">Scegli</option>{Object.entries(decisionLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label></>:<p>Nessuna azione precedente da verificare.</p>}
      <div className="actions"><button className="secondary" onClick={()=>setStep(3)}>Indietro</button><button onClick={()=>setStep(5)}>Continua</button></div></section>}
    {step===5&&<section><h3>Miglioramento concreto</h3>{(!previous||content.verification?.decision==='replace')&&!content.new_action&&<button type="button" className="secondary" onClick={()=>patch({new_action:structuredClone(emptyAction)})}>Definisci un Task di miglioramento</button>}
      {content.new_action&&<div className="planning-item"><label>Problema<input value={content.new_action.problem} onChange={event=>patch({new_action:{...content.new_action!,problem:event.target.value}})}/></label>
        <label>Azione / titolo<input value={content.new_action.title} onChange={event=>patch({new_action:{...content.new_action!,title:event.target.value}})}/></label>
        <label>Risultato atteso<textarea value={content.new_action.expected_result} onChange={event=>patch({new_action:{...content.new_action!,expected_result:event.target.value}})}/></label>
        <label>Criterio di verifica<textarea value={content.new_action.criterion} onChange={event=>patch({new_action:{...content.new_action!,criterion:event.target.value}})}/></label>
        <label>Priorità dichiarata<select value={content.new_action.priority} onChange={event=>patch({new_action:{...content.new_action!,priority:event.target.value as RetroActionInput['priority']}})}>{priorities.map(item=><option key={item} value={item}>{item}</option>)}</select></label>
        <label>Stima manuale in minuti (facoltativa)<input type="number" min="1" step="1" value={content.new_action.estimate_minutes??''} onChange={event=>patch({new_action:{...content.new_action!,estimate_minutes:event.target.value?Number(event.target.value):null}})}/></label>
        <button className="secondary" onClick={()=>patch({new_action:null})}>Rimuovi proposta</button></div>}
      {!content.new_action&&(!previous||content.verification?.decision!=='keep')&&<label>Perché non introduci un nuovo miglioramento?<textarea value={content.no_action_reason} onChange={event=>patch({no_action_reason:event.target.value})}/></label>}
      <p>Il Task nasce To Do nel Product Backlog solo dopo la finalizzazione; la stima servirà per pianificarlo manualmente nello Sprint.</p>
      <button className="secondary" disabled={aiBusy||status.phase!=='online'} onClick={()=>void askAi()}>{aiBusy?'Elaborazione…':'Chiedi supporto AI facoltativo'}</button>
      {advice&&<div>{advice.questions.map((question,index)=><article className="planning-item" key={index}><p>{question}</p><button onClick={()=>setAdvice(old=>old?{...old,questions:old.questions.filter((_,i)=>i!==index)}:null)}>Ignora</button></article>)}
        {advice.action&&<article className="planning-item"><h4>Azione proposta</h4><p>{advice.action.title} · {advice.action.problem} · {advice.action.expected_result} · {advice.action.criterion}</p>
          <button onClick={()=>{patch({new_action:{...advice.action!,priority:'none',estimate_minutes:null}});setAdvice(null)}}>Accetta nella bozza e modifica</button><button className="secondary" onClick={()=>setAdvice(null)}>Rifiuta</button></article>}</div>}
      <div className="actions"><button className="secondary" onClick={()=>setStep(4)}>Indietro</button><button onClick={()=>setStep(6)}>Continua</button></div></section>}
    {step===6&&<section><h3>Conferma finale</h3><p>{sprint.starts_on} → {sprint.ends_on} · {content.answers.map((answer,index)=>`${questions[index]} ${answer.none?'Nessun elemento da segnalare':answer.text||'mancante'}`).join(' · ')}</p>
      <p>Verifica: {content.verification?`${assessmentLabels[content.verification.result]} · ${decisionLabels[content.verification.decision]} · ${content.verification.evidence}`:'nessuna azione precedente'}.</p><p>Nuova azione: {content.new_action?.title??`nessuna (${content.no_action_reason||'azione corrente mantenuta'})`}.</p>
      {issue&&<p className="warning" role="alert">{issue}</p>}<button disabled={busy||Boolean(issue)} onClick={()=>void finish()}>Conferma e finalizza Retrospective</button></section>}
  </section>
}
