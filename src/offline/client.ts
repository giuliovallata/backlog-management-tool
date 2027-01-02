import type { SupabaseClient } from '@supabase/supabase-js'
import type { Activity } from '../domain'
import type { Sprint, SprintActivity, TimeSession } from '../sprint'
import type { StrategicChange, StrategicLink, StrategicNode, StrategicUpdate } from '../strategy'
import type { FinalReview, ReviewCandidate, ReviewDraft } from '../review'
import type { InitialPlan, PlanningDraft, SprintReplan } from '../sprintPlanning'
import type { RetroDraft, FinalRetro, RetroImprovement } from '../retrospective'
import { applyOperation, emptySnapshot, makeOperation, type OperationKind, type Snapshot, type SyncOperation } from './model'
import { changeDocument, readDocument, workspaceScope, type OfflineDocument } from './storage'

export type SyncStatus = {
  phase: 'online' | 'offline' | 'syncing' | 'conflict' | 'error' | 'locked'
  pending: number; conflicts: number; lastSyncAt: string | null; message: string | null
  initialized: boolean
}

type Listener = () => void
type TableName = 'activities' | 'sprints' | 'sprint_activities' | 'time_sessions' | 'strategic_nodes' | 'strategic_links' | 'strategic_updates' | 'strategic_changes' | 'sprint_review_drafts' | 'sprint_reviews' | 'review_candidates' | 'sprint_planning_drafts' | 'sprint_plans' | 'sprint_replans' | 'sprint_retro_drafts' | 'sprint_retrospectives' | 'retro_improvements'
export type TimeAllocation = 'remote' | 'local' | 'split_remote_first' | 'split_local_first'
export type TimeChoice = { remote_session_id: string; allocation: TimeAllocation; cut_at: string | null }

function overlaps(local: TimeSession, remote: TimeSession): boolean {
  const end = Date.now()
  return (!remote.ended_at || Date.parse(remote.ended_at) > Date.parse(remote.started_at))
    && Date.parse(local.started_at) < (remote.ended_at ? Date.parse(remote.ended_at) : end)
    && Date.parse(remote.started_at) < (local.ended_at ? Date.parse(local.ended_at) : end)
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : 'Sincronizzazione non riuscita'
}
function networkFailure(cause: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  const error = cause as { status?: number; code?: string; message?: string }
  return /fetch|network|offline|timeout|failed to fetch/i.test(error.message ?? '') || (!error.status && !error.code)
}
function touched(op: SyncOperation): string[] {
  const data = op.data
  if (op.kind.startsWith('retro_')) return [`retro:${data.sprint_id}`, ...(op.kind==='retro_finalize' ? ['planning','sprint:active',...(data.new_task_id ? [`activity:${data.new_task_id}`] : [])] : [])]
  if (op.kind.startsWith('planning_')) return ['planning',...(op.kind==='planning_activate' ? ['sprint:active',`sprint:${data.new_sprint_id}`,'wip',...(data.content as {selected_ids?:string[]})?.selected_ids?.map(id => `activity:${id}`) ?? []] : []),
    ...(op.kind==='planning_replan' ? [`sprint:${data.sprint_id}`,...((data.changes as Array<{activity_id:string}> | undefined) ?? []).map(item => `activity:${item.activity_id}`)] : [])]
  if (op.kind.startsWith('review_')) return [`sprint:${data.sprint_id}`, `review:${data.sprint_id}`,
    ...(op.kind === 'review_finalize' ? ['wip', ...(Object.keys((data.content as {decisions?: object})?.decisions ?? {}).map(id => `activity:${id}`))] : [])]
  if (op.kind.startsWith('strategy_link_')) return [`strategy-link:${data.id}`, `strategy-node:${data.kr_id ?? ''}`, `activity:${data.activity_id ?? ''}`]
  if (op.kind === 'strategy_create') return [`strategy-node:${data.id}`, `strategy-node:${(data.fields as Record<string,unknown>)?.parent_id ?? ''}`]
  if (op.kind.startsWith('strategy_')) return [`strategy-node:${data.id}`]
  if (op.kind.startsWith('activity_') && op.kind !== 'activity_reorder') {
    const priority = (data.fields as Record<string, unknown> | undefined)?.priority
    return [`activity:${data.id}`, ...(priority ? [`priority:${priority}`] : [])]
  }
  if (op.kind === 'activity_reorder') return [`priority:${data.priority}`]
  if (op.kind === 'subtask_reorder') return [`story:${data.parent_id}`]
  if (op.kind === 'sprint_add' || op.kind === 'sprint_remove' || op.kind === 'sprint_add_draft' || op.kind === 'in_progress_include') return [`sprint:${data.sprint_id}`, `activity:${data.activity_id}`]
  if (op.kind.startsWith('sprint_')) return [`sprint:${data.id}`]
  if (op.kind === 'transition') return ['wip', `activity:${data.activity_id}`, ...(data.include_sprint_id ? [`sprint:${data.include_sprint_id}`] : [])]
  if (op.kind === 'session_reconcile' || op.kind === 'session_reconcile_many') return ['wip',
    `activity:${(data.local_session as TimeSession)?.activity_id}`,
    ...(op.expected.remote_sessions as TimeSession[] | undefined ?? []).map(session => `activity:${session.activity_id}`)]
  return []
}

function preserveLocalEntity(target: Snapshot, previous: Snapshot, op: SyncOperation): Snapshot {
  const data = op.data
  if(op.kind.startsWith('retro_')) {
    target.retroDrafts=previous.retroDrafts
    if(op.kind==='retro_finalize'){target.retrospectives=previous.retrospectives;target.retroImprovements=previous.retroImprovements}
  }
  if (op.kind.startsWith('planning_')) {
    if (op.kind==='planning_save' || op.kind==='planning_abandon') target.planningDrafts=previous.planningDrafts
    if (op.kind==='planning_replan') target.replans=previous.replans
  }
  if (op.kind.startsWith('review_')) {
    const sprintId = String(data.sprint_id)
    target.reviewDrafts = [...(target.reviewDrafts ?? []).filter(item => item.sprint_id !== sprintId),
      ...(previous.reviewDrafts ?? []).filter(item => item.sprint_id === sprintId)]
    if (op.kind === 'review_finalize') {
      target.reviews = [...(target.reviews ?? []).filter(item => item.sprint_id !== sprintId),
        ...(previous.reviews ?? []).filter(item => item.sprint_id === sprintId)]
      target.reviewCandidates = [...(target.reviewCandidates ?? []).filter(item => item.sprint_id !== sprintId),
        ...(previous.reviewCandidates ?? []).filter(item => item.sprint_id === sprintId)]
    }
  }
  if (op.kind.startsWith('strategy_')) {
    target.strategy ??= { nodes: [], strategicLinks: [], strategicUpdates: [] }
    if (op.kind.startsWith('strategy_link_')) {
      const local = previous.strategy?.strategicLinks.find(item => item.id === data.id)
      if (local) target.strategy.strategicLinks = [...target.strategy.strategicLinks.filter(item => item.id !== data.id), local]
    } else {
      const local = previous.strategy?.nodes.find(item => item.id === data.id)
      if (local) target.strategy.nodes = [...target.strategy.nodes.filter(item => item.id !== data.id), local]
      target.strategy.strategicUpdates = [...target.strategy.strategicUpdates,
        ...(previous.strategy?.strategicUpdates.filter(item => item.operation_id === op.id) ?? [])]
      target.strategy.strategicChanges = [...target.strategy.strategicChanges ?? [],
        ...(previous.strategy?.strategicChanges?.filter(item => item.operation_id === op.id) ?? [])]
    }
  }
  const id = typeof data.activity_id === 'string' ? data.activity_id : typeof data.id === 'string' ? data.id : null
  if (id && (op.kind.startsWith('activity_') || op.kind === 'transition' || op.kind === 'subtask_reorder')) {
    const local = previous.activities.find(item => item.id === id)
    if (local) target.activities = [...target.activities.filter(item => item.id !== id), local]
  }
  const sprintId = typeof data.sprint_id === 'string' ? data.sprint_id : op.kind.startsWith('sprint_') ? String(data.id) : op.kind === 'transition' && typeof data.include_sprint_id === 'string' ? data.include_sprint_id : null
  if (sprintId) {
    const local = previous.sprints.find(item => item.id === sprintId)
    if (local) target.sprints = [...target.sprints.filter(item => item.id !== sprintId), local]
    target.links = [...target.links.filter(item => item.sprint_id !== sprintId), ...previous.links.filter(item => item.sprint_id === sprintId)]
  }
  if (op.kind === 'transition' || op.kind === 'sprint_close' || op.kind === 'review_finalize' || op.kind === 'session_reconcile' || op.kind === 'session_reconcile_many') {
    const localIds = new Set(previous.sessions.map(item => item.id))
    target.sessions = [...target.sessions.filter(item => !localIds.has(item.id)), ...previous.sessions]
  }
  return target
}

function project(remote: Snapshot, operations: SyncOperation[], previous: Snapshot): Snapshot {
  let view = structuredClone(remote)
  for (const op of operations) {
    if (op.kind === 'session_reconcile' || op.kind === 'session_reconcile_many') { view = preserveLocalEntity(view, previous, op); continue }
    try { view = applyOperation(view, op) }
    catch { if (op.kind !== 'sprint_close') view = preserveLocalEntity(view, previous, op) }
  }
  return view
}

export class OfflineClient {
  private document: OfflineDocument | null = null
  private ownerId: string | null = null
  private scope: string | null = null
  private listeners = new Set<Listener>()
  private syncTask: Promise<void> | null = null
  private syncRequested = false
  private phase: SyncStatus['phase'] = 'locked'
  private message: string | null = null

  constructor(private readonly supabase: SupabaseClient, private readonly projectUrl: string) {}

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  private notify() { for (const listener of this.listeners) listener() }
  status(): SyncStatus {
    const operations = this.document?.operations ?? []
    return { phase: this.phase, pending: operations.length,
      conflicts: operations.filter(op => op.status === 'conflict').length,
      lastSyncAt: this.document?.lastSyncAt ?? null, message: this.message,
      initialized: Boolean(this.document?.initialized) }
  }
  snapshot(): Snapshot { return this.document?.view ?? emptySnapshot() }
  confirmedSnapshot(): Snapshot { return this.document?.confirmed ?? emptySnapshot() }
  pendingCount(): number { return this.document?.operations.length ?? 0 }
  lock() {
    this.ownerId = null; this.scope = null; this.document = null
    this.phase = 'locked'; this.message = null; this.notify()
  }

  async open(ownerId: string): Promise<void> {
    const scope = workspaceScope(this.projectUrl, ownerId)
    const document = await readDocument(scope)
    this.ownerId = ownerId; this.scope = scope; this.document = document
    this.phase = navigator.onLine ? 'syncing' : 'offline'; this.message = null; this.notify()
    await this.sync()
    if (this.status().phase === 'locked') throw new Error(this.message ?? 'Sessione non autorizzata')
    if (!this.document?.initialized) throw new Error('Per il primo accesso serve una connessione e una sincronizzazione completata')
  }

  async enqueue(kind: OperationKind, data: Record<string, unknown>): Promise<void> {
    return this.enqueueBatch([{kind,data}])
  }

  // Commit a related set of ordinary operations in one local IndexedDB transaction.
  // The server still processes the existing versioned, idempotent RPCs in order.
  async enqueueBatch(operations: {kind: OperationKind; data: Record<string, unknown>}[] | ((snapshot: Snapshot) => {kind: OperationKind; data: Record<string, unknown>}[])): Promise<void> {
    if (Array.isArray(operations) && !operations.length) return
    const scope = this.scope, ownerId = this.ownerId
    if (!scope || !ownerId || !this.document?.initialized) throw new Error('Dati locali non inizializzati')
    const updated = await changeDocument(scope, ownerId, current => {
      if (!current.initialized) throw new Error('Dati locali non inizializzati')
      // A factory observes the same latest local snapshot that the transaction will modify.
      const batch = typeof operations === 'function' ? operations(current.view) : operations
      for (const {kind,data} of batch) {
        const op = makeOperation(current.view, kind, data)
        current.view = applyOperation(current.view, op)
        current.operations.push(op)
      }
      return current
    })
    this.document = updated; this.notify()
    if (navigator.onLine) void this.sync()
  }

  private async rows<T>(table: TableName): Promise<T[]> {
    const rows: T[] = []
    for (let offset = 0; ; offset += 1000) {
      let query = this.supabase.from(table).select('*')
      if (table === 'sprint_activities') query = query.order('sprint_id').order('activity_id')
      else if (table === 'sprint_review_drafts' || table === 'sprint_reviews' || table==='sprint_plans' || table==='sprint_retro_drafts' || table==='sprint_retrospectives') query = query.order('sprint_id')
      else if (table === 'sprint_planning_drafts') query = query.order('owner_id')
      else if (table === 'sprint_replans') query = query.order('created_at').order('id')
      else if (table === 'review_candidates') query = query.order('activity_id').order('sprint_id')
      else query = query.order('id')
      const { data, error } = await query.range(offset, offset + 999)
      if (error) throw error
      rows.push(...data as T[])
      if (data.length < 1000) return rows
    }
  }
  private async fetchRemote(): Promise<Snapshot> {
    const [activities, sprints, links, sessions, nodes, strategicLinks, strategicUpdates, strategicChanges, reviewDrafts, reviews, reviewCandidates, planningDrafts, initialPlans, replans, retroDrafts, retrospectives, retroImprovements] = await Promise.all([
      this.rows<Activity>('activities'), this.rows<Sprint>('sprints'),
      this.rows<SprintActivity>('sprint_activities'), this.rows<TimeSession>('time_sessions'),
      this.rows<StrategicNode>('strategic_nodes'), this.rows<StrategicLink>('strategic_links'), this.rows<StrategicUpdate>('strategic_updates'),
      this.rows<StrategicChange>('strategic_changes'), this.rows<ReviewDraft>('sprint_review_drafts'),
      this.rows<FinalReview>('sprint_reviews'), this.rows<ReviewCandidate>('review_candidates'),
      this.rows<PlanningDraft>('sprint_planning_drafts'),this.rows<InitialPlan>('sprint_plans'),this.rows<SprintReplan>('sprint_replans'),
      this.rows<RetroDraft>('sprint_retro_drafts'),this.rows<FinalRetro>('sprint_retrospectives'),this.rows<RetroImprovement>('retro_improvements')
    ])
    return { activities, sprints, links, sessions, strategy: { nodes, strategicLinks, strategicUpdates, strategicChanges }, reviewDrafts, reviews, reviewCandidates,planningDrafts,initialPlans,replans,retroDrafts,retrospectives,retroImprovements }
  }
  private async authorized(): Promise<void> {
    const { data: userData, error: userError } = await this.supabase.auth.getUser()
    if (userError) throw userError
    if (!userData.user || userData.user.id !== this.ownerId) throw new Error('Sessione non valida per questo account')
    const { data, error } = await this.supabase.rpc('is_authorized')
    if (error) throw error
    if (!data) throw new Error('Questo account non è autorizzato')
  }

  async sync(): Promise<void> {
    if (!this.scope || !this.ownerId) return
    if (this.syncTask) { this.syncRequested = true; return this.syncTask }
    this.syncTask = (async () => {
      do {
        this.syncRequested = false
        await this.runSync()
      } while (this.syncRequested && (this.phase === 'online' || this.phase === 'conflict' || this.phase === 'syncing'))
    })().finally(() => {
      this.syncTask = null
      if (this.syncRequested && (this.phase === 'online' || this.phase === 'conflict' || this.phase === 'syncing')) void this.sync()
    })
    return this.syncTask
  }
  private async runSync(): Promise<void> {
    const scope = this.scope, ownerId = this.ownerId
    if (!scope || !ownerId) return
    if (!navigator.onLine) { this.phase = 'offline'; this.message = null; this.notify(); return }
    this.phase = 'syncing'; this.message = null; this.notify()
    try {
      await this.authorized()
      let remote = await this.fetchRemote()
      let updated = await changeDocument(scope, ownerId, current => {
        current.confirmed = remote
        current.view = current.initialized ? project(remote, current.operations, current.view) : structuredClone(remote)
        current.initialized = true
        current.lastSyncAt = new Date().toISOString()
        return current
      })
      this.document = updated; this.notify()
      const blocked = new Set<string>()
      for (const op of [...updated.operations]) {
        const resources = touched(op)
        if (op.status === 'conflict' || resources.some(resource => blocked.has(resource))) {
          resources.forEach(resource => blocked.add(resource)); continue
        }
        const { data, error, status } = op.kind.startsWith('strategy_')
          ? await this.supabase.rpc('apply_strategic_operation', {
            p_operation_id: op.id, p_kind: op.kind, p_data: op.data, p_expected: op.expected
          })
          : op.kind === 'session_reconcile_many'
          ? await this.supabase.rpc('reconcile_offline_sessions', {
            p_operation_id: op.id, p_data: op.data, p_expected: op.expected
          })
          : await this.supabase.rpc('apply_offline_operation', {
            p_operation_id: op.id, p_kind: op.kind, p_data: op.data, p_expected: op.expected
          })
        if (error && (networkFailure(error) || status === 401 || status === 403 || /Accesso negato/i.test(error.message))) throw error
        const conflict = error ? { status: 'conflict', reason: 'constraint', message: error.message } : data
        if (conflict?.status === 'conflict') {
          const timeConflict = ['transition', 'session_reconcile', 'session_reconcile_many'].includes(op.kind)
          if (timeConflict) remote = await this.fetchRemote()
          updated = await changeDocument(scope, ownerId, current => {
            const pending = current.operations.find(item => item.id === op.id)
            if (pending) {
              pending.status = 'conflict'
              const local = pending.kind === 'transition'
                ? current.view.sessions.find(session => session.id === pending.data.new_session_id)
                : pending.data.local_session as TimeSession
              pending.conflict = { ...conflict as Record<string, unknown>,
                ...(local ? { remote_sessions: remote.sessions.filter(session => overlaps(local, session)),
                  current_id: remote.activities.find(activity => activity.status === 'in_progress' && !activity.legacy_wip)?.id ?? null } : {}) }
            }
            if (timeConflict) {
              current.confirmed = remote
              current.view = project(remote, current.operations, current.view)
            }
            return current
          })
          this.document = updated; resources.forEach(resource => blocked.add(resource)); this.notify()
          continue
        }
        if (data?.status !== 'applied') throw new Error('Risposta sync non valida')
        remote = await this.fetchRemote()
        updated = await changeDocument(scope, ownerId, current => {
          current.operations = current.operations.filter(item => item.id !== op.id)
          current.confirmed = remote
          current.view = project(remote, current.operations, current.view)
          current.lastSyncAt = new Date().toISOString()
          return current
        })
        this.document = updated; this.notify()
      }
      updated = await readDocument(scope) ?? updated
      this.document = updated
      this.phase = updated.operations.some(item => item.status === 'conflict') ? 'conflict' : updated.operations.length ? 'syncing' : 'online'
      this.message = null; this.notify()
    } catch (cause) {
      const error = cause as { status?: number }
      this.phase = /autorizzato|Sessione non valida/i.test(errorText(cause)) || error.status === 401 || error.status === 403
        ? 'locked' : networkFailure(cause) ? 'offline' : 'error'
      this.message = this.phase === 'offline' ? null : errorText(cause)
      this.notify()
    }
  }

  conflicts(): SyncOperation[] { return this.document?.operations.filter(item => item.status === 'conflict') ?? [] }

  timeConflict(operationId: string): { local: TimeSession; remotes: TimeSession[]; bothOpen: boolean } | null {
    const op = this.conflicts().find(item => item.id === operationId)
    if (!op || !['transition','session_reconcile','session_reconcile_many'].includes(op.kind)) return null
    const local = op.kind !== 'transition' ? op.data.local_session as TimeSession
      : this.document?.view.sessions.find(item => item.id === op.data.new_session_id)
    const reported = op.conflict?.remote_sessions as TimeSession[] | undefined
    const remotes = local ? [...(reported ?? this.document?.confirmed.sessions.filter(session => overlaps(local, session)) ?? [])]
      .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at) || a.id.localeCompare(b.id)) : []
    return local && remotes.length ? { local, remotes, bothOpen: !local.ended_at && remotes.some(session => !session.ended_at) } : null
  }

  async resolveTime(operationId: string, choices: TimeChoice[], keepActivityId: string | null): Promise<void> {
    const scope = this.scope, ownerId = this.ownerId
    if (!scope || !ownerId) throw new Error('Sessione locale non disponibile')
    this.document = await changeDocument(scope, ownerId, current => {
      const op = current.operations.find(item => item.id === operationId)
      if (!op || !['transition','session_reconcile','session_reconcile_many'].includes(op.kind) || op.status !== 'conflict') throw new Error('Conflitto timer non disponibile')
      const local = op.kind !== 'transition' ? op.data.local_session as TimeSession
        : current.view.sessions.find(item => item.id === op.data.new_session_id)
      const remotes = op.conflict?.remote_sessions as TimeSession[] | undefined
      if (!local || !remotes?.length || choices.length !== remotes.length ||
        new Set(choices.map(choice => choice.remote_session_id)).size !== remotes.length ||
        choices.some(choice => !remotes.some(session => session.id === choice.remote_session_id))) {
        throw new Error('Scegli ogni intervallo sovrapposto')
      }
      for (const choice of choices) {
        if (!['remote','local','split_remote_first','split_local_first'].includes(choice.allocation)) throw new Error('Scelta intervallo non valida')
        const remote = remotes.find(session => session.id === choice.remote_session_id) as TimeSession
        const start = Math.max(Date.parse(local.started_at), Date.parse(remote.started_at))
        const end = Math.min(local.ended_at ? Date.parse(local.ended_at) : Date.now(),
          remote.ended_at ? Date.parse(remote.ended_at) : Date.now())
        if (choice.allocation.startsWith('split_') && (!choice.cut_at ||
          Date.parse(choice.cut_at) <= start || Date.parse(choice.cut_at) >= end)) throw new Error('Indica il momento del cambio nel tratto condiviso')
      }
      const remoteOpen = remotes.find(session => !session.ended_at)
      const requiredKeep = !local.ended_at && remoteOpen ? null : !local.ended_at ? local.activity_id : remoteOpen?.activity_id ?? null
      if (requiredKeep === null && (!local.ended_at && remoteOpen) &&
        keepActivityId !== local.activity_id && keepActivityId !== remoteOpen.activity_id) throw new Error('Scegli l’attività da mantenere In Progress')
      if (requiredKeep !== null && keepActivityId !== requiredKeep) throw new Error('Scelta dell’attività corrente non valida')
      if (requiredKeep === null && !remoteOpen && local.ended_at && keepActivityId !== null) throw new Error('Nessuna attività è ancora in corso')
      const original = op.data.original_operation ?? structuredClone(op.data)
      const related = current.operations.filter(item => item.id !== op.id && item.kind === 'transition'
        && item.expected.current_session_id === local.id && item.data.activity_id === local.activity_id
        && item.data.status !== 'in_progress')
      op.kind = 'session_reconcile_many'
      op.data = { local_session: local, choices, keep_activity_id: keepActivityId,
        stop_status: related[0]?.data.status ?? op.data.stop_status ?? 'todo', original_operation: original }
      op.expected = { remote_sessions: remotes, current_id: op.conflict?.current_id ?? null }
      op.status = 'pending'; delete op.conflict
      for (const later of related) {
        const laterOriginal = { kind: later.kind, data: structuredClone(later.data), expected: structuredClone(later.expected) }
        later.kind = 'resolution_discard'; later.expected = {}
        later.data = { resolution: { kind: 'session_reconcile_followup', local: laterOriginal,
          remote: remotes, choice: { handled_by: op.id } } }
      }
      return current
    })
    this.notify(); void this.sync()
  }

  async resolveClock(operationId: string, actualAt: string): Promise<void> {
    const scope = this.scope, ownerId = this.ownerId
    if (!scope || !ownerId || !Number.isFinite(Date.parse(actualAt))) throw new Error('Indica un orario valido')
    this.document = await changeDocument(scope, ownerId, current => {
      const op = current.operations.find(item => item.id === operationId)
      if (!op || op.kind !== 'transition' || op.status !== 'conflict' || op.conflict?.reason !== 'invalid_time') throw new Error('Conflitto orario non disponibile')
      const original = structuredClone(op.data)
      op.data.at = actualAt
      op.data.resolution = { kind: 'invalid_time', local: original, remote: op.conflict.remote ?? {},
        choice: { corrected_at: actualAt } }
      op.expected = makeOperation(current.confirmed, 'transition', op.data).expected
      op.status = 'pending'; delete op.conflict
      return current
    })
    this.notify(); void this.sync()
  }

  async resolveFields(operationId: string, choices: Record<string, { mode: 'local' | 'remote' | 'custom'; value?: unknown }>): Promise<void> {
    const scope = this.scope, ownerId = this.ownerId
    if (!scope || !ownerId) throw new Error('Sessione locale non disponibile')
    this.document = await changeDocument(scope, ownerId, current => {
      const op = current.operations.find(item => item.id === operationId)
      if (!op || !['activity_update','strategy_update'].includes(op.kind) || op.status !== 'conflict' || op.conflict?.reason !== 'field_conflict') throw new Error('Conflitto non disponibile')
      const originalLocal = structuredClone(op.data)
      const conflicts = op.conflict.fields as Record<string, { base: unknown; local: unknown; remote: unknown }>
      const fields = { ...(op.data.fields as Record<string, unknown>) }
      const expected = { ...(op.expected.fields as Record<string, unknown>) }
      const local = op.kind === 'strategy_update' ? current.view.strategy?.nodes.find(item => item.id === op.data.id)
        : current.view.activities.find(item => item.id === op.data.id)
      for (const [field, values] of Object.entries(conflicts)) {
        const choice = choices[field]
        if (!choice) throw new Error(`Scegli il valore per ${field}`)
        if (choice.mode === 'remote') { delete fields[field]; delete expected[field]; if (local) Object.assign(local, { [field]: values.remote }) }
        else {
          fields[field] = choice.mode === 'custom' ? choice.value : values.local
          expected[field] = values.remote
          if (local) Object.assign(local, { [field]: fields[field] })
        }
      }
      op.data.fields = fields
      op.data.resolution = { kind: 'field_conflict', local: originalLocal, remote: op.conflict.remote,
        choice: choices }
      op.expected.fields = expected
      op.status = 'pending'; delete op.conflict
      return current
    })
    this.notify(); void this.sync()
  }

  async resolveSprint(operationId: string, winner: 'local' | 'remote'): Promise<void> {
    const scope = this.scope, ownerId = this.ownerId
    if (!scope || !ownerId) throw new Error('Sessione locale non disponibile')
    this.document = await changeDocument(scope, ownerId, current => {
      const op = current.operations.find(item => item.id === operationId)
      if (!op || !['sprint_create','sprint_choose_active'].includes(op.kind) || op.status !== 'conflict'
        || !['active_sprint_exists','active_sprint_changed'].includes(String(op.conflict?.reason))) throw new Error('Conflitto Sprint non disponibile')
      const remote = op.conflict?.remote as Sprint
      if (!remote?.id) throw new Error('Ricarica lo Sprint remoto prima di scegliere')
      op.kind = winner === 'local' ? 'sprint_choose_active' : 'sprint_create_draft'
      if (winner === 'local') op.expected = { remote_id: remote.id, remote_version: remote.sync_version }
      op.data.resolution = { kind: 'active_sprint_exists', local: { ...op.data }, remote,
        choice: { winner, other: 'draft' } }
      op.status = 'pending'; delete op.conflict
      if (winner === 'remote') {
        for (const pending of current.operations) {
          if (pending.kind === 'sprint_add' && pending.data.sprint_id === op.data.id) pending.kind = 'sprint_add_draft'
        }
      }
      current.view = project(current.confirmed, current.operations, current.view)
      return current
    })
    this.notify(); void this.sync()
  }

  async resolveGeneric(operationId: string, choice: 'local' | 'remote', confirmedCurrentId?: string | null): Promise<void> {
    const scope = this.scope, ownerId = this.ownerId
    if (!scope || !ownerId) throw new Error('Sessione locale non disponibile')
    const remoteSnapshot = choice === 'local' ? await this.fetchRemote() : null
    this.document = await changeDocument(scope, ownerId, current => {
      const op = current.operations.find(item => item.id === operationId)
      if (!op || op.status !== 'conflict') throw new Error('Conflitto non disponibile')
      const original = { kind: op.kind, data: structuredClone(op.data), expected: structuredClone(op.expected) }
      const remote = op.conflict?.remote ?? {}
      if (choice === 'remote') { op.kind = 'resolution_discard'; op.expected = {} }
      else {
        if (!remoteSnapshot) throw new Error('Stato remoto non disponibile')
        if (op.kind === 'activity_reorder' || op.kind === 'subtask_reorder') {
          const remoteIds = remoteSnapshot.activities.filter(item => !item.archived_at && (op.kind === 'activity_reorder' ? item.type !== 'subtask' && item.priority === op.data.priority : item.type === 'subtask' && item.parent_id === op.data.parent_id))
            .map(item => item.id).sort()
          const localIds = [...op.data.ids as string[]].sort()
          if (JSON.stringify(remoteIds) !== JSON.stringify(localIds)) {
            throw new Error('Il livello ora contiene attività diverse: conserva il remoto e riordina esplicitamente dal backlog')
          }
        }
        if (op.kind === 'sprint_close') throw new Error('La chiusura precedente non è più disponibile: apri la Sprint Review.')
        if (op.kind === 'review_finalize') throw new Error('Riapri la Review, aggiorna i dati e conferma di nuovo le decisioni prima di chiudere.')
        if (op.kind === 'planning_activate') throw new Error('Riapri il Planning, aggiorna il piano e conferma di nuovo prima di attivare.')
        if (op.kind === 'transition') {
          const active = remoteSnapshot.sprints.find(item => item.lifecycle_state === 'active' || !item.lifecycle_state && !item.closed_at)
          if (!active) throw new Error('Crea o attiva uno Sprint prima di riprovare la transizione')
          if (remoteSnapshot.activities.find(item => item.id === op.data.activity_id)?.status === op.data.status) throw new Error('Lo stato remoto è già quello richiesto. Conserva il remoto per evitare sessioni duplicate.')
          op.data.include_sprint_id = remoteSnapshot.links.some(link => link.sprint_id === active.id && link.activity_id === op.data.activity_id) ? null : active.id
          const remoteCurrent = remoteSnapshot.activities.find(item => item.status === 'in_progress' && item.id !== op.data.activity_id && !item.legacy_wip)
          if (op.data.status === 'in_progress' && (confirmedCurrentId === undefined || (remoteCurrent?.id ?? null) !== confirmedCurrentId)) {
            throw new Error('L’attività In Progress è cambiata. Aggiorna i dati e conferma di nuovo il WIP mostrato.')
          }
          op.data.confirmed_switch_from_id = op.data.status === 'in_progress' ? confirmedCurrentId : null
        }
        current.confirmed = remoteSnapshot
        op.expected = makeOperation(remoteSnapshot, op.kind, op.data).expected
      }
      op.data = { ...op.data, resolution: { kind: op.conflict?.reason ?? op.kind,
        local: original, remote, choice: { winner: choice } } }
      op.status = 'pending'; delete op.conflict
      current.view = project(current.confirmed, current.operations, current.view)
      return current
    })
    this.notify(); void this.sync()
  }
}
