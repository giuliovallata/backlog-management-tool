import type { Activity } from './domain'
import { sprintState, type Sprint, type SprintMetrics } from './sprint'

export function manualPlanningIssue(activity: Activity, sprint: Sprint | undefined, plannedIds: ReadonlySet<string>): string | null {
  if (!sprint || sprintState(sprint) !== 'active') return 'Crea o attiva uno Sprint prima di pianificare.'
  if (activity.archived_at) return 'Attività archiviata: non pianificabile.'
  if (plannedIds.has(activity.id)) return 'Attività già presente nello Sprint.'
  if (activity.status === 'in_progress') return 'Ferma prima l’attività In Progress.'
  if (activity.type === 'story' && activity.estimate_points === null) return 'Inserisci la stima in SP nella scheda prima di pianificare.'
  if (activity.type !== 'story' && activity.estimate_minutes === null) return 'Inserisci la stima in ore e minuti nella scheda prima di pianificare.'
  if (activity.type === 'subtask' && !plannedIds.has(activity.parent_id ?? '')) return 'Aggiungi prima la User Story allo stesso Sprint.'
  return null
}

export function planningImpact(activities: Activity[], metrics: SprintMetrics) {
  const addedSp = Math.round(activities.filter(item => item.type === 'story').reduce((sum, item) => sum + (item.estimate_points ?? 0) * 100, 0)) / 100
  const addedMinutes = activities.filter(item => item.type === 'task').reduce((sum, item) => sum + (item.estimate_minutes ?? 0), 0)
  const plannedSp = Math.round((metrics.planned_sp + addedSp) * 100) / 100
  const taskMinutes = metrics.independent_task_estimate_minutes + addedMinutes
  return { addedSp, addedMinutes, plannedSp, taskMinutes,
    exceeds: plannedSp > metrics.capacity_sp || taskMinutes > metrics.capacity_minutes }
}

export function descriptionSections(description: string): { summary: string; criteria: string } {
  const match = /(?:^|\n)(?:Criteri di accettazione|Acceptance Criteria)\s*:/i.exec(description)
  if (!match || match.index === undefined) return { summary: description.trim(), criteria: '' }
  return { summary: description.slice(0, match.index).trim(), criteria: description.slice(match.index + match[0].length).trim() }
}
