export const priorities = ['highest', 'high', 'medium', 'low', 'none'] as const
export const priorityLabels: Record<Priority, string> = { highest: 'Highest', high: 'High', medium: 'Medium', low: 'Low', none: 'None' }
export const typeLabels: Record<ActivityType, string> = { story: 'User Story', task: 'Task', subtask: 'Subtask' }
export const statusLabels: Record<Status, string> = { todo: 'To Do', in_progress: 'In Progress', blocked: 'Blocked', done: 'Done' }
export type Priority = typeof priorities[number]
export type ActivityType = 'story' | 'task' | 'subtask'
export type Status = 'todo' | 'in_progress' | 'blocked' | 'done'
export type Activity = {
  id: string; owner_id: string; title: string; description: string; type: ActivityType;
  parent_id: string | null; priority: Priority; rank: number; status: Status;
  estimate_points: number | null; estimate_minutes: number | null; due_date: string | null;
  created_at: string; updated_at: string
}
export type ActivityInput = Pick<Activity, 'title' | 'description' | 'type' | 'parent_id' | 'priority' | 'status' | 'estimate_points' | 'estimate_minutes' | 'due_date'>

export function validateActivity(input: ActivityInput, stories: Activity[]): string | null {
  if (!input.title.trim()) return 'Inserisci un titolo.'
  if (input.title.trim().length > 200) return 'Il titolo non può superare 200 caratteri.'
  if (input.type === 'subtask' && !stories.some(s => s.id === input.parent_id && s.type === 'story')) return 'Seleziona una User Story.'
  if (input.type !== 'subtask' && input.parent_id) return 'Solo i Subtask possono avere una User Story padre.'
  if (input.type === 'story' && input.estimate_minutes !== null) return 'Le User Story si stimano in SP.'
  if (input.type !== 'story' && input.estimate_points !== null) return 'Task e Subtask si stimano in ore.'
  if (input.estimate_points !== null && (!Number.isFinite(input.estimate_points) || input.estimate_points <= 0)) return 'La stima deve essere positiva.'
  if (input.estimate_minutes !== null && (!Number.isInteger(input.estimate_minutes) || input.estimate_minutes <= 0)) return 'La stima deve essere positiva.'
  return null
}

export function sortActivities(items: Activity[]): Activity[] {
  return [...items].sort((a, b) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority) || a.rank - b.rank || a.id.localeCompare(b.id))
}

export function movedIds(items: Activity[], selected: Activity, direction: -1 | 1): string[] | null {
  const ids = sortActivities(items.filter(a => a.priority === selected.priority)).map(a => a.id)
  const index = ids.indexOf(selected.id)
  const target = index + direction
  if (index < 0 || target < 0 || target >= ids.length) return null
  ;[ids[index], ids[target]] = [ids[target], ids[index]]
  return ids
}
