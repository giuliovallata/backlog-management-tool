import { useState, type FormEvent } from 'react'
import { saveActivity } from './api'
import { plannedSubtaskEstimateIssue } from './activityCreation'
import { parseHoursMinutes, priorities, priorityLabels, validateActivity, type Activity, type ActivityInput, type Priority } from './domain'

export default function SubtaskCreator({parent, inActiveSprint, ownerId, stories, refresh, onClose}: {
  parent: Activity; inActiveSprint: boolean; ownerId: string; stories: Activity[]; refresh: () => Promise<void>; onClose: () => void
}) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<Priority>('none')
  const [hours, setHours] = useState('')
  const [minutes, setMinutes] = useState('')
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const estimate = parseHoursMinutes(hours,minutes)
    if (estimate.error) { setError(estimate.error); return }
    const input:ActivityInput = {title,description,type:'subtask',parent_id:parent.id,priority,status:'todo',estimate_points:null,estimate_minutes:estimate.minutes,due_date:due || null}
    const issue=inActiveSprint && input.estimate_minutes === null ? plannedSubtaskEstimateIssue : validateActivity(input,stories)
    if (issue) {setError(issue);return}
    setBusy(true);setError('')
    try { await saveActivity(input, ownerId) }
    catch(cause) {setError(cause instanceof Error ? cause.message : 'Creazione Subtask non riuscita');setBusy(false);return}
    // The creation is already queued. Never offer a second creation if a refresh fails.
    try { await refresh() } catch { /* The next normal refresh will display the queued Subtask. */ } finally { onClose() }
  }
  return <form className="form subtask-create" onSubmit={submit}>
    <p>Collegato a <strong>{parent.title}</strong>. {inActiveSprint ? 'Il Subtask sarà aggiunto automaticamente allo Sprint Backlog in To Do. Inserisci una stima in ore o minuti.' : 'Il Subtask nasce in To Do nel Product Backlog.'} Eredita i Key Result della Story.</p>
    <label>Titolo *<input autoFocus required maxLength={200} value={title} onChange={event=>setTitle(event.target.value)}/></label>
    <label>Descrizione<textarea rows={4} value={description} onChange={event=>setDescription(event.target.value)}/></label>
    <label>Priorità<select value={priority} onChange={event=>setPriority(event.target.value as Priority)}>{priorities.map(value=><option key={value} value={value}>{priorityLabels[value]}</option>)}</select></label>
    <div className="estimate-fields"><label>Stima ore<input inputMode="numeric" value={hours} onChange={event=>setHours(event.target.value)}/></label><label>Stima minuti<input inputMode="numeric" value={minutes} onChange={event=>setMinutes(event.target.value)}/></label></div>
    <label>Scadenza<input type="date" value={due} onChange={event=>setDue(event.target.value)}/></label>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Annulla</button><button disabled={busy}>{busy?'Salvataggio…':'Crea Subtask'}</button></div>
  </form>
}
