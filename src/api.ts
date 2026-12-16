import { createClient } from '@supabase/supabase-js'
import type { Activity, ActivityInput, Priority } from './domain'
import type { Sprint, SprintActivity, SprintInput, TimeSession } from './sprint'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const configured = Boolean(url && key)
export const supabase = configured ? createClient(url, key) : null

async function allRows<T>(table: 'activities' | 'sprints' | 'sprint_activities' | 'time_sessions', order: string[]): Promise<T[]> {
  if (!supabase) throw new Error('Supabase non configurato')
  const rows: T[] = []
  for (let offset = 0; ; offset += 1000) {
    let query = supabase.from(table).select('*')
    for (const column of order) query = query.order(column)
    const { data, error } = await query.range(offset, offset + 999)
    if (error) throw error
    rows.push(...data as T[])
    if (data.length < 1000) return rows
  }
}

export async function listActivities(): Promise<Activity[]> {
  return allRows<Activity>('activities', ['id'])
}

export async function saveActivity(input: ActivityInput, ownerId: string, id?: string): Promise<void> {
  if (!supabase) throw new Error('Supabase non configurato')
  const { status: _status, ...fields } = input
  void _status
  const payload = { ...fields, title: input.title.trim() }
  const result = id
    ? await supabase.from('activities').update(payload).eq('id', id).select('id').single()
    : await supabase.from('activities').insert({ ...payload, status: 'todo', owner_id: ownerId, rank: 0 }).select('id').single()
  if (result.error) throw result.error
}

export async function deleteActivity(id: string): Promise<void> {
  if (!supabase) throw new Error('Supabase non configurato')
  const { error } = await supabase.rpc('archive_activity', { p_activity_id: id })
  if (error) throw error
}

export async function reorderActivities(priority: Priority, ids: string[]): Promise<void> {
  if (!supabase) throw new Error('Supabase non configurato')
  const { error } = await supabase.rpc('reorder_activities', { p_priority: priority, p_ids: ids })
  if (error) throw error
}

export async function listSprints(): Promise<Sprint[]> {
  return allRows<Sprint>('sprints', ['id'])
}
export async function createSprint(input: SprintInput, ownerId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase non configurato')
  const { error } = await supabase.from('sprints').insert({ ...input, owner_id: ownerId }).select('id').single()
  if (error) throw error
}
export async function updateSprint(id: string, input: SprintInput): Promise<void> {
  if (!supabase) throw new Error('Supabase non configurato')
  const { error } = await supabase.from('sprints').update(input).eq('id', id).is('closed_at', null).select('id').single()
  if (error) throw error
}
export async function listSprintActivities(): Promise<SprintActivity[]> {
  return allRows<SprintActivity>('sprint_activities', ['sprint_id', 'activity_id'])
}
export async function listSessions(): Promise<TimeSession[]> {
  return allRows<TimeSession>('time_sessions', ['id'])
}
async function callRpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  if (!supabase) throw new Error('Supabase non configurato')
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw error
  return data
}
export async function addSprintActivity(sprintId: string, activityId: string): Promise<void> {
  await callRpc('add_sprint_activity', { p_sprint_id: sprintId, p_activity_id: activityId })
}
export async function removeSprintActivity(sprintId: string, activityId: string): Promise<void> {
  await callRpc('remove_sprint_activity', { p_sprint_id: sprintId, p_activity_id: activityId })
}
export type TransitionResult = { changed?: boolean; requires_confirmation?: boolean; current_id?: string; current_title?: string }
export async function transitionActivity(activityId: string, status: string, confirmSwitch = false, expectedCurrent: string | null = null): Promise<TransitionResult> {
  return await callRpc('transition_activity', { p_activity_id: activityId, p_status: status, p_confirm_switch: confirmSwitch, p_expected_current: expectedCurrent }) as TransitionResult
}
export async function regularizeLegacyWip(resumeId: string | null): Promise<void> {
  await callRpc('regularize_legacy_wip', { p_resume_id: resumeId })
}
export type CloseResult = { closed?: boolean; requires_confirmation?: boolean; active_count?: number }
export async function closeSprint(sprintId: string, confirmStop = false): Promise<CloseResult> {
  return await callRpc('close_sprint', { p_sprint_id: sprintId, p_confirm_stop: confirmStop }) as CloseResult
}
