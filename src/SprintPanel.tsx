import ActivityDueDate from './ActivityDueDate'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { DndContext, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { createSprint, offlineClient, removeSprintActivity, updateSprint } from './api'
import { formatEstimateMinutes, formatHours, priorityLabels, statusLabels, type Activity, type Status } from './domain'
import { entriesForSprint, formatDuration, sessionSeconds, sprintMetrics, sprintState, storySeconds, type Sprint, type SprintActivity, type SprintEntry, type SprintInput, type TimeSession } from './sprint'
import DailyFocus from './DailyFocus'
import PlanningPicker from './PlanningPicker'
import type { SyncStatus } from './offline/client'
import type { RequestTransitionConfirmation } from './TransitionConfirmation'
import type { StrategySnapshot } from './strategy'
import StrategicLabels from './StrategicLabels'
import { readyIssue } from './readiness'
import ReviewPanel from './ReviewPanel'
import { krProgress, type StrategicNode } from './strategy'
import SprintStoryPanel from './SprintStoryPanel'
import SprintProgramBoard from './SprintProgramBoard'
import { compareSprintEntries, filterOperationalEntries, NO_CURRENT_KR, visibleOperationalEntries, sprintProgram, sprintStoryGroups } from './sprintBoard'
import SprintPlanningPanel from './SprintPlanningPanel'
import SprintReplanPanel from './SprintReplanPanel'
import RetroPanel,{RetroHistory} from './RetroPanel'
import { retroPending } from './retrospective'

function localDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const today = new Date()
const nextWeek = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 6)
function initialSprint(): SprintInput {
  return { starts_on: localDate(today), ends_on: localDate(nextWeek), goal: null, capacity_minutes: 0, capacity_sp: 0 }
}
function parseCapacityHours(value: string): number | null {
  const match = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(value.trim())
  if (!match) return null
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return Number.isSafeInteger(cents) && cents * 3 / 5 <= 2147483647 ? Math.round(cents * 3 / 5) : null
}
function SprintForm({ sprint, ownerId, refresh, report, cancel }: { sprint?: Sprint; ownerId: string; refresh: () => Promise<void>; report: (message: string) => void; cancel?: () => void }) {
  const [form, setForm] = useState<SprintInput>(sprint ? { starts_on: sprint.starts_on, ends_on: sprint.ends_on, goal: sprint.goal, capacity_minutes: sprint.capacity_minutes, capacity_sp: sprint.capacity_sp } : initialSprint)
  const [hours, setHours] = useState(formatHours(form.capacity_minutes))
  const [busy, setBusy] = useState(false)
  function patch(changes: Partial<SprintInput>) { setForm(previous => ({ ...previous, ...changes })) }
  async function submit(event: FormEvent) {
    event.preventDefault()
    const minutes = parseCapacityHours(hours)
    if (sprint && offlineClient?.snapshot?.()?.initialPlans?.some(item => item.sprint_id===sprint.id) && !form.goal?.trim()) {
      report('Lo Sprint Goal è obbligatorio per gli Sprint attivati dal Planning.'); return
    }
    if (minutes === null || !Number.isFinite(form.capacity_sp) || form.capacity_sp < 0 || form.ends_on < form.starts_on) {
      report('Controlla date e capacità. Le ore devono essere un numero non negativo.'); return
    }
    setBusy(true)
    try {
      const input = { ...form, capacity_minutes: minutes, goal: form.goal?.trim() || null }
      if (sprint) await updateSprint(sprint.id, input)
      else await createSprint(input, ownerId)
      await refresh(); cancel?.()
    } catch (cause) { report(cause instanceof Error ? cause.message : 'Sprint non salvato') }
    finally { setBusy(false) }
  }
  return <form className="sprint-form" onSubmit={submit}>
    <div className="form-grid"><label>Inizio<input type="date" required value={form.starts_on} onChange={event => patch({ starts_on: event.target.value })}/></label><label>Fine inclusa<input type="date" required value={form.ends_on} onChange={event => patch({ ends_on: event.target.value })}/></label></div>
    <label>Goal (facoltativo)<input value={form.goal ?? ''} onChange={event => patch({ goal: event.target.value })}/></label>
    <div className="form-grid"><label>Ore disponibili<input inputMode="decimal" required value={hours} onChange={event => setHours(event.target.value)}/></label><label>Capacità SP<input type="number" min="0" step="0.01" required value={form.capacity_sp} onChange={event => patch({ capacity_sp: Number(event.target.value) })}/></label></div>
    <div className="actions">{cancel && <button type="button" className="secondary" onClick={cancel}>Annulla</button>}<button disabled={busy}>{busy ? 'Salvataggio…' : sprint ? 'Aggiorna Sprint' : 'Crea Sprint'}</button></div>
  </form>
}

function KanbanTime({ entry, sessions, activities, now }: { entry: SprintEntry; sessions: TimeSession[]; activities: Activity[]; now: number }) {
  const own = sessions.filter(session => session.activity_id === entry.id)
  const total = own.reduce((sum, session) => sum + sessionSeconds(session, now), 0)
  const aggregate = entry.type === 'story' ? storySeconds(entry.id, activities, sessions, now) : null
  return <span className="kanban-time">{own.some(session => !session.ended_at) && <span className="timer-dot" aria-label="Timer attivo"/>}Tempo {formatDuration(total)}{aggregate !== null && ` · Story + Subtask ${formatDuration(aggregate)}`}</span>
}

function KanbanColumn({ status, count, children }: { status: Status; count: number; children: ReactNode }) {
  const { isOver, setNodeRef } = useDroppable({ id: status })
  return <div ref={setNodeRef} className={`kanban-column${isOver ? ' kanban-column-over' : ''}`} data-status={status}>
    <h2>{statusLabels[status]} <small>{count}</small></h2>{children}
  </div>
}

function KanbanCard({ entry, activity, dueDate, entries, sessions, activities, strategy, now, closed, unplanned, busy, lastDragAt, openActivity, remove, changeStatus }: {
  entry: SprintEntry; activity: Activity | undefined; dueDate: string | null | undefined; entries: SprintEntry[]; sessions: TimeSession[]; activities: Activity[];
  strategy: StrategySnapshot; now: number; closed: boolean; unplanned: boolean; busy: boolean; lastDragAt: { current: number };
  openActivity: (activity: Activity) => void; remove: (entry: SprintEntry) => Promise<void>; changeStatus: (activity: Activity, status: Status) => Promise<boolean>
}) {
  const [statusMenuOpen, setStatusMenuOpen] = useState(false)
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } = useDraggable({ id: entry.id, disabled: closed || busy || !activity })
  return <article ref={setNodeRef} className={`kanban-card${isDragging ? ' kanban-card-dragging' : ''}${statusMenuOpen ? ' kanban-card-menu-open' : ''}`}
    style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}>
    <button type="button" className="kanban-open" ref={setActivatorNodeRef} {...attributes} {...listeners}
      aria-label={`Apri dettaglio ${entry.title}`} onKeyDown={event => { if (activity && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openActivity(activity) } }}
      onClick={event => { if (activity && (event.detail === 0 || Date.now() - lastDragAt.current > 400)) openActivity(activity) }}>
      <span className="badges"><span>{entry.type === 'story' ? 'User Story' : entry.type === 'task' ? 'Task' : 'Subtask'}</span><span>{priorityLabels[entry.priority]}</span><span>{entry.type === 'story' ? entry.estimate_points === null ? 'SP mancanti' : `${entry.estimate_points} SP` : entry.estimate_minutes === null ? 'Stima mancante' : formatEstimateMinutes(entry.estimate_minutes)}</span></span>
      <span className="kanban-title">{entry.title}</span>
      {unplanned && <span className="not-ready-badge">Da pianificare</span>}
      {entry.type === "subtask" && entry.estimate_minutes === null && entry.status !== "done" && <span className="not-ready-badge">Da rifinire</span>}
      <ActivityDueDate date={dueDate}/>
      {entry.parent_id && <span className="kanban-parent">↳ {entries.find(item => item.id === entry.parent_id)?.title ?? 'User Story'}</span>}
      {activity && <StrategicLabels activity={activity} strategy={strategy}/>}
      {activity?.type === 'story' && readyIssue(activity) && <span className="warning">Story già nello Sprint, ora Da rifinire. Il collegamento resta valido.</span>}
      <KanbanTime entry={entry} sessions={sessions} activities={activities} now={now}/>
    </button>
    {!closed && activity && <>
      {!unplanned && <button type="button" className="kanban-remove" aria-label={`Rimuovi ${entry.title} dallo Sprint`} title="Rimuovi dallo Sprint" disabled={busy} onClick={() => void remove(entry)}>×</button>}
      <button type="button" className="kanban-status" aria-label={`Cambia stato di ${entry.title}`} aria-expanded={statusMenuOpen} title="Cambia stato" disabled={busy} onClick={() => setStatusMenuOpen(previous => !previous)}>⇄</button>
      {statusMenuOpen && <div className="kanban-status-menu" role="group" aria-label={`Nuovo stato di ${entry.title}`}>
        {(['todo', 'in_progress', 'blocked', 'done'] as Status[]).filter(status => status !== entry.status).map(status =>
          <button type="button" key={status} onClick={() => { setStatusMenuOpen(false); void changeStatus(activity, status) }}>{statusLabels[status]}</button>)}
      </div>}
    </>}
  </article>
}

export default function SprintPanel({ view, ownerId, activities, sprints, links, sessions, strategy, refresh, report, changeStatus, requestTransitionConfirmation, openActivity, openKeyResult, syncStatus }: {
  view: 'sprint' | 'history'; ownerId: string; activities: Activity[]; sprints: Sprint[]; links: SprintActivity[]; sessions: TimeSession[];
  strategy: StrategySnapshot;
  refresh: () => Promise<void>; report: (message: string) => void; changeStatus: (activity: Activity, status: Status) => Promise<boolean>;
  requestTransitionConfirmation: RequestTransitionConfirmation;
  openActivity: (activity: Activity) => void; openKeyResult?: (node: StrategicNode) => void; syncStatus: SyncStatus
}) {
  const [editing, setEditing] = useState(false)
  const [storyPanelExpanded, setStoryPanelExpanded] = useState(() => window.innerWidth > 900)
  const [boardSelection, setBoardSelection] = useState<{ sprintId: string; mode: 'kanban' | 'program'; storyId: string | null; krId: string | null } | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const focusTools = useRef<HTMLDetailsElement>(null)
  const sprintTools = useRef<HTMLElement>(null)
  const pickerTools = useRef<HTMLDivElement>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  function showTools(target: HTMLElement | null) {
    if (!target) return
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'start' })
  }
  const [reviewOpen, setReviewOpen] = useState(false)
  const [planningOpen,setPlanningOpen]=useState(false)
  const [retroOpen,setRetroOpen]=useState(false)
  const [chosenHistory, setChosenHistory] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(0)
  const lastDragAt = useRef(0)
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 280, tolerance: 8 } }))
  useEffect(() => {
    if (!sessions.some(session => !session.ended_at)) return
    const tick = () => setNow(Date.now())
    const first = window.setTimeout(tick, 0)
    const timer = window.setInterval(tick, 1000)
    return () => { window.clearTimeout(first); window.clearInterval(timer) }
  }, [sessions])
  const active = sprints.find(sprint => sprintState(sprint) === 'active')
  const closed = sprints.filter(sprint => sprintState(sprint) === 'closed').sort((a, b) => b.starts_on.localeCompare(a.starts_on) || b.id.localeCompare(a.id))
  const fullSnapshot=offlineClient?.snapshot?.() ?? {activities,sprints,links,sessions,strategy}
  const pendingRetro=retroPending(fullSnapshot)
  const retroCandidate=closed.find(item=>fullSnapshot.reviews?.some(review=>review.sprint_id===item.id) && !fullSnapshot.retrospectives?.some(retro=>retro.sprint_id===item.id))
  const retroTarget=pendingRetro ? closed.find(item=>item.id===pendingRetro.sprint_id) : retroCandidate
  const drafts = sprints.filter(sprint => sprintState(sprint) === 'draft')
  const draftList = view === 'sprint' && drafts.length > 0 ? <section className="draft-list"><h2>Sprint Draft</h2>{drafts.map(draft => <article key={draft.id}>
    <h3>{draft.goal || `${draft.starts_on} → ${draft.ends_on}`}</h3>
    <p>{draft.starts_on} → {draft.ends_on} · {draft.capacity_minutes} minuti · {draft.capacity_sp} SP</p>
    <p>Attività pianificate: {links.filter(link => link.sprint_id === draft.id).map(link => activities.find(item => item.id === link.activity_id)?.title ?? link.activity_id).join(', ') || 'nessuna'}</p>
    {!active && <button onClick={() => setPlanningOpen(true)}>Apri nel Planning</button>}
  </article>)}</section> : null
  const sprint = view === 'sprint' ? active : closed.find(item => item.id === chosenHistory) ?? closed[0]
  const entries = sprint ? entriesForSprint(sprint, links, activities) : []
  const metrics = sprint ? sprintMetrics(sprint, entries, sessions, now) : null
  const shownSessions = sprint?.closed_at ? sessions.filter(session => session.sprint_id === sprint.id) : sessions
  const capacityWarning = metrics && (metrics.planned_sp > metrics.capacity_sp || metrics.independent_task_estimate_minutes > metrics.capacity_minutes)
  async function remove(entry: SprintEntry) {
    if (entry.status === 'in_progress') { report('Cambia prima lo stato dell’attività In Progress per rimuoverla.'); return }
    if (!active || !window.confirm(`Rimuovere “${entry.title}” dallo Sprint? ${entry.type === 'subtask' ? 'Il Subtask resta nella Story e può essere ripianificato.' : 'L’attività torna nel Product Backlog.'}`)) return
    setBusy(true)
    try { await removeSprintActivity(active.id, entry.id); await refresh() }
    catch (cause) { report(cause instanceof Error ? cause.message : 'Rimozione non riuscita') }
    finally { setBusy(false) }
  }
  function finishDrag(event: DragEndEvent) {
    lastDragAt.current = Date.now()
    const target = event.over?.id as Status | undefined
    if (!sprint || sprint.closed_at || !target || !(['todo','in_progress','blocked','done'] as string[]).includes(target)) return
    const source = activities.find(item => item.id === event.active.id)
    if (source && source.status !== target) void changeStatus(source, target)
  }
  const accessibility = {
    screenReaderInstructions: { draggable: 'Per cambiare stato con la tastiera, usa il pulsante Cambia stato nella scheda. Per trascinare, tieni premuto su touch o usa il mouse.' },
    announcements: {
      onDragStart: ({ active: dragged }: { active: { id: string | number } }) => `Trascinamento di ${activities.find(item => item.id === dragged.id)?.title ?? 'attività'} iniziato.`,
      onDragOver: ({ over }: { over: { id: string | number } | null }) => over ? `Destinazione ${statusLabels[over.id as Status]}.` : 'Nessuna destinazione valida.',
      onDragEnd: ({ over }: { over: { id: string | number } | null }) => over ? `Scheda rilasciata su ${statusLabels[over.id as Status]}.` : 'Scheda rilasciata fuori dalle colonne.',
      onDragCancel: () => 'Trascinamento annullato.'
    }
  }
  if (!sprint) return <main className="content"><h1>{view === 'history' ? 'Storico Sprint' : 'Sprint Backlog'}</h1>{view === 'history' ? <p>Nessuno Sprint concluso.</p> : <><p>Nessuno Sprint attivo. Avvia il Planning per organizzare le prossime attività.</p><details className="sprint-utility"><summary>Daily Focus</summary><DailyFocus snapshot={{ activities, sprints, links, sessions }} offline={syncStatus.phase !== 'online'} refresh={refresh} requestTransitionConfirmation={requestTransitionConfirmation}/></details>
    {retroTarget&&!retroOpen&&<button onClick={()=>setRetroOpen(true)}>{fullSnapshot.retroDrafts?.some(item=>item.sprint_id===retroTarget.id)?'Riprendi Sprint Retrospective':'Sprint Retrospective'} · {retroTarget.starts_on}</button>}
    {retroOpen&&retroTarget&&<RetroPanel sprint={retroTarget} snapshot={fullSnapshot} status={syncStatus} refresh={refresh} report={report} onExit={()=>setRetroOpen(false)}/>}
    {!planningOpen && <button onClick={() => setPlanningOpen(true)}>{offlineClient?.snapshot?.()?.planningDrafts?.length ? 'Riprendi Sprint Planning' : 'Sprint Planning'}</button>}
    {planningOpen && <SprintPlanningPanel snapshot={fullSnapshot} ownerId={ownerId} status={syncStatus} refresh={refresh} report={report} openActivity={openActivity} onOpenRetro={()=>{setPlanningOpen(false);setRetroOpen(true)}} onExit={() => setPlanningOpen(false)}/>}
    {draftList}</>}</main>
  const review = offlineClient?.snapshot?.()?.reviews?.find(item => item.sprint_id === sprint.id)
  const reviewDraft = offlineClient?.snapshot?.()?.reviewDrafts?.find(item => item.sprint_id === sprint.id)
  const initialPlan=offlineClient?.snapshot?.()?.initialPlans?.find(item => item.sprint_id===sprint.id)
  const replans=offlineClient?.snapshot?.()?.replans?.filter(item => item.sprint_id===sprint.id) ?? []
  const historicalActivities = new Map(((review?.before_snapshot.activities ?? []) as Activity[]).map(item => [item.id, item]))
  const activeView = view === 'sprint' && !sprint.closed_at
  const groups = activeView ? sprintStoryGroups(entries, activities) : []
  const program = sprintProgram(activeView ? entries : [], activities, groups, strategy, ownerId)
  const selection = boardSelection?.sprintId === sprint.id ? boardSelection : null
  const boardMode = selection?.mode ?? 'kanban'
  const storyId = groups.some(group => group.story.id === selection?.storyId) ? selection?.storyId ?? null : null
  const krId = (selection?.krId === NO_CURRENT_KR && program.unlinked.length > 0) || program.results.some(result => result.kr.id === selection?.krId)
    ? selection?.krId ?? null : null
  function updateBoard(changes: Partial<{ mode: 'kanban' | 'program'; storyId: string | null; krId: string | null }>) {
    setBoardSelection({ sprintId: sprint!.id, mode: boardMode, storyId, krId, ...changes })
  }
  const plannedIds = new Set(entries.map(entry => entry.id))
  const cards = activeView ? filterOperationalEntries(visibleOperationalEntries(entries, groups, activities, ownerId), storyId, krId, program) : entries
  const hiddenWip = activeView ? entries.find(entry => entry.status === 'in_progress' && !cards.some(card => card.id === entry.id)) : undefined
  const hiddenActivity = hiddenWip && activities.find(activity => activity.id === hiddenWip.id)
  const selectedStory = groups.find(group => group.story.id === storyId)
  const selectedKr = program.results.find(result => result.kr.id === krId)?.kr
  const kanban = <div className="sprint-kanban-area">
    {!sprint.closed_at && <>
      {(storyId || krId || groups.length > 0 || program.results.length > 0) && <div className="kanban-filter-bar" role="group" aria-label="Filtri Kanban">
        <div className="kanban-filter-context"><strong>{selectedStory ? selectedStory.story.title : 'Tutte le attività'}</strong>{(storyId || krId) && <button className="quiet" type="button" onClick={() => updateBoard({storyId:null,krId:null})}>Azzera filtri</button>}</div>
        {(program.results.length > 0 || krId) && <label>Key Result<select aria-label="Filtra Kanban per Key Result" value={krId ?? ''} onChange={event => updateBoard({ krId: event.target.value || null })}>
          <option value="">Tutti i Key Result</option>{program.results.map(({ kr }) => <option key={kr.id} value={kr.id}>{kr.title}</option>)}{program.unlinked.length > 0 && <option value={NO_CURRENT_KR}>Senza KR del trimestre</option>}
        </select></label>}
        {selectedKr && <span className="kr-label">{selectedKr.title}</span>}
      </div>}
      {hiddenWip && hiddenActivity && <div className="kanban-hidden-wip"><span><span className="timer-dot"/> In Progress fuori dalle colonne: <strong>{hiddenWip.title}</strong></span><button type="button" className="secondary" aria-label={`Apri attività In Progress ${hiddenWip.title}`} onClick={() => openActivity(hiddenActivity)}>Apri attività</button></div>}
      {!cards.length && <p className="kanban-empty">{storyId || krId ? 'Nessuna attività operativa per i filtri selezionati.' : 'Nessuna attività operativa nello Sprint.'}{selectedStory && !selectedStory.plannedChildren.length && ' Apri la Story per gestire i Subtask.'}</p>}
    </>}
    <DndContext sensors={sensors} accessibility={accessibility} collisionDetection={pointerWithin} autoScroll={{ acceleration: 20, interval: 5, threshold: { x: 0.2, y: 0.3 } }} onDragStart={() => { lastDragAt.current = Date.now() }} onDragCancel={() => { lastDragAt.current = Date.now() }} onDragEnd={finishDrag}>
      <section className="kanban" aria-label="Kanban dello Sprint">{(['todo','in_progress','blocked','done'] as Status[]).map(status => <KanbanColumn status={status} count={cards.filter(entry => entry.status === status).length} key={status}>
        {cards.filter(entry => entry.status === status).sort(compareSprintEntries).map(entry =>
          <KanbanCard key={entry.id} entry={entry} activity={activities.find(item => item.id === entry.id)} dueDate={sprint.closed_at ? historicalActivities.get(entry.id)?.due_date : activities.find(item => item.id === entry.id)?.due_date} entries={entries} sessions={shownSessions} activities={activities} strategy={strategy} now={now} closed={Boolean(sprint.closed_at)} unplanned={!plannedIds.has(entry.id)} busy={busy} lastDragAt={lastDragAt} openActivity={openActivity} remove={remove} changeStatus={changeStatus}/>)}
      </KanbanColumn>)}</section>
    </DndContext>
    {!sprint.closed_at && <div className="kanban-help">
      {cards.some(entry => !plannedIds.has(entry.id)) && <p className="kanban-hint">I Subtask Da pianificare appartengono alle Story dello Sprint, ma non sono ancora conteggiati nel piano. Apri la scheda per pianificarli.</p>}
      <p className="kanban-hint">Trascina una scheda in un’altra colonna. Su touch, tieni premuto prima di trascinare. Per la tastiera, usa Cambia stato nella scheda.</p>
    </div>}
  </div>
  const board = <div className="sprint-board" ref={boardRef} tabIndex={-1} role="group" aria-label="Area operativa dello Sprint">
    {activeView && <div className="sprint-view-switch" role="group" aria-label="Vista Sprint Backlog"><button type="button" className="secondary" aria-pressed={boardMode === 'kanban'} onClick={() => updateBoard({mode:'kanban'})}>Kanban</button><button type="button" className="secondary" aria-pressed={boardMode === 'program'} onClick={() => updateBoard({mode:'program'})}>Program Board <small>{program.results.length}</small></button></div>}
    {activeView && boardMode === 'program' ? <SprintProgramBoard program={program} activities={activities} strategy={strategy} syncStatus={syncStatus} openActivity={openActivity} openKeyResult={openKeyResult} filterKanban={id => updateBoard({mode:'kanban',storyId:null,krId:id})}/> :
      <div className={`sprint-board-layout${activeView && groups.length && storyPanelExpanded ? ' with-stories' : ''}${activeView && groups.length ? ' has-stories' : ''}`}>
        {activeView && groups.length > 0 && <SprintStoryPanel groups={groups} activities={activities} strategy={strategy} selected={storyId} expanded={storyPanelExpanded} setExpanded={setStoryPanelExpanded} selectStory={id => { updateBoard({storyId:id}); if (id && window.innerWidth <= 900) setStoryPanelExpanded(false) }} openActivity={openActivity} remove={remove} busy={busy}/>}
        {kanban}
      </div>}
  </div>
  const metricsContent = metrics && <section className="metrics" aria-label="Capacità e avanzamento"><div>Ore dichiarate<strong>{formatHours(metrics.capacity_minutes)} h</strong></div><div>Ore effettive<strong>{formatDuration(metrics.actual_seconds)}</strong></div><div>Tempo residuo<strong>{metrics.capacity_minutes * 60 < metrics.actual_seconds ? '-' : ''}{formatDuration(Math.abs(metrics.capacity_minutes * 60 - metrics.actual_seconds))}</strong></div><div>Task indipendenti stimati<strong>{formatEstimateMinutes(metrics.independent_task_estimate_minutes)}</strong></div><div>SP pianificabili<strong>{metrics.capacity_sp}</strong></div><div>SP pianificati<strong>{metrics.planned_sp}</strong></div><div>SP completati<strong>{metrics.completed_sp}</strong></div><div>Attività completate<strong>{metrics.completed_count}/{metrics.total_count}</strong></div></section>
  return <main className={activeView ? 'content sprint-workspace' : 'content'}><div className="heading sprint-heading"><div><p className="eyebrow">{sprint.closed_at ? 'SPRINT CONCLUSO' : 'SPRINT BACKLOG'}</p><h1>{sprint.goal || 'Sprint settimanale'}</h1><p>{sprint.starts_on} → {sprint.ends_on} · fine inclusa</p></div>{activeView && <div className="sprint-shortcuts" role="group" aria-label="Accessi rapidi Sprint">
      <button className="secondary" aria-controls="sprint-daily-focus" onClick={() => { if (focusTools.current) focusTools.current.open = true; showTools(focusTools.current) }}>Apri Daily Focus</button>
      <button className="secondary" aria-controls="sprint-activity-picker" onClick={() => { setPickerOpen(true); requestAnimationFrame(() => showTools(pickerTools.current)) }}>Aggiungi attività</button>
      <button className="secondary" aria-controls="sprint-tools" onClick={() => showTools(sprintTools.current)}>Strumenti Sprint</button>
    </div>}</div>
    {activeView && <>
      {capacityWarning && <p className="warning sprint-capacity-warning" role="status">La pianificazione supera la capacità dichiarata.</p>}
      {board}
      <section id="sprint-tools" ref={sprintTools} tabIndex={-1} className="sprint-tools" aria-label="Strumenti dello Sprint">
        <header className="sprint-tools-header"><div><h2>Strumenti dello Sprint</h2><button className="quiet sprint-back-to-board" onClick={() => { updateBoard({mode:'kanban'}); showTools(boardRef.current) }}>Torna alla Kanban</button></div><div className="actions">
          <button className="secondary" aria-expanded={editing} onClick={() => setEditing(!editing)}>Configura</button>
          <button className="secondary" disabled={planningOpen} aria-expanded={planningOpen} onClick={() => setPlanningOpen(true)}>Sprint Planning</button>
          <button className="secondary" disabled={reviewOpen} aria-expanded={reviewOpen} onClick={() => setReviewOpen(true)}>{reviewOpen ? 'Review aperta' : reviewDraft ? 'Riprendi Sprint Review' : 'Sprint Review'}</button>
        </div></header>
        {planningOpen && <SprintPlanningPanel snapshot={fullSnapshot} ownerId={ownerId} status={syncStatus} refresh={refresh} report={report} openActivity={openActivity} onExit={() => setPlanningOpen(false)}/>}
        {reviewOpen && active && <ReviewPanel sprint={sprint} snapshot={offlineClient?.snapshot?.() ?? { activities, sprints, links, sessions, strategy }} status={syncStatus} refresh={refresh} report={report} onExit={() => setReviewOpen(false)}/>}
        {editing && <SprintForm sprint={sprint} ownerId={ownerId} refresh={refresh} report={report} cancel={() => setEditing(false)}/>}
        <div className="sprint-utility-list">
          <details id="sprint-daily-focus" className="sprint-utility" ref={focusTools} tabIndex={-1}><summary>Daily Focus</summary>
            <DailyFocus snapshot={{ activities, sprints, links, sessions }} offline={syncStatus.phase !== 'online'} refresh={refresh} requestTransitionConfirmation={requestTransitionConfirmation}/>
          </details>
          <details className="sprint-utility"><summary>Capacità e avanzamento</summary>{metricsContent}</details>
          <details className="sprint-utility"><summary>Rivaluta capacità residua e ripianifica</summary><SprintReplanPanel sprint={sprint} snapshot={offlineClient?.snapshot?.() ?? {activities,sprints,links,sessions,strategy}} status={syncStatus} refresh={refresh} report={report}/></details>
          {active && metrics && <div id="sprint-activity-picker" ref={pickerTools} className="sprint-picker-tools" tabIndex={-1}><PlanningPicker sprint={active} activities={activities} links={links} metrics={metrics} refresh={refresh} report={report} openActivity={openActivity} opened={pickerOpen} onOpenedChange={setPickerOpen}/></div>}
          {draftList && <details className="sprint-utility"><summary>Sprint Draft ({drafts.length})</summary>{draftList}</details>}
        </div>
      </section>
    </>}

    {view==='history'&&retroTarget?.id===sprint.id&&!fullSnapshot.retrospectives?.some(item=>item.sprint_id===sprint.id)&&!retroOpen&&<button onClick={()=>setRetroOpen(true)}>Sprint Retrospective</button>}
    {retroOpen&&retroTarget?.id===sprint.id&&<RetroPanel sprint={sprint} snapshot={fullSnapshot} status={syncStatus} refresh={refresh} report={report} onExit={()=>setRetroOpen(false)}/>}
    {sprint.closed_at && <section className="review-history" aria-label="Storico Sprint Review"><h2>Sprint Review</h2>{review ? <>
      {initialPlan ? <section><h3>Piano iniziale e confronto</h3><p>Goal iniziale: {String(initialPlan.snapshot.goal ?? '—')} · Periodo iniziale: {String(initialPlan.snapshot.starts_on)} → {String(initialPlan.snapshot.ends_on)}.</p>
        <p>Capacità iniziale: {String(initialPlan.snapshot.capacity_minutes)} minuti e {String(initialPlan.snapshot.capacity_sp)} SP. Capacità finale dichiarata: {sprint.capacity_minutes} minuti; tempo effettivo: {formatDuration(review.metrics.actual_seconds)}.</p>
        <p>SP iniziali: {((initialPlan.snapshot.activities ?? []) as Activity[]).filter(item => item.type==='story').reduce((sum,item) => sum+(item.estimate_points ?? 0),0)}; SP finali pianificati: {review.metrics.planned_sp}; SP Done: {review.metrics.completed_sp}.</p>
        <p>Attività iniziali: {((initialPlan.snapshot.activities ?? []) as Activity[]).map(item => item.title).join(', ') || 'nessuna'}.</p>
        <p>Aggiunte: {((review.before_snapshot.activities ?? []) as Activity[]).filter(item => !((initialPlan.snapshot.activities ?? []) as Activity[]).some(initial => initial.id===item.id)).map(item => item.title).join(', ') || 'nessuna'}.</p>
        <p>Rimosse: {((initialPlan.snapshot.activities ?? []) as Activity[]).filter(item => !((review.before_snapshot.activities ?? []) as Activity[]).some(final => final.id===item.id)).map(item => item.title).join(', ') || 'nessuna'}.</p>
        <details><summary>Snapshot e ripianificazioni</summary><ul>{((initialPlan.snapshot.activities ?? []) as Activity[]).map(item => <li key={item.id}>{item.title} · stima iniziale {item.type==='story' ? `${item.estimate_points ?? '—'} SP` : item.estimate_minutes===null ? 'non disponibile' : formatEstimateMinutes(item.estimate_minutes)} · {item.description}</li>)}</ul>
          <ul>{replans.map(item => <li key={item.id}>{new Date(item.created_at).toLocaleString('it-IT')} · {item.source} · capacità residua {item.previous_remaining_minutes ?? 'non disponibile'} → {item.remaining_minutes} minuti · {item.changes.map(change => `${change.action} ${change.activity_id}`).join(', ') || 'nessun cambio'}</li>)}</ul></details></section>
        : <p>Piano iniziale non disponibile per questo Sprint storico.</p>}
      <p>Finalizzata il {new Date(review.finalized_at).toLocaleString('it-IT')} · Esito Goal: {review.content.assessment === 'achieved' ? 'Raggiunto' : review.content.assessment === 'partial' ? 'Parzialmente raggiunto' : review.content.assessment === 'not_achieved' ? 'Non raggiunto' : 'Non definito'}</p>
      <p>Goal originale: {String((review.before_snapshot.sprint as { goal?: string | null })?.goal ?? 'Non definito')} · Motivazione: {review.content.rationale || '—'}</p>
      <details><summary>Risultati e decisioni conservati</summary><p>{review.metrics.completed_count}/{review.metrics.total_count} attività Done · {review.metrics.completed_sp}/{review.metrics.planned_sp} SP · {formatDuration(review.metrics.actual_seconds)} attribuiti.</p>
        <ul>{((review.before_snapshot.activities ?? []) as Activity[]).map(item => <li key={item.id}>{item.title} · {statusLabels[item.status]} · {item.description} · {review.content.decisions[item.id]?.action ?? 'Done'}</li>)}</ul>
        <p>Adattamenti applicati:</p><ul>{review.applied_adaptations.map((item,index) => <li key={`${item.id}-${index}`}>{item.kind} · {item.fields?.title ?? ((review.before_snapshot.activities ?? []) as Activity[]).find(activity => activity.id === item.activity_id)?.title ?? item.activity_id}</li>)}</ul>
        <p>Candidati: {Object.entries(review.content.decisions).filter(([,decision]) => ['keep','refine'].includes(decision.action)).map(([id]) => ((review.before_snapshot.activities ?? []) as Activity[]).find(item => item.id === id)?.title ?? id).join(', ') || 'nessuno'}.</p>
        <p>KR osservati: {((review.strategy_snapshot.rows ?? []) as Array<{kr:import('./strategy').StrategicNode}>).map(row => `${row.kr.title}: ${row.kr.current_value ?? 'non disponibile'} · ${krProgress(row.kr) ? `${krProgress(row.kr)?.capped.toFixed(1)}%` : 'Non disponibile'}`).join(', ') || 'nessuno'}.</p></details>
    </> : <><p>Review non disponibile per questo Sprint storico precedente all’Incremento 10.</p><p>Piano iniziale non disponibile per questo Sprint storico.</p></>}</section>}
    {sprint.closed_at&&(fullSnapshot.retrospectives?.find(item=>item.sprint_id===sprint.id)?<RetroHistory retro={fullSnapshot.retrospectives.find(item=>item.sprint_id===sprint.id)!} snapshot={fullSnapshot}/>:<p>Retrospective non disponibile per questo Sprint storico.</p>)}
    {view === 'history' && <label>Seleziona Sprint<select value={sprint.id} onChange={event => setChosenHistory(event.target.value)}>{closed.map(item => <option key={item.id} value={item.id}>{item.starts_on} → {item.ends_on}{item.goal ? ` · ${item.goal}` : ''}</option>)}</select></label>}

    {!activeView && <>{metricsContent}{capacityWarning && <p className="warning" role="status">La pianificazione supera la capacità dichiarata.</p>}{board}</>}
  </main>
}
