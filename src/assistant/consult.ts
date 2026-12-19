import { priorityLabels, sortActivities } from '../domain'
import type { Snapshot } from '../offline/model'
import { entriesForSprint, formatDuration, sessionSeconds, sprintMetrics, sprintState } from '../sprint'

export function answerQuery(topic: string, snapshot: Snapshot, activityId?: string): string {
  const visible = sortActivities(snapshot.activities.filter(item => !item.archived_at))
  const active = snapshot.sprints.find(item => sprintState(item) === 'active')
  if (topic === 'current') {
    const current = visible.find(item => item.status === 'in_progress')
    return current ? `In Progress: ${current.title}.` : 'Nessuna attività è In Progress.'
  }
  if (topic === 'blocked' || topic === 'incomplete') {
    const selected = visible.filter(item => topic === 'blocked' ? item.status === 'blocked' : item.status !== 'done')
    return selected.length ? `${topic === 'blocked' ? 'Blocked' : 'Incomplete'} (${selected.length}): ${selected.slice(0, 20).map(item => item.title).join('; ')}${selected.length > 20 ? '; altre attività non elencate' : ''}.`
      : topic === 'blocked' ? 'Nessuna attività è Blocked.' : 'Nessuna attività incompleta.'
  }
  if (topic === 'priorities') return visible.length ? visible.slice(0, 25).map((item, index) => `${index + 1}. ${item.title} — ${priorityLabels[item.priority]}`).join('\n')
    : 'Il Product Backlog è vuoto.'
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
    return `${item.title}: ${priorityLabels[item.priority]}, ${item.status}, ${sessions.length} sessioni, ${formatDuration(sessions.reduce((sum, session) => sum + sessionSeconds(session), 0))} di tempo diretto.`
  }
  if (topic === 'capacity' || topic === 'overview') {
    if (!active) return 'Nessuno Sprint attivo. Il backlog contiene ' + visible.length + ' attività.'
    const metrics = sprintMetrics(active, entriesForSprint(active, snapshot.links, snapshot.activities), snapshot.sessions)
    return `Sprint ${active.starts_on}–${active.ends_on}${active.goal ? `, ${active.goal}` : ''}. Ore dichiarate: ${active.capacity_minutes / 60}; ore effettive: ${(metrics.actual_seconds / 3600).toFixed(2).replace('.', ',')}; ore residue: ${Math.max(0, (active.capacity_minutes * 60 - metrics.actual_seconds) / 3600).toFixed(2).replace('.', ',')}. Task indipendenti stimati: ${metrics.independent_task_estimate_minutes / 60} ore. Capacità SP: ${metrics.capacity_sp}; SP pianificati: ${metrics.planned_sp}; SP completati: ${metrics.completed_sp}. Attività completate: ${metrics.completed_count}/${metrics.total_count}.`
  }
  throw new Error('Argomento di consultazione non valido')
}
