import { createClient } from '@supabase/supabase-js'
import type { Activity, ActivityInput, Priority } from './domain'
import type { Sprint, SprintActivity, SprintInput, TimeSession } from './sprint'
import { changedActivityFields, type Snapshot, type OperationKind } from './offline/model'
import { OfflineClient } from './offline/client'
import { availableCurrentKrs, type StrategicNode, type StrategySnapshot } from './strategy'
import { readyIssue } from './readiness'
import { activityCreationOperations } from './activityCreation'
import type { ReviewContent, ReviewDraft, FinalReview, ReviewCandidate } from './review'
import type { PlanningContent } from './sprintPlanning'
import type { RetroContent } from './retrospective'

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
export function listReviewDrafts(): ReviewDraft[] { return offlineClient?.snapshot().reviewDrafts ?? [] }
export function listReviews(): FinalReview[] { return offlineClient?.snapshot().reviews ?? [] }
export function listReviewCandidates(): ReviewCandidate[] { return offlineClient?.snapshot().reviewCandidates ?? [] }

function requireClient(): OfflineClient {
  if (!offlineClient) throw new Error('Supabase non configurato')
  return offlineClient
}

export async function saveActivity(input: ActivityInput, ownerId: string, id?: string, krSelection?: ReadonlyMap<string,boolean>): Promise<void> {
  const client = requireClient()
  if (id) {
    const snapshot=client.snapshot()
    const activity = snapshot.activities.find(item => item.id === id)
    if (!activity) throw new Error('Attività non trovata')
    const fields = changedActivityFields(activity, input)
    const operations: {kind:OperationKind;data:Record<string,unknown>}[] = Object.keys(fields).length ? [{kind:'activity_update',data:{id,fields}}] : []
    if (krSelection?.size) {
      if(input.type==='subtask')throw new Error('I Subtask ereditano i Key Result dalla Story.')
      const strategy=snapshot.strategy ?? {nodes:[],strategicLinks:[],strategicUpdates:[]}
      const available=availableCurrentKrs(strategy,ownerId)
      if([...krSelection.keys()].some(krId=>!available.some(kr=>kr.id===krId)))throw new Error('Il trimestre o i Key Result disponibili sono cambiati. Aggiorna la selezione.')
      const links=strategy.strategicLinks.filter(link=>link.activity_id===id && !link.removed_at)
      const addIds=[...krSelection].filter(([krId,checked])=>checked && !links.some(link=>link.kr_id===krId)).map(([krId])=>krId)
      const removeIds=links.filter(link=>krSelection.get(link.kr_id)===false).map(link=>link.id)
      operations.push(...activityKrOperations(snapshot,id,addIds,removeIds))
    }
    if(krSelection?.size)await client.enqueueBatch(operations)
    else if(operations.length)await client.enqueue(operations[0].kind,operations[0].data)
  } else {
    await createActivity(input, ownerId)
  }
}
export async function createActivity(input: ActivityInput, ownerId: string, id: string = crypto.randomUUID()): Promise<string> {
  await requireClient().enqueueBatch(snapshot => activityCreationOperations(snapshot, input, ownerId, id))
  return id
}
export async function createActivityWithKrs(input: ActivityInput, ownerId: string, krIds: string[]): Promise<string> {
  if (!krIds.length) return createActivity(input, ownerId)
  const client = requireClient()
  const available = availableCurrentKrs(client.snapshot().strategy ?? {nodes:[],strategicLinks:[],strategicUpdates:[]},ownerId)
  const ids = [...new Set(krIds)]
  if (ids.length && (input.type === 'subtask' || ids.some(id => !available.some(kr => kr.id === id)))) {
    throw new Error('Seleziona solo Key Result disponibili del trimestre corrente.')
  }
  const id = crypto.randomUUID(), linkedAt = new Date().toISOString()
  await client.enqueueBatch([
    {kind:'activity_create',data:{id,owner_id:ownerId,fields:{...input,title:input.title.trim()}}},
    ...ids.map(kr_id=>({kind:'strategy_link_add' as const,data:{id:crypto.randomUUID(),kr_id,activity_id:id,linked_at:linkedAt}}))
  ])
  return id
}

function activityKrOperations(snapshot: Snapshot,activityId: string,addIds: string[],removeIds: string[]): {kind:OperationKind;data:Record<string,unknown>}[] {
  const activity = snapshot.activities.find(item=>item.id===activityId)
  if (!activity || activity.archived_at || activity.type==='subtask') throw new Error('Attività non disponibile per i collegamenti.')
  const strategy = snapshot.strategy ?? {nodes:[],strategicLinks:[],strategicUpdates:[]}
  const available = availableCurrentKrs(strategy,activity.owner_id)
  const ids = [...new Set(addIds)]
  if (ids.some(id=>!available.some(kr=>kr.id===id))) throw new Error('Seleziona solo Key Result disponibili del trimestre corrente.')
  const removals = [...new Set(removeIds)].map(id=>{
    const link=strategy.strategicLinks.find(item=>item.id===id && item.activity_id===activityId && !item.removed_at)
    if (!link || !available.some(kr=>kr.id===link.kr_id)) throw new Error('I collegamenti sono cambiati. Aggiorna la selezione.')
    return link
  })
  const at=new Date().toISOString()
  return [
    ...removals.map(link=>({kind:'strategy_link_remove' as const,data:{id:link.id,kr_id:link.kr_id,activity_id:activityId,removed_at:at}})),
    ...ids.map(kr_id=>({kind:'strategy_link_add' as const,data:{id:crypto.randomUUID(),kr_id,activity_id:activityId,linked_at:at}}))
  ]
}
export async function changeActivityKrs(activityId: string,addIds: string[],removeIds: string[]):Promise<void> {
  const client=requireClient()
  await client.enqueueBatch(activityKrOperations(client.snapshot(),activityId,addIds,removeIds))
}
export async function deleteActivity(id: string): Promise<void> { await requireClient().enqueue('activity_archive', { id, at: new Date().toISOString() }) }
export async function reorderActivities(priority: Priority, ids: string[]): Promise<void> {
  await requireClient().enqueue('activity_reorder', { priority, ids })
}
export async function reorderSubtasks(parentId: string, ids: string[]): Promise<void> {
  await requireClient().enqueue('subtask_reorder', { parent_id: parentId, ids })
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
export async function includeInProgress(sprintId: string, activityId: string): Promise<void> {
  await requireClient().enqueue('in_progress_include', { sprint_id: sprintId, activity_id: activityId })
}
export type TransitionResult = { changed?: boolean; requires_confirmation?: boolean; requires_inclusion?: boolean; current_id?: string; current_title?: string; sprint_id?: string; sprint_title?: string }
export async function transitionActivity(activityId: string, status: string, confirmSwitch = false, expectedCurrent: string | null = null, confirmInclude = false, expectedSprint: string | null = null): Promise<TransitionResult> {
  const client = requireClient()
  const snapshot = client.snapshot()
  const current = snapshot.activities.find(item => item.status === 'in_progress' && !item.legacy_wip)
  const target = snapshot.activities.find(item => item.id === activityId)
  if (!target) throw new Error('Attività non trovata')
  if (target.status === status) return { changed: false }
  const sprint = snapshot.sprints.find(item => item.lifecycle_state === 'active' || !item.lifecycle_state && !item.closed_at)
  if (!sprint) throw new Error('Crea o attiva uno Sprint prima di cambiare stato')
  const include = !snapshot.links.some(link => link.sprint_id === sprint.id && link.activity_id === activityId)
  if (include && target.type === 'story') {
    const issue = readyIssue(target)
    if (issue) throw new Error(issue)
  }
  if (status === 'in_progress' && current && current.id !== activityId &&
    !snapshot.links.some(link => link.sprint_id === sprint.id && link.activity_id === current.id)) {
    throw new Error(`Includi prima “${current.title}” nello Sprint attivo per cambiare attività`)
  }
  if (confirmInclude && (expectedSprint !== sprint.id || !include)) throw new Error('L’appartenenza allo Sprint è cambiata, riprova')
  const switchNeeded = status === 'in_progress' && Boolean(current && current.id !== activityId)
  if (include && !confirmInclude || switchNeeded && !confirmSwitch) return {
    requires_confirmation: true, requires_inclusion: include, sprint_id: sprint.id,
    sprint_title: sprint.goal || `${sprint.starts_on} → ${sprint.ends_on}`,
    current_id: switchNeeded ? current?.id : undefined, current_title: switchNeeded ? current?.title : undefined
  }
  if (status === 'in_progress' && current && current.id !== activityId) {
    if (expectedCurrent !== current.id) throw new Error('L’attività corrente è cambiata, riprova')
  }
  await client.enqueue('transition', { activity_id: activityId, status, at: new Date().toISOString(),
    include_sprint_id: include ? sprint.id : null,
    confirmed_switch_from_id: switchNeeded && confirmSwitch ? current?.id : null,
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
export async function saveReview(sprintId: string, content: ReviewContent): Promise<void> {
  await requireClient().enqueue('review_save', { sprint_id: sprintId, content: structuredClone(content) })
}
export async function abandonReview(sprintId: string): Promise<void> {
  await requireClient().enqueue('review_abandon', { sprint_id: sprintId })
}
export async function finalizeReview(sprintId: string, content: ReviewContent): Promise<void> {
  await requireClient().enqueue('review_finalize', { sprint_id: sprintId, content: structuredClone(content), at: new Date().toISOString() })
}
export async function savePlanning(content: PlanningContent, ownerId: string): Promise<void> {
  await requireClient().enqueue('planning_save',{ owner_id:ownerId,content:structuredClone(content) })
}
export async function abandonPlanning(): Promise<void> { await requireClient().enqueue('planning_abandon',{}) }
export async function activatePlanning(content: PlanningContent): Promise<void> {
  await requireClient().enqueue('planning_activate',{ content:structuredClone(content),new_sprint_id:content.target_sprint_id ?? crypto.randomUUID() })
}
export async function saveReplan(sprintId: string, remainingMinutes: number, changes: Array<{activity_id:string;action:'remove'|'add'}>, source: 'manual'|'assistant'='manual'): Promise<void> {
  await requireClient().enqueue('planning_replan',{ sprint_id:sprintId,remaining_minutes:remainingMinutes,changes,source })
}
export async function saveRetro(sprintId:string,content:RetroContent):Promise<void>{await requireClient().enqueue('retro_save',{sprint_id:sprintId,content:structuredClone(content)})}
export async function abandonRetro(sprintId:string):Promise<void>{await requireClient().enqueue('retro_abandon',{sprint_id:sprintId})}
export async function finalizeRetro(sprintId:string,content:RetroContent,newTaskId:string):Promise<void>{await requireClient().enqueue('retro_finalize',{sprint_id:sprintId,content:structuredClone(content),new_task_id:newTaskId})}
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
