import ActivityDueDate from './ActivityDueDate'
import { useState } from 'react'
import { addSprintActivity, offlineClient } from './api'
import { formatEstimateMinutes, orderedChildren, priorityLabels, sortActivities, statusLabels, type Activity } from './domain'
import { descriptionSections, manualPlanningIssue, planningImpact } from './planning'
import { entriesForSprint, sprintMetrics, type Sprint, type SprintActivity, type SprintMetrics } from './sprint'

export default function PlanningPicker({ sprint, activities, links, metrics, refresh, report, openActivity, opened, onOpenedChange }: {
  sprint: Sprint; activities: Activity[]; links: SprintActivity[]; metrics: SprintMetrics;
  refresh: () => Promise<void>; report: (message: string) => void; openActivity: (activity: Activity) => void; opened: boolean; onOpenedChange: (opened: boolean) => void
}) {
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [outcomes, setOutcomes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const linked = new Set(links.filter(link => link.sprint_id === sprint.id).map(link => link.activity_id))
  const candidates = activities.filter(item => !item.archived_at && !linked.has(item.id) && item.status !== 'in_progress')
  const candidateIds = new Set(candidates.map(item => item.id))
  const query = search.trim().toLocaleLowerCase('it-IT')
  const top = sortActivities(activities.filter(item => !item.archived_at && item.type !== 'subtask' &&
    (candidateIds.has(item.id) || item.type === 'story' && orderedChildren(candidates, item.id).length > 0)))
    .filter(item => !query || `${item.title} ${item.description}`.toLocaleLowerCase('it-IT').includes(query) ||
      orderedChildren(candidates, item.id).some(child => `${child.title} ${child.description}`.toLocaleLowerCase('it-IT').includes(query)))
  const chosen = activities.filter(item => selected.has(item.id) || item.type === "subtask" && !item.archived_at && selected.has(item.parent_id ?? "") && !linked.has(item.id))
  const impact = planningImpact(chosen, metrics)
  function toggle(item: Activity) {
    setSelected(previous => {
      const next = new Set(previous)
      if (next.has(item.id)) {
        next.delete(item.id)
        if (item.type === 'story' && !linked.has(item.id)) orderedChildren(activities, item.id).forEach(child => next.delete(child.id))
      } else next.add(item.id)
      return next
    })
  }
  function row(item: Activity, child = false) {
    const already = linked.has(item.id)
    const available = candidateIds.has(item.id)
    const context = new Set([...linked, ...[...selected].filter(id => id !== item.id)])
    const issue = already ? null : manualPlanningIssue(item, sprint, context)
    const sections = descriptionSections(item.description)
    const children = item.type === 'story' ? orderedChildren(candidates, item.id).filter(candidate => !query ||
      `${item.title} ${item.description} ${candidate.title} ${candidate.description}`.toLocaleLowerCase('it-IT').includes(query)) : []
    const showChildren = expanded.has(item.id) || Boolean(query)
    return <article className={`planning-item${child ? ' planning-child' : ''}`} key={item.id}>
      <div className="planning-item-main">
        {available && <label><input type="checkbox" aria-label={`Seleziona ${item.title}`} checked={selected.has(item.id) || item.type === 'subtask' && selected.has(item.parent_id ?? '')} disabled={busy || Boolean(issue) || item.type === 'subtask' && selected.has(item.parent_id ?? '')} onChange={() => toggle(item)}/><strong>{item.title}</strong></label>}
        {!available && <strong>{item.title}</strong>}
        <p>{item.type === 'story' ? 'User Story' : item.type === 'task' ? 'Task indipendente' : 'Subtask'} · {priorityLabels[item.priority]} · {statusLabels[item.status]} · {item.type === 'story' ? item.estimate_points === null ? 'SP mancanti' : `${item.estimate_points} SP` : item.estimate_minutes === null ? 'Stima mancante' : formatEstimateMinutes(item.estimate_minutes)}{child ? ` · Story ${activities.find(parent => parent.id === item.parent_id)?.title ?? ''}` : ''}{already ? ' · Già nello Sprint' : ''}</p>
        <ActivityDueDate date={item.due_date}/>
        {issue && available && <p className="warning">{issue} <button type="button" className="quiet" onClick={() => openActivity(item)}>Apri scheda</button></p>}
        {children.length > 0 && <button type="button" className="quiet" aria-label={`${showChildren ? 'Comprimi' : 'Espandi'} Subtask di ${item.title}`} aria-expanded={showChildren} disabled={Boolean(query)} onClick={() => setExpanded(previous => { const next = new Set(previous); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next })}>{showChildren ? '▾' : '▸'} {children.length} Subtask</button>}
        {(sections.summary || sections.criteria || item.type === 'story' && children.length > 0) && <details><summary>Dettagli {item.type === 'story' ? `· ${children.length} Subtask disponibili` : ''}</summary>
          {sections.summary && <p className="planning-description">{sections.summary}</p>}
          {sections.criteria && <><h4>Acceptance Criteria</h4><p className="planning-description">{sections.criteria}</p></>}
          {item.type === 'story' && children.length > 0 && <ul>{children.map(entry => <li key={entry.id}>{entry.title} · {statusLabels[entry.status]} · {entry.estimate_minutes === null ? 'Stima mancante' : formatEstimateMinutes(entry.estimate_minutes)}{entry.due_date && <> · <ActivityDueDate date={entry.due_date}/></>}</li>)}</ul>}
        </details>}
      </div>
      {children.length > 0 && showChildren && <div className="planning-children">{children.map(entry => row(entry, true))}</div>}
    </article>
  }
  async function addSelected() {
    if (busy || !selected.size) return
    const latest = offlineClient?.snapshot()
    const currentSprint = latest?.sprints.find(item => item.id === sprint.id) ?? sprint
    const currentActivities = latest?.activities ?? activities
    const currentLinks = latest?.links ?? links
    const planned = new Set(currentLinks.filter(link => link.sprint_id === sprint.id).map(link => link.activity_id))
    const topChosen = sortActivities(currentActivities.filter(item => selected.has(item.id) && item.type !== 'subtask'))
    const children = currentActivities.filter(item => selected.has(item.id) && item.type === 'subtask' && !topChosen.some(parent => parent.id === item.parent_id))
      .sort((a, b) => (currentActivities.find(parent => parent.id === a.parent_id)?.rank ?? 0) - (currentActivities.find(parent => parent.id === b.parent_id)?.rank ?? 0) ||
        (a.subtask_rank ?? 0) - (b.subtask_rank ?? 0) || a.id.localeCompare(b.id))
    const ordered = [...topChosen, ...children]
    const validation = new Set(planned)
    const errors: Record<string, string> = {}
    for (const id of selected) if (!currentActivities.some(item => item.id === id)) errors[id] = 'Attività non più disponibile.'
    for (const item of ordered) {
      const issue = manualPlanningIssue(item, currentSprint, validation)
      if (issue) errors[item.id] = issue
      else validation.add(item.id)
    }
    if (Object.keys(errors).length) { setOutcomes(errors); report('Controlla le attività segnalate prima di aggiungere. Nessuna aggiunta eseguita.'); return }
    const currentMetrics = sprintMetrics(currentSprint, entriesForSprint(currentSprint, currentLinks, currentActivities), latest?.sessions ?? [], Date.now())
    const currentImpact = planningImpact(ordered, currentMetrics)
    const summary = `${ordered.length} attività: +${currentImpact.addedSp} SP e +${currentImpact.addedMinutes} minuti di Task indipendenti. Totali ${currentImpact.plannedSp}/${currentSprint.capacity_sp} SP e ${currentImpact.taskMinutes}/${currentSprint.capacity_minutes} minuti.`
    if (!window.confirm(`Aggiungere allo Sprint? ${summary}${currentImpact.exceeds ? ' La capacità dichiarata viene superata: confermi?' : ''}`)) return
    setBusy(true); setOutcomes({})
    const completed: string[] = []
    try {
      for (const item of ordered) {
        try { await addSprintActivity(sprint.id, item.id); completed.push(item.id,...(item.type === 'story' ? currentActivities.filter(child => child.parent_id === item.id && !child.archived_at).map(child => child.id) : [])); setOutcomes(previous => ({ ...previous, [item.id]: 'Aggiunta locale in attesa di sincronizzazione.' })) }
        catch (cause) {
          const message = cause instanceof Error ? cause.message : 'Aggiunta non riuscita'
          setOutcomes(previous => ({ ...previous, [item.id]: message }))
          report(`Aggiunta di “${item.title}” non riuscita: ${message}. Le attività già aggiunte non saranno ripetute.`)
          break
        }
      }
      setSelected(previous => new Set([...previous].filter(id => !completed.includes(id))))
      await refresh()
    } catch (cause) { report(cause instanceof Error ? cause.message : 'Aggiornamento della pianificazione non riuscito; controlla la sincronizzazione.') }
    finally { setBusy(false) }
  }
  return <section className="planning"><header className="planning-header"><div><h2>Aggiungi dal Product Backlog</h2>{chosen.length > 0 && <p>{chosen.length} {chosen.length === 1 ? 'attività selezionata' : 'attività selezionate'}</p>}</div><button type="button" className="secondary" aria-expanded={opened} aria-controls="planning-content" onClick={() => onOpenedChange(!opened)}>{opened ? 'Comprimi sezione' : 'Espandi sezione'}</button></header>
    <div id="planning-content" className="planning-content" hidden={!opened}>
    <p>Selezionando una Story includi automaticamente tutti i suoi Subtask non archiviati. Quelli senza stima sono Da rifinire; non aumentano SP o ore dei Task indipendenti.</p>
    <label>Cerca attività<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Titolo o descrizione"/></label>
    <div className="planning-list">{top.length ? top.map(item => row(item)) : <p>Nessuna attività disponibile per questa ricerca.</p>}</div>
    {chosen.length > 0 && <div className="planning-summary"><h3>Selezione ({chosen.length})</h3><p>{chosen.map(item => item.title).join(', ')}</p>
      <p>+{impact.addedSp} SP; +{impact.addedMinutes} minuti di Task indipendenti. Totali: {impact.plannedSp}/{sprint.capacity_sp} SP e {impact.taskMinutes}/{sprint.capacity_minutes} minuti.</p>
      {impact.exceeds && <p className="warning">La selezione supera la capacità dichiarata; servirà conferma.</p>}
      <div className="actions"><button type="button" disabled={busy} onClick={() => void addSelected()}>{busy ? 'Aggiunta…' : 'Conferma selezione'}</button><button type="button" className="secondary" disabled={busy} onClick={() => setSelected(new Set())}>Annulla selezione</button></div></div>}
    {Object.keys(outcomes).length > 0 && <div role="status"><h3>Esiti della selezione</h3><ul>{Object.entries(outcomes).map(([id, outcome]) => <li key={id}>{activities.find(item => item.id === id)?.title ?? id}: {outcome}</li>)}</ul><p>Le aggiunte locali restano soggette alla sincronizzazione; i conflitti sono mostrati separatamente.</p></div>}
    </div>
  </section>
}
