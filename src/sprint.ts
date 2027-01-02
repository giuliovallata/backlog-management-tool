import type { Activity, ActivityType, Priority, Status } from './domain'

export type Sprint = {
  id: string; owner_id: string; starts_on: string; ends_on: string; goal: string | null;
  capacity_minutes: number; capacity_sp: number; closed_at: string | null;
  closed_metrics: SprintMetrics | null; created_at: string; updated_at: string;
  sync_version?: number; lifecycle_state?: 'active' | 'draft' | 'closed'
}
export type SprintInput = Pick<Sprint, 'starts_on' | 'ends_on' | 'goal' | 'capacity_minutes' | 'capacity_sp'>
export type ActivitySnapshot = Pick<Activity, 'title' | 'type' | 'parent_id' | 'priority' | 'rank' | 'status' | 'estimate_points' | 'estimate_minutes' | 'archived_at'>
export type SprintActivity = { sprint_id: string; activity_id: string; owner_id: string; added_at: string; closed_snapshot: ActivitySnapshot | null }
export type TimeSession = { id: string; owner_id: string; activity_id: string; sprint_id: string | null; started_at: string; ended_at: string | null }
export type SprintMetrics = {
  capacity_minutes: number; capacity_sp: number; actual_seconds: number;
  independent_task_estimate_minutes: number; planned_sp: number; completed_sp: number;
  total_count: number; completed_count: number
}
export type SprintEntry = { id: string; title: string; type: ActivityType; parent_id: string | null; priority: Priority; rank: number; status: Status; estimate_points: number | null; estimate_minutes: number | null; archived_at: string | null }

export function sprintState(sprint: Sprint): 'active' | 'draft' | 'closed' {
  return sprint.lifecycle_state ?? (sprint.closed_at ? 'closed' : 'active')
}

/** Display partition only: never archive or delete work when it is planned. */
export function productBacklogActivities(activities: Activity[], sprints: Sprint[], links: SprintActivity[]): Activity[] {
  const activeIds = new Set(sprints.filter(sprint => sprintState(sprint) === 'active').map(sprint => sprint.id))
  const planned = new Set(links.filter(link => activeIds.has(link.sprint_id)).map(link => link.activity_id))
  const available = activities.filter(item => !item.archived_at && !planned.has(item.id))
  const stories = new Set(available.filter(item => item.type === 'story').map(item => item.id))
  return available.filter(item => item.type !== 'subtask' || (item.parent_id !== null && stories.has(item.parent_id)))
}

export function entriesForSprint(sprint: Sprint, links: SprintActivity[], activities: Activity[]): SprintEntry[] {
  const byId = new Map(activities.map(activity => [activity.id, activity]))
  return links.filter(link => link.sprint_id === sprint.id).flatMap(link => {
    const source = sprint.closed_at ? link.closed_snapshot : byId.get(link.activity_id)
    return source ? [{ id: link.activity_id, title: source.title, type: source.type, parent_id: source.parent_id,
      priority: source.priority, rank: source.rank, status: source.status, estimate_points: source.estimate_points,
      estimate_minutes: source.estimate_minutes, archived_at: source.archived_at }] : []
  })
}

export function sessionSeconds(session: TimeSession, now = Date.now()): number {
  return Math.max(0, (session.ended_at ? Date.parse(session.ended_at) : now) - Date.parse(session.started_at)) / 1000
}

export function storySeconds(storyId: string, activities: Activity[], sessions: TimeSession[], now = Date.now()): number {
  const ids = new Set([storyId, ...activities.filter(activity => activity.parent_id === storyId).map(activity => activity.id)])
  return sessions.reduce((sum, session) => sum + (ids.has(session.activity_id) ? sessionSeconds(session, now) : 0), 0)
}

export function sprintMetrics(sprint: Sprint, entries: SprintEntry[], sessions: TimeSession[], now = Date.now()): SprintMetrics {
  if (sprint.closed_at && sprint.closed_metrics) return sprint.closed_metrics
  const storyEntries = entries.filter(entry => entry.type === 'story')
  const sumPoints = (items: SprintEntry[]) => items.reduce((sum, entry) => sum + Math.round((entry.estimate_points ?? 0) * 100), 0) / 100
  return {
    capacity_minutes: sprint.capacity_minutes, capacity_sp: sprint.capacity_sp,
    actual_seconds: sessions.filter(session => session.sprint_id === sprint.id).reduce((sum, session) => sum + sessionSeconds(session, now), 0),
    independent_task_estimate_minutes: entries.filter(entry => entry.type === 'task').reduce((sum, entry) => sum + (entry.estimate_minutes ?? 0), 0),
    planned_sp: sumPoints(storyEntries),
    completed_sp: sumPoints(storyEntries.filter(entry => entry.status === 'done')),
    total_count: entries.length, completed_count: entries.filter(entry => entry.status === 'done').length
  }
}

export function formatDuration(seconds: number): string {
  const whole = Math.floor(Math.max(0, seconds))
  return `${Math.floor(whole / 3600)}:${String(Math.floor(whole % 3600 / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`
}
