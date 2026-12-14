import { createClient } from '@supabase/supabase-js'
import type { Activity, ActivityInput, Priority } from './domain'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const configured = Boolean(url && key)
export const supabase = configured ? createClient(url, key) : null

export async function listActivities(): Promise<Activity[]> {
  if (!supabase) throw new Error('Supabase non configurato')
  const { data, error } = await supabase.from('activities').select('*')
  if (error) throw error
  return data as Activity[]
}

export async function saveActivity(input: ActivityInput, ownerId: string, id?: string): Promise<void> {
  if (!supabase) throw new Error('Supabase non configurato')
  const payload = { ...input, title: input.title.trim() }
  const result = id
    ? await supabase.from('activities').update(payload).eq('id', id).select('id').single()
    : await supabase.from('activities').insert({ ...payload, owner_id: ownerId, rank: 0 }).select('id').single()
  if (result.error) throw result.error
}

export async function deleteActivity(id: string): Promise<void> {
  if (!supabase) throw new Error('Supabase non configurato')
  const { data, error } = await supabase.from('activities').delete().eq('id', id).select('id').single()
  if (error) throw error
  if (!data) throw new Error('Attività non eliminata')
}

export async function reorderActivities(priority: Priority, ids: string[]): Promise<void> {
  if (!supabase) throw new Error('Supabase non configurato')
  const { error } = await supabase.rpc('reorder_activities', { p_priority: priority, p_ids: ids })
  if (error) throw error
}
