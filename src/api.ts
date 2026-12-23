import { createClient } from '@supabase/supabase-js'
import type { Activity, ActivityInput, Priority } from './domain'
import type { Sprint, SprintActivity, SprintInput, TimeSession } from './sprint'
import { changedActivityFields } from './offline/model'
import { OfflineClient } from './offline/client'
import type { StrategicNode, StrategySnapshot } from './strategy'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY
export const configured = Boolean(url && key)
export const supabase = configured ? createClient(url, key) : null
export const offlineClient = supabase ? new OfflineClient(supabase, url) : null

export async function listActivities(): Promise<Activity[]> { return offlineClient?.snapshot().activities ?? [] }
export async function listSprints(): Promise<Sprint[]> { return offlineClient?.snapshot().sprints ?? [] }
export async function listSprintActivities(): Promise<SprintActivity[]> { return offlineClient?.snapshot().links ?? [] }
export async function listSessions(): Promise<TimeSession[]> { return offlineClient?.snapshot().sessions ?? [] }
export async function listStrategy(): Promise<StrategySnapshot> { return offlineClient?.snapshot().strategy ?? { nodes: [], strategicLinks: [], strategicUpdates: [] } }

function requireClient(): OfflineClient {
  if (!offlineClient) throw new Error('Supabase non configurato')
  return offlineClient
}

export async function saveActivity(input: ActivityInput, ownerId: string, id?: string): Promise<void> {
  const client = requireClient()
  if (id) {
    const activity = client.snapshot().activities.find(item => item.id === id)
    if (!activity) throw new Error('Attività non trovata')
    const fields = changedActivityFields(activity, input)
    if (Object.keys(fields).length) await client.enqueue('activity_update', { id, fields })
  } else {
    await createActivity(input, ownerId)
  }
}
export async function createActivity(input: ActivityInput, ownerId: string, id: string = crypto.randomUUID()): Promise<string> {
  await requireClient().enqueue('activity_create', { id, owner_id: ownerId,
    fields: { ...input, title: input.title.trim() } })
  return id
}
export async function deleteActivity(id: string): Promise<void> { await requireClient().enqueue('activity_archive', { id, at: new Date().toISOString() }) }
export async function reorderActivities(priority: Priority, ids: string[]): Promise<void> {
  await requireClient().enqueue('activity_reorder', { priority, ids })
}
export async function createSprint(input: SprintInput, ownerId: string): Promise<void> {
  await requireClient().enqueue('sprint_create', { id: crypto.randomUUID(), owner_id: ownerId, fields: input })
}
export async function updateSprint(id: string, input: SprintInput): Promise<void> {
  await requireClient().enqueue('sprint_update', { id, fields: input })
}
export async function activateDraft(id: string): Promise<void> {
  await requireClient().enqueue('sprint_activate_draft', { id })
}
export async function addSprintActivity(sprintId: string, activityId: string): Promise<void> {
  await requireClient().enqueue('sprint_add', { sprint_id: sprintId, activity_id: activityId })
}
export async function removeSprintActivity(sprintId: string, activityId: string): Promise<void> {
  await requireClient().enqueue('sprint_remove', { sprint_id: sprintId, activity_id: activityId })
}
export type TransitionResult = { changed?: boolean; requires_confirmation?: boolean; current_id?: string; current_title?: string }
export async function transitionActivity(activityId: string, status: string, confirmSwitch = false, expectedCurrent: string | null = null): Promise<TransitionResult> {
  const client = requireClient()
  const current = client.snapshot().activities.find(item => item.status === 'in_progress' && !item.legacy_wip)
  const target = client.snapshot().activities.find(item => item.id === activityId)
  if (!target) throw new Error('Attività non trovata')
  if (target.status === status) return { changed: false }
  if (status === 'in_progress' && current && current.id !== activityId) {
    if (!confirmSwitch) return { requires_confirmation: true, current_id: current.id, current_title: current.title }
    if (expectedCurrent !== current.id) throw new Error('L’attività corrente è cambiata, riprova')
  }
  await client.enqueue('transition', { activity_id: activityId, status, at: new Date().toISOString(),
    new_session_id: status === 'in_progress' ? crypto.randomUUID() : null })
  return { changed: true }
}
export async function regularizeLegacyWip(resumeId: string | null): Promise<void> {
  const client = requireClient()
  if (!navigator.onLine || client.pendingCount()) throw new Error('Regolarizza le attività precedenti online dopo la sincronizzazione')
  if (!supabase) throw new Error('Supabase non configurato')
  const { error } = await supabase.rpc('regularize_legacy_wip', { p_resume_id: resumeId })
  if (error) throw error
  await client.sync()
}
export type CloseResult = { closed?: boolean; requires_confirmation?: boolean; active_count?: number }
export async function closeSprint(sprintId: string, confirmStop = false): Promise<CloseResult> {
  const client = requireClient()
  const activeCount = client.snapshot().sessions.filter(item => item.sprint_id === sprintId && !item.ended_at).length
  if (activeCount && !confirmStop) return { requires_confirmation: true, active_count: activeCount }
  await client.enqueue('sprint_close', { id: sprintId, at: new Date().toISOString() })
  return { closed: true }
}
export async function createStrategicNode(fields: Omit<StrategicNode, 'id' | 'owner_id' | 'archived_at' | 'created_at' | 'updated_at' | 'sync_version'>, ownerId: string): Promise<string> {
  const id = crypto.randomUUID()
  await requireClient().enqueue('strategy_create', { id, owner_id: ownerId, fields: { ...fields, current_value: null } })
  return id
}
export async function updateStrategicNode(id: string, fields: Partial<StrategicNode>): Promise<void> {
  await requireClient().enqueue('strategy_update', { id, fields })
}
export async function archiveStrategicNode(id: string): Promise<void> {
  await requireClient().enqueue('strategy_archive', { id })
}
export async function restoreStrategicNode(id: string): Promise<void> {
  await requireClient().enqueue('strategy_restore', { id })
}
export async function updateStrategicValue(id: string, value: number | null, qualitative: string | null, origin: 'manual' | 'assistant' = 'manual'): Promise<void> {
  await requireClient().enqueue('strategy_value', { id, value, qualitative, origin })
}
export async function addStrategicLink(krId: string, activityId: string): Promise<void> {
  await requireClient().enqueue('strategy_link_add', { id: crypto.randomUUID(), kr_id: krId, activity_id: activityId,
    linked_at: new Date().toISOString() })
}
export async function removeStrategicLink(id: string): Promise<void> {
  const client = requireClient()
  const link = client.snapshot().strategy?.strategicLinks.find(item => item.id === id)
  if (!link) throw new Error('Collegamento non trovato')
  await client.enqueue('strategy_link_remove', { id, kr_id: link.kr_id, activity_id: link.activity_id,
    removed_at: new Date().toISOString() })
}
