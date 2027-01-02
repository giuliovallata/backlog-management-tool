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
  created_at: string; updated_at: string; archived_at: string | null; legacy_wip: boolean;
  status_changed_at?: string | null;
  sync_version?: number
  subtask_rank?: number | null
}
export type ActivityInput = Pick<Activity, 'title' | 'description' | 'type' | 'parent_id' | 'priority' | 'status' | 'estimate_points' | 'estimate_minutes' | 'due_date'>

export function parseStoryPoints(raw: string): { points: number | null; error: string | null } {
  const value = raw.trim()
  if (!value) return { points: null, error: null }
  const match = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(value)
  if (!match) return { points: null, error: 'Inserisci gli SP con al massimo due decimali, per esempio 5 o 5,5.' }
  const hundredths = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  if (!Number.isSafeInteger(hundredths) || hundredths < 1 || hundredths > 9_999_999) {
    return { points: null, error: 'La stima SP deve essere positiva e non superare 99999,99.' }
  }
  return { points: hundredths / 100, error: null }
}

export function formatStoryPoints(points: number | null): string {
  return points === null ? '' : new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(points)
}

export function parseQuarterHours(raw: string): { minutes: number | null; error: string | null } {
  const value = raw.trim()
  if (!value) return { minutes: null, error: null }
  const match = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(value)
  if (!match) return { minutes: null, error: 'Inserisci le ore con la virgola, per esempio 1,25.' }
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  if (!Number.isSafeInteger(cents) || cents < 25 || cents % 25 !== 0 || cents * 3 / 5 > 2147483647) {
    return { minutes: null, error: 'La stima deve essere almeno 0,25 ore, in incrementi di 0,25.' }
  }
  return { minutes: cents * 3 / 5, error: null }
}

export function formatHours(minutes: number | null): string {
  if (minutes === null) return ''
  return new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(minutes / 60)
}

export function parseHoursMinutes(hoursRaw: string, minutesRaw: string): { minutes: number | null; error: string | null } {
  const hoursText = hoursRaw.trim(), minutesText = minutesRaw.trim()
  if (!hoursText && !minutesText) return { minutes: null, error: null }
  if ((hoursText && !/^\d+$/.test(hoursText)) || (minutesText && !/^\d+$/.test(minutesText))) {
    return { minutes: null, error: 'Inserisci ore e minuti interi non negativi.' }
  }
  const hours = Number(hoursText || '0'), minutes = Number(minutesText || '0')
  const total = hours * 60 + minutes
  if (!Number.isSafeInteger(total) || total > 2147483647 || minutes >= 60 || total <= 0) {
    return { minutes: null, error: 'La stima deve essere positiva, con minuti da 0 a 59.' }
  }
  return { minutes: total, error: null }
}

export function parseEstimatedDuration(raw: string): { minutes: number | null; error: string | null } {
  const text = raw.trim().toLocaleLowerCase('it-IT')
  if (!text) return { minutes: null, error: null }
  const combined = /^(\d+)\s*(?:h|ora|ore)\s+(?:e\s+)?(\d+)\s*(?:minuto|minuti|min)$/.exec(text)
  if (combined) return parseHoursMinutes(combined[1], combined[2])
  const minutes = /^(\d+)\s*(?:minuto|minuti|min)$/.exec(text)
  if (minutes) {
    const total = Number(minutes[1])
    return Number.isSafeInteger(total) && total > 0 && total <= 2147483647
      ? { minutes: total, error: null }
      : { minutes: null, error: 'La stima deve essere positiva e in minuti interi.' }
  }
  const hours = /^(\d+)(?:[,.](\d{1,2}))?\s*(?:h|ora|ore)$/.exec(text)
  if (hours) {
    const cents = Number(hours[1]) * 100 + Number((hours[2] ?? '').padEnd(2, '0'))
    const total = cents * 3 / 5
    return Number.isSafeInteger(total) && total > 0 && total <= 2147483647
      ? { minutes: total, error: null }
      : { minutes: null, error: 'La durata in ore deve corrispondere a minuti interi positivi.' }
  }
  return { minutes: null, error: 'Indica la stima in minuti o ore, per esempio 50 min o 1 h 20 min.' }
}

export function formatEstimateMinutes(minutes: number | null): string {
  if (minutes === null) return ''
  const hours = Math.floor(minutes / 60), remainder = minutes % 60
  return `${hours ? `${hours} h` : ''}${hours && remainder ? ' ' : ''}${remainder ? `${remainder} min` : ''}` || '0 min'
}

export function validateActivity(input: ActivityInput, stories: Activity[]): string | null {
  if (!input.title.trim()) return 'Inserisci un titolo.'
  if (input.title.trim().length > 200) return 'Il titolo non può superare 200 caratteri.'
  if (input.type === 'subtask' && !stories.some(s => s.id === input.parent_id && s.type === 'story')) return 'Seleziona una User Story.'
  if (input.type !== 'subtask' && input.parent_id) return 'Solo i Subtask possono avere una User Story padre.'
  if (input.type === 'story' && input.estimate_minutes !== null) return 'Le User Story si stimano in SP.'
  if (input.type !== 'story' && input.estimate_points !== null) return 'Task e Subtask si stimano in ore.'
  if (input.estimate_points !== null && (!Number.isFinite(input.estimate_points) || input.estimate_points <= 0)) return 'La stima deve essere positiva.'
  if (input.estimate_minutes !== null && (!Number.isSafeInteger(input.estimate_minutes) || input.estimate_minutes <= 0 || input.estimate_minutes > 2147483647)) return 'La stima deve essere positiva e in minuti interi.'
  return null
}

export function sortActivities(items: Activity[]): Activity[] {
  return [...items].sort((a, b) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority) || a.rank - b.rank || a.id.localeCompare(b.id))
}

export function movedIds(items: Activity[], selected: Activity, direction: -1 | 1, visibleIds?: ReadonlySet<string>): string[] | null {
  // RPC needs the entire non-archived priority group, including hidden Sprint members.
  const ids = sortActivities(items.filter(a => !a.archived_at && a.type !== 'subtask' && a.priority === selected.priority)).map(a => a.id)
  const visible = visibleIds ? ids.filter(id => visibleIds.has(id)) : ids
  const index = visible.indexOf(selected.id)
  const target = index + direction
  if (index < 0 || target < 0 || target >= visible.length) return null
  const first = ids.indexOf(visible[index]), second = ids.indexOf(visible[target])
  ;[ids[first], ids[second]] = [ids[second], ids[first]]
  return ids
}

export function orderedChildren(items: Activity[], parentId: string): Activity[] {
  return items.filter(item => !item.archived_at && item.type === 'subtask' && item.parent_id === parentId)
    .sort((a, b) => (a.subtask_rank ?? Number.MAX_SAFE_INTEGER) - (b.subtask_rank ?? Number.MAX_SAFE_INTEGER) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
}

export function movedChildIds(items: Activity[], selected: Activity, direction: -1 | 1): string[] | null {
  if (selected.type !== 'subtask' || !selected.parent_id) return null
  const ids = orderedChildren(items, selected.parent_id).map(item => item.id)
  const index = ids.indexOf(selected.id), target = index + direction
  if (index < 0 || target < 0 || target >= ids.length) return null
  ;[ids[index], ids[target]] = [ids[target], ids[index]]
  return ids
}
