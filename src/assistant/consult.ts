import { formatEstimateMinutes, priorityLabels, sortActivities } from '../domain'
import type { Snapshot } from '../offline/model'
import { entriesForSprint, formatDuration, productBacklogActivities, sessionSeconds, sprintMetrics, sprintState } from '../sprint'
import { krProgress, objectiveProgress } from '../strategy'

const italianNumber = (value: number): string => new Intl.NumberFormat('it-IT',{maximumFractionDigits:6}).format(value)
function italianDate(value: string): string {
  const date=new Date(value)
  return Number.isNaN(date.getTime()) ? 'data non disponibile' : new Intl.DateTimeFormat('it-IT',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(date)
}
function strategicAnswer(snapshot: Snapshot, history: boolean, nodeId?: string, question=''): string {
  const strategy=snapshot.strategy
  const all=strategy?.nodes ?? []
  const nodes=history ? all : all.filter(item => !item.archived_at)
  if (!nodes.length) return 'Nessuna visione o obiettivo strategico registrato.'
  const selected=nodeId ? nodes.find(item => item.id===nodeId) : undefined
  if (nodeId && !selected) return 'Elemento strategico non disponibile: indica quale intendi.'
  const ancestors=(id: string, ancestorId: string): boolean => {
    let node=all.find(item => item.id===id)
    while (node?.parent_id) { if (node.parent_id===ancestorId) return true; node=all.find(item => item.id===node?.parent_id) }
    return false
  }
  const scoped=selected ? nodes.filter(item => item.id===selected.id || ancestors(item.id,selected.id) || ancestors(selected.id,item.id)) : nodes
  const showContext=Boolean(selected?.kind==='values' || selected?.kind==='vision' || selected?.kind==='annual' || /\b(?:valori|visione|vision|annuali?|annual)\b/i.test(question))
  const lines: string[]=[]
  if (showContext) {
    for (const values of scoped.filter(item=>item.kind==='values').slice(0,1)) lines.push(`Valori personali: ${values.description}.`)
    const visions=scoped.filter(item => item.kind==='vision')
    for (const vision of visions.slice(0,2)) lines.push(`Visione: ${vision.title}${vision.archived_at ? ' (archiviata)' : ''}${vision.qualitative ? ` · valutazione: ${vision.qualitative}` : ''}.`)
    if (visions.length>2) lines.push(`Altre ${visions.length-2} visioni non elencate.`)
    const annuals=scoped.filter(item => item.kind==='annual').sort((a,b)=>(b.year ?? 0)-(a.year ?? 0))
    for (const annual of annuals.slice(0,8))
      lines.push(`Obiettivo annuale ${annual.year}: ${annual.title}${annual.archived_at ? ' (archiviato)' : ''}${annual.metric ? ` · ${annual.metric}: ${annual.current_value===null ? 'non misurato' : italianNumber(annual.current_value)}${annual.unit ? ` ${annual.unit}` : ''}${annual.target===null ? '' : ` / ${italianNumber(annual.target)}${annual.unit ? ` ${annual.unit}` : ''}`}` : ''}${annual.qualitative ? ` · valutazione: ${annual.qualitative}` : ''}.`)
    if (annuals.length>8) lines.push(`Altri ${annuals.length-8} obiettivi annuali non elencati.`)
  }
  const objectives=scoped.filter(item => item.kind==='objective').sort((a,b)=>(b.year ?? 0)-(a.year ?? 0) || (b.quarter ?? 0)-(a.quarter ?? 0) || a.title.localeCompare(b.title,'it'))
  if (!objectives.length && !lines.length) return 'Nessun Objective trimestrale disponibile per la richiesta.'
  const visibleObjectives=objectives.slice(0,12)
  for (const objective of visibleObjectives) {
    const progress=objectiveProgress(objective.id,all)
    const value=progress.value===null ? 'progresso non disponibile' : `progresso ${italianNumber(progress.value)}%`
    const coverage=progress.total===0 ? 'nessun KR attivo' : progress.complete ? '' : ` · copertura parziale: ${progress.measured}/${progress.total} KR misurati`
    lines.push(`Objective ${objective.year} · Q${objective.quarter}: ${objective.title}${objective.archived_at ? ' (archiviato)' : ''} — ${value}${coverage}.`)
    const results=scoped.filter(item => item.kind==='kr' && item.parent_id===objective.id).sort((a,b)=>a.title.localeCompare(b.title,'it'))
    for (const kr of results.slice(0,8)) {
      const progress=krProgress(kr)
      const status=progress===null ? 'progresso non disponibile' : `progresso ${italianNumber(progress.raw)}%${progress.raw>100 ? ' (oltre il target)' : progress.raw<0 ? ' (in regressione)' : ''}`
      const current=kr.current_value===null ? 'non misurato' : italianNumber(kr.current_value)
      const unit=kr.unit ? ` ${kr.unit}` : ''
      const links=strategy?.strategicLinks.filter(link => link.kr_id===kr.id && !link.removed_at) ?? []
      const activities=[...new Set(links.map(link => snapshot.activities.find(item => item.id===link.activity_id)?.title).filter((title): title is string => Boolean(title)))]
      const linked=activities.length ? ` · attività collegate: ${activities.slice(0,5).join(', ')}${activities.length>5 ? ` e altre ${activities.length-5}` : ''}` : ' · nessuna attività collegata'
      const updates=strategy?.strategicUpdates.filter(update => update.node_id===kr.id).sort((a,b)=>b.at.localeCompare(a.at)) ?? []
      const latest=history && updates[0] ? ` · aggiornato ${italianDate(updates[0].at)}` : ''
      lines.push(`  KR: ${kr.title}${kr.archived_at ? ' (archiviato)' : ''} — ${current}${unit} / ${kr.target===null ? 'target non disponibile' : `${italianNumber(kr.target)}${unit}`} · ${status}${kr.mode==='automatic' ? ' · calcolo automatico' : ''}${kr.due_date ? ` · scadenza ${italianDate(kr.due_date)}` : ''}${linked}${latest}.`)
    }
    if (results.length>8) lines.push(`  Altri ${results.length-8} KR non elencati.`)
  }
  if (objectives.length>12) lines.push(`Altri ${objectives.length-12} Objective non elencati.`)
  if (!objectives.length && !showContext) lines.push('Nessun Objective trimestrale disponibile.')
  return lines.join('\n')
}

export function answerQuery(topic: string, snapshot: Snapshot, activityId?: string, question?: string): string {
  const visible = sortActivities(snapshot.activities.filter(item => !item.archived_at))
  const active = snapshot.sprints.find(item => sprintState(item) === 'active')
  if (topic === 'strategy' || topic === 'strategy_history') {
    return strategicAnswer(snapshot,topic==='strategy_history',activityId,question)
  }
  if (topic === 'current') {
    const current = visible.find(item => item.status === 'in_progress')
    return current ? `In Progress: ${current.title}.` : 'Nessuna attività è In Progress.'
  }
  if (topic === 'blocked' || topic === 'incomplete') {
    const selected = visible.filter(item => topic === 'blocked' ? item.status === 'blocked' : item.status !== 'done')
    return selected.length ? `${topic === 'blocked' ? 'Blocked' : 'Incomplete'} (${selected.length}): ${selected.slice(0, 20).map(item => item.title).join('; ')}${selected.length > 20 ? '; altre attività non elencate' : ''}.`
      : topic === 'blocked' ? 'Nessuna attività è Blocked.' : 'Nessuna attività incompleta.'
  }
  if (topic === 'priorities') {
    const backlog = sortActivities(productBacklogActivities(snapshot.activities, snapshot.sprints, snapshot.links)).filter(item => item.type !== 'subtask')
    return backlog.length ? backlog.slice(0, 25).map((item, index) => `${index + 1}. ${item.title} — ${priorityLabels[item.priority]}`).join('\n') : 'Il Product Backlog è vuoto.'
  }
  if (topic === 'history') {
    const closed = snapshot.sprints.filter(item => sprintState(item) === 'closed')
    return closed.length ? `Sprint conclusi: ${closed.length}. ${closed.slice(-5).map(item => `${item.starts_on}–${item.ends_on}: ${item.goal || 'senza goal'}`).join('; ')}.` : 'Nessuno Sprint concluso nello storico sincronizzato.'
  }
  if (topic === 'sessions') {
    const total = snapshot.sessions.reduce((sum, item) => sum + sessionSeconds(item), 0)
    return `Sessioni registrate: ${snapshot.sessions.length}. Tempo complessivo: ${formatDuration(total)}.`
  }
  if (topic === 'activity') {
    const item = visible.find(candidate => candidate.id === activityId)
    if (!item) return 'Attività non disponibile: indica quale attività intendi.'
    const sessions = snapshot.sessions.filter(session => session.activity_id === item.id)
    return `${item.title}: ${priorityLabels[item.priority]}, ${item.status}, stima ${item.type === 'story' ? item.estimate_points === null ? 'non disponibile' : `${item.estimate_points} SP` : item.estimate_minutes === null ? 'non disponibile' : formatEstimateMinutes(item.estimate_minutes)}, ${sessions.length} sessioni, ${formatDuration(sessions.reduce((sum, session) => sum + sessionSeconds(session), 0))} di tempo diretto.`
  }
  if (topic === 'capacity' || topic === 'overview') {
    if (!active) return 'Nessuno Sprint attivo. Il backlog contiene ' + visible.length + ' attività.'
    const metrics = sprintMetrics(active, entriesForSprint(active, snapshot.links, snapshot.activities), snapshot.sessions)
    return `Sprint ${active.starts_on}–${active.ends_on}${active.goal ? `, ${active.goal}` : ''}. Ore dichiarate: ${active.capacity_minutes / 60}; ore effettive: ${(metrics.actual_seconds / 3600).toFixed(2).replace('.', ',')}; ore residue: ${Math.max(0, (active.capacity_minutes * 60 - metrics.actual_seconds) / 3600).toFixed(2).replace('.', ',')}. Task indipendenti stimati: ${formatEstimateMinutes(metrics.independent_task_estimate_minutes)}. Capacità SP: ${metrics.capacity_sp}; SP pianificati: ${metrics.planned_sp}; SP completati: ${metrics.completed_sp}. Attività completate: ${metrics.completed_count}/${metrics.total_count}.`
  }
  throw new Error('Argomento di consultazione non valido')
}
