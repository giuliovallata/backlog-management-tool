import ActivityDueDate from './ActivityDueDate'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { User } from '@supabase/supabase-js'
import { addSprintActivity, configured, createActivityWithKrs, deleteActivity, includeInProgress, listActivities, listSessions, listSprintActivities, listSprints, listStrategy, offlineClient, regularizeLegacyWip, removeSprintActivity, reorderActivities, reorderSubtasks, saveActivity, supabase, transitionActivity } from './api'
import type { SyncStatus } from './offline/client'
import { formatEstimateMinutes, formatStoryPoints, movedChildIds, movedIds, orderedChildren, parseHoursMinutes, parseStoryPoints, priorities, priorityLabels, sortActivities, statusLabels, typeLabels, validateActivity, type Activity, type ActivityInput, type ActivityType, type Priority, type Status } from './domain'
import SprintPanel from './SprintPanel'
import ConflictPanel from './ConflictPanel'
import AssistantPanel from './assistant/AssistantPanel'
import StrategicPanel from './StrategicPanel'
import ActivityStrategyLinks, { NewActivityKrPicker } from './ActivityStrategyLinks'
import { strategicReviewDue, emptyStrategy, type StrategySnapshot } from './strategy'
import { manualPlanningIssue, planningImpact } from './planning'
import { activatePwaUpdate, pwaUpdateAvailable } from './pwaUpdate'
import { entriesForSprint, formatDuration, productBacklogActivities, sessionSeconds, sprintMetrics, sprintState, storySeconds, type Sprint, type SprintActivity, type TimeSession } from './sprint'
import { version as appVersion } from '../package.json'
import { transitionConfirmation, useTransitionConfirmation } from './TransitionConfirmation'
import StrategicLabels from './StrategicLabels'
import RefinementPanel from './RefinementPanel'
import { descriptionSections, readyIssue } from './readiness'
import { useActivityDescription } from './activityDescription'
import { ActivityDescriptionFields } from './ActivityDescriptionFields'
import SubtaskCreator from './SubtaskCreator'
import ThemeToggle from './ThemeToggle'
import { useThemePreference } from './theme'
import { activeCandidates } from './review'
import { activeSprintForParent } from './activityCreation'

const blank: ActivityInput = { title: '', description: '', type: 'story', parent_id: null, priority: 'none', status: 'todo', estimate_points: null, estimate_minutes: null, due_date: null }
function AppInfo() { return <details className="app-info"><summary>Informazioni sull’app</summary><p>Versione {appVersion}</p></details> }

function Editor({ activity, stories, sessions, allActivities, strategy, ownerId, activeSprint, links, onClose, onSaved, onStatusChange, onMembershipChange, onArchive, backToStory = false }: { backToStory?: boolean; activity: Activity | null; stories: Activity[]; sessions: TimeSession[]; allActivities: Activity[]; strategy: StrategySnapshot; ownerId: string; activeSprint: Sprint | undefined; links: SprintActivity[]; onClose: () => void; onSaved: () => Promise<void>; onStatusChange: (activity: Activity, status: Status) => Promise<boolean>; onMembershipChange: (activity: Activity, action: 'add' | 'remove') => Promise<string>; onArchive: (activity: Activity) => Promise<boolean> }) {
  const [form, setForm] = useState<ActivityInput>(activity ? { title: activity.title, description: activity.description, type: activity.type, parent_id: activity.parent_id, priority: activity.priority, status: activity.status, estimate_points: activity.estimate_points, estimate_minutes: activity.estimate_minutes, due_date: activity.due_date } : blank)
  const description = useActivityDescription(form.description,form.type)
  const [creatingSubtask, setCreatingSubtask] = useState(false)
  const [childId, setChildId] = useState<string | null>(null)
  const [newKrIds,setNewKrIds]=useState<Set<string>>(new Set())
  const [krChanges,setKrChanges]=useState<Map<string,boolean>>(new Map())
  const [estimateHours, setEstimateHours] = useState(activity?.estimate_minutes === null || activity?.estimate_minutes === undefined ? '' : String(Math.floor(activity.estimate_minutes / 60)))
  const [estimateMinutePart, setEstimateMinutePart] = useState(activity?.estimate_minutes === null || activity?.estimate_minutes === undefined ? '' : String(activity.estimate_minutes % 60))
  const [hoursDirty, setHoursDirty] = useState(false)
  const [pointsText, setPointsText] = useState(formatStoryPoints(activity?.estimate_points ?? null))
  const [pointsDirty, setPointsDirty] = useState(false)
  const [error, setError] = useState('')
  const [membershipMessage, setMembershipMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(0)
  useEffect(() => {
    if (!activity || !sessions.some(session => !session.ended_at &&
      (session.activity_id === activity.id || (activity.type === 'story' && allActivities.some(child => child.parent_id === activity.id && child.id === session.activity_id))))) return
    const tick = () => setNow(Date.now())
    const first = window.setTimeout(tick, 0)
    const timer = window.setInterval(tick, 1000)
    return () => { window.clearTimeout(first); window.clearInterval(timer) }
  }, [activity, sessions, allActivities])
  const ownSessions = activity ? sessions.filter(session => session.activity_id === activity.id) : []
  const included = Boolean(activity && activeSprint && links.some(link => link.sprint_id === activeSprint.id && link.activity_id === activity.id))
  const newSubtaskInSprint = !activity && form.type === 'subtask' && Boolean(activeSprintForParent({activities:allActivities,sprints:activeSprint ? [activeSprint] : [],links},ownerId,form.parent_id))
  async function changeMembership() {
    if (!activity) return
    setBusy(true); setError(''); setMembershipMessage('')
    try { setMembershipMessage(await onMembershipChange(activity, included ? 'remove' : 'add')) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Pianificazione non riuscita') }
    finally { setBusy(false) }
  }
  async function archive() {
    if (!activity) return
    setBusy(true); setError('')
    try { if (await onArchive(activity)) onClose() }
    finally { setBusy(false) }
  }
  function patch(changes: Partial<ActivityInput>) { setForm(previous => ({ ...previous, ...changes })) }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if(busy)return
    const parsedHours = form.type === 'story'
      ? { minutes: null, error: null }
      : activity && !hoursDirty && form.type === activity.type
        ? { minutes: form.estimate_minutes, error: null }
        : parseHoursMinutes(estimateHours, estimateMinutePart)
    if (parsedHours.error) { setError(parsedHours.error); return }
    const parsedPoints = form.type !== 'story'
      ? { points: null, error: null }
      : activity && !pointsDirty && form.type === activity.type
        ? { points: form.estimate_points, error: null }
        : parseStoryPoints(pointsText)
    if (parsedPoints.error) { setError(parsedPoints.error); return }
    const input = { ...form, description: description.description, estimate_points: parsedPoints.points, estimate_minutes: parsedHours.minutes }
    const message = validateActivity(input, stories)
    if (message) { setError(message); return }
    setBusy(true); setError('')
    try {
      if (activity && input.status !== activity.status && !await onStatusChange(activity, input.status)) return
      if (!activity && newKrIds.size) await createActivityWithKrs(input,ownerId,[...newKrIds])
      else if(krChanges.size)await saveActivity(input,ownerId,activity?.id,krChanges)
      else await saveActivity(input,ownerId,activity?.id)
      // The write is durable locally. Do not retry creation if only a refresh fails.
      try { await onSaved() } finally { onClose() }
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Salvataggio non riuscito') }
    finally { setBusy(false) }
  }
  const selectedChild = childId ? allActivities.find(item => item.id === childId && item.parent_id === activity?.id && !item.archived_at) : undefined
  if (selectedChild) return <Editor key={selectedChild.id} activity={selectedChild} stories={stories} sessions={sessions} allActivities={allActivities} strategy={strategy} ownerId={ownerId} activeSprint={activeSprint} links={links} onClose={()=>setChildId(null)} onSaved={onSaved} onStatusChange={onStatusChange} onMembershipChange={onMembershipChange} onArchive={onArchive} backToStory/>
  if (creatingSubtask && activity) return <div className="overlay">
    <section className="sheet" role="dialog" aria-modal="true" aria-label="Nuovo Subtask">
      <header className="sheet-header"><h2>Nuovo Subtask</h2><button className="quiet" type="button" aria-label="Torna alla Story" onClick={()=>setCreatingSubtask(false)}>←</button></header>
      <SubtaskCreator parent={activity} inActiveSprint={included} ownerId={ownerId} stories={stories} refresh={onSaved} onClose={()=>setCreatingSubtask(false)}/>
    </section>
  </div>
  return <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose() }}>
    <section className="sheet" role="dialog" aria-modal="true" aria-label={activity ? 'Modifica attività' : 'Nuova attività'}>
      <header className="sheet-header"><h2>{activity ? 'Modifica attività' : 'Nuova attività'}</h2><button className="quiet" type="button" disabled={busy} onClick={onClose} aria-label={backToStory ? "Torna alla Story" : "Chiudi"}>{backToStory ? "←" : "✕"}</button></header>
      <form onSubmit={submit} className="form">
        <label>Titolo *<input autoFocus maxLength={200} required value={form.title} onChange={event => patch({ title: event.target.value })}/></label>
        <label>Tipo<select value={form.type} onChange={event => { const type = event.target.value as ActivityType; description.changeType(type); if(type==='subtask'){setNewKrIds(new Set());setKrChanges(new Map())} patch({ type, parent_id: null, estimate_points: null, estimate_minutes: null }); setEstimateHours(''); setEstimateMinutePart(''); setHoursDirty(true); setPointsText(''); setPointsDirty(true) }}>
          {Object.entries(typeLabels).map(([key, value]) => <option value={key} key={key}>{value}</option>)}</select></label>
        {form.type === 'subtask' && <label>User Story *<select required value={form.parent_id ?? ''} onChange={event => patch({ parent_id: event.target.value || null })}><option value="">Seleziona una story</option>{stories.map(story => <option key={story.id} value={story.id}>{story.title}</option>)}</select></label>}
        {!activity && form.type!=='subtask' && <NewActivityKrPicker strategy={strategy} ownerId={ownerId} selected={newKrIds} onChange={setNewKrIds} busy={busy}/>}
        {form.type==='subtask' && activity?.type!=='subtask' && <p>I Subtask ereditano i Key Result della Story selezionata.{newSubtaskInSprint && ' Il nuovo Subtask sarà incluso nello Sprint in To Do, Da rifinire se senza stima.'}</p>}
        {activity && (form.type!=='subtask' || activity.type==='subtask') && <ActivityStrategyLinks activity={activity} strategy={strategy} refresh={onSaved} inActiveSprint={included} changes={krChanges} setChanges={setKrChanges} formBusy={busy} onBusyChange={setBusy}/>}
        <ActivityDescriptionFields type={form.type} value={description}/>
        {activity && activity.type === 'story' && form.type === 'story' && !activity.archived_at && <section className="editor-subtasks"><h3>Subtask ({orderedChildren(allActivities,activity.id).length})</h3><button type="button" className="secondary" disabled={busy} onClick={()=>setCreatingSubtask(true)}>+ Aggiungi Subtask</button>{orderedChildren(allActivities,activity.id).map(child=><button type="button" className="secondary subtask-detail-link" key={child.id} disabled={busy} aria-label={`Apri dettaglio ${child.title}`} onClick={()=>setChildId(child.id)}><strong>{child.title}</strong><span>{statusLabels[child.status]} · {child.estimate_minutes === null ? "Da rifinire" : formatEstimateMinutes(child.estimate_minutes)}{child.due_date && <> · <ActivityDueDate date={child.due_date}/></>}</span></button>)}</section>}

        <div className="form-grid"><label>Priorità<select value={form.priority} onChange={event => patch({ priority: event.target.value as Priority })}>{priorities.map(priority => <option value={priority} key={priority}>{priorityLabels[priority]}</option>)}</select></label>
        <label>Stato<select disabled={!activity} value={form.status} onChange={event => patch({ status: event.target.value as Status })}>{Object.entries(statusLabels).map(([key, value]) => <option value={key} key={key}>{value}</option>)}</select>{!activity && <small>Le nuove attività iniziano in To Do.</small>}</label></div>
        <div className="form-grid">{form.type === 'story'
          ? <label>Stima (SP)<input type="text" inputMode="decimal" placeholder="Es. 5 o 5,5" value={pointsText} onChange={event => { setPointsText(event.target.value); setPointsDirty(true) }}/></label>
          : <div className="estimate-fields"><label>Stima ore<input type="text" inputMode="numeric" placeholder="0" value={estimateHours} onChange={event => { setEstimateHours(event.target.value); setHoursDirty(true) }}/></label><label>Stima minuti<input type="text" inputMode="numeric" placeholder="50" value={estimateMinutePart} onChange={event => { setEstimateMinutePart(event.target.value); setHoursDirty(true) }}/></label><small>{newSubtaskInSprint ? 'Facoltativa; il Subtask viene incluso nello Sprint anche senza stima.' : 'Facoltativa alla creazione; ore e minuti interi, senza arrotondamenti.'}</small></div>}
        <label>Scadenza<input type="date" value={form.due_date ?? ''} onChange={event => patch({ due_date: event.target.value || null })}/></label></div>
        {activity && <section className="editor-sessions"><h3>Tempo registrato</h3><p>Tempo diretto {formatDuration(ownSessions.reduce((sum, session) => sum + sessionSeconds(session, now), 0))}</p>{activity.type === 'story' && <p>Story e Subtask {formatDuration(storySeconds(activity.id, allActivities, sessions, now))}</p>}
          <details><summary>Sessioni precedenti ({ownSessions.length})</summary>{ownSessions.length === 0 ? <p>Nessuna sessione registrata.</p> : <ul>{ownSessions.map(session => <li key={session.id}>{new Date(session.started_at).toLocaleString('it-IT')} → {session.ended_at ? new Date(session.ended_at).toLocaleString('it-IT') : 'in corso'} · {formatDuration(sessionSeconds(session, now))}</li>)}</ul>}</details>
        </section>}
        <section className="editor-membership"><h3>Sprint attivo</h3>
          {!activity ? <p>Salva l’attività prima di pianificarla.</p> : activity.archived_at ? <p>Attività archiviata: appartenenza non modificabile.</p> : !activeSprint ? <p>Nessuno Sprint attivo. Creane o attivane uno prima di pianificare.</p> : <><p>{included ? 'Attività presente nello Sprint attivo.' : 'Attività fuori dallo Sprint attivo.'} L’azione usa la stima già salvata; salva prima eventuali modifiche.</p>
            <button type="button" className="secondary" disabled={busy} onClick={() => void changeMembership()}>{included ? 'Rimuovi dallo Sprint' : 'Aggiungi allo Sprint'}</button></>}
          {membershipMessage && <p role="status">{membershipMessage}</p>}
        </section>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Annulla</button><button disabled={busy}>{busy ? 'Salvataggio…' : 'Salva'}</button></div>
      </form>
      {activity && !activity.archived_at && <div className="editor-archive"><button type="button" className="secondary danger" disabled={busy} onClick={() => void archive()}>Archivia attività</button></div>}
    </section>
  </div>
}

export default function App() {
  const theme = useThemePreference()
  const { request: requestTransitionConfirmation, dialog: transitionDialog } = useTransitionConfirmation()
  const transitionPending=useRef(false)
  const [user, setUser] = useState<User | null>(null)
  const [checking, setChecking] = useState(configured)
  const [items, setItems] = useState<Activity[]>([])
  const [sprints, setSprints] = useState<Sprint[]>([])
  const [links, setLinks] = useState<SprintActivity[]>([])
  const [sessions, setSessions] = useState<TimeSession[]>([])
  const [strategy, setStrategy] = useState<StrategySnapshot>(emptyStrategy)
  const [view, setView] = useState<'product' | 'sprint' | 'strategy' | 'history'>('sprint')
  const [strategyNodeId, setStrategyNodeId] = useState<string | null>(null)
  const [refinementOpen, setRefinementOpen] = useState(false)
  const [refinementDirty, setRefinementDirty] = useState(false)
  const [backlogFilter, setBacklogFilter] = useState<'all' | 'story' | 'task'>('all')
  const [expandedStories, setExpandedStories] = useState<string[]>([])
  const [legacyChoice, setLegacyChoice] = useState('')
  const [editor, setEditor] = useState<Activity | 'new' | null>(null)
  const [error, setError] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loginBusy, setLoginBusy] = useState(false)
  const [onlineHint, setOnlineHint] = useState(() => navigator.onLine)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [assistantWorking, setAssistantWorking] = useState(false)
  const [pwaAvailable, setPwaAvailable] = useState(pwaUpdateAvailable)
  const [pwaDismissed, setPwaDismissed] = useState(false)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => offlineClient?.status() ?? { phase: 'locked', pending: 0, conflicts: 0, lastSyncAt: null, message: null, initialized: false })
  const refreshSequence = useRef(0)
  useEffect(() => {
    const update = () => setOnlineHint(navigator.onLine)
    window.addEventListener('online', update); window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) }
  }, [])
  useEffect(() => {
    const available = () => { setPwaAvailable(true); setPwaDismissed(false) }
    window.addEventListener('pwa-update-available',available)
    return () => window.removeEventListener('pwa-update-available',available)
  }, [])

  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current
    const [activities, nextSprints, nextLinks, nextSessions, nextStrategy] = await Promise.all([listActivities(), listSprints(), listSprintActivities(), listSessions(), listStrategy()])
    if (sequence !== refreshSequence.current) return
    setItems(sortActivities(activities)); setSprints(nextSprints); setLinks(nextLinks); setSessions(nextSessions); setStrategy(nextStrategy)
  }, [])
  useEffect(() => {
    if (!supabase || !offlineClient) return
    const client = supabase
    const local = offlineClient
    let active = true
    async function check(next: User | null) {
      if (!active) return
      if (next) {
        try { await local.open(next.id); if (active) setUser(next) }
        catch (cause) {
          const message = cause instanceof Error ? cause.message : 'Accesso non disponibile'
          if (/non (?:è )?autorizzato/i.test(message)) { await client.auth.signOut({ scope: 'local' }); local.lock() }
          if (active) setError(message)
        }
      } else { setUser(null); setItems([]) }
      if (active) setChecking(false)
    }
    void client.auth.getSession().then(({ data }) => {
      const session = data.session
      void check(session && session.expires_at && session.expires_at * 1000 > Date.now() ? session.user : null)
    }).catch(() => { if (active) setChecking(false) })
    const { data: subscription } = client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') { local.lock(); void check(null) }
    })
    return () => { active = false; subscription.subscription.unsubscribe() }
  }, [])
  // The fetch resolves asynchronously before it updates the activity list.
  useEffect(() => { if (user) void refresh().catch(cause => setError(cause instanceof Error ? cause.message : 'Caricamento non riuscito')) }, [user, refresh])
  useEffect(() => {
    if (!user || !offlineClient) return
    const local = offlineClient
    const update = () => {
      const status = local.status()
      setSyncStatus(status)
      if (status.phase === 'locked') { setUser(null); setItems([]); local.lock() }
      else void refresh()
    }
    const unsubscribe = local.subscribe(update)
    update()
    const reconnect = () => { void local.sync() }
    const offline = () => { void local.sync() }
    window.addEventListener('online', reconnect)
    window.addEventListener('offline', offline)
    const timer = window.setInterval(reconnect, 10000)
    return () => { unsubscribe(); window.removeEventListener('online', reconnect); window.removeEventListener('offline', offline); window.clearInterval(timer) }
  }, [user, refresh])

  async function login(event: FormEvent) {
    event.preventDefault(); if (!supabase) return
    setLoginBusy(true); setError('')
    const { data, error: loginError } = await supabase.auth.signInWithPassword({ email, password })
    if (loginError) setError('Accesso non riuscito. Controlla email e password.')
    else if (data.user) {
      try { await offlineClient?.open(data.user.id); setUser(data.user) }
      catch (cause) {
        const message = cause instanceof Error ? cause.message : 'Accesso non disponibile'
        if (/non (?:è )?autorizzato/i.test(message)) { await supabase.auth.signOut({ scope: 'local' }); offlineClient?.lock() }
        setError(message)
      }
    }
    setLoginBusy(false)
  }
  async function remove(item: Activity): Promise<boolean> {
    if (items.some(child => child.parent_id === item.id && !child.archived_at)) { setError('Archivia prima i Subtask di questa User Story.'); return false }
    if (!window.confirm(`Archiviare “${item.title}”? Resterà nello storico degli Sprint.`)) return false
    setBusyId(item.id); setError('')
    try { await deleteActivity(item.id); await refresh(); return true }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Archiviazione non riuscita'); return false }
    finally { setBusyId(null) }
  }
  async function move(item: Activity, direction: -1 | 1, displayedSiblings: Activity[]) {
    const ids = item.type === 'subtask' ? movedChildIds(items, item, direction) : movedIds(items, item, direction, new Set(displayedSiblings.map(sibling => sibling.id)))
    if (!ids) return
    setBusyId(item.id); setError('')
    try { if (item.type === 'subtask') await reorderSubtasks(item.parent_id as string, ids); else await reorderActivities(item.priority, ids); await refresh() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Riordinamento non riuscito') }
    finally { setBusyId(null) }
  }
  async function changeStatus(item: Activity, status: Status): Promise<boolean> {
    if (item.status === status) return true
    if (transitionPending.current) return false
    transitionPending.current=true
    setError('')
    try {
      let result = await transitionActivity(item.id, status)
      if (result.requires_confirmation) {
        const prompt = transitionConfirmation(result, item)
        if (!await requestTransitionConfirmation(prompt.title, prompt.message)) { await refresh(); return false }
        result = await transitionActivity(item.id, status, Boolean(result.current_id), result.current_id ?? null, Boolean(result.requires_inclusion), result.sprint_id ?? null)
      }
      if (result.changed) await refresh()
      return true
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Cambio stato non riuscito'); await refresh().catch(() => undefined); return false }
    finally { transitionPending.current=false }
  }
  async function regularize() {
    const active = sprints.find(sprint => sprint.lifecycle_state === 'active' || !sprint.lifecycle_state && !sprint.closed_at)
    if (!active || legacyChoice && !legacy.some(item => item.id === legacyChoice) || legacy.some(item => !links.some(link => link.sprint_id === active?.id && link.activity_id === item.id))) {
      setError('Crea o attiva uno Sprint e includi esplicitamente tutte le attività precedenti prima di regolarizzarle.'); setView('sprint'); return
    }
    if (!window.confirm(legacyChoice ? 'Riprendere questa attività da ora e riportare le altre a To Do? Non verrà aggiunto tempo retroattivo.' : 'Riportare tutte le attività precedenti a To Do senza aggiungere tempo?')) return
    try { await regularizeLegacyWip(legacyChoice || null); await refresh() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Regolarizzazione non riuscita') }
  }
  async function includeCurrent(item: Activity) {
    if (item.type === 'story') { const issue = readyIssue(item); if (issue) { setError(issue); return } }
    const active = sprints.find(sprint => sprint.lifecycle_state === 'active' || !sprint.lifecycle_state && !sprint.closed_at)
    if (!active) { setError('Crea o attiva uno Sprint prima di includere l’attività In Progress.'); setView('sprint'); return }
    if (!window.confirm(`Includere “${item.title}” nello Sprint attivo senza fermare il timer o cambiare lo stato? ${item.type === 'subtask' ? 'Il Subtask non aumenta ore o SP pianificati.' : 'La capacità pianificata potrebbe aumentare.'}`)) return
    try { await includeInProgress(active.id, item.id); await refresh() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Inclusione non riuscita') }
  }
  async function changeMembership(item: Activity, action: 'add' | 'remove'): Promise<string> {
    const snapshot = offlineClient?.snapshot() ?? { activities: items, sprints, links, sessions }
    const active = snapshot.sprints.find(sprint => sprintState(sprint) === 'active')
    if (!active) throw new Error('Crea o attiva uno Sprint prima di pianificare.')
    const current = snapshot.activities.find(activity => activity.id === item.id)
    if (!current) throw new Error('Attività non più disponibile.')
    const planned = new Set(snapshot.links.filter(link => link.sprint_id === active.id).map(link => link.activity_id))
    if (action === 'add') {
      const issue = manualPlanningIssue(current, active, planned)
      if (issue) throw new Error(issue)
      const metrics = sprintMetrics(active, entriesForSprint(active, snapshot.links, snapshot.activities), snapshot.sessions)
      const impact = planningImpact([current], metrics)
      const summary = current.type === 'story' ? `+${impact.addedSp} SP` : current.type === 'task' ? `+${impact.addedMinutes} minuti di Task indipendenti` : 'il Subtask non aumenta SP o ore dei Task indipendenti'
      if (!window.confirm(`Aggiungere “${current.title}” allo Sprint attivo?${current.type === "story" ? " Tutti i Subtask non archiviati saranno inclusi." : ""} ${summary}. Totali ${impact.plannedSp}/${active.capacity_sp} SP e ${impact.taskMinutes}/${active.capacity_minutes} minuti.${impact.exceeds ? ' La capacità viene superata: confermi?' : ''}`)) return 'Aggiunta annullata. Nessuna modifica applicata.'
      await addSprintActivity(active.id, current.id)
    } else {
      if (!planned.has(current.id)) throw new Error('Attività non presente nello Sprint attivo.')
      if (current.status === 'in_progress') throw new Error('Cambia prima lo stato dell’attività In Progress per rimuoverla.')
      if (current.type === 'story' && snapshot.links.some(link => link.sprint_id === active.id && snapshot.activities.some(child => child.id === link.activity_id && child.parent_id === current.id))) throw new Error('Rimuovi prima i Subtask di questa Story.')
      if (!window.confirm(`Rimuovere “${current.title}” dallo Sprint attivo? ${current.type === 'subtask' ? 'Il Subtask resta nella Story e può essere ripianificato.' : 'L’attività torna nel Product Backlog.'} Lo storico non cambia.`)) return 'Rimozione annullata. Nessuna modifica applicata.'
      await removeSprintActivity(active.id, current.id)
    }
    await refresh()
    return 'Operazione registrata localmente; attendi la conferma della sincronizzazione.'
  }
  if (!configured) return <main className="center"><h1>Configurazione necessaria</h1><p>Imposta VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY (oppure la chiave anon legacy). Consulta il README.</p></main>
  if (checking) return <main className="center">Verifica accesso…</main>
  if (!user) return <main className="center"><div className="login"><div className="eyebrow">BACKLOG PERSONALE</div><h1>Accedi</h1><p>Usa l’account autorizzato per visualizzare le tue attività.</p>{!onlineHint && <p>Per il primo accesso o una sessione scaduta serve la connessione. I dati locali degli account già inizializzati restano conservati fino a una nuova autenticazione con lo stesso account.</p>}<form onSubmit={login}><label>Email<input type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)}/></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)}/></label>{error && <p className="error" role="alert">{error}</p>}<button disabled={loginBusy || !onlineHint}>{loginBusy ? 'Accesso…' : 'Accedi'}</button></form><ThemeToggle {...theme}/><AppInfo/></div></main>
  const visible = items.filter(item => !item.archived_at)
  const stories = visible.filter(item => item.type === 'story')
  const legacy = visible.filter(item => item.legacy_wip)
  const backlog = productBacklogActivities(items, sprints, links)
  const backlogRoots = backlog.filter(item => item.type !== 'subtask')
  const topLevel = backlogRoots.filter(item => backlogFilter === 'all' || item.type === backlogFilter)
  function navigate(next: 'product' | 'sprint' | 'strategy' | 'history') {
    if (refinementOpen && refinementDirty && !window.confirm('La bozza di Refinement contiene modifiche non salvate. Uscire e scartarle?')) return
    setRefinementOpen(false); setRefinementDirty(false); setStrategyNodeId(null); setView(next)
  }
  function backlogCard(item: Activity, index: number, siblings: Activity[]) {
    const children = item.type === 'story' ? orderedChildren(backlog, item.id) : []
    const expanded = expandedStories.includes(item.id)
    const candidate = activeCandidates(offlineClient?.snapshot?.() ?? { activities:items, sprints, links, sessions }).find(row => row.activity_id === item.id)
    const sourceSprint = candidate ? sprints.find(sprint => sprint.id === candidate.sprint_id) : null
    const retroImprovement=offlineClient?.snapshot?.()?.retroImprovements?.find(row=>row.id===item.id)
    return <article className="card" key={item.id}>
      <div className="card-row"><button type="button" className="card-open" aria-label={`Apri dettaglio ${item.title}`} onClick={() => setEditor(item)}>
        <span className="badges"><span>{typeLabels[item.type]}</span>{item.type === 'story' && <span className={readyIssue(item) ? 'not-ready-badge' : 'ready-badge'}>{readyIssue(item) ? 'Da rifinire' : 'Ready'}</span>}{item.status !== 'todo' && <span>{statusLabels[item.status]}</span>}{item.estimate_points !== null && <span>{item.estimate_points} SP</span>}{item.estimate_minutes !== null && <span>{formatEstimateMinutes(item.estimate_minutes)}</span>}{candidate && <span className="carryover-badge">Candidato Planning · {sourceSprint?.goal || sourceSprint?.starts_on || 'Sprint precedente'}</span>}{retroImprovement&&<span className="carryover-badge">Miglioramento Retro · Sprint {sprints.find(row=>row.id===retroImprovement.source_sprint_id)?.starts_on??retroImprovement.source_sprint_id}</span>}</span>
        <span className="card-title" role="heading" aria-level={3}>{item.title}</span><ActivityDueDate date={item.due_date}/><StrategicLabels activity={item} strategy={strategy}/>
        {(item.type === 'story' ? descriptionSections(item.description).summary : item.description) && <span className="description">{item.type === 'story' ? descriptionSections(item.description).summary : item.description}</span>}
      </button><div className="card-actions">
        {item.type === 'story' && children.length > 0 && <button type="button" className="quiet story-toggle" aria-label={`${expanded ? 'Comprimi' : 'Espandi'} ${item.title}`} aria-expanded={expanded} onClick={() => setExpandedStories(previous => expanded ? previous.filter(id => id !== item.id) : [...previous, item.id])}>{expanded ? '▾' : '▸'} {children.length}</button>}
        <button type="button" className="quiet" aria-label={`Sposta su ${item.title}`} disabled={busyId !== null || index === 0} onClick={() => void move(item, -1, siblings)}>↑</button>
        <button type="button" className="quiet" aria-label={`Sposta giù ${item.title}`} disabled={busyId !== null || index === siblings.length - 1} onClick={() => void move(item, 1, siblings)}>↓</button>
      </div></div>
      {expanded && children.length > 0 && <div className="subtask-list">{children.map((child, childIndex) => backlogCard(child, childIndex, children))}</div>}
    </article>
  }
  return <div className="app"><header className="topbar"><div><div className="eyebrow">WORKSPACE PERSONALE</div><strong>Backlog Management Tool</strong></div><nav aria-label="Sezioni"><button className={view === 'sprint' ? '' : 'quiet'} onClick={() => navigate('sprint')}>Sprint Backlog</button><button className={view === 'product' ? '' : 'quiet'} onClick={() => navigate('product')}>Product Backlog</button><button className={view === 'strategy' ? '' : 'quiet'} onClick={() => navigate('strategy')}>Obiettivi</button><button className={view === 'history' ? '' : 'quiet'} onClick={() => navigate('history')}>Storico</button></nav><button onClick={() => setAssistantOpen(true)}>Assistente AI</button><ThemeToggle {...theme}/><button className="secondary" onClick={() => { if (refinementOpen && refinementDirty && !window.confirm('La bozza di Refinement contiene modifiche non salvate. Uscire e scartarle?')) return; if (syncStatus.pending && !window.confirm(`${syncStatus.pending} modifiche non sono ancora sincronizzate. Uscire comunque? Restano sul dispositivo per questo account.`)) return; void supabase?.auth.signOut({ scope: 'local' }).finally(() => { offlineClient?.lock(); setUser(null); setItems([]); setAssistantOpen(false) }) }}>Esci</button></header>
    {pwaAvailable && <div className="update-banner" role="status">Nuova versione disponibile. {pwaDismissed ? <button className="quiet" onClick={() => setPwaDismissed(false)}>Mostra aggiornamento</button> : <><button disabled={Boolean(editor) || assistantOpen || assistantWorking || busyId!==null || syncStatus.phase==='syncing' || refinementDirty} onClick={() => void activatePwaUpdate().catch(cause => setError(cause instanceof Error ? cause.message : 'Aggiornamento non riuscito'))}>Aggiorna ora</button><button className="quiet" onClick={() => setPwaDismissed(true)}>Più tardi</button>{(editor || assistantOpen || assistantWorking || busyId!==null || syncStatus.phase==='syncing' || refinementDirty) && <span>Concludi l’attività in corso prima di aggiornare.</span>}</>}</div>}
    <div className="sync-indicator" role="status">{syncStatus.phase === 'syncing' ? 'Sincronizzazione in corso' : syncStatus.phase === 'offline' ? 'Offline' : syncStatus.phase === 'conflict' ? 'Conflitto da risolvere' : syncStatus.phase === 'error' ? 'Errore di sincronizzazione' : 'Online'}{syncStatus.pending > 0 && ` · ${syncStatus.pending} in attesa`}{syncStatus.lastSyncAt && ` · ultimo sync ${new Date(syncStatus.lastSyncAt).toLocaleString('it-IT')}`}{syncStatus.message && ` · ${syncStatus.message}`}</div>
    {view !== "strategy" && strategy.nodes.some(node => !node.archived_at && strategicReviewDue(node)) && <div className="update-banner" role="status">Revisione semestrale da effettuare. <button className="quiet" onClick={()=>navigate("strategy")}>Rivedi valori e visione</button></div>}
    {offlineClient && <ConflictPanel client={offlineClient} report={setError} requestTransitionConfirmation={requestTransitionConfirmation}/>}
    {error && <div className="global-error error banner" role="alert">{error} <button className="quiet" onClick={() => setError('')}>Chiudi</button></div>}
    {items.filter(item => item.status === 'in_progress' && !item.archived_at && !links.some(link => sprints.some(sprint => sprint.id === link.sprint_id && (sprint.lifecycle_state === 'active' || !sprint.lifecycle_state && !sprint.closed_at)) && link.activity_id === item.id)).map(item => <section key={item.id} className="legacy-banner"><h2>Attività In Progress fuori Sprint: {item.title}</h2><p>Regolarizza esplicitamente l’appartenenza allo Sprint. I tempi già registrati restano invariati.</p><button onClick={() => void includeCurrent(item)}>Includi nello Sprint attivo</button></section>)}
    {legacy.length > 0 && <section className="legacy-banner"><h2>Regolarizza le attività In Progress precedenti</h2><p>Non esistono sessioni per il tempo precedente. Includi prima tutte le attività nello Sprint attivo, poi scegli una sola attività da riprendere da ora oppure fermale tutte. Fino alla conferma non possono partire nuovi timer.</p><div className="legacy-actions"><select aria-label="Attività da riprendere" value={legacyChoice} onChange={event => setLegacyChoice(event.target.value)}><option value="">Ferma tutte, torna a To Do</option>{legacy.map(item => <option key={item.id} value={item.id}>Riprendi {item.title}</option>)}</select><button onClick={() => void regularize()}>Conferma regolarizzazione</button></div></section>}
    {view === 'product' && refinementOpen ? <RefinementPanel activities={items} strategy={strategy} ownerId={user.id} links={links} activeSprintId={sprints.find(sprint => sprintState(sprint) === 'active')?.id ?? null} syncStatus={syncStatus} refresh={refresh} onExit={() => navigate('product')} onDirtyChange={setRefinementDirty}/> : view === 'product' ? <main className="content"><div className="heading"><div><p className="eyebrow">PRODUCT BACKLOG</p><h1>Le tue attività</h1><p>Attività fuori dallo Sprint attivo, ordinate per priorità.</p></div><div className="actions"><button className="secondary" onClick={() => setRefinementOpen(true)}>Refinement</button><button onClick={() => setEditor('new')}>+ Nuova attività</button></div></div>
      <label>Filtro attività<select value={backlogFilter} onChange={event => setBacklogFilter(event.target.value as 'all' | 'story' | 'task')}><option value="all">Tutte</option><option value="story">User Story</option><option value="task">Task</option></select></label>
      {topLevel.length === 0 && <div className="empty"><h2>{backlogRoots.length ? 'Nessuna attività per questo filtro' : 'Il Product Backlog è vuoto'}</h2><p>{backlogRoots.length ? <button className="quiet" onClick={() => setBacklogFilter('all')}>Mostra tutte</button> : visible.length ? 'Le attività pianificate sono nello Sprint Backlog.' : 'Crea una User Story o un Task per iniziare.'}</p>{!backlogRoots.length && visible.length > 0 && <button className="secondary" onClick={() => navigate('sprint')}>Vai allo Sprint Backlog</button>}</div>}
      {priorities.map(priority => { const group = topLevel.filter(item => item.priority === priority); if (!group.length) return null; return <section className="group" key={priority}><h2><span className={`dot ${priority}`}></span>{priorityLabels[priority]} <small>{group.length}</small></h2><div className="cards">{group.map((item, index) => backlogCard(item, index, group))}</div></section> })}
    </main> : view === 'strategy' ? <StrategicPanel initialNodeId={strategyNodeId} ownerId={user.id} strategy={strategy} activities={items} sessions={sessions} status={syncStatus} refresh={refresh} openAssistant={() => setAssistantOpen(true)}/> : <SprintPanel view={view} ownerId={user.id} activities={items} sprints={sprints} links={links} sessions={sessions} strategy={strategy} refresh={refresh} report={setError} changeStatus={changeStatus} requestTransitionConfirmation={requestTransitionConfirmation} openActivity={setEditor} openKeyResult={node => { setStrategyNodeId(node.id); setView('strategy') }} syncStatus={syncStatus}/>}
    <footer className="app-footer"><AppInfo/></footer>
    <AssistantPanel open={assistantOpen} onClose={() => setAssistantOpen(false)} ownerId={user.id}
      snapshot={{ activities:items,sprints,links,sessions,strategy }} syncStatus={syncStatus} refresh={refresh} onWorkingChange={setAssistantWorking} requestTransitionConfirmation={requestTransitionConfirmation}/>
    {editor && <Editor key={editor === 'new' ? 'new' : editor.id} activity={editor === 'new' ? null : editor} stories={stories} sessions={sessions} allActivities={items} strategy={strategy} ownerId={user.id} activeSprint={sprints.find(sprint => sprintState(sprint) === 'active')} links={links} onClose={() => setEditor(null)} onSaved={refresh} onStatusChange={changeStatus} onMembershipChange={changeMembership} onArchive={remove}/>}{transitionDialog}</div>
}
