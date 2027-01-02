import ActivityDueDate from './ActivityDueDate'
import { useState } from 'react'
import { saveReplan } from './api'
import { formatEstimateMinutes, priorityLabels, sortActivities, type Activity } from './domain'
import type { Snapshot } from './offline/model'
import type { SyncStatus } from './offline/client'
import { entriesForSprint, sprintMetrics, type Sprint, type SprintEntry } from './sprint'
import { readyIssue } from './readiness'
import { linkedKeyResults } from './strategy'

export default function SprintReplanPanel({sprint,snapshot,status,refresh,report}: {
  sprint:Sprint;snapshot:Snapshot;status:SyncStatus;refresh:()=>Promise<void>;report:(message:string)=>void
}) {
  const [hours,setHours]=useState('0')
  const [minutes,setMinutes]=useState('0')
  const [removed,setRemoved]=useState<string[]>([])
  const [added,setAdded]=useState<string[]>([])
  const [busy,setBusy]=useState(false)
  const entries=entriesForSprint(sprint,snapshot.links,snapshot.activities)
  const planned=new Set(entries.map(item => item.id))
  const metrics=sprintMetrics(sprint,entries,snapshot.sessions)
  const previous=snapshot.replans?.filter(item => item.sprint_id===sprint.id).at(-1)?.remaining_minutes ?? null
  const remaining=Number(hours)*60+Number(minutes)
  const remainingTaskEstimate=entries.filter(item => item.type==='task' && item.status!=='done' && !removed.includes(item.id))
    .reduce((sum,item) => sum+(item.estimate_minutes ?? 0),0)
  const strategy=snapshot.strategy ?? {nodes:[],strategicLinks:[],strategicUpdates:[]}
  const goalWords=(sprint.goal ?? '').toLocaleLowerCase('it-IT').split(/[^\p{L}\p{N}]+/u).filter(word => word.length>3)
  const relevance=(item:SprintEntry) => {
    const activity=snapshot.activities.find(row => row.id===item.id)
    return {krs:activity ? linkedKeyResults(activity,strategy) : [],
      goal:goalWords.some(word => `${item.title} ${activity?.description ?? ''}`.toLocaleLowerCase('it-IT').includes(word))}
  }
  const order=sortActivities(snapshot.activities)
  const suggestions=entries.filter(item => item.status!=='done' && item.status!=='in_progress')
    .sort((a,b) => {
      if (remainingTaskEstimate>remaining && (a.type==='task')!==(b.type==='task')) return a.type==='task' ? -1 : 1
      const aRelevance=relevance(a),bRelevance=relevance(b)
      const aScore=Number(aRelevance.goal)+Number(aRelevance.krs.length>0)
      const bScore=Number(bRelevance.goal)+Number(bRelevance.krs.length>0)
      return aScore-bScore || order.findIndex(item => item.id===b.id)-order.findIndex(item => item.id===a.id)
    }).slice(0,3)
  const available=sortActivities(snapshot.activities.filter(item => !item.archived_at && !planned.has(item.id) && item.status!=='done' && item.status!=='in_progress'))
  const selected=new Set([...removed,...added])
  const toggle=(id:string,kind:'remove'|'add') => {
    const setter=kind==='remove' ? setRemoved : setAdded
    setter(previous => previous.includes(id) ? previous.filter(item => item!==id) : [...previous,id])
  }
  async function submit() {
    if (!Number.isSafeInteger(Number(hours)) || !Number.isSafeInteger(Number(minutes)) || Number(hours)<0 || Number(minutes)<0 || Number(minutes)>59 || !Number.isSafeInteger(remaining)) {
      report('Inserisci ore e minuti residui interi validi.'); return
    }
    const changes=[...removed.map(activity_id => ({activity_id,action:'remove' as const})),...added.filter(id=>!available.some(item=>item.id===id&&item.type==='subtask'&&added.includes(item.parent_id??''))).map(activity_id => ({activity_id,action:'add' as const}))]
    if (!window.confirm(`Confermare la capacità residua da ora di ${remaining} minuti${previous===null ? '' : ` (precedente ${previous})`} e ${changes.length} adattamenti? La capacità iniziale, il Goal, lo storico e le attività del backlog restano conservati.`)) return
    setBusy(true)
    try { await saveReplan(sprint.id,remaining,changes); await refresh(); setRemoved([]);setAdded([])
      if (status.phase!=='online') report('Ripianificazione salvata localmente; attende sincronizzazione remota.') }
    catch(cause) { report(cause instanceof Error ? cause.message : 'Ripianificazione non riuscita') }
    finally { setBusy(false) }
  }
  return <section className="sprint-replan"><h2>Imprevisti e capacità residua</h2>
    <p>Capacità iniziale {sprint.capacity_minutes} minuti · Tempo tracciato {Math.floor(metrics.actual_seconds/60)} minuti · Residuo dichiarato in precedenza {previous ?? 'non disponibile'} minuti.</p>
    <p>Indica il tempo disponibile da ora. Il lavoro residuo non si deduce dai timer o da percentuali SP.</p>
    <div className="form-grid"><label>Ore residue<input type="number" min="0" step="1" value={hours} onChange={event => setHours(event.target.value)}/></label>
      <label>Minuti residui<input type="number" min="0" max="59" step="1" value={minutes} onChange={event => setMinutes(event.target.value)}/></label></div>
    <p>Task indipendenti ancora pianificati: {formatEstimateMinutes(remainingTaskEstimate)} di stima originale, non di tempo residuo effettivo.
      {remainingTaskEstimate>remaining && ' Superano il nuovo tempo disponibile.'}</p>
    <p>Possibili rimozioni da valutare: {suggestions.map(item => {const related=relevance(item);return `${item.title} (${priorityLabels[item.priority]}, ${related.goal ? 'coerente con il Goal' : 'nessun legame testuale con il Goal'}, ${related.krs.length ? `KR: ${related.krs.map(kr => kr.title).join(', ')}` : 'nessun KR'}, ${item.type==='task' ? `stima ${item.estimate_minutes ?? 'mancante'} minuti` : 'tempo Story non deducibile dagli SP'})`}).join('; ') || 'nessuna'}. Ordine consultivo basato su capacità Task, Goal, KR e priorità; nessuna rimozione automatica.</p>
    <fieldset><legend>Rimuovi dallo Sprint (facoltativo)</legend>{entries.filter(item => item.status!=='done').map(item => {
      const active=item.status==='in_progress' || snapshot.sessions.some(session => session.activity_id===item.id && !session.ended_at)
      const childPresent=item.type==='story' && entries.some(child => child.parent_id===item.id && !removed.includes(child.id))
      return <label key={item.id}><input type="checkbox" checked={removed.includes(item.id)} disabled={active || childPresent || busy} onChange={() => toggle(item.id,'remove')}/>
        {item.title} · {priorityLabels[item.priority]}{active ? ' · ferma prima il timer' : childPresent ? ' · rimuovi prima i Subtask' : ''}<ActivityDueDate date={snapshot.activities.find(activity => activity.id === item.id)?.due_date}/></label>
    })}</fieldset>
    <details><summary>Aggiungi attività stimate e Ready (facoltativo)</summary>{available.map((item:Activity) => {
      const reason=item.type==='story' ? readyIssue(item) : item.type==='task' && item.estimate_minutes===null ? 'Stima mancante' : null
      const parentMissing=item.type==='subtask' && !planned.has(item.parent_id ?? '') && !added.includes(item.parent_id ?? '')
      return <label key={item.id}><input type="checkbox" checked={added.includes(item.id) || item.type==='subtask' && added.includes(item.parent_id ?? '')} disabled={Boolean(reason || parentMissing) || busy || item.type==='subtask' && added.includes(item.parent_id ?? '')} onChange={() => toggle(item.id,'add')}/>
        {item.title} · {priorityLabels[item.priority]}{reason && ` · ${reason}`}{parentMissing && ' · seleziona la Story padre'}<ActivityDueDate date={item.due_date}/></label>
    })}</details>
    <p>{selected.size} adattamenti scelti. Le attività rimosse rimangono nel Product Backlog e conservano sessioni e contenuti.</p>
    <button disabled={busy} onClick={() => void submit()}>Conferma ripianificazione</button>
  </section>
}
