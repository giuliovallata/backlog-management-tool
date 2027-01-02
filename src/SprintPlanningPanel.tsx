import ActivityDueDate from './ActivityDueDate'
import { useCallback, useEffect, useRef, useState } from 'react'
import { abandonPlanning, activatePlanning, savePlanning } from './api'
import { formatEstimateMinutes, orderedChildren, priorityLabels, sortActivities, statusLabels, type Activity } from './domain'
import { descriptionSections } from './planning'
import { activeCandidates } from './review'
import { readyIssue } from './readiness'
import { activeQuarterKrs, expandedPlanningIds, forecastStoryPoints, newPlanning, planningBaseline, planningIssue, planningSummary,
  samePlanningBaseline, type PlanningContent } from './sprintPlanning'
import type { Snapshot } from './offline/model'
import type { SyncStatus } from './offline/client'
import { sprintState } from './sprint'
import { krProgress, linkedKeyResults } from './strategy'
import { askPlanning, type PlanningAdvice } from './assistant/client'
import { retroPending } from './retrospective'

const steps=['Capacità','Strategia','Goal','Selezione','Sostenibilità','Conferma']
export default function SprintPlanningPanel({ snapshot,status,ownerId,refresh,report,openActivity,onExit,onOpenRetro }: {
  snapshot:Snapshot; status:SyncStatus; ownerId:string; refresh:()=>Promise<void>; report:(message:string)=>void;
  openActivity:(activity:Activity)=>void; onExit:()=>void;onOpenRetro?:()=>void
}) {
  const draft=snapshot.planningDrafts?.[0]
  const [content,setContent]=useState<PlanningContent>(() => structuredClone(draft?.content ?? newPlanning(snapshot)))
  const [step,setStep]=useState(0)
  const [search,setSearch]=useState('')
  const [filter,setFilter]=useState<'all'|'story'|'task'|'retro'>('all')
  const [busy,setBusy]=useState(false)
  const [aiBusy,setAiBusy]=useState(false)
  const [advice,setAdvice]=useState<PlanningAdvice|null>(null)
  const lastQueued=useRef(JSON.stringify(draft?.content ?? null))
  const lastSaved=useRef(JSON.stringify(draft?.content ?? null))
  const saveTask=useRef<Promise<void>|null>(null)
  const leave=useRef(false)
  const current=useRef(content)
  useEffect(() => { current.current=content },[content])
  const queueSave=useCallback((value:PlanningContent) => {
    const serialized=JSON.stringify(value)
    const pending=(saveTask.current ?? Promise.resolve()).catch(() => undefined).then(async () => {
      await savePlanning(value,ownerId); lastSaved.current=serialized
    })
    saveTask.current=pending
    return pending
  },[ownerId])
  useEffect(() => {
    const serialized=JSON.stringify(content)
    if (serialized===lastQueued.current || leave.current) return
    const timer=window.setTimeout(() => { if(leave.current)return; lastQueued.current=serialized
      void queueSave(content).then(refresh).catch(cause => { lastQueued.current=''; report(cause instanceof Error ? cause.message : 'Bozza Planning non salvata') })
    },350)
    return () => window.clearTimeout(timer)
  },[content,queueSave,refresh,report])
  useEffect(() => {
    const warn=(event:BeforeUnloadEvent) => { if (JSON.stringify(current.current)!==lastSaved.current) { event.preventDefault(); event.returnValue='' } }
    window.addEventListener('beforeunload',warn)
    return () => { window.removeEventListener('beforeunload',warn); if (!leave.current && JSON.stringify(current.current)!==lastSaved.current) void queueSave(current.current).catch(() => undefined) }
  },[queueSave])
  const baseline=planningBaseline(snapshot)
  const stale=!samePlanningBaseline(content.baseline,baseline)
  const summary=planningSummary(snapshot,content)
  const forecast=forecastStoryPoints(snapshot,content)
  const issue=planningIssue(snapshot,content)
  const selected=new Set(expandedPlanningIds(snapshot,content.selected_ids))
  const candidates=activeCandidates(snapshot)
  const quarterKrs=activeQuarterKrs(snapshot,ownerId)
  const objectives=new Map(snapshot.strategy?.nodes.map(item => [item.id,item]) ?? [])
  const available=snapshot.activities.filter(item => !item.archived_at && (item.status!=='done' || item.type==='subtask'))
  const query=search.trim().toLocaleLowerCase('it-IT')
  const top=sortActivities(available.filter(item => item.type!=='subtask' && (filter==='all' || item.type===filter || filter==='retro' && snapshot.retroImprovements?.some(row=>row.id===item.id))))
    .filter(item => !query || `${item.title} ${item.description}`.toLocaleLowerCase('it-IT').includes(query) ||
      orderedChildren(available,item.id).some(child => `${child.title} ${child.description}`.toLocaleLowerCase('it-IT').includes(query)))
  function patch(changes:Partial<PlanningContent>) { setContent(previous => ({...previous,...changes,
    forecast:changes.forecast === undefined ? null : changes.forecast,confirmed_overrun:false})) }
  function toggle(item:Activity) {
    setContent(previous => {
      const ids=new Set(previous.selected_ids)
      if (ids.has(item.id)) {
        ids.delete(item.id)
        if (item.type==='story') orderedChildren(snapshot.activities,item.id).forEach(child => ids.delete(child.id))
      } else ids.add(item.id)
      return {...previous,selected_ids:[...ids],forecast:null,confirmed_overrun:false}
    })
  }
  function activityRow(item:Activity,child=false) {
    const ready=item.type==='story' ? readyIssue(item) : null
    const missing=item.type==='story' ? item.estimate_points===null : item.type==='task' && item.estimate_minutes===null
    const parentMissing=item.type==='subtask' && !selected.has(item.parent_id ?? '')
    const reason=ready ?? (missing ? 'Inserisci manualmente la stima nella scheda.' : parentMissing ? 'Seleziona prima la Story padre.' : item.status==='in_progress' ? 'Ferma prima il timer.' : null)
    const sections=descriptionSections(item.description)
    const carry=candidates.find(candidate => candidate.activity_id===item.id)
    const improvement=snapshot.retroImprovements?.find(row=>row.id===item.id)
    const kr=linkedKeyResults(item,snapshot.strategy ?? {nodes:[],strategicLinks:[],strategicUpdates:[]})
    return <article className={`planning-item${child ? ' planning-child' : ''}`} key={item.id}>
      <label><input type="checkbox" aria-label={`Seleziona ${item.title}`} checked={selected.has(item.id)} disabled={Boolean(reason) || item.type === 'subtask'} onChange={() => toggle(item)}/><strong>{item.title}</strong></label>
      <p>{item.type==='story' ? 'User Story' : item.type==='task' ? 'Task indipendente' : 'Subtask'} · {priorityLabels[item.priority]} · {statusLabels[item.status]} · rank {item.rank} · {item.type==='story' ? `${item.estimate_points ?? '—'} SP` : item.estimate_minutes===null ? 'Da rifinire · stima mancante' : formatEstimateMinutes(item.estimate_minutes)}</p>
      <ActivityDueDate date={item.due_date}/>
      {carry && <p className="warning">Candidato dalla Review dello Sprint {snapshot.sprints.find(sprint => sprint.id===carry.sprint_id)?.starts_on ?? carry.sprint_id}; non preselezionato.</p>}
      {improvement&&<p className="warning">Miglioramento Retro · Sprint {snapshot.sprints.find(sprint=>sprint.id===improvement.source_sprint_id)?.starts_on??improvement.source_sprint_id} · {improvement.problem} · Risultato atteso: {improvement.expected_result} · Criterio: {improvement.verification_criterion}. Non preselezionato.</p>}
      {kr.length>0 && <p>KR: {kr.map(item => item.title).join(' · ')}</p>}
      {reason && <p className="warning">{reason} <button type="button" className="quiet" onClick={() => openActivity(item)}>Apri scheda / Refinement</button></p>}
      {(sections.summary || sections.criteria) && <details><summary>Descrizione e Acceptance Criteria</summary>{sections.summary && <p>{sections.summary}</p>}{sections.criteria && <p>{sections.criteria}</p>}</details>}
      {!child && item.type==='story' && orderedChildren(available,item.id).length>0 && <details><summary>Subtask ({orderedChildren(available,item.id).length})</summary>
        {orderedChildren(available,item.id).map(childItem => activityRow(childItem,true))}</details>}
    </article>
  }
  async function flush() { await saveTask.current; if (JSON.stringify(content)!==lastSaved.current) await queueSave(content) }
  async function exit():Promise<boolean> { setBusy(true); leave.current=true; try { await flush(); await refresh(); onExit(); return true }
    catch(cause) { leave.current=false; report(cause instanceof Error ? cause.message : 'Bozza non salvata'); return false } finally { setBusy(false) } }
  async function abandon() { if (!window.confirm('Abbandonare la bozza Planning? Sprint, timer, KR e backlog restano invariati.')) return
    leave.current=true; setBusy(true); try { await saveTask.current; await abandonPlanning(); await refresh(); onExit() }
    catch(cause) { leave.current=false; report(cause instanceof Error ? cause.message : 'Abbandono non riuscito') } finally { setBusy(false) } }
  async function activate() { if (issue) { report(issue); return }
    if (!window.confirm(`Attivare lo Sprint ${content.starts_on} → ${content.ends_on} con Goal “${content.goal.trim()}”, ${content.capacity_minutes} minuti, ${content.capacity_sp} SP e ${selected.size} attività?${summary.timeOverrun || summary.spOverrun ? ' Hai confermato il superamento della capacità.' : ''} Nessun timer partirà automaticamente.`)) return
    leave.current=true; setBusy(true); try { await flush();
      const finalContent={...content,forecast:{suggested_sp:forecast.suggested_sp,
        source_sprint_ids:forecast.samples.map(item => item.sprint_id),reason:forecast.reason,samples:forecast.samples}}
      await queueSave(finalContent)
      await activatePlanning(finalContent); await refresh();
      if (status.phase!=='online') report('Attivazione salvata localmente: attende conferma remota dopo la sincronizzazione.'); onExit() }
    catch(cause) { leave.current=false; report(cause instanceof Error ? cause.message : 'Attivazione non riuscita') } finally { setBusy(false) } }
  async function askAi() { if (status.phase!=='online') { report('Assistente disponibile solo online dopo la sincronizzazione.'); return }
    setAiBusy(true); try { setAdvice(await askPlanning(content)); setStep(4) }
    catch(cause) { report(cause instanceof Error ? cause.message : 'Assistente Planning non disponibile: usa il percorso manuale.') }
    finally { setAiBusy(false) } }
  return <section className="review-panel" aria-label="Sprint Planning">
    <div className="heading"><div><p className="eyebrow">SPRINT PLANNING · BOZZA {draft ? `#${draft.revision}` : 'NUOVA'}</p><h2>Prepara il prossimo Sprint</h2></div>
      <div className="actions"><button className="secondary" disabled={busy} onClick={() => void exit()}>Esci e riprendi dopo</button><button className="secondary" disabled={busy} onClick={() => void abandon()}>Abbandona bozza</button></div></div>
    <p role="status">{status.phase==='online' ? 'Bozza sincronizzabile tra dispositivi.' : 'Bozza locale o pendente: nessuna attivazione remota confermata.'}</p>
    {stale && <div role="alert" className="warning"><p>Attività, periodo, stime, Ready, strategia o Sprint sono cambiati. Rivedi il piano prima di confermare.</p>
      <button onClick={() => patch({baseline,forecast:null})}>Aggiorna dati e riconferma</button></div>}
    {retroPending(snapshot)&&<div className="warning" role="alert"><p>Completa la Sprint Retrospective prima di attivare il prossimo Sprint. Puoi conservare questa bozza.</p>{onOpenRetro&&<button onClick={()=>void exit().then(saved=>{if(saved)onOpenRetro()})}>Apri Retrospective</button>}</div>}
    <nav className="review-steps" aria-label="Fasi del Planning">{steps.map((label,index) => <button type="button" key={label} className={index===step ? '' : 'secondary'} onClick={() => setStep(index)}>{index+1}. {label}</button>)}</nav>
    {step===0 && <section><h3>Periodo e capacità dichiarata</h3><div className="form-grid"><label>Inizio<input type="date" value={content.starts_on} onChange={event => patch({starts_on:event.target.value})}/></label>
      <label>Fine inclusa<input type="date" value={content.ends_on} onChange={event => patch({ends_on:event.target.value})}/></label></div>
      <div className="form-grid"><label>Ore intere<input type="number" min="0" step="1" value={Math.floor(content.capacity_minutes/60)} onChange={event => patch({capacity_minutes:Number(event.target.value)*60+content.capacity_minutes%60})}/></label>
        <label>Minuti<input type="number" min="0" max="59" step="1" value={content.capacity_minutes%60} onChange={event => patch({capacity_minutes:Math.floor(content.capacity_minutes/60)*60+Number(event.target.value)})}/></label></div>
      <p>La capacità è dichiarata da te; non deriva dal calendario o dai timer.</p>
      {snapshot.sprints.some(item => sprintState(item)==='active') && <p className="warning">Completa la Sprint Review dello Sprint attivo prima di attivare il prossimo.</p>}
      {snapshot.sprints.some(item => sprintState(item)==='draft') && <label>Riprendi Sprint Draft esistente (facoltativo)<select value={content.target_sprint_id ?? ''} onChange={event => { const id=event.target.value || null; const target=snapshot.sprints.find(item => item.id===id); setContent(previous => ({...previous,
        target_sprint_id:id,selected_ids:target ? snapshot.links.filter(link => link.sprint_id===id).map(link => link.activity_id) : [],
        ...(target ? {starts_on:target.starts_on,ends_on:target.ends_on,goal:target.goal ?? '',capacity_minutes:target.capacity_minutes,capacity_sp:target.capacity_sp} : {}),confirmed_overrun:false})) }}>
        <option value="">Nuovo Sprint</option>{snapshot.sprints.filter(item => sprintState(item)==='draft').map(item => <option key={item.id} value={item.id}>{item.starts_on} → {item.ends_on} · {item.goal || 'senza Goal'}</option>)}</select></label>}
      <button onClick={() => setStep(1)}>Continua</button></section>}
    {step===1 && <section><h3>KR del trimestre corrente</h3><p>I valori sono osservati, non modificati dal Planning.</p>
      {quarterKrs.length ? quarterKrs.map(kr => <article className="planning-item" key={kr.id}><strong>{objectives.get(kr.parent_id ?? '')?.title ?? 'Objective'} · {kr.title}</strong>
        <p>Progresso: {krProgress(kr)?.capped.toFixed(1) ?? 'Non disponibile'}% · Attività contribuenti: {snapshot.activities.filter(item => linkedKeyResults(item,snapshot.strategy ?? {nodes:[],strategicLinks:[],strategicUpdates:[]}).some(link => link.id===kr.id)).map(item => item.title).join(', ') || 'nessuna'}</p></article>) : <p>Nessun KR attivo nel trimestre corrente.</p>}
      <button onClick={() => setStep(2)}>Continua</button></section>}
    {step===2 && <section><h3>Sprint Goal</h3><label>Goal obbligatorio<textarea value={content.goal} onChange={event => patch({goal:event.target.value})}/></label><p>Definisci tu il risultato atteso. L’assistente può proporre testo, senza applicarlo.</p><button onClick={() => setStep(3)}>Continua</button></section>}
    {step===3 && <section><h3>Seleziona il lavoro</h3><p>La selezione di una Story include tutti i suoi Subtask non archiviati, anche senza stima. Le Story Da rifinire non sono selezionabili.</p>
      <div className="form-grid"><label>Cerca<input type="search" value={search} onChange={event => setSearch(event.target.value)}/></label><label>Tipo<select value={filter} onChange={event => setFilter(event.target.value as typeof filter)}><option value="all">Tutte</option><option value="story">User Story</option><option value="task">Task indipendenti</option><option value="retro">Miglioramento Retro</option></select></label></div>
      <div className="planning-list">{top.map(item => activityRow(item))}</div><p>Selezionate: {summary.selected.map(item => item.title).join(', ') || 'nessuna'}</p>
      <button onClick={() => setStep(4)}>Continua</button></section>}
    {step===4 && <section><h3>Sostenibilità e suggerimento consultivo</h3>
      <p>Capacità: {content.capacity_minutes} minuti; Task indipendenti: {summary.taskMinutes} minuti; tempo residuo considerato per Story: {summary.remainingForStoryMinutes} minuti.</p>
      <p>SP delle Story selezionate: {summary.selectedSp}; Subtask stimati separatamente: {summary.subtaskMinutes} minuti{summary.missingSubtaskEstimates.length ? `; ${summary.missingSubtaskEstimates.length} senza stima` : ''}.</p>
      <p>Previsione: {forecast.suggested_sp===null ? 'non disponibile' : `${forecast.suggested_sp} SP indicativi`}. {forecast.reason}</p>
      <ul>{forecast.samples.map(sample => <li key={sample.sprint_id}>{sample.starts_on} → {sample.ends_on}: {sample.done_sp} SP Done / {Math.round(sample.story_minutes)} minuti Story</li>)}</ul>
      <label>Capacità SP dichiarata da te<input type="number" min="0" step="0.01" value={content.capacity_sp} onChange={event => patch({capacity_sp:Number(event.target.value)})}/></label>
      {(summary.timeOverrun || summary.spOverrun) && <label className="warning"><input type="checkbox" checked={content.confirmed_overrun} onChange={event => setContent(previous => ({...previous,confirmed_overrun:event.target.checked}))}/>
        Confermo per questo piano l’eccedenza: Task {summary.taskMinutes}/{content.capacity_minutes} minuti; Story {summary.selectedSp}/{content.capacity_sp} SP.</label>}
      <div><h4>Assistente facoltativo</h4><button type="button" className="secondary" disabled={aiBusy || status.phase!=='online'} onClick={() => void askAi()}>{aiBusy ? 'Elaborazione…' : 'Chiedi proposte per il Planning'}</button>
        {status.phase!=='online' && <p>Offline o non sincronizzato: continua manualmente.</p>}
        {advice && <div>{advice.suggestions.map((suggestion,index) => <article className="planning-item" key={`${suggestion.kind}-${index}`}><p>{suggestion.reason}</p><strong>{suggestion.kind==='goal' ? `Goal: ${suggestion.text}` : snapshot.activities.find(item => item.id===suggestion.activity_id)?.title}</strong>
          <div className="actions"><button onClick={() => { if (!window.confirm('Accettare questa proposta solo nella bozza?')) return
            if (suggestion.kind==='goal') patch({goal:suggestion.text})
            else { const item=snapshot.activities.find(row => row.id===suggestion.activity_id); if (item && !readyIssue(item) && !selected.has(item.id)) toggle(item) }
            setAdvice(previous => previous ? {...previous,suggestions:previous.suggestions.filter((_,i) => i!==index)} : null) }}>Accetta nella bozza</button>
            <button className="secondary" onClick={() => setAdvice(previous => previous ? {...previous,suggestions:previous.suggestions.filter((_,i) => i!==index)} : null)}>Rifiuta</button></div></article>)}</div>}</div>
      <button onClick={() => setStep(5)}>Continua</button></section>}
    {step===5 && <section><h3>Conferma il piano</h3><p>{content.starts_on} → {content.ends_on} · Goal: {content.goal || 'mancante'} · {content.capacity_minutes} minuti · {content.capacity_sp} SP.</p>
      <p>{selected.size} attività, {summary.taskMinutes} minuti Task, {summary.selectedSp} SP Story; {summary.subtaskMinutes} minuti Subtask separati.</p>
      {issue && <p className="warning" role="alert">{issue}</p>}
      <button disabled={busy || Boolean(issue)} onClick={() => void activate()}>Conferma e attiva Sprint</button></section>}
  </section>
}
