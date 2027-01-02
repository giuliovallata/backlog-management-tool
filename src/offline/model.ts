import { orderedChildren, validateActivity, type Activity, type ActivityInput, type Priority, type Status } from '../domain'
import { entriesForSprint, sprintState, type Sprint, type SprintActivity, type SprintInput, type TimeSession } from '../sprint'
import { emptyStrategy, validateNode, type StrategicNode, type StrategySnapshot } from '../strategy'
import { readyIssue } from '../readiness'
import { reviewBaseline, reviewIssue, reviewMetrics, reviewStrategy, type FinalReview, type ReviewCandidate, type ReviewContent, type ReviewDraft, type ReviewAdaptation } from '../review'
import { initialPlanSnapshot, planningBaseline, planningIssue, samePlanningContent, type InitialPlan, type PlanningContent, type PlanningDraft, type SprintReplan } from '../sprintPlanning'
import { currentImprovement,retroBaseline,retroEvidence,retroIssue,retroPending,sameRetroContent,type RetroContent,type RetroDraft,type FinalRetro,type RetroImprovement } from '../retrospective'

export type Snapshot = {
  activities: Activity[]; sprints: Sprint[]; links: SprintActivity[]; sessions: TimeSession[]; strategy?: StrategySnapshot;
  reviewDrafts?: ReviewDraft[]; reviews?: FinalReview[]; reviewCandidates?: ReviewCandidate[]
  planningDrafts?: PlanningDraft[]; initialPlans?: InitialPlan[]; replans?: SprintReplan[]
  retroDrafts?: RetroDraft[]; retrospectives?: FinalRetro[]; retroImprovements?: RetroImprovement[]
}
export const emptySnapshot = (): Snapshot => ({ activities: [], sprints: [], links: [], sessions: [], strategy: emptyStrategy(), reviewDrafts: [], reviews: [], reviewCandidates: [], planningDrafts: [], initialPlans: [], replans: [], retroDrafts: [], retrospectives: [], retroImprovements: [] })

export type OperationKind =
  | 'activity_create' | 'activity_update' | 'activity_archive' | 'activity_reorder' | 'subtask_reorder'
  | 'sprint_create' | 'sprint_update' | 'sprint_add' | 'sprint_remove' | 'in_progress_include'
  | 'sprint_create_draft' | 'sprint_choose_active' | 'sprint_add_draft' | 'sprint_activate_draft'
  | 'transition' | 'sprint_close' | 'session_reconcile' | 'session_reconcile_many' | 'resolution_discard'
  | 'strategy_create' | 'strategy_update' | 'strategy_archive' | 'strategy_restore' | 'strategy_value'
  | 'strategy_link_add' | 'strategy_link_remove'
  | 'review_save' | 'review_abandon' | 'review_finalize'
  | 'planning_save' | 'planning_abandon' | 'planning_activate' | 'planning_replan'
  | 'retro_save' | 'retro_abandon' | 'retro_finalize'

export type SyncOperation = {
  id: string; kind: OperationKind; data: Record<string, unknown>; expected: Record<string, unknown>
  createdAt: string; status: 'pending' | 'conflict'; conflict?: Record<string, unknown>
}

const version = (row: { sync_version?: number }) => row.sync_version ?? 1
const nextVersion = <T extends { sync_version?: number }>(row: T): T => ({ ...row, sync_version: version(row) + 1 })
const activityFields = ['title', 'description', 'type', 'parent_id', 'priority', 'estimate_points', 'estimate_minutes', 'due_date'] as const

function requireActivity(snapshot: Snapshot, id: string): Activity {
  const activity = snapshot.activities.find(item => item.id === id)
  if (!activity) throw new Error('Attività non trovata')
  return activity
}
function requireSprint(snapshot: Snapshot, id: string): Sprint {
  const sprint = snapshot.sprints.find(item => item.id === id)
  if (!sprint) throw new Error('Sprint non trovato')
  return sprint
}
function activeSprint(snapshot: Snapshot): Sprint | undefined {
  return snapshot.sprints.find(sprint => sprintState(sprint) === 'active')
}
function plannedSprint(snapshot: Snapshot, activityId: string): string | null {
  const active = activeSprint(snapshot)
  return active && snapshot.links.some(link => link.sprint_id === active.id && link.activity_id === activityId) ? active.id : null
}
function orderSignature(snapshot: Snapshot, priority: Priority) {
  return snapshot.activities.filter(item => !item.archived_at && item.type !== 'subtask' && item.priority === priority)
    .sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id))
    .map(item => ({ id: item.id, version: version(item) }))
}
function childSignature(snapshot: Snapshot, parentId: string) {
  return orderedChildren(snapshot.activities, parentId).map(item => ({ id: item.id, version: version(item) }))
}
function sprintSignature(snapshot: Snapshot, sprintId: string) {
  return snapshot.links.filter(link => link.sprint_id === sprintId)
    .map(link => ({ id: link.activity_id, version: version(requireActivity(snapshot, link.activity_id)) }))
    .sort((a, b) => a.id.localeCompare(b.id))
}
function sessionSignature(snapshot: Snapshot, sprintId: string) {
  return snapshot.sessions.filter(session => session.sprint_id === sprintId)
    .map(session => ({ id: session.id, started_ms: Date.parse(session.started_at),
      ended_ms: session.ended_at ? Date.parse(session.ended_at) : null }))
    .sort((a, b) => a.id.localeCompare(b.id))
}
function expireCandidate(snapshot: Snapshot, activityId: string, at: string) {
  for (const candidate of snapshot.reviewCandidates ?? []) {
    if (candidate.activity_id === activityId && !candidate.superseded_at) candidate.superseded_at = at
  }
}

export function makeOperation(snapshot: Snapshot, kind: OperationKind, data: Record<string, unknown>, id: string = crypto.randomUUID()): SyncOperation {
  const expected: Record<string, unknown> = {}
  if (kind === 'activity_update') {
    const activity = requireActivity(snapshot, String(data.id))
    const fields = data.fields as Record<string, unknown>
    expected.fields = Object.fromEntries(Object.keys(fields).map(key => [key, activity[key as keyof Activity]]))
  } else if (kind === 'activity_archive') {
    expected.version = version(requireActivity(snapshot, String(data.id)))
  } else if (kind === 'activity_reorder') {
    expected.order = orderSignature(snapshot, data.priority as Priority)
  } else if (kind === 'subtask_reorder') {
    expected.order = childSignature(snapshot, String(data.parent_id))
  } else if (kind === 'sprint_update' || kind === 'sprint_close' || kind === 'sprint_activate_draft') {
    expected.version = version(requireSprint(snapshot, String(data.id)))
    if (kind === 'sprint_close') {
      expected.activities = sprintSignature(snapshot, String(data.id))
      expected.sessions = sessionSignature(snapshot, String(data.id))
    }
  } else if (kind === 'sprint_add' || kind === 'sprint_remove' || kind === 'sprint_add_draft') {
    expected.sprint_version = version(requireSprint(snapshot, String(data.sprint_id)))
    expected.activity_version = version(requireActivity(snapshot, String(data.activity_id)))
  } else if (kind === 'in_progress_include') {
    expected.sprint_version = version(requireSprint(snapshot, String(data.sprint_id)))
    expected.activity_version = version(requireActivity(snapshot, String(data.activity_id)))
  } else if (kind === 'transition') {
    const activity = requireActivity(snapshot, String(data.activity_id))
    const current = snapshot.activities.find(item => item.status === 'in_progress' && !item.legacy_wip)
    const open = snapshot.sessions.find(item => !item.ended_at)
    expected.target_version = version(activity)
    expected.current_id = current?.id ?? null
    expected.current_session_id = open?.id ?? null
    expected.sprint_id = plannedSprint(snapshot, activity.id)
    const active = activeSprint(snapshot)
    expected.active_sprint_id = active?.id ?? null
    expected.active_sprint_version = active ? version(active) : null
  } else if (kind === 'strategy_update' || kind === 'strategy_archive' || kind === 'strategy_restore' || kind === 'strategy_value') {
    const node = snapshot.strategy?.nodes.find(item => item.id === data.id)
    if (!node) throw new Error('Elemento strategico non trovato')
    expected.version = node.sync_version
    if (kind === 'strategy_update') expected.fields = Object.fromEntries(Object.keys(data.fields as object).map(key => [key, node[key as keyof StrategicNode]]))
  } else if (kind === 'strategy_link_remove') {
    const link = snapshot.strategy?.strategicLinks.find(item => item.id === data.id)
    if (!link) throw new Error('Collegamento non trovato')
    expected.version = link.sync_version
  } else if (kind === 'review_save' || kind === 'review_abandon' || kind === 'review_finalize') {
    expected.revision = snapshot.reviewDrafts?.find(item => item.sprint_id === data.sprint_id)?.revision ?? 0
    if (kind === 'review_finalize') expected.baseline = reviewBaseline(snapshot, requireSprint(snapshot, String(data.sprint_id)))
  } else if (kind === 'planning_save' || kind === 'planning_abandon' || kind === 'planning_activate') {
    expected.revision = snapshot.planningDrafts?.[0]?.revision ?? 0
    if (kind === 'planning_activate') expected.baseline = planningBaseline(snapshot)
  } else if (kind === 'planning_replan') {
    expected.sprint_version = version(requireSprint(snapshot, String(data.sprint_id)))
    expected.activities = (data.changes as Array<{activity_id:string}>).map(item => ({id:item.activity_id,
      version:version(requireActivity(snapshot,item.activity_id))})).sort((a,b) => a.id.localeCompare(b.id))
  } else if (kind === 'retro_save' || kind === 'retro_abandon' || kind === 'retro_finalize') {
    expected.revision = snapshot.retroDrafts?.find(item => item.sprint_id===data.sprint_id)?.revision ?? 0
    if(kind==='retro_finalize')expected.baseline=retroBaseline(snapshot,String(data.sprint_id))
  }
  return { id, kind, data, expected, createdAt: new Date().toISOString(), status: 'pending' }
}

export function changedActivityFields(before: Activity, input: ActivityInput): Record<string, unknown> {
  return Object.fromEntries(activityFields.filter(key => before[key] !== input[key]).map(key => [key, input[key]]))
}

/** Mirror the database's owned, non-archived child membership trigger. */
function includeStoryChildren(snapshot: Snapshot, sprint: Sprint, storyId: string, at: string) {
  for (const child of snapshot.activities.filter(item => item.type === 'subtask' && item.parent_id === storyId && item.owner_id === sprint.owner_id && !item.archived_at)) {
    if (snapshot.links.some(link => link.sprint_id === sprint.id && link.activity_id === child.id)) continue
    snapshot.links.push({ sprint_id: sprint.id, activity_id: child.id, owner_id: child.owner_id, added_at: at, closed_snapshot: null })
    expireCandidate(snapshot, child.id, at)
    Object.assign(sprint, nextVersion(sprint), {updated_at: at})
  }
}
function includeNewChild(snapshot: Snapshot, child: Activity, at: string) {
  if (child.type !== 'subtask' || child.archived_at || !child.parent_id) return
  for (const sprint of snapshot.sprints.filter(item => item.owner_id === child.owner_id && sprintState(item) !== 'closed' &&
    snapshot.links.some(link => link.sprint_id === item.id && link.activity_id === child.parent_id))) {
    if (snapshot.links.some(link => link.sprint_id === sprint.id && link.activity_id === child.id)) continue
    snapshot.links.push({ sprint_id:sprint.id, activity_id:child.id, owner_id:child.owner_id, added_at:at, closed_snapshot:null })
    expireCandidate(snapshot,child.id,at)
    Object.assign(sprint,nextVersion(sprint),{updated_at:at})
  }
}
export function applyOperation(snapshot: Snapshot, op: SyncOperation): Snapshot {
  const next = structuredClone(snapshot)
  const data = op.data
  const now = typeof data.at === 'string' ? data.at : op.createdAt
  if (op.kind === 'retro_save') {
    const sprint=requireSprint(next,String(data.sprint_id)),content=data.content as RetroContent
    if(sprintState(sprint)!=='closed'||!next.reviews?.some(item=>item.sprint_id===sprint.id)||!content?.baseline)throw new Error('Bozza Retro non valida')
    next.retroDrafts ??= []
    const draft=next.retroDrafts.find(item=>item.sprint_id===sprint.id)
    if(draft){draft.content=structuredClone(content);draft.revision++;draft.updated_at=now}
    else next.retroDrafts.push({sprint_id:sprint.id,owner_id:sprint.owner_id,content:structuredClone(content),revision:1,updated_at:now})
  } else if(op.kind==='retro_abandon') {
    next.retroDrafts=(next.retroDrafts??[]).filter(item=>item.sprint_id!==data.sprint_id)
  } else if(op.kind==='retro_finalize') {
    const sprint=requireSprint(next,String(data.sprint_id)),content=data.content as RetroContent
    const draft=next.retroDrafts?.find(item=>item.sprint_id===sprint.id)
    if(!draft||!sameRetroContent(draft.content,content))throw new Error('Bozza Retro cambiata')
    const issue=retroIssue(next,sprint,content);if(issue)throw new Error(issue)
    const evidence=retroEvidence(next,sprint.id);if(!evidence)throw new Error('Review non disponibile')
    const prior=currentImprovement(next),priorTask=next.activities.find(item=>item.id===prior?.id)
    const previous=prior&&priorTask?{action:structuredClone(prior),task:structuredClone(priorTask)}:null
    if(prior&&['close','replace'].includes(content.verification?.decision??'')){prior.cycle_state='closed';prior.ended_at=now;prior.version++}
    const action=content.new_action,taskId=action?String(data.new_task_id):null
    if(action&&taskId){
      if(next.activities.some(item=>item.id===taskId))throw new Error('ID Task già in uso')
      const priority=action.priority
      const rank=Math.max(0,...next.activities.filter(item=>item.priority===priority).map(item=>item.rank))+1024
      next.activities.push({id:taskId,owner_id:sprint.owner_id,title:action.title.trim(),description:`Problema: ${action.problem.trim()}\nRisultato atteso: ${action.expected_result.trim()}\nCriterio di verifica: ${action.criterion.trim()}`,
        type:'task',parent_id:null,priority,rank,status:'todo',estimate_points:null,estimate_minutes:action.estimate_minutes,due_date:null,
        archived_at:null,legacy_wip:false,created_at:now,updated_at:now,sync_version:1})
      next.retroImprovements ??=[]
      next.retroImprovements.push({id:taskId,owner_id:sprint.owner_id,source_sprint_id:sprint.id,problem:action.problem.trim(),action_title:action.title.trim(),expected_result:action.expected_result.trim(),verification_criterion:action.criterion.trim(),cycle_state:'current',version:1,created_at:now,ended_at:null})
    }
    next.retrospectives ??=[]
    next.retrospectives.push({sprint_id:sprint.id,owner_id:sprint.owner_id,content:structuredClone(content),evidence,previous_action:previous,created_action_id:taskId,finalized_at:now})
    next.retroDrafts=(next.retroDrafts??[]).filter(item=>item.sprint_id!==sprint.id)
  } else if (op.kind === 'planning_save') {
    const content = data.content as PlanningContent
    if (!content?.baseline || !Array.isArray(content.selected_ids)) throw new Error('Bozza Planning non valida')
    const drafts = next.planningDrafts ??= []
    if (drafts[0]) { drafts[0].content = structuredClone(content); drafts[0].revision++; drafts[0].updated_at = now }
    else drafts.push({ owner_id: next.activities[0]?.owner_id ?? String(data.owner_id), content:structuredClone(content), revision:1, updated_at:now })
  } else if (op.kind === 'planning_abandon') {
    next.planningDrafts = []
  } else if (op.kind === 'planning_activate') {
    const content=data.content as PlanningContent
    if (!next.planningDrafts?.[0] || !samePlanningContent(next.planningDrafts[0].content,content)) throw new Error('Bozza Planning cambiata')
    if(retroPending(next))throw new Error('Completa la Sprint Retrospective prima di attivare il prossimo Sprint')
    const issue=planningIssue(next,content)
    if (issue) throw new Error(issue)
    const owner=next.planningDrafts[0].owner_id
    let sprint=content.target_sprint_id ? requireSprint(next,content.target_sprint_id) : null
    const existingDraft=Boolean(sprint)
    if (!sprint) {
      sprint={ id:String(data.new_sprint_id), owner_id:owner, starts_on:content.starts_on, ends_on:content.ends_on,
        goal:content.goal.trim(), capacity_minutes:content.capacity_minutes, capacity_sp:content.capacity_sp,
        closed_at:null,closed_metrics:null,created_at:now,updated_at:now,sync_version:1,lifecycle_state:'draft' }
      next.sprints.push(sprint)
    }
    if (existingDraft) Object.assign(sprint,nextVersion(sprint),{updated_at:now})
    Object.assign(sprint,nextVersion(sprint),{ starts_on:content.starts_on,ends_on:content.ends_on,goal:content.goal.trim(),
      capacity_minutes:content.capacity_minutes,capacity_sp:content.capacity_sp,lifecycle_state:'active',updated_at:now })
    for (const id of content.selected_ids) if (!next.links.some(link => link.sprint_id===sprint.id && link.activity_id===id)) {
      next.links.push({ sprint_id:sprint.id,activity_id:id,owner_id:owner,added_at:now,closed_snapshot:null })
      expireCandidate(next,id,now)
      Object.assign(sprint,nextVersion(sprint),{updated_at:now})
    }
    for (const id of content.selected_ids) if (next.activities.some(item => item.id === id && item.type === "story")) includeStoryChildren(next,sprint,id,now)
    next.initialPlans ??= []
    next.initialPlans.push({ sprint_id:sprint.id,owner_id:owner,snapshot:initialPlanSnapshot(next,sprint,content),activated_at:now })
    next.planningDrafts=[]
  } else if (op.kind === 'planning_replan') {
    const sprint=requireSprint(next,String(data.sprint_id))
    if (sprintState(sprint)!=='active') throw new Error('Sprint non attivo')
    const remaining=Number(data.remaining_minutes)
    if (!Number.isSafeInteger(remaining) || remaining<0) throw new Error('Capacità residua non valida')
    const changes=data.changes as SprintReplan['changes']
    if (!Array.isArray(changes)) throw new Error('Adattamenti non validi')
    for (const change of changes) {
      const activity=requireActivity(next,change.activity_id)
      if (change.action==='remove') {
        if (!next.links.some(link => link.sprint_id===sprint.id && link.activity_id===activity.id)) throw new Error('Appartenenza Sprint cambiata')
        if (activity.status==='in_progress' || next.sessions.some(item => item.activity_id===activity.id && !item.ended_at)) throw new Error('Ferma prima il timer')
        if (activity.type==='story' && next.links.some(link => link.sprint_id===sprint.id && next.activities.some(item => item.id===link.activity_id && item.parent_id===activity.id && !changes.some(row => row.activity_id===link.activity_id && row.action==='remove')))) throw new Error('Rimuovi prima i Subtask')
        next.links=next.links.filter(link => !(link.sprint_id===sprint.id && link.activity_id===activity.id))
        Object.assign(sprint,nextVersion(sprint),{updated_at:now})
      } else if (change.action==='add') {
        if (next.links.some(link => link.sprint_id===sprint.id && link.activity_id===activity.id)) {
          if (activity.type === "subtask" && changes.some(row => row.activity_id === activity.parent_id && row.action === "add")) continue
          throw new Error('Appartenenza Sprint cambiata')
        }
        if (activity.type==='story') { const issue=readyIssue(activity); if (issue) throw new Error(issue) }
        if (activity.archived_at || (activity.type==='story' ? activity.estimate_points===null : activity.type==='task' && activity.estimate_minutes===null) ||
          activity.type==='subtask' && !next.links.some(link => link.sprint_id===sprint.id && link.activity_id===activity.parent_id)) throw new Error('Attività non pianificabile')
        if (!next.links.some(link => link.sprint_id===sprint.id && link.activity_id===activity.id)) {
          next.links.push({ sprint_id:sprint.id,activity_id:activity.id,owner_id:activity.owner_id,added_at:now,closed_snapshot:null })
          expireCandidate(next,activity.id,now)
          Object.assign(sprint,nextVersion(sprint),{updated_at:now})
        }
        if (activity.type === 'story') includeStoryChildren(next,sprint,activity.id,now)
      } else throw new Error('Adattamento non valido')
    }
    next.replans ??= []
    next.replans.push({ id:op.id,operation_id:op.id,sprint_id:sprint.id,owner_id:sprint.owner_id,
      previous_remaining_minutes:next.replans.filter(item => item.sprint_id===sprint.id).at(-1)?.remaining_minutes ?? null,
      remaining_minutes:remaining,changes:structuredClone(changes),source:String(data.source) as SprintReplan['source'],created_at:now })
    Object.assign(sprint,nextVersion(sprint),{updated_at:now})
  } else if (op.kind === 'review_save') {
    const sprint = requireSprint(next, String(data.sprint_id))
    if (sprintState(sprint) !== 'active') throw new Error('Review disponibile solo per Sprint attivo')
    const content = data.content as ReviewContent
    if (!content?.baseline || !content.decisions || !Array.isArray(content.adaptations)) throw new Error('Bozza Review non valida')
    const drafts = next.reviewDrafts ??= []
    const existing = drafts.find(item => item.sprint_id === sprint.id)
    if (existing) { existing.content = structuredClone(content); existing.revision += 1; existing.updated_at = now }
    else drafts.push({ sprint_id: sprint.id, owner_id: sprint.owner_id, content: structuredClone(content), revision: 1, updated_at: now })
  } else if (op.kind === 'review_abandon') {
    next.reviewDrafts = (next.reviewDrafts ?? []).filter(item => item.sprint_id !== data.sprint_id)
  } else if (op.kind === 'review_finalize') {
    const sprint = requireSprint(next, String(data.sprint_id))
    const content = data.content as ReviewContent
    const issue = reviewIssue(next, sprint, content)
    if (issue) throw new Error(issue)
    const before = {
      sprint: structuredClone(sprint), activities: entriesForSprint(sprint, next.links, next.activities).map(entry => {
        const activity = requireActivity(next, entry.id)
        return structuredClone(activity)
      }), sessions: next.sessions.filter(item => item.sprint_id === sprint.id).map(item => structuredClone(item))
    }
    const strategy = reviewStrategy(next, sprint).map(row => ({ objective: structuredClone(row.objective), kr: structuredClone(row.kr), activity_ids: row.activities.map(item => item.id) }))
    const metrics = reviewMetrics(next, sprint, Date.parse(now))
    next.reviewCandidates ??= []
    for (const previous of next.reviewCandidates.filter(item => !item.superseded_at &&
      next.links.some(link => link.sprint_id === sprint.id && link.activity_id === item.activity_id))) previous.superseded_at = now
    for (const [activityId, decision] of Object.entries(content.decisions)) {
      if (decision.action === 'keep' || decision.action === 'refine') {
        next.reviewCandidates.push({ activity_id: activityId, sprint_id: sprint.id, owner_id: sprint.owner_id, review_id: op.id, superseded_at: null })
      }
    }
    for (const link of next.links.filter(item => item.sprint_id === sprint.id)) {
      const activity = requireActivity(next, link.activity_id)
      link.closed_snapshot = { title: activity.title, type: activity.type, parent_id: activity.parent_id,
        priority: activity.priority, rank: activity.rank, status: activity.status, estimate_points: activity.estimate_points,
        estimate_minutes: activity.estimate_minutes, archived_at: activity.archived_at }
    }
    Object.assign(sprint, nextVersion(sprint), { closed_at: now, closed_metrics: metrics, lifecycle_state: 'closed', updated_at: now })
    const adaptations: ReviewAdaptation[] = []
    for (const [id, decision] of Object.entries(content.decisions)) {
      if (decision.action === 'refine') adaptations.push({ id: op.id, kind:'update', activity_id:id, fields:decision.fields, confirmed:true })
      if (decision.action === 'archive') adaptations.push({ id: op.id, kind:'archive', activity_id:id, confirmed:true })
    }
    adaptations.push(...content.adaptations)
    for (const adaptation of adaptations.filter(item => item.kind !== 'archive')) {
      const nested = adaptation.kind === 'create' ? { kind: 'activity_create', data: { id: adaptation.id, owner_id: sprint.owner_id, fields: adaptation.fields } } :
        { kind: 'activity_update', data: { id: adaptation.activity_id, fields: adaptation.fields } }
      Object.assign(next, applyOperation(next, { ...op, id: adaptation.id, kind: nested.kind as OperationKind, data: nested.data }))
    }
    for (const adaptation of adaptations.filter(item => item.kind === 'archive').sort((a,b) => {
      const aa = next.activities.find(item => item.id === a.activity_id), bb = next.activities.find(item => item.id === b.activity_id)
      return Number(bb?.type === 'subtask') - Number(aa?.type === 'subtask')
    })) Object.assign(next, applyOperation(next, { ...op, id: adaptation.id, kind: 'activity_archive', data: { id: adaptation.activity_id, at: now } }))
    next.reviews ??= []
    next.reviews.push({ sprint_id: sprint.id, owner_id: sprint.owner_id, content: structuredClone(content), before_snapshot: before,
      strategy_snapshot: { rows: strategy }, metrics, applied_adaptations: adaptations, finalized_at: now, retro_required:true })
    next.reviewDrafts = (next.reviewDrafts ?? []).filter(item => item.sprint_id !== sprint.id)
  } else if (op.kind.startsWith('strategy_')) {
    const strategy = next.strategy ?? emptyStrategy()
    next.strategy = strategy
    const node = strategy.nodes.find(item => item.id === data.id)
    const before = node ? structuredClone(node) : null
    if (op.kind === 'strategy_create') {
      if (node) throw new Error('Elemento già presente')
      const created = { ...(data.fields as StrategicNode), id: String(data.id), owner_id: String(data.owner_id),
        archived_at: null, created_at: now, updated_at: now, sync_version: 1 }
      const error = validateNode(created, strategy.nodes)
      if (error) throw new Error(error)
      if (created.kind === 'vision' && !created.parent_id) created.parent_id = strategy.nodes.find(item => item.kind === 'values' && item.owner_id === created.owner_id && !item.archived_at)?.id ?? null
      strategy.nodes.push(created)
      if (created.kind === 'values') for (const vision of strategy.nodes.filter(item => item.kind === 'vision' && item.owner_id === created.owner_id && !item.archived_at && !item.parent_id)) {
        const previous = structuredClone(vision)
        Object.assign(vision,{parent_id:created.id, sync_version:vision.sync_version+1, updated_at:now})
        strategy.strategicChanges = [...strategy.strategicChanges ?? [],{id:op.id+'-vision',owner_id:vision.owner_id,node_id:vision.id,operation_id:op.id,before_data:previous,after_data:structuredClone(vision),at:now}]
      }
    } else if (op.kind === 'strategy_update') {
      if (!node || node.archived_at) throw new Error('Elemento non disponibile')
      const fields = data.fields as Partial<StrategicNode>
      if (Object.keys(fields).some(key => !['title','description','parent_id','year','quarter','horizon','expected_result','metric','unit','baseline','target','direction','mode','auto_metric','due_date','weight','weighted'].includes(key))) throw new Error('Campo strategico non valido')
      const updated = { ...node, ...fields, updated_at: now, sync_version: node.sync_version + 1 }
      if ((updated.year !== node.year || updated.quarter !== node.quarter) && strategy.nodes.some(item => item.parent_id === node.id)) throw new Error('Modifica prima il periodo dei discendenti')
      const error = validateNode(updated, strategy.nodes)
      if (error) throw new Error(error)
      Object.assign(node, updated)
    } else if (op.kind === 'strategy_archive' || op.kind === 'strategy_restore') {
      if (!node) throw new Error('Elemento non disponibile')
      if (op.kind === 'strategy_archive' && strategy.nodes.some(item => item.parent_id === node.id && !item.archived_at)) throw new Error('Archivia prima i discendenti')
      const updated = { ...node, archived_at: op.kind === 'strategy_archive' ? now : null, updated_at: now, sync_version: node.sync_version + 1 }
      if (op.kind === 'strategy_restore') { const error = validateNode(updated, strategy.nodes); if (error) throw new Error(error) }
      Object.assign(node, updated)
    } else if (op.kind === 'strategy_value') {
      if (!node || node.archived_at || !['annual','kr'].includes(node.kind) || node.kind === 'kr' &&
        (node.mode === 'automatic' || node.mode === 'conversational' && data.origin !== 'assistant')) throw new Error('Valore non disponibile')
      const value = data.value === null ? null : Number(data.value)
      if (value !== null && !Number.isFinite(value)) throw new Error('Valore non valido')
      if (node.kind === 'annual' && !node.metric && value !== null) throw new Error('Definisci prima un indicatore quantitativo')
      if (node.kind === 'kr' && node.direction === 'binary' && value !== null && value !== 0 && value !== 1) throw new Error('Valore binario non valido')
      if (node.current_value !== value || node.qualitative !== (data.qualitative ?? null)) {
        Object.assign(node, { current_value: value, qualitative: data.qualitative ?? null, sync_version: node.sync_version + 1, updated_at: now })
        strategy.strategicUpdates.push({ id: op.id, owner_id: node.owner_id, node_id: node.id, value, qualitative: data.qualitative as string | null,
          origin: data.origin as 'manual' | 'assistant', at: now, operation_id: op.id })
      }
    } else if (op.kind === 'strategy_link_add') {
      const kr = strategy.nodes.find(item => item.id === data.kr_id)
      const activity = next.activities.find(item => item.id === data.activity_id)
      if (!kr || kr.kind !== 'kr' || kr.archived_at || !activity || activity.archived_at || activity.type === 'subtask') throw new Error('Collegamento non valido')
      if (strategy.strategicLinks.some(item => item.kr_id === kr.id && item.activity_id === activity.id && !item.removed_at)) throw new Error('Collegamento già presente')
      strategy.strategicLinks.push({ id: String(data.id), owner_id: kr.owner_id, kr_id: kr.id, activity_id: activity.id,
        linked_at: typeof data.linked_at === 'string' ? data.linked_at : now, removed_at: null, sync_version: 1 })
    } else if (op.kind === 'strategy_link_remove') {
      const link = strategy.strategicLinks.find(item => item.id === data.id)
      if (!link || link.removed_at) throw new Error('Collegamento non disponibile')
      if (strategy.nodes.find(item => item.id === link.kr_id)?.archived_at || next.activities.find(item => item.id === link.activity_id)?.archived_at) throw new Error('Collegamento storico in sola lettura')
      Object.assign(link, { removed_at: typeof data.removed_at === 'string' ? data.removed_at : now, sync_version: link.sync_version + 1 })
    }
    if (['strategy_create','strategy_update','strategy_archive','strategy_restore'].includes(op.kind)) {
      const after = strategy.nodes.find(item => item.id === data.id)
      if (after) strategy.strategicChanges = [...strategy.strategicChanges ?? [], {
        id: op.id, owner_id: after.owner_id, node_id: after.id, operation_id: op.id, before_data: before,
        after_data: structuredClone(after), at: now }]
    }
  } else if (op.kind === 'activity_create') {
    const id = String(data.id)
    if (next.activities.some(item => item.id === id)) throw new Error('Attività già presente')
    const fields = data.fields as ActivityInput
    const message = validateActivity(fields, next.activities.filter(item => item.type === 'story' && !item.archived_at))
    if (message) throw new Error(message)
    const rank = Math.max(0, ...next.activities.filter(item => item.type !== 'subtask' && item.priority === fields.priority).map(item => item.rank)) + 1024
    const subtaskRank = fields.type === 'subtask' ? Math.max(0, ...orderedChildren(next.activities, String(fields.parent_id)).map(item => item.subtask_rank ?? item.rank)) + 1024 : null
    next.activities.push({ ...fields, id, owner_id: String(data.owner_id), title: fields.title.trim(), status: 'todo', status_changed_at: null, rank,
      subtask_rank: subtaskRank, archived_at: null, legacy_wip: false, created_at: now, updated_at: now, sync_version: 1 })
    includeNewChild(next, next.activities.at(-1)!, now)
  } else if (op.kind === 'activity_update') {
    const activity = requireActivity(next, String(data.id))
    const oldPriority = activity.priority
    const oldType = activity.type, oldParent = activity.parent_id
    if (activity.archived_at) throw new Error('Attività archiviata')
    const fields = data.fields as Partial<ActivityInput>
    const updated = { ...activity, ...fields }
    const message = validateActivity(updated, next.activities.filter(item => item.type === 'story' && !item.archived_at))
    if (message) throw new Error(message)
    if (next.links.some(link => link.activity_id === activity.id && sprintState(requireSprint(next, link.sprint_id)) === 'active') &&
      (updated.type !== activity.type || updated.parent_id !== activity.parent_id ||
        (updated.type === 'story' ? updated.estimate_points === null : updated.type === 'task' && updated.estimate_minutes === null))) {
      throw new Error('Mantieni tipo, parentela e stima delle attività pianificate')
    }
    if ((updated.type !== activity.type || updated.parent_id !== activity.parent_id) &&
      (next.links.some(link => link.activity_id === activity.id) || next.sessions.some(session => session.activity_id === activity.id))) {
      throw new Error('Tipo e parentela non possono cambiare dopo pianificazione o tracciamento')
    }
    if ((updated.type !== activity.type || updated.parent_id !== activity.parent_id) &&
      next.strategy?.strategicLinks.some(link => [activity.id,activity.parent_id,updated.parent_id].includes(link.activity_id))) {
      throw new Error('Tipo e parentela bloccati dai collegamenti strategici')
    }
    if (updated.type === 'subtask') {
      const parent = next.activities.find(item => item.id === updated.parent_id)
      if (!parent || parent.owner_id !== activity.owner_id || parent.archived_at) throw new Error('User Story padre non disponibile')
    }
    if (updated.type !== activity.type && next.activities.some(item => item.parent_id === activity.id)) throw new Error('La Story contiene Subtask')
    Object.assign(activity, nextVersion(updated), { updated_at: now })
    if (activity.type !== oldType || activity.parent_id !== oldParent) includeNewChild(next,activity,now)
    if (updated.type !== oldType || updated.parent_id !== oldParent) {
      activity.subtask_rank = updated.type === 'subtask'
        ? Math.max(0, ...orderedChildren(next.activities.filter(item => item.id !== activity.id), String(updated.parent_id)).map(item => item.subtask_rank ?? item.rank)) + 1024
        : null
    }
    if (fields.priority && fields.priority !== oldPriority) {
      activity.rank = Math.max(0, ...next.activities.filter(item => item.id !== activity.id && item.type !== 'subtask' && item.priority === fields.priority).map(item => item.rank)) + 1024
    }
  } else if (op.kind === 'activity_archive') {
    const activity = requireActivity(next, String(data.id))
    if (activity.status === 'in_progress') throw new Error('Ferma attività prima di archiviarla')
    if (next.activities.some(item => item.parent_id === activity.id && !item.archived_at)) throw new Error('Archivia prima i Subtask')
    if (next.links.some(link => link.activity_id === activity.id && sprintState(requireSprint(next, link.sprint_id)) === 'active')) {
      throw new Error('Rimuovi attività dallo Sprint prima di archiviarla')
    }
    Object.assign(activity, nextVersion(activity), { archived_at: now, updated_at: now })
    expireCandidate(next,activity.id,now)
  } else if (op.kind === 'activity_reorder') {
    const ids = data.ids as string[]
    const priority = data.priority as Priority
    const current = next.activities.filter(item => !item.archived_at && item.type !== 'subtask' && item.priority === priority)
    if (ids.length !== current.length || new Set(ids).size !== ids.length || ids.some(id => !current.some(item => item.id === id))) {
      throw new Error('Ordine non valido')
    }
    ids.forEach((id, index) => {
      const activity = requireActivity(next, id)
      Object.assign(activity, nextVersion(activity), { rank: (index + 1) * 1024, updated_at: now })
    })
  } else if (op.kind === 'subtask_reorder') {
    const ids = data.ids as string[]
    const current = orderedChildren(next.activities, String(data.parent_id))
    if (ids.length !== current.length || new Set(ids).size !== ids.length || ids.some(id => !current.some(item => item.id === id))) throw new Error('Ordine Subtask non valido')
    ids.forEach((id, index) => Object.assign(requireActivity(next, id), nextVersion(requireActivity(next, id)), { subtask_rank: (index + 1) * 1024, updated_at: now }))
  } else if (op.kind === 'sprint_create' || op.kind === 'sprint_create_draft' || op.kind === 'sprint_choose_active') {
    if (op.kind === 'sprint_create' && activeSprint(next)) throw new Error('Esiste già uno Sprint attivo')
    if (op.kind === 'sprint_choose_active') {
      const current = activeSprint(next)
      if (!current) throw new Error('Sprint attivo non trovato')
      Object.assign(current, nextVersion(current), { lifecycle_state: 'draft', updated_at: now })
    }
    const fields = data.fields as SprintInput
    if (fields.ends_on < fields.starts_on || fields.capacity_minutes < 0 || fields.capacity_sp < 0) throw new Error('Sprint non valido')
    next.sprints.push({ ...fields, id: String(data.id), owner_id: String(data.owner_id), closed_at: null,
      closed_metrics: null, created_at: now, updated_at: now, sync_version: 1,
      lifecycle_state: op.kind === 'sprint_create_draft' ? 'draft' : 'active' })
  } else if (op.kind === 'sprint_update') {
    const sprint = requireSprint(next, String(data.id))
    if (sprintState(sprint) !== 'active') throw new Error('Sprint non attivo')
    const fields = data.fields as SprintInput
    if (fields.ends_on < fields.starts_on || fields.capacity_minutes < 0 || fields.capacity_sp < 0) throw new Error('Sprint non valido')
    Object.assign(sprint, nextVersion(sprint), fields, { updated_at: now })
  } else if (op.kind === 'sprint_add' || op.kind === 'sprint_remove' || op.kind === 'sprint_add_draft') {
    const sprint = requireSprint(next, String(data.sprint_id))
    const activity = requireActivity(next, String(data.activity_id))
    if (sprintState(sprint) !== (op.kind === 'sprint_add_draft' ? 'draft' : 'active')) throw new Error('Sprint non disponibile')
    if (activity.status === 'in_progress') throw new Error('Ferma prima l’attività')
    const existing = next.links.some(link => link.sprint_id === sprint.id && link.activity_id === activity.id)
    if (op.kind === 'sprint_add' || op.kind === 'sprint_add_draft') {
      if (existing) return next
      if (activity.type === 'story') { const issue = readyIssue(activity); if (issue) throw new Error(issue) }
      if (activity.archived_at || (activity.type === 'story' ? activity.estimate_points === null : activity.type === 'task' && activity.estimate_minutes === null)) throw new Error('Stima necessaria per pianificare')
      if (activity.type === 'subtask' && !next.links.some(link => link.sprint_id === sprint.id && link.activity_id === activity.parent_id)) throw new Error('Aggiungi prima la User Story')
      next.links.push({ sprint_id: sprint.id, activity_id: activity.id, owner_id: activity.owner_id, added_at: now, closed_snapshot: null })
      if (activity.type === 'story') includeStoryChildren(next,sprint,activity.id,now)
      if (sprint.id !== next.reviewCandidates?.find(item => item.activity_id === activity.id && !item.superseded_at)?.sprint_id) expireCandidate(next,activity.id,now)
    } else {
      if (!existing) throw new Error('Attività non pianificata')
      if (activity.type === 'story' && next.links.some(link => link.sprint_id === sprint.id && next.activities.some(item => item.id === link.activity_id && item.parent_id === activity.id))) throw new Error('Rimuovi prima i Subtask')
      next.links = next.links.filter(link => !(link.sprint_id === sprint.id && link.activity_id === activity.id))
    }
    Object.assign(sprint, nextVersion(sprint), { updated_at: now })
  } else if (op.kind === 'in_progress_include') {
    const sprint = requireSprint(next, String(data.sprint_id))
    const activity = requireActivity(next, String(data.activity_id))
    if (sprintState(sprint) !== 'active' || activity.status !== 'in_progress' || activity.archived_at || next.links.some(link => link.sprint_id === sprint.id && link.activity_id === activity.id)) throw new Error('Inclusione non disponibile')
    if (activity.type === 'story') { const issue = readyIssue(activity); if (issue) throw new Error(issue) }
    next.links.push({ sprint_id: sprint.id, activity_id: activity.id, owner_id: activity.owner_id, added_at: now, closed_snapshot: null })
    if (activity.type === 'story') includeStoryChildren(next,sprint,activity.id,now)
    expireCandidate(next,activity.id,now)
    Object.assign(sprint, nextVersion(sprint), { updated_at: now })
  } else if (op.kind === 'sprint_activate_draft') {
    const sprint = requireSprint(next, String(data.id))
    if (sprintState(sprint) !== 'draft' || activeSprint(next)) throw new Error('Chiudi prima lo Sprint attivo')
    Object.assign(sprint, nextVersion(sprint), { lifecycle_state: 'active', updated_at: now })
  } else if (op.kind === 'transition') {
    const activity = requireActivity(next, String(data.activity_id))
    const status = data.status as Status
    if (activity.archived_at || activity.legacy_wip || next.activities.some(item => item.legacy_wip)) throw new Error('Regolarizza prima le attività precedenti')
    if (!['todo','in_progress','blocked','done'].includes(status)) throw new Error('Stato non valido')
    if (activity.status === status) return next
    const active = activeSprint(next)
    if (!active) throw new Error('Crea o attiva uno Sprint prima di cambiare stato')
    if (data.include_sprint_id) {
      if (data.include_sprint_id !== active.id || plannedSprint(next, activity.id)) throw new Error('Appartenenza Sprint cambiata')
      if (activity.type === 'story') { const issue = readyIssue(activity); if (issue) throw new Error(issue) }
      next.links.push({ sprint_id: active.id, activity_id: activity.id, owner_id: activity.owner_id, added_at: now, closed_snapshot: null })
      if (activity.type === 'story') includeStoryChildren(next,active,activity.id,now)
      expireCandidate(next,activity.id,now)
      Object.assign(active, nextVersion(active), { updated_at: now })
    } else if (!plannedSprint(next, activity.id)) throw new Error('Conferma prima l’inclusione nello Sprint')
    const current = next.activities.find(item => item.status === 'in_progress')
    const open = next.sessions.find(item => !item.ended_at)
    if (status === 'in_progress' && current && current.id !== activity.id && !plannedSprint(next, current.id)) throw new Error('Includi prima l’attività corrente nello Sprint attivo')
    if (status === 'in_progress' && data.confirmed_switch_from_id && (!current || data.confirmed_switch_from_id !== current.id)) throw new Error('L’attività In Progress è cambiata, riprova')
    if (status === 'in_progress' && current && current.id !== activity.id && data.confirmed_switch_from_id !== current.id) throw new Error('Conferma prima il cambio dell’attività In Progress')
    if ((current && !open) || (!current && open)) throw new Error('Sessione attiva incoerente')
    if (open && Date.parse(now) < Date.parse(open.started_at)) throw new Error('Orologio non coerente con la sessione')
    if (current && (status === 'in_progress' || current.id === activity.id)) {
      if (open) open.ended_at = now
      if (current.id !== activity.id) Object.assign(current, nextVersion(current), { status: 'todo', status_changed_at: now, updated_at: now })
    }
    Object.assign(activity, nextVersion(activity), { status, status_changed_at: now, updated_at: now })
    if (status === 'done') expireCandidate(next,activity.id,now)
    if (status === 'in_progress') {
      const sessionId = String(data.new_session_id)
      if (next.sessions.some(item => item.id === sessionId)) throw new Error('Sessione già presente')
      next.sessions.push({ id: sessionId, owner_id: activity.owner_id, activity_id: activity.id,
        sprint_id: plannedSprint(next, activity.id), started_at: now, ended_at: null })
    }
  } else if (op.kind === 'sprint_close') {
    throw new Error('Completa la Sprint Review prima di chiudere lo Sprint')
  }
  return next
}
