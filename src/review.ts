import type { Activity, ActivityInput } from './domain'
import { validateActivity } from './domain'
import type { Snapshot } from './offline/model'
import { entriesForSprint, sprintMetrics, type Sprint, type SprintMetrics } from './sprint'
import { linkedKeyResults, type StrategicNode } from './strategy'

export type GoalAssessment = 'achieved' | 'partial' | 'not_achieved' | 'undefined'
export type ReviewAction = 'keep' | 'refine' | 'archive'
export type ReviewDecision = { action: ReviewAction; fields?: Partial<ActivityInput>; confirmed: boolean }
export type ReviewAdaptation = { id: string; kind: 'create' | 'update' | 'archive'; activity_id?: string; fields?: Partial<ActivityInput>; confirmed: boolean }
export type ReviewContent = {
  baseline: ReviewBaseline; assessment: GoalAssessment | null; rationale: string;
  decisions: Record<string, ReviewDecision>; adaptations: ReviewAdaptation[]
}
export type ReviewBaseline = {
  sprint_version: number; activities: Array<{ id: string; version: number }>;
  sessions: Array<{ id: string; started_ms: number; ended_ms: number | null }>;
  strategy: Array<{ id: string; version: number }>; links: string[]
}
export type ReviewDraft = { sprint_id: string; owner_id: string; content: ReviewContent; revision: number; updated_at: string }
export type FinalReview = { sprint_id: string; owner_id: string; content: ReviewContent; before_snapshot: Record<string, unknown>;
  strategy_snapshot: Record<string, unknown>; metrics: SprintMetrics; applied_adaptations: ReviewAdaptation[]; finalized_at: string; retro_required?: boolean }
export type ReviewCandidate = { activity_id: string; sprint_id: string; owner_id: string; review_id: string; superseded_at: string | null }

export function reviewBaseline(snapshot: Snapshot, sprint: Sprint): ReviewBaseline {
  const entries = entriesForSprint(sprint, snapshot.links, snapshot.activities)
  const activityIds = new Set(entries.map(entry => entry.id))
  const strategy = snapshot.strategy
  const krIds = new Set(entries.flatMap(entry => {
    const activity = snapshot.activities.find(item => item.id === entry.id)
    return activity && strategy ? linkedKeyResults(activity, strategy).map(kr => kr.id) : []
  }))
  const nodeIds = new Set([...krIds, ...[...krIds].map(id => strategy?.nodes.find(node => node.id === id)?.parent_id ?? '')])
  return {
    sprint_version: sprint.sync_version ?? 1,
    activities: snapshot.activities.filter(item => activityIds.has(item.id)).map(item => ({ id: item.id, version: item.sync_version ?? 1 })).sort((a,b) => a.id.localeCompare(b.id)),
    sessions: snapshot.sessions.filter(item => item.sprint_id === sprint.id).map(item => ({ id: item.id,
      started_ms: Date.parse(item.started_at), ended_ms: item.ended_at ? Date.parse(item.ended_at) : null })).sort((a,b) => a.id.localeCompare(b.id)),
    strategy: (strategy?.nodes ?? []).filter(node => nodeIds.has(node.id)).map(node => ({ id: node.id, version: node.sync_version })).sort((a,b) => a.id.localeCompare(b.id)),
    links: (strategy?.strategicLinks ?? []).filter(link => !link.removed_at && krIds.has(link.kr_id) &&
      snapshot.activities.some(item => activityIds.has(item.id) && (item.type === 'subtask' ? item.parent_id : item.id) === link.activity_id))
      .map(link => link.id).sort()
  }
}

export function newReview(snapshot: Snapshot, sprint: Sprint): ReviewContent {
  return { baseline: reviewBaseline(snapshot, sprint), assessment: sprint.goal?.trim() ? null : 'undefined', rationale: '', decisions: {}, adaptations: [] }
}

export function sameReviewBaseline(a: ReviewBaseline | null | undefined, b: ReviewBaseline): boolean {
  return Boolean(a && Array.isArray(a.activities) && Array.isArray(a.sessions) && Array.isArray(a.strategy) && Array.isArray(a.links) &&
    a.sprint_version === b.sprint_version &&
    a.activities.length === b.activities.length && a.activities.every((item,index) => item.id === b.activities[index].id && item.version === b.activities[index].version) &&
    a.sessions.length === b.sessions.length && a.sessions.every((item,index) => item.id === b.sessions[index].id &&
      item.started_ms === b.sessions[index].started_ms && item.ended_ms === b.sessions[index].ended_ms) &&
    a.strategy.length === b.strategy.length && a.strategy.every((item,index) => item.id === b.strategy[index].id && item.version === b.strategy[index].version) &&
    a.links.length === b.links.length && a.links.every((id,index) => id === b.links[index]))
}

export function reviewIssue(snapshot: Snapshot, sprint: Sprint, content: ReviewContent): string | null {
  if (sprint.closed_at || sprint.lifecycle_state !== 'active') return 'La Review richiede uno Sprint attivo.'
  if (!sameReviewBaseline(content.baseline,reviewBaseline(snapshot, sprint))) return 'I dati dello Sprint sono cambiati. Aggiorna la Review e conferma di nuovo le decisioni.'
  if (snapshot.activities.some(item => item.status === 'in_progress' && !item.archived_at) || snapshot.sessions.some(item => !item.ended_at)) return 'Ferma esplicitamente il timer e cambia lo stato prima di concludere la Review.'
  if (sprint.goal?.trim()) {
    if (!content.assessment || content.assessment === 'undefined' || !content.rationale.trim()) return 'Valuta lo Sprint Goal e inserisci una motivazione.'
  } else if (content.assessment !== 'undefined') return 'Senza Goal la valutazione è Non definito.'
  const incomplete = entriesForSprint(sprint, snapshot.links, snapshot.activities).filter(entry => entry.status !== 'done')
  for (const entry of incomplete) {
    const decision = content.decisions[entry.id]
    if (!decision?.confirmed || !['keep','refine','archive'].includes(decision.action)) return `Conferma una decisione per “${entry.title}”.`
    if (decision.action === 'refine') {
      const activity = snapshot.activities.find(item => item.id === entry.id)
      if (!activity || !decision.fields || Object.keys(decision.fields).some(key => !['title','description','estimate_points','estimate_minutes'].includes(key))) return 'Rifinitura non valida.'
      const issue = validateActivity({ ...activity, ...decision.fields }, snapshot.activities.filter(item => item.type === 'story' && !item.archived_at))
      if (issue) return issue
    }
    if (decision.action === 'archive' && snapshot.activities.some(item => item.parent_id === entry.id && !item.archived_at &&
      content.decisions[item.id]?.action !== 'archive' && !content.adaptations.some(adaptation => adaptation.kind === 'archive' &&
        adaptation.activity_id === item.id && adaptation.confirmed))) return 'Archivia prima tutti i Subtask attivi.'
  }
  if (Object.keys(content.decisions).some(id => !incomplete.some(entry => entry.id === id))) return 'Le decisioni non corrispondono più alle attività incomplete.'
  if (content.adaptations.some(item => !item.confirmed)) return 'Conferma o rimuovi gli adattamenti in bozza.'
  return null
}

export function reviewMetrics(snapshot: Snapshot, sprint: Sprint, now = Date.now()): SprintMetrics {
  return sprintMetrics(sprint, entriesForSprint(sprint, snapshot.links, snapshot.activities), snapshot.sessions, now)
}

export type StrategicReviewRow = { objective: StrategicNode; kr: StrategicNode; activities: Activity[] }
export function reviewStrategy(snapshot: Snapshot, sprint: Sprint): StrategicReviewRow[] {
  const strategy = snapshot.strategy
  if (!strategy) return []
  const rows = new Map<string, StrategicReviewRow>()
  for (const entry of entriesForSprint(sprint, snapshot.links, snapshot.activities)) {
    const activity = snapshot.activities.find(item => item.id === entry.id)
    if (!activity) continue
    for (const kr of linkedKeyResults(activity, strategy)) {
      const objective = strategy.nodes.find(node => node.id === kr.parent_id)
      if (!objective) continue
      if (!rows.has(kr.id)) rows.set(kr.id, { objective, kr, activities: [] })
      rows.get(kr.id)?.activities.push(activity)
    }
  }
  return [...rows.values()].sort((a,b) => a.objective.title.localeCompare(b.objective.title,'it') || a.kr.title.localeCompare(b.kr.title,'it'))
}

export function activeCandidates(snapshot: Snapshot): ReviewCandidate[] {
  return (snapshot.reviewCandidates ?? []).filter(candidate => !candidate.superseded_at &&
    snapshot.activities.some(activity => activity.id === candidate.activity_id && !activity.archived_at && activity.status !== 'done') &&
    !snapshot.links.some(link => link.activity_id === candidate.activity_id && link.sprint_id !== candidate.sprint_id &&
      Date.parse(link.added_at) >= Date.parse(snapshot.sprints.find(item => item.id === candidate.sprint_id)?.closed_at ?? '9999-01-01')))
}
