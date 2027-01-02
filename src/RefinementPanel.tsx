import ActivityDueDate from './ActivityDueDate'
import { useEffect, useState } from 'react'
import { createActivity, deleteActivity, offlineClient, reorderSubtasks, saveActivity } from './api'
import { activeSprintForParent, plannedSubtaskEstimateIssue } from './activityCreation'
import { askRefinement } from './assistant/client'
import type { RefinementSuggestion } from './assistant/refinement'
import { formatStoryPoints, orderedChildren, parseHoursMinutes, parseStoryPoints, priorityLabels, validateActivity, type Activity, type ActivityInput } from './domain'
import { acceptanceCriteria, descriptionSections, formatRefinedDescription, missingReadyCriteria, readyIssue, refinementStories } from './readiness'
import StrategicLabels from './StrategicLabels'
import type { StrategySnapshot } from './strategy'
import type { SprintActivity } from './sprint'
import type { SyncStatus } from './offline/client'

type ChildDraft = { id: string; title: string; description: string; hours: string; minutes: string }
type Draft = { title: string; summary: string; criteria: string[]; points: string; children: ChildDraft[] }
type SuggestionDraft = RefinementSuggestion & { id: string }

function fromActivity(story: Activity, activities: Activity[]): Draft {
  return { title: story.title, summary: descriptionSections(story.description).summary,
    criteria: acceptanceCriteria(story.description), points: formatStoryPoints(story.estimate_points),
    children: orderedChildren(activities, story.id).map(child => ({ id: child.id, title: child.title,
      description: child.description, hours: child.estimate_minutes === null ? '' : String(Math.floor(child.estimate_minutes / 60)),
      minutes: child.estimate_minutes === null ? '' : String(child.estimate_minutes % 60) })) }
}

export default function RefinementPanel({ activities, strategy, ownerId, links, activeSprintId, syncStatus, refresh, onExit, onDirtyChange }: {
  activities: Activity[]; strategy: StrategySnapshot; ownerId: string; links: SprintActivity[]; activeSprintId: string | null;
  syncStatus: SyncStatus; refresh: () => Promise<void>; onExit: () => void; onDirtyChange: (dirty: boolean) => void
}) {
  const [filter, setFilter] = useState<'all' | 'ready' | 'missing'>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [baseline, setBaseline] = useState('')
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set())
  const [becameReadyIds, setBecameReadyIds] = useState<Set<string>>(new Set())
  const [suggestions, setSuggestions] = useState<SuggestionDraft[]>([])
  const [warnings, setWarnings] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const selected = activities.find(item => item.id === selectedId)
  const dirty = Boolean(draft && JSON.stringify(draft) !== baseline)
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  const allStories = refinementStories(activities, 'all')
  const visible = refinementStories(activities, filter)
  const remaining = allStories.filter(item => readyIssue(item)).length
  const gained = [...becameReadyIds].filter(id => allStories.some(item => item.id === id && !readyIssue(item))).length
  const draftDescription = draft ? formatRefinedDescription(draft.summary, draft.criteria) : ''
  const parsedPoints = draft ? parseStoryPoints(draft.points) : { points: null, error: null }
  const draftMissing = draft ? missingReadyCriteria({ description: draftDescription, estimate_points: parsedPoints.points }) : []
  const offline = !navigator.onLine || syncStatus.phase !== 'online'

  function choose(story: Activity) {
    if (selectedId === story.id) return
    if (dirty && !window.confirm('La bozza contiene modifiche non salvate. Cambiare Story e scartarle?')) return
    const next = fromActivity(story, activities)
    setSelectedId(story.id); setDraft(next); setBaseline(JSON.stringify(next)); setSuggestions([]); setWarnings([]); setMessage(''); setError('')
  }
  function patch(changes: Partial<Draft>) { setDraft(previous => previous ? { ...previous, ...changes } : previous) }
  function childPatch(id: string, changes: Partial<ChildDraft>) {
    setDraft(previous => previous ? { ...previous, children: previous.children.map(child => child.id === id ? { ...child, ...changes } : child) } : previous)
  }
  function moveChild(id: string, direction: -1 | 1) {
    setDraft(previous => {
      if (!previous) return previous
      const children = [...previous.children], index = children.findIndex(child => child.id === id), target = index + direction
      if (index < 0 || target < 0 || target >= children.length) return previous
      ;[children[index], children[target]] = [children[target], children[index]]
      return { ...previous, children }
    })
  }
  async function save() {
    if (!selected || !draft || !dirty || busy) return
    const snapshot = offlineClient?.snapshot()
    const current = snapshot?.activities.find(item => item.id === selected.id)
    if (!current || current.archived_at || current.type !== 'story' || current.status === 'done') { setError('Story non più disponibile: aggiorna la schermata.'); return }
    const points = parseStoryPoints(draft.points)
    if (points.error) { setError(points.error); return }
    const storyInput: ActivityInput = { title: draft.title.trim(), description: draftDescription, type: 'story', parent_id: null,
      priority: current.priority, status: current.status, estimate_points: points.points, estimate_minutes: null, due_date: current.due_date }
    const storyError = validateActivity(storyInput, snapshot?.activities ?? [])
    if (storyError) { setError(storyError); return }
    const plannedParent = snapshot && activeSprintForParent(snapshot, ownerId, current.id)
    const childInputs = new Map<string, ActivityInput>()
    for (const child of draft.children) {
      const estimate = parseHoursMinutes(child.hours, child.minutes)
      if (estimate.error) { setError(`${child.title || 'Subtask'}: ${estimate.error}`); return }
      const existing = snapshot?.activities.find(item => item.id === child.id)
      if (existing && (existing.parent_id !== current.id || existing.type !== 'subtask' || existing.archived_at)) {
        setError('Un Subtask è cambiato: aggiorna la schermata.'); return
      }
      const input: ActivityInput = { title: child.title.trim(), description: child.description.trim(), type: 'subtask', parent_id: current.id,
        priority: existing?.priority ?? 'none', status: existing?.status ?? 'todo', estimate_points: null,
        estimate_minutes: estimate.minutes, due_date: existing?.due_date ?? null }
      const issue = !existing && plannedParent && input.estimate_minutes === null ? plannedSubtaskEstimateIssue : validateActivity(input, snapshot?.activities ?? [])
      if (issue) { setError(`${child.title || 'Subtask'}: ${issue}`); return }
      childInputs.set(child.id, input)
    }
    if (!window.confirm(`Salvare il Refinement di “${current.title}” e le modifiche ai Subtask?`)) return
    setBusy(true); setError(''); setMessage('')
    let applied = 0
    const wasReady = !readyIssue(current)
    try {
      await saveActivity(storyInput, ownerId, current.id); applied += 1
      const originalChildren = orderedChildren(snapshot?.activities ?? [], current.id)
      for (const child of originalChildren.filter(item => !draft.children.some(entry => entry.id === item.id))) {
        await deleteActivity(child.id); applied += 1
      }
      for (const child of draft.children) {
        const input = childInputs.get(child.id) as ActivityInput
        if (originalChildren.some(item => item.id === child.id)) await saveActivity(input, ownerId, child.id)
        else await createActivity(input, ownerId, child.id)
        applied += 1
      }
      const latest = offlineClient?.snapshot()
      const actualOrder = orderedChildren(latest?.activities ?? [], current.id).map(item => item.id)
      const desiredOrder = draft.children.map(child => child.id)
      if (JSON.stringify(actualOrder) !== JSON.stringify(desiredOrder)) {
        await reorderSubtasks(current.id, desiredOrder); applied += 1
      }
      await refresh()
      const saved = offlineClient?.snapshot().activities.find(item => item.id === current.id)
      if (!saved) throw new Error('Story non disponibile dopo il salvataggio')
      const next = fromActivity(saved, offlineClient?.snapshot().activities ?? [])
      setDraft(next); setBaseline(JSON.stringify(next)); setSavedIds(previous => new Set(previous).add(current.id))
      if (!wasReady && !readyIssue(saved)) setBecameReadyIds(previous => new Set(previous).add(current.id))
      setMessage('Refinement salvato localmente. Controlla la sincronizzazione prima di pianificare.')
    } catch (cause) {
      await refresh().catch(() => undefined)
      setError(`Salvataggio incompleto dopo ${applied} operazioni locali. La bozza resta aperta; verifica la sincronizzazione e riprova. ${cause instanceof Error ? cause.message : ''}`)
    } finally { setBusy(false) }
  }
  async function requestAi() {
    if (!selected || offline || aiBusy) return
    setAiBusy(true); setError(''); setWarnings([]); setSuggestions([])
    try {
      const advice = await askRefinement(selected.id)
      setSuggestions(advice.suggestions.map(item => ({ ...item, id: crypto.randomUUID() })))
      setWarnings(advice.warnings)
      if (!advice.suggestions.length && !advice.warnings.length) setMessage('Nessuna proposta aggiuntiva per questa Story.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Refinement assistito non disponibile') }
    finally { setAiBusy(false) }
  }
  function accept(suggestion: SuggestionDraft) {
    if (!suggestion.text.trim()) { setError('Completa la proposta prima di accettarla.'); return }
    if (suggestion.kind === 'description') patch({ summary: suggestion.text.trim() })
    else if (suggestion.kind === 'criterion') patch({ criteria: [...draft?.criteria ?? [], suggestion.text.trim()] })
    else patch({ children: [...draft?.children ?? [], { id: crypto.randomUUID(), title: suggestion.text.trim(), description: '', hours: '', minutes: '' }] })
    setSuggestions(previous => previous.filter(item => item.id !== suggestion.id))
    setMessage('Proposta applicata alla bozza. Salva esplicitamente per registrarla.')
  }
  return <main className="content refinement"><div className="heading"><div><p className="eyebrow">PRODUCT BACKLOG</p><h1>Refinement</h1><p>Prepara le User Story senza cambiare priorità, stato o appartenenza della Story allo Sprint.</p></div><button type="button" className="secondary" onClick={onExit}>Torna al Product Backlog</button></div>
    <div className="refinement-summary" role="status">Sessione: {savedIds.size} Story distinte salvate · {gained} passate a Ready e ancora Ready · {remaining} da rifinire nel Product Backlog.</div>
    <label>Mostra Story<select value={filter} onChange={event => setFilter(event.target.value as typeof filter)}><option value="all">Tutte</option><option value="ready">Ready</option><option value="missing">Da rifinire</option></select></label>
    <div className="refinement-layout"><section className="refinement-list" aria-label="User Story da rifinire">
      {visible.length ? visible.map(story => <button key={story.id} type="button" className={`refinement-story card${selectedId === story.id ? ' selected' : ''}`} onClick={() => choose(story)}>
        <strong>{story.title}</strong><span>{priorityLabels[story.priority]} · {readyIssue(story) ? 'Da rifinire' : 'Ready'}</span>
        <ActivityDueDate date={story.due_date}/>
        <StrategicLabels activity={story} strategy={strategy}/></button>) : <p>Nessuna User Story per questo filtro.</p>}
    </section><section className="refinement-editor" aria-label="Bozza Refinement">
      {!selected || !draft ? <p>Seleziona una User Story per iniziare. Anche le Story Ready possono essere rifinite.</p> : <>
        <h2>{selected.title}</h2><ActivityDueDate date={selected.due_date}/><p className={draftMissing.length ? 'warning' : 'ready-badge'}>{draftMissing.length ? `Da rifinire: mancano ${draftMissing.join(', ')}.` : 'Ready · tutti i criteri obbligatori sono presenti.'}</p>
        {Boolean(activeSprintId && links.some(link => link.sprint_id === activeSprintId && link.activity_id === selected.id) && readyIssue(selected)) && <p className="warning">Questa Story è già nello Sprint: il collegamento storico resta valido anche se ora non è Ready.</p>}
        <label>Titolo *<input maxLength={200} value={draft.title} onChange={event => patch({ title: event.target.value })}/></label>
        <label>Descrizione<textarea rows={4} value={draft.summary} onChange={event => patch({ summary: event.target.value })}/></label>
        <fieldset><legend>Acceptance Criteria</legend>{draft.criteria.map((criterion, index) => <div className="refinement-line" key={index}><input aria-label={`Acceptance Criterion ${index + 1}`} value={criterion} onChange={event => patch({ criteria: draft.criteria.map((item, current) => current === index ? event.target.value : item) })}/><button type="button" className="quiet" aria-label={`Rimuovi Acceptance Criterion ${index + 1}`} onClick={() => patch({ criteria: draft.criteria.filter((_, current) => current !== index) })}>Rimuovi</button></div>)}<button type="button" className="secondary" onClick={() => patch({ criteria: [...draft.criteria, ''] })}>+ Acceptance Criterion</button></fieldset>
        <label>Stima (SP), solo manuale<input type="text" inputMode="decimal" placeholder="Es. 5 o 5,5" value={draft.points} onChange={event => patch({ points: event.target.value })}/></label>
        <fieldset><legend>Subtask facoltativi</legend>{activeSprintId && links.some(link => link.sprint_id === activeSprintId && link.activity_id === selected.id) && <p>I nuovi Subtask saranno aggiunti allo Sprint Backlog in To Do: per ciascuno inserisci una stima manuale.</p>}{draft.children.map((child, index) => <article className="refinement-child card" key={child.id}><div className="refinement-line"><strong>Subtask {index + 1}</strong><button type="button" className="quiet" disabled={index === 0} aria-label={`Sposta su ${child.title || `Subtask ${index + 1}`}`} onClick={() => moveChild(child.id, -1)}>↑</button><button type="button" className="quiet" disabled={index === draft.children.length - 1} aria-label={`Sposta giù ${child.title || `Subtask ${index + 1}`}`} onClick={() => moveChild(child.id, 1)}>↓</button><button type="button" className="quiet" aria-label={`Rimuovi ${child.title || `Subtask ${index + 1}`}`} onClick={() => patch({ children: draft.children.filter(item => item.id !== child.id) })}>Rimuovi</button></div><ActivityDueDate date={activities.find(item => item.id === child.id)?.due_date}/><label>Titolo<input maxLength={200} value={child.title} onChange={event => childPatch(child.id, { title: event.target.value })}/></label><label>Descrizione<textarea rows={2} value={child.description} onChange={event => childPatch(child.id, { description: event.target.value })}/></label><div className="estimate-fields"><label>Stima ore, solo manuale<input type="text" inputMode="numeric" value={child.hours} onChange={event => childPatch(child.id, { hours: event.target.value })}/></label><label>Stima minuti, solo manuale<input type="text" inputMode="numeric" value={child.minutes} onChange={event => childPatch(child.id, { minutes: event.target.value })}/></label></div></article>)}<button type="button" className="secondary" onClick={() => patch({ children: [...draft.children, { id: crypto.randomUUID(), title: '', description: '', hours: '', minutes: '' }] })}>+ Subtask</button></fieldset>
        <div className="refinement-ai"><h3>Assistente per il Refinement</h3><p>Propone solo testo per descrizione, criteri e Subtask. Nessuna stima o modifica viene salvata automaticamente.</p><button type="button" className="secondary" disabled={offline || aiBusy} onClick={() => void requestAi()}>{aiBusy ? 'Preparazione proposte…' : 'Suggerisci miglioramenti con AI'}</button>{offline && <p>Assistente non disponibile offline; il Refinement manuale resta utilizzabile.</p>}{warnings.map((warning, index) => <p key={index} className="warning">Da chiarire: {warning}</p>)}{suggestions.map(suggestion => <article className="card refinement-suggestion" key={suggestion.id}><strong>{suggestion.kind === 'description' ? 'Descrizione' : suggestion.kind === 'criterion' ? 'Acceptance Criterion' : 'Subtask'}</strong><textarea aria-label={`Proposta ${suggestion.kind}`} value={suggestion.text} onChange={event => setSuggestions(previous => previous.map(item => item.id === suggestion.id ? { ...item, text: event.target.value } : item))}/><div className="actions"><button type="button" onClick={() => accept(suggestion)}>Accetta nella bozza</button><button type="button" className="secondary" onClick={() => setSuggestions(previous => previous.filter(item => item.id !== suggestion.id))}>Rifiuta</button></div></article>)}</div>
        {message && <p role="status">{message}</p>}{error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button type="button" disabled={busy || !dirty} onClick={() => void save()}>{busy ? 'Salvataggio…' : 'Salva Refinement'}</button><button type="button" className="secondary" disabled={busy || !dirty} onClick={() => { const next = fromActivity(selected, activities); setDraft(next); setBaseline(JSON.stringify(next)); setMessage('Bozza ripristinata ai dati locali salvati.') }}>Annulla modifiche</button></div>
      </>}
    </section></div>
  </main>
}
