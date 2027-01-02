import ActivityDueDate from './ActivityDueDate'
import { useState } from 'react'
import { addStrategicLink } from './api'
import { formatEstimateMinutes, orderedChildren, priorityLabels, sortActivities, statusLabels, type Activity } from './domain'
import { descriptionSections } from './planning'
import type { StrategicLink, StrategicNode } from './strategy'

export default function StrategyActivityPicker({ kr, activities, links, refresh }: {
  kr: StrategicNode; activities: Activity[]; links: StrategicLink[]; refresh: () => Promise<void>
}) {
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const active = new Set(links.filter(link => link.kr_id === kr.id && !link.removed_at).map(link => link.activity_id))
  const available = activities.filter(item => !item.archived_at && item.owner_id === kr.owner_id)
  const query = search.trim().toLocaleLowerCase('it-IT')
  const top = sortActivities(available.filter(item => item.type !== 'subtask')).filter(item => !query ||
    `${item.title} ${item.description}`.toLocaleLowerCase('it-IT').includes(query) ||
    item.type === 'story' && orderedChildren(available, item.id).some(child => `${child.title} ${child.description}`.toLocaleLowerCase('it-IT').includes(query)))
  function row(item: Activity, isChild = false) {
    const children = item.type === 'story' ? orderedChildren(available, item.id) : []
    const showChildren = !query || `${item.title} ${item.description}`.toLocaleLowerCase('it-IT').includes(query)
    const visibleChildren = showChildren ? children : children.filter(child => `${child.title} ${child.description}`.toLocaleLowerCase('it-IT').includes(query))
    const sections = descriptionSections(item.description)
    return <article className={`strategy-activity-card${isChild ? ' strategy-activity-child' : ''}`} key={item.id}>
      <div className="strategy-activity-main">
        {isChild ? <strong>{item.title}</strong> : <label><input type="checkbox" aria-label={`Seleziona ${item.title}`} checked={active.has(item.id) || selected.has(item.id)} disabled={busy || active.has(item.id)} onChange={() => setSelected(previous => {
          const next = new Set(previous); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next
        })}/><strong>{item.title}</strong></label>}
        <p>{item.type === 'story' ? 'User Story' : item.type === 'task' ? 'Task indipendente' : 'Subtask'} · {priorityLabels[item.priority]} · {statusLabels[item.status]} · {item.type === 'story' ? item.estimate_points === null ? 'SP mancanti' : `${item.estimate_points} SP` : item.estimate_minutes === null ? 'Stima mancante' : formatEstimateMinutes(item.estimate_minutes)}
          {isChild && ` · Story ${activities.find(parent => parent.id === item.parent_id)?.title ?? ''}`}{active.has(item.id) && ' · Già collegata'}{isChild && ` · ${active.has(item.parent_id ?? '') || selected.has(item.parent_id ?? '') ? 'Eredita il link dalla Story' : 'Collegabile tramite la Story'}`}</p>
        <ActivityDueDate date={item.due_date}/>
        {(sections.summary || sections.criteria) && <details><summary>Descrizione e Acceptance Criteria</summary>{sections.summary && <p>{sections.summary}</p>}{sections.criteria && <><h4>Acceptance Criteria</h4><p>{sections.criteria}</p></>}</details>}
      </div>
      {visibleChildren.length > 0 && <details className="strategy-activity-children" key={`${item.id}-${query}`} open={Boolean(query)}><summary>Subtask ({visibleChildren.length})</summary><div>{visibleChildren.map(child => row(child, true))}</div></details>}
    </article>
  }
  async function addSelected() {
    const ids = top.filter(item => selected.has(item.id) && !active.has(item.id)).map(item => item.id)
    const hiddenIds = available.filter(item => selected.has(item.id) && !active.has(item.id) && !ids.includes(item.id)).map(item => item.id)
    const ordered = [...ids, ...hiddenIds]
    if (busy) return
    if (ordered.length !== selected.size) { setError('La selezione è cambiata durante la sincronizzazione. Annullala e scegli di nuovo le attività disponibili.'); return }
    if (!ordered.length || !window.confirm(`Collegare ${ordered.length} attività al Key Result “${kr.title}”? I Subtask delle Story selezionate erediteranno il collegamento.`)) return
    setBusy(true); setError(''); setNotice('')
    const completed: string[] = []
    try {
      for (const id of ordered) {
        try { await addStrategicLink(kr.id, id); completed.push(id) }
        catch (cause) {
          setError(`Collegamento di “${activities.find(item => item.id === id)?.title ?? id}” non riuscito: ${cause instanceof Error ? cause.message : 'errore sconosciuto'}. ${completed.length} già accodati; gli altri restano selezionati.`)
          break
        }
      }
      setSelected(previous => new Set([...previous].filter(id => !completed.includes(id))))
      if (completed.length) setNotice(`${completed.length} ${completed.length === 1 ? 'collegamento accodato' : 'collegamenti accodati'}; verifica la sincronizzazione.`)
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Aggiornamento dei collegamenti non riuscito') }
    finally { setBusy(false) }
  }
  return <div className="strategy-activity-picker"><p>Seleziona Story e Task. I Subtask ereditano i link della Story e non sono collegabili singolarmente.</p>
    <label>Cerca attività<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Titolo, descrizione o criteri"/></label>
    <div className="strategy-activity-list">{top.length ? top.map(item => row(item)) : <p>Nessuna attività disponibile per questa ricerca.</p>}</div>
    {selected.size > 0 && <div className="strategy-selection-summary"><p>{selected.size} {selected.size === 1 ? 'attività selezionata' : 'attività selezionate'}: {activities.filter(item => selected.has(item.id)).map(item => item.title).join(', ')}</p><div className="actions"><button type="button" disabled={busy} onClick={() => void addSelected()}>Conferma collegamenti</button><button type="button" className="secondary" disabled={busy} onClick={() => setSelected(new Set())}>Annulla selezione</button></div></div>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert" className="error">{error}</p>}
  </div>
}
