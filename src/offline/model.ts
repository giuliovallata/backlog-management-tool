import { validateActivity, type Activity, type ActivityInput, type Priority, type Status } from '../domain'
import { entriesForSprint, sprintMetrics, sprintState, type Sprint, type SprintActivity, type SprintInput, type TimeSession } from '../sprint'
import { emptyStrategy, validateNode, type StrategicNode, type StrategySnapshot } from '../strategy'

export type Snapshot = {
  activities: Activity[]; sprints: Sprint[]; links: SprintActivity[]; sessions: TimeSession[]; strategy?: StrategySnapshot
}
export const emptySnapshot = (): Snapshot => ({ activities: [], sprints: [], links: [], sessions: [], strategy: emptyStrategy() })

export type OperationKind =
  | 'activity_create' | 'activity_update' | 'activity_archive' | 'activity_reorder'
  | 'sprint_create' | 'sprint_update' | 'sprint_add' | 'sprint_remove'
  | 'sprint_create_draft' | 'sprint_choose_active' | 'sprint_add_draft' | 'sprint_activate_draft'
  | 'transition' | 'sprint_close' | 'session_reconcile' | 'session_reconcile_many' | 'resolution_discard'
  | 'strategy_create' | 'strategy_update' | 'strategy_archive' | 'strategy_restore' | 'strategy_value'
  | 'strategy_link_add' | 'strategy_link_remove'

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
  return snapshot.activities.filter(item => !item.archived_at && item.priority === priority)
    .sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id))
    .map(item => ({ id: item.id, version: version(item) }))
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
  } else if (kind === 'sprint_update' || kind === 'sprint_close' || kind === 'sprint_activate_draft') {
    expected.version = version(requireSprint(snapshot, String(data.id)))
    if (kind === 'sprint_close') {
      expected.activities = sprintSignature(snapshot, String(data.id))
      expected.sessions = sessionSignature(snapshot, String(data.id))
    }
  } else if (kind === 'sprint_add' || kind === 'sprint_remove' || kind === 'sprint_add_draft') {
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
  } else if (kind === 'strategy_update' || kind === 'strategy_archive' || kind === 'strategy_restore' || kind === 'strategy_value') {
    const node = snapshot.strategy?.nodes.find(item => item.id === data.id)
    if (!node) throw new Error('Elemento strategico non trovato')
    expected.version = node.sync_version
    if (kind === 'strategy_update') expected.fields = Object.fromEntries(Object.keys(data.fields as object).map(key => [key, node[key as keyof StrategicNode]]))
  } else if (kind === 'strategy_link_remove') {
    const link = snapshot.strategy?.strategicLinks.find(item => item.id === data.id)
    if (!link) throw new Error('Collegamento non trovato')
    expected.version = link.sync_version
  }
  return { id, kind, data, expected, createdAt: new Date().toISOString(), status: 'pending' }
}

export function changedActivityFields(before: Activity, input: ActivityInput): Record<string, unknown> {
  return Object.fromEntries(activityFields.filter(key => before[key] !== input[key]).map(key => [key, input[key]]))
}

export function applyOperation(snapshot: Snapshot, op: SyncOperation): Snapshot {
  const next = structuredClone(snapshot)
  const data = op.data
  const now = typeof data.at === 'string' ? data.at : op.createdAt
  if (op.kind.startsWith('strategy_')) {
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
      strategy.nodes.push(created)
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
    const rank = Math.max(0, ...next.activities.filter(item => item.priority === fields.priority).map(item => item.rank)) + 1024
    next.activities.push({ ...fields, id, owner_id: String(data.owner_id), title: fields.title.trim(), status: 'todo', status_changed_at: null, rank,
      archived_at: null, legacy_wip: false, created_at: now, updated_at: now, sync_version: 1 })
  } else if (op.kind === 'activity_update') {
    const activity = requireActivity(next, String(data.id))
    const oldPriority = activity.priority
    if (activity.archived_at) throw new Error('Attività archiviata')
    const fields = data.fields as Partial<ActivityInput>
    const updated = { ...activity, ...fields }
    const message = validateActivity(updated, next.activities.filter(item => item.type === 'story' && !item.archived_at))
    if (message) throw new Error(message)
    if (next.links.some(link => link.activity_id === activity.id && sprintState(requireSprint(next, link.sprint_id)) === 'active') &&
      (updated.type !== activity.type || updated.parent_id !== activity.parent_id ||
        (updated.type === 'story' ? updated.estimate_points === null : updated.estimate_minutes === null))) {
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
    if (fields.priority && fields.priority !== oldPriority) {
      activity.rank = Math.max(0, ...next.activities.filter(item => item.id !== activity.id && item.priority === fields.priority).map(item => item.rank)) + 1024
    }
  } else if (op.kind === 'activity_archive') {
    const activity = requireActivity(next, String(data.id))
    if (activity.status === 'in_progress') throw new Error('Ferma attività prima di archiviarla')
    if (next.activities.some(item => item.parent_id === activity.id && !item.archived_at)) throw new Error('Archivia prima i Subtask')
    if (next.links.some(link => link.activity_id === activity.id && sprintState(requireSprint(next, link.sprint_id)) === 'active')) {
      throw new Error('Rimuovi attività dallo Sprint prima di archiviarla')
    }
    Object.assign(activity, nextVersion(activity), { archived_at: now, updated_at: now })
  } else if (op.kind === 'activity_reorder') {
    const ids = data.ids as string[]
    const priority = data.priority as Priority
    const current = next.activities.filter(item => !item.archived_at && item.priority === priority)
    if (ids.length !== current.length || new Set(ids).size !== ids.length || ids.some(id => !current.some(item => item.id === id))) {
      throw new Error('Ordine non valido')
    }
    ids.forEach((id, index) => {
      const activity = requireActivity(next, id)
      Object.assign(activity, nextVersion(activity), { rank: (index + 1) * 1024, updated_at: now })
    })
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
      if (activity.archived_at || (activity.type === 'story' ? activity.estimate_points === null : activity.estimate_minutes === null)) throw new Error('Stima necessaria per pianificare')
      if (activity.type === 'subtask' && !next.links.some(link => link.sprint_id === sprint.id && link.activity_id === activity.parent_id)) throw new Error('Aggiungi prima la User Story')
      next.links.push({ sprint_id: sprint.id, activity_id: activity.id, owner_id: activity.owner_id, added_at: now, closed_snapshot: null })
    } else {
      if (!existing) throw new Error('Attività non pianificata')
      if (activity.type === 'story' && next.links.some(link => link.sprint_id === sprint.id && next.activities.some(item => item.id === link.activity_id && item.parent_id === activity.id))) throw new Error('Rimuovi prima i Subtask')
      next.links = next.links.filter(link => !(link.sprint_id === sprint.id && link.activity_id === activity.id))
    }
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
    const current = next.activities.find(item => item.status === 'in_progress')
    const open = next.sessions.find(item => !item.ended_at)
    if ((current && !open) || (!current && open)) throw new Error('Sessione attiva incoerente')
    if (open && Date.parse(now) < Date.parse(open.started_at)) throw new Error('Orologio non coerente con la sessione')
    if (current && (status === 'in_progress' || current.id === activity.id)) {
      if (open) open.ended_at = now
      if (current.id !== activity.id) Object.assign(current, nextVersion(current), { status: 'todo', status_changed_at: now, updated_at: now })
    }
    Object.assign(activity, nextVersion(activity), { status, status_changed_at: now, updated_at: now })
    if (status === 'in_progress') {
      const sessionId = String(data.new_session_id)
      if (next.sessions.some(item => item.id === sessionId)) throw new Error('Sessione già presente')
      next.sessions.push({ id: sessionId, owner_id: activity.owner_id, activity_id: activity.id,
        sprint_id: plannedSprint(next, activity.id), started_at: now, ended_at: null })
    }
  } else if (op.kind === 'sprint_close') {
    const sprint = requireSprint(next, String(data.id))
    if (sprintState(sprint) !== 'active') throw new Error('Sprint non attivo')
    if (next.sessions.some(item => item.sprint_id === sprint.id &&
      (Date.parse(item.started_at) > Date.parse(now) || item.ended_at && Date.parse(item.ended_at) > Date.parse(now)))) {
      throw new Error('Orario di chiusura non coerente con le sessioni')
    }
    for (const session of next.sessions.filter(item => item.sprint_id === sprint.id && !item.ended_at)) {
      if (Date.parse(now) < Date.parse(session.started_at)) throw new Error('Orologio non coerente con la sessione')
      session.ended_at = now
      const activity = requireActivity(next, session.activity_id)
      Object.assign(activity, nextVersion(activity), { status: 'todo', status_changed_at: now, updated_at: now })
    }
    const entries = entriesForSprint(sprint, next.links, next.activities)
    const metrics = sprintMetrics(sprint, entries, next.sessions, Date.parse(now))
    for (const link of next.links.filter(item => item.sprint_id === sprint.id)) {
      const activity = requireActivity(next, link.activity_id)
      link.closed_snapshot = { title: activity.title, type: activity.type, parent_id: activity.parent_id,
        priority: activity.priority, rank: activity.rank, status: activity.status,
        estimate_points: activity.estimate_points, estimate_minutes: activity.estimate_minutes, archived_at: activity.archived_at }
    }
    Object.assign(sprint, nextVersion(sprint), { closed_at: now, closed_metrics: metrics, lifecycle_state: 'closed', updated_at: now })
  }
  return next
}
