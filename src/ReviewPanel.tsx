import ActivityDueDate from './ActivityDueDate'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { abandonReview, finalizeReview, saveReview } from './api'
import { formatEstimateMinutes, formatHours, formatStoryPoints, parseEstimatedDuration, parseStoryPoints, priorities, priorityLabels,
  statusLabels, type Activity, type ActivityInput } from './domain'
import { entriesForSprint, formatDuration, type Sprint } from './sprint'
import { newReview, reviewBaseline, reviewIssue, reviewMetrics, reviewStrategy, sameReviewBaseline, type ReviewAdaptation, type ReviewContent } from './review'
import type { Snapshot } from './offline/model'
import type { SyncStatus } from './offline/client'
import type { ReviewAdvice, ReviewSuggestion } from './assistant/review'
import { askReview } from './assistant/client'
import { krProgress } from './strategy'
import { useActivityDescription } from './activityDescription'
import { ActivityDescriptionFields } from './ActivityDescriptionFields'

const emptyActivity: ActivityInput = { title: '', description: '', type: 'story', parent_id: null, priority: 'none', status: 'todo', estimate_points: null, estimate_minutes: null, due_date: null }
const assessmentLabels = { achieved: 'Raggiunto', partial: 'Parzialmente raggiunto', not_achieved: 'Non raggiunto', undefined: 'Non definito' }
const progressText = (node: import('./strategy').StrategicNode) => { const value = krProgress(node); return value ? `${value.capped.toFixed(1)}%` : 'Non disponibile' }

function ActivityFields({ activity, activities, create, fullEdit, initial, onConfirm, onCancel }: {
  activity?: Activity; activities: Activity[]; create?: boolean; fullEdit?: boolean; initial?: Partial<ActivityInput>;
  onConfirm: (fields: Partial<ActivityInput>) => void; onCancel: () => void
}) {
  const [form, setForm] = useState<ActivityInput>(initial ? { ...(activity ?? emptyActivity), ...initial } as ActivityInput : activity ? { title: activity.title, description: activity.description, type: activity.type,
    parent_id: activity.parent_id, priority: activity.priority, status: activity.status, estimate_points: activity.estimate_points,
    estimate_minutes: activity.estimate_minutes, due_date: activity.due_date } : emptyActivity)
  const description = useActivityDescription(form.description,form.type)
  const [points, setPoints] = useState(formatStoryPoints(initial?.estimate_points ?? activity?.estimate_points ?? null))
  const [hours, setHours] = useState(initial?.estimate_minutes ?? activity?.estimate_minutes ? `${initial?.estimate_minutes ?? activity?.estimate_minutes} min` : '')
  const [error, setError] = useState('')
  function patch(fields: Partial<ActivityInput>) { setForm(previous => ({ ...previous, ...fields })) }
  function submit(event: FormEvent) {
    event.preventDefault()
    const parsedPoints = form.type === 'story' ? parseStoryPoints(points) : { points:null, error:null }
    const parsedHours = form.type === 'story' ? { minutes:null, error:null } : parseEstimatedDuration(hours)
    if (parsedPoints.error || parsedHours.error) { setError(parsedPoints.error ?? parsedHours.error ?? 'Stima non valida'); return }
    const fields = { ...form, description: description.description, estimate_points: parsedPoints.points, estimate_minutes: parsedHours.minutes }
    if (!fields.title.trim()) { setError('Inserisci un titolo.'); return }
    if (fields.type === 'subtask' && !activities.some(item => item.id === fields.parent_id && item.type === 'story' && !item.archived_at)) {
      setError('Scegli una User Story attiva.'); return
    }
    if (!window.confirm(`Confermare nella bozza la ${create ? 'creazione' : 'modifica'} di “${fields.title}”? Nessun adattamento sarà applicato fino alla chiusura della Review.`)) return
    onConfirm(create ? fields : { title: fields.title, description: fields.description,
      estimate_points: fields.estimate_points, estimate_minutes: fields.estimate_minutes,
      ...(fullEdit ? { priority: fields.priority, due_date: fields.due_date } : {}) })
  }
  return <form className="form review-editor" onSubmit={submit}>
    {create && <label>Tipo<select value={form.type} onChange={event => { const type = event.target.value as ActivityInput['type']; description.changeType(type); patch({ type,
      parent_id: null, estimate_points: null, estimate_minutes: null }); setHours(''); setPoints('') }}>
      <option value="story">User Story</option><option value="task">Task</option><option value="subtask">Subtask</option></select></label>}
    {form.type === 'subtask' && create && <label>User Story padre<select value={form.parent_id ?? ''} onChange={event => patch({ parent_id: event.target.value || null })}>
      <option value="">Scegli</option>{activities.filter(item => item.type === 'story' && !item.archived_at).map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
    </select></label>}
    <label>Titolo<input value={form.title} maxLength={200} required onChange={event => patch({ title: event.target.value })}/></label>
    <ActivityDescriptionFields type={form.type} value={description}/>
    {(create || fullEdit) && <label>Priorità<select value={form.priority} onChange={event => patch({ priority: event.target.value as ActivityInput['priority'] })}>
      {priorities.map(priority => <option key={priority} value={priority}>{priorityLabels[priority]}</option>)}</select></label>}
    {(create || fullEdit) && <label>Scadenza (facoltativa)<input type="date" value={form.due_date ?? ''} onChange={event => patch({due_date:event.target.value || null})}/></label>}
    {form.type === 'story' ? <label>Stima manuale SP (facoltativa)<input inputMode="decimal" value={points} onChange={event => setPoints(event.target.value)}/></label>
      : <label>Stima manuale (es. 50 min o 1 h 20 min, facoltativa)<input value={hours} onChange={event => setHours(event.target.value)}/></label>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="actions"><button type="button" className="secondary" onClick={onCancel}>Annulla</button><button>Conferma nella bozza</button></div>
  </form>
}

export default function ReviewPanel({ sprint, snapshot, status, refresh, report, onExit }: {
  sprint: Sprint; snapshot: Snapshot; status: SyncStatus; refresh: () => Promise<void>; report: (message: string) => void; onExit: () => void
}) {
  const draft = snapshot.reviewDrafts?.find(item => item.sprint_id === sprint.id)
  const [content, setContent] = useState<ReviewContent>(() => structuredClone(draft?.content ?? newReview(snapshot, sprint)))
  const [step, setStep] = useState(0)
  const [itemIndex, setItemIndex] = useState(0)
  const [editor, setEditor] = useState<{ kind: 'new' | 'update'; activity?: Activity; initial?: Partial<ActivityInput> } | null>(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [aiResult, setAiResult] = useState<ReviewAdvice | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const lastQueued = useRef(JSON.stringify(draft?.content ?? null))
  const lastSaved = useRef(JSON.stringify(draft?.content ?? null))
  const leaveWithoutSave = useRef(false)
  const currentContent = useRef(content)
  const saveTask = useRef<Promise<void> | null>(null)
  const queueSave = useCallback((value: ReviewContent): Promise<void> => {
    const serialized = JSON.stringify(value)
    const pending = (saveTask.current ?? Promise.resolve()).catch(() => undefined).then(async () => {
      await saveReview(sprint.id,value)
      lastSaved.current = serialized
    })
    saveTask.current = pending
    return pending
  },[sprint.id])
  useEffect(() => { currentContent.current = content }, [content])
  const entries = entriesForSprint(sprint, snapshot.links, snapshot.activities)
  const incomplete = entries.filter(entry => entry.status !== 'done')
  const baseline = reviewBaseline(snapshot, sprint)
  const stale = !sameReviewBaseline(content.baseline,baseline)
  const metrics = reviewMetrics(snapshot, sprint)
  const strategic = reviewStrategy(snapshot, sprint)
  const initialPlan=snapshot.initialPlans?.find(item => item.sprint_id===sprint.id)
  const replans=snapshot.replans?.filter(item => item.sprint_id===sprint.id).sort((a,b) => a.created_at.localeCompare(b.created_at)) ?? []
  const issue = reviewIssue(snapshot, sprint, content)
  useEffect(() => {
    const serialized = JSON.stringify(content)
    if (serialized === lastQueued.current) return
    const timer = window.setTimeout(() => {
      if (leaveWithoutSave.current) return
      lastQueued.current = serialized
      void queueSave(content).then(refresh).catch(cause => {
        lastQueued.current = ''
        report(cause instanceof Error ? cause.message : 'Bozza non salvata')
      })
    }, 350)
    return () => window.clearTimeout(timer)
  }, [content, queueSave, refresh, report])
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (JSON.stringify(currentContent.current) !== lastSaved.current) { event.preventDefault(); event.returnValue = '' }
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      const current = currentContent.current
      if (!leaveWithoutSave.current && JSON.stringify(current) !== lastSaved.current) void queueSave(current).catch(() => undefined)
    }
  }, [queueSave])
  async function exitReview() {
    setBusy(true)
    leaveWithoutSave.current = true
    try { await saveTask.current; if (JSON.stringify(content) !== lastSaved.current) await queueSave(content)
      await refresh(); onExit() }
    catch (cause) { leaveWithoutSave.current = false; report(cause instanceof Error ? cause.message : 'Bozza non salvata') }
    finally { setBusy(false) }
  }
  function patch(changes: Partial<ReviewContent>) { setSaved(false); setContent(previous => ({ ...previous, ...changes })) }
  function openResidual(revisit = false) {
    if (!incomplete.length) {setStep(4);return}
    const pending = incomplete.findIndex(entry=>!content.decisions[entry.id]?.confirmed)
    if (pending === -1 && !revisit) {setStep(4);return}
    setItemIndex(pending === -1 ? 0 : pending)
    setStep(3)
  }
  function decide(id: string, action: 'keep' | 'refine' | 'archive', fields?: Partial<ActivityInput>) {
    if (action === 'archive' && !window.confirm('Archiviare questa attività alla chiusura della Review? I Subtask attivi richiedono una decisione separata. Lo storico resterà disponibile.')) return
    const decisions = { ...content.decisions, [id]: { action, fields, confirmed: true } }
    patch({ decisions })
    if (step === 3) {
      const currentIndex = incomplete.findIndex(entry=>entry.id===id)
      const pending = incomplete.map((entry,index)=>({entry,index})).filter(({entry})=>!decisions[entry.id]?.confirmed)
      if (!pending.length) setStep(4)
      else setItemIndex((pending.find(({index})=>index>currentIndex) ?? pending[0]).index)
    }
  }
  function addAdaptation(adaptation: ReviewAdaptation) {
    patch({ adaptations: [...content.adaptations.filter(item => item.id !== adaptation.id), adaptation] })
    setEditor(null)
  }
  function removeSuggestion(index: number) { setAiResult(previous => previous ? { ...previous, suggestions: previous.suggestions.filter((_,i) => i !== index) } : null) }
  function acceptSuggestion(suggestion: ReviewSuggestion, index: number, edit: boolean) {
    const activity = snapshot.activities.find(item => item.id === suggestion.activity_id)
    const incompleteIndex = incomplete.findIndex(entry => entry.id === activity?.id)
    if (edit) {
      setEditor(suggestion.kind === 'create' ? { kind:'new', initial:{ type:suggestion.type, title:suggestion.title, description:suggestion.description } }
        : { kind:'update', activity, initial:{ title:suggestion.title, description:suggestion.description } })
      if (incompleteIndex >= 0) { setStep(3); setItemIndex(incompleteIndex) }
      removeSuggestion(index); return
    }
    if (!window.confirm(`Confermare nella bozza la proposta “${suggestion.title}”? Nessuna modifica sarà applicata prima della conferma finale.`)) return
    if (suggestion.kind === 'create') addAdaptation({ id:crypto.randomUUID(), kind:'create', confirmed:true,
      fields:{ ...emptyActivity, type:suggestion.type ?? 'task', title:suggestion.title, description:suggestion.description } })
    else if (activity && incompleteIndex >= 0) decide(activity.id,suggestion.kind === 'archive' ? 'archive' : 'refine',
      suggestion.kind === 'update' ? { title:suggestion.title, description:suggestion.description } : undefined)
    else if (activity) addAdaptation({ id:crypto.randomUUID(), kind:suggestion.kind, confirmed:true, activity_id:activity.id,
      ...(suggestion.kind === 'update' ? { fields:{ title:suggestion.title, description:suggestion.description } } : {}) })
    removeSuggestion(index)
  }
  async function finish() {
    if (issue) { report(issue); return }
    const summary = `${metrics.completed_count}/${metrics.total_count} attività Done; ${metrics.completed_sp}/${metrics.planned_sp} SP completati. ${Object.values(content.decisions).filter(item => item.action === 'keep' || item.action === 'refine').length} candidati carryover; ${content.adaptations.length} adattamenti aggiuntivi.`
    if (!window.confirm(`Confermi la Review e la chiusura dello Sprint? ${summary} Le modifiche al backlog saranno applicate insieme alla chiusura sul server.`)) return
    setBusy(true)
    leaveWithoutSave.current = true
    try {
      await saveTask.current
      if (JSON.stringify(content) !== lastSaved.current) await queueSave(content)
      await finalizeReview(sprint.id, content)
      await refresh()
      setSaved(true)
      if (status.phase === 'offline') report('Review accodata sul dispositivo. La chiusura resta in attesa di conferma server.')
      onExit()
    } catch (cause) { leaveWithoutSave.current = false; report(cause instanceof Error ? cause.message : 'Finalizzazione non riuscita') }
    finally { setBusy(false) }
  }
  async function abandon() {
    if (!window.confirm('Abbandonare esplicitamente questa Review? Le decisioni in bozza saranno eliminate, senza modificare Sprint o backlog.')) return
    leaveWithoutSave.current = true
    try { await saveTask.current; await abandonReview(sprint.id); await refresh(); onExit() }
    catch (cause) { leaveWithoutSave.current = false; report(cause instanceof Error ? cause.message : 'Abbandono non riuscito') }
  }
  async function askAi() {
    if (status.phase !== 'online') { report('Assistente Review disponibile solo online dopo la sincronizzazione.'); return }
    setAiBusy(true)
    try {
      setAiResult(await askReview(sprint.id)); setAiOpen(true)
    } catch (cause) { report(cause instanceof Error ? cause.message : 'Assistente Review non disponibile') }
    finally { setAiBusy(false) }
  }
  return <section className="review-panel" aria-label="Sprint Review">
    <div className="heading"><div><p className="eyebrow">SPRINT REVIEW · BOZZA {draft ? `#${draft.revision}` : 'NUOVA'}</p><h2>Valuta lo Sprint</h2></div>
      <div className="actions"><button className="secondary" disabled={busy} onClick={() => void exitReview()}>Esci e riprendi dopo</button><button className="secondary" disabled={busy} onClick={() => void abandon()}>Abbandona bozza</button></div></div>
    <p role="status">{status.phase === 'online' ? 'Bozza sincronizzabile tra dispositivi.' : 'Dati locali: le decisioni e la chiusura restano in attesa di sincronizzazione.'} {saved && 'Conferma locale salvata.'}</p>
    {stale && <div className="warning" role="alert"><p>Goal, attività, stime, stati, tempo o KR sono cambiati. Aggiorna i dati e riconferma le decisioni prima di chiudere.</p>
      <button onClick={() => patch({ baseline, assessment: sprint.goal?.trim() ? null : 'undefined', rationale: '',
        decisions: Object.fromEntries(Object.entries(content.decisions).filter(([id]) => incomplete.some(item => item.id === id)).map(([id, decision]) => [id, { ...decision, confirmed: false }])),
        adaptations: content.adaptations.map(item => ({ ...item, confirmed: false })) })}>Aggiorna dati e riconferma</button></div>}
    <nav className="review-steps" aria-label="Fasi della Review">{['Risultati','Goal','Strategia','Residuo','Adattamenti','Conferma'].map((label,index) =>
      <button type="button" key={label} className={step === index ? '' : 'secondary'} onClick={() => index===3 ? openResidual(true) : setStep(index)}>{index+1}. {label}</button>)}</nav>
    {step === 0 && <section><h3>Risultati della composizione corrente</h3><p>{initialPlan ? 'Confronto con il piano iniziale conservato all’attivazione.' : 'Piano iniziale non disponibile per questo Sprint storico. I risultati saranno congelati alla chiusura.'}</p>
      {initialPlan && <div className="planning-item"><h4>Baseline iniziale immutabile</h4><p>Goal: {String(initialPlan.snapshot.goal ?? '—')} · Capacità iniziale {String(initialPlan.snapshot.capacity_minutes)} minuti e {String(initialPlan.snapshot.capacity_sp)} SP.</p>
        <p>Attività iniziali: {((initialPlan.snapshot.activities ?? []) as Activity[]).map(item => item.title).join(', ') || 'nessuna'}.</p>
        <p>Aggiunte: {entries.filter(item => !((initialPlan.snapshot.activities ?? []) as Activity[]).some(initial => initial.id===item.id)).map(item => item.title).join(', ') || 'nessuna'}.
          Rimosse: {((initialPlan.snapshot.activities ?? []) as Activity[]).filter(item => !entries.some(entry => entry.id===item.id)).map(item => item.title).join(', ') || 'nessuna'}.</p>
        <p>SP iniziali: {((initialPlan.snapshot.activities ?? []) as Activity[]).filter(item => item.type==='story').reduce((sum,item) => sum+(item.estimate_points ?? 0),0)}; SP finali pianificati: {metrics.planned_sp}; SP Done: {metrics.completed_sp}.</p>
        <p>Ripianificazioni: {replans.length ? replans.map(item => `${item.remaining_minutes} minuti residui (${item.source})`).join(' · ') : 'nessuna'}.</p></div>}
      <p><strong>Goal:</strong> {sprint.goal || 'Non definito'} · {sprint.starts_on} → {sprint.ends_on}</p>
      <div className="metrics"><div>Capacità ore<strong>{formatHours(metrics.capacity_minutes)} h</strong></div><div>Tempo effettivo<strong>{formatDuration(metrics.actual_seconds)}</strong></div>
        <div>Capacità SP<strong>{metrics.capacity_sp}</strong></div><div>SP pianificati<strong>{metrics.planned_sp}</strong></div><div>SP completati<strong>{metrics.completed_sp}</strong></div>
        <div>Attività Done<strong>{metrics.completed_count}/{metrics.total_count}</strong></div></div>
      {(['story','task','subtask'] as const).map(type => <div key={type}><h4>{type === 'story' ? 'User Story' : type === 'task' ? 'Task' : 'Subtask'}</h4>
        <ul>{entries.filter(item => item.type === type).map(item => <li key={item.id}>{item.title} · {statusLabels[item.status]} · {type === 'story' ? `${item.estimate_points ?? '—'} SP` : item.estimate_minutes === null ? 'Senza stima' : formatEstimateMinutes(item.estimate_minutes)}{item.parent_id && ` · Story ${entries.find(parent => parent.id === item.parent_id)?.title ?? 'non nello Sprint'}`}{snapshot.activities.find(activity => activity.id === item.id)?.due_date && <> · <ActivityDueDate date={snapshot.activities.find(activity => activity.id === item.id)?.due_date}/></>}</li>)}</ul></div>)}
      <button onClick={() => setStep(1)}>Continua</button></section>}
    {step === 1 && <section><h3>Valutazione manuale del Goal</h3><p>{sprint.goal || 'Nessun Goal definito'}</p>
      {sprint.goal?.trim() ? <><label>Esito scelto da te<select value={content.assessment ?? ''} onChange={event => patch({ assessment: event.target.value as ReviewContent['assessment'] })}>
        <option value="">Scegli</option><option value="achieved">Raggiunto</option><option value="partial">Parzialmente raggiunto</option><option value="not_achieved">Non raggiunto</option></select></label>
        <label>Motivazione manuale<textarea value={content.rationale} onChange={event => patch({ rationale: event.target.value })}/></label></>
        : <><p>Esito: Non definito.</p><label>Nota facoltativa<textarea value={content.rationale} onChange={event => patch({ rationale: event.target.value })}/></label></>}
      <button onClick={() => setStep(2)}>Continua</button></section>}
    {step === 2 && <section><h3>Contributo strategico osservato</h3><p>I valori KR sono quelli disponibili ora. La Review non attribuisce da sola avanzamento allo Sprint e non modifica i KR.</p>
      {strategic.length ? strategic.map(row => <article className="review-item" key={row.kr.id}><strong>{row.objective.title} · {row.kr.title}</strong>
        <p>{row.kr.year} Q{row.kr.quarter} · Valore: {row.kr.current_value ?? 'Non disponibile'} · Target: {row.kr.target ?? 'Non disponibile'} · Progresso: {progressText(row.kr)}</p><p>Attività: {row.activities.map(item => item.title).join(', ')}</p></article>) : <p>Nessun KR collegato.</p>}
      <button onClick={() => openResidual()}>Continua</button></section>}
    {step === 3 && <section><h3>Attività incomplete ({incomplete.filter(item => content.decisions[item.id]?.confirmed).length}/{incomplete.length})</h3>
      {incomplete.length === 0 ? <p>Nessuna attività incompleta.</p> : incomplete.map((entry,index) => index === Math.min(itemIndex, incomplete.length - 1) ? <article className="review-item" key={entry.id}>
        <h4>{entry.title}</h4><p>{entry.type} · {statusLabels[entry.status]}{entry.parent_id && ` · Figlio di ${entries.find(item => item.id === entry.parent_id)?.title ?? 'Story'}`}</p>
        <ActivityDueDate date={snapshot.activities.find(item => item.id === entry.id)?.due_date}/>
        <p>Decisione: {content.decisions[entry.id]?.confirmed ? content.decisions[entry.id].action : 'Da confermare'}</p>
        {content.decisions[entry.id]?.action === 'refine' && content.decisions[entry.id].confirmed && <p>Rifinitura proposta: {JSON.stringify(content.decisions[entry.id].fields)}</p>}
        {editor?.kind === 'update' && editor.activity?.id === entry.id ? <ActivityFields activity={editor.activity} activities={snapshot.activities}
          onCancel={() => setEditor(null)} onConfirm={fields => { decide(entry.id,'refine',fields); setEditor(null) }}/>
          : <div className="actions"><button onClick={() => decide(entry.id,'keep')}>Mantieni</button><button onClick={() => setEditor({ kind:'update', activity: snapshot.activities.find(item => item.id === entry.id) })}>Rifinisci</button><button onClick={() => decide(entry.id,'archive')}>Archivia</button></div>}
        <div className="actions"><button className="secondary" disabled={index === 0} onClick={() => setItemIndex(index-1)}>Precedente</button>
          <button className="secondary" disabled={index === incomplete.length-1} onClick={() => setItemIndex(index+1)}>Successiva</button></div>
      </article> : null)}
      <button onClick={() => setStep(4)}>Continua</button></section>}
    {step === 4 && <section><h3>Adattamenti Product Backlog</h3><p>Ogni adattamento resta in bozza fino alla finalizzazione. Nuove attività saranno To Do nel backlog, senza pianificazione automatica.</p>
      <button onClick={() => setEditor({ kind:'new' })}>+ Nuova Story, Task o Subtask</button>
      {editor?.kind === 'new' && <ActivityFields key={editor.initial?.title ?? 'new'} create initial={editor.initial} activities={snapshot.activities} onCancel={() => setEditor(null)} onConfirm={fields => addAdaptation({ id: crypto.randomUUID(), kind:'create', fields, confirmed:true })}/>}
      <label>Modifica o archivia un’altra attività<select value="" onChange={event => { const activity = snapshot.activities.find(item => item.id === event.target.value); if (activity) setEditor({ kind:'update', activity }) }}>
        <option value="">Scegli</option>{snapshot.activities.filter(item => !item.archived_at && !incomplete.some(entry => entry.id === item.id)).map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      {editor?.kind === 'update' && editor.activity && !incomplete.some(entry => entry.id === editor.activity?.id) && <div><ActivityFields key={editor.activity.id+String(editor.initial?.title ?? '')} activity={editor.activity} fullEdit initial={editor.initial} activities={snapshot.activities} onCancel={() => setEditor(null)}
        onConfirm={fields => addAdaptation({ id: crypto.randomUUID(), kind:'update', activity_id:editor.activity?.id, fields, confirmed:true })}/>
        <button className="secondary" onClick={() => { if (window.confirm(`Archiviare “${editor.activity?.title}” alla chiusura?`)) addAdaptation({ id: crypto.randomUUID(), kind:'archive', activity_id:editor.activity?.id, confirmed:true }) }}>Archivia nella bozza</button></div>}
      <ul>{content.adaptations.map(item => <li key={item.id}>{item.kind} · {item.fields?.title ?? snapshot.activities.find(activity => activity.id === item.activity_id)?.title} · {item.confirmed ? 'confermato' : 'da riconfermare'}
        {!item.confirmed && <button className="secondary" onClick={() => {
          if (window.confirm('Hai verificato i dati aggiornati? Riconfermare questo adattamento nella bozza?')) patch({adaptations:content.adaptations.map(adaptation => adaptation.id === item.id ? {...adaptation,confirmed:true} : adaptation)})
        }}>Riconferma</button>}
        <button className="quiet" onClick={() => patch({ adaptations: content.adaptations.filter(adaptation => adaptation.id !== item.id) })}>Rimuovi dalla bozza</button></li>)}</ul>
      <button className="secondary" disabled={status.phase !== 'online' || aiBusy} onClick={() => void askAi()}>{aiBusy ? 'Analisi…' : 'Chiedi supporto AI'}</button>
      {aiOpen && aiResult && <div><h4>Riflessioni AI</h4>{aiResult.reflections.map((text,index) => <p key={index}>{text}</p>)}
        {aiResult.suggestions.map((suggestion,index) => <article className="review-item" key={index}><p>{suggestion.title} · {suggestion.description}</p>
          <button className="secondary" onClick={() => removeSuggestion(index)}>Rifiuta</button>
          <button className="secondary" onClick={() => acceptSuggestion(suggestion,index,true)}>Modifica</button>
          <button onClick={() => acceptSuggestion(suggestion,index,false)}>Accetta nella bozza</button></article>)}</div>}
      <button onClick={() => setStep(5)}>Riepilogo finale</button></section>}
    {step === 5 && <section><h3>Conferma finale</h3><p>{sprint.goal || 'Goal assente'} · {content.assessment ? assessmentLabels[content.assessment] : 'Esito da scegliere'} · {content.rationale || 'Nessuna motivazione'}</p>
      <p>Composizione corrente: {metrics.completed_count}/{metrics.total_count} Done, {metrics.completed_sp}/{metrics.planned_sp} SP; tempo {formatDuration(metrics.actual_seconds)}.</p>
      <ul>{incomplete.map(entry => <li key={entry.id}>{entry.title}: {content.decisions[entry.id]?.confirmed ? content.decisions[entry.id].action : 'decisione mancante'}</li>)}</ul>
      <p>Candidati al prossimo Planning: {incomplete.filter(entry => ['keep','refine'].includes(content.decisions[entry.id]?.action ?? '')).map(item => item.title).join(', ') || 'nessuno'}. Nessun carryover automatico.</p>
      <p>Archiviate alla chiusura: {incomplete.filter(entry => content.decisions[entry.id]?.action === 'archive').map(item => item.title).join(', ') || 'nessuna'}.</p>
      <h4>Adattamenti aggiuntivi ({content.adaptations.length})</h4>
      <ul>{content.adaptations.map(item => <li key={item.id}>{item.kind} · {item.fields?.title ?? snapshot.activities.find(activity => activity.id === item.activity_id)?.title ?? item.activity_id}
        {item.fields?.description && ` · ${item.fields.description}`}</li>)}</ul>
      <h4>KR osservati ({strategic.length})</h4><ul>{strategic.map(row => <li key={row.kr.id}>{row.objective.title} · {row.kr.title}: {row.kr.current_value ?? 'non disponibile'} · {progressText(row.kr)}</li>)}</ul>
      {issue && <p className="warning" role="alert">{issue}</p>}
      <div className="actions"><button className="secondary" onClick={() => openResidual(true)}>Rivedi decisioni</button><button disabled={busy || Boolean(issue)} onClick={() => void finish()}>{busy ? 'Salvataggio…' : 'Conferma Review e chiudi Sprint'}</button></div>
    </section>}
  </section>
}
