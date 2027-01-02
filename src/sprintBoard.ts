import { priorities, type Activity } from './domain'
import type { SprintEntry } from './sprint'
import { availableCurrentKrs, linkedKeyResults, type StrategicNode, type StrategySnapshot } from './strategy'

/** A presentation-only partition. A Story is still a Sprint member and its stored state remains authoritative. */
export type StoryGroup = {
  story: SprintEntry
  plannedChildren: SprintEntry[]
  completedChildren: number
  outsideIncomplete: number
  allChildrenDone: boolean
  readyForVerification: boolean
}
export function compareSprintEntries(a: SprintEntry, b: SprintEntry) {
  return priorities.indexOf(a.priority) - priorities.indexOf(b.priority) || a.rank - b.rank || a.id.localeCompare(b.id)
}
export function sprintStoryGroups(entries: SprintEntry[], activities: Activity[]): StoryGroup[] {
  const liveChildren = new Map<string, Activity[]>()
  for (const activity of activities) {
    if (activity.type !== 'subtask' || activity.archived_at || !activity.parent_id) continue
    liveChildren.set(activity.parent_id, [...liveChildren.get(activity.parent_id) ?? [], activity])
  }
  return entries.filter(entry => entry.type === 'story' && !entry.archived_at).sort(compareSprintEntries).flatMap(story => {
    const children = liveChildren.get(story.id) ?? []
    const plannedChildren = entries.filter(entry => entry.type === 'subtask' && entry.parent_id === story.id && !entry.archived_at).sort(compareSprintEntries)
    if (!children.length && !plannedChildren.length) return []
    const plannedIds = new Set(plannedChildren.map(entry => entry.id))
    const completedChildren = plannedChildren.filter(entry => entry.status === 'done').length
    const outsideIncomplete = children.filter(entry => !plannedIds.has(entry.id) && entry.status !== 'done').length
    // Prior completed children can be outside this Sprint. Unfinished outside work is not silently treated as delivered.
    const allChildrenDone = plannedChildren.length === completedChildren && outsideIncomplete === 0
    return [{ story, plannedChildren, completedChildren, outsideIncomplete, allChildrenDone,
      readyForVerification: story.status !== 'done' && allChildrenDone }]
  })
}
export function operationalEntries(entries: SprintEntry[], groups: StoryGroup[]): SprintEntry[] {
  const groupedIds = new Set(groups.map(group => group.story.id))
  return entries.filter(entry => !groupedIds.has(entry.id))
}

/** Live, unfinished children of a planned Story are operationally visible even before formal planning.
 * Never use these extra entries for metrics, Review, history or automatic membership. */
export function visibleOperationalEntries(entries: SprintEntry[], groups: StoryGroup[], activities: Activity[], ownerId: string): SprintEntry[] {
  const planned = new Set(entries.map(entry => entry.id))
  const parents = new Set(groups.map(group => group.story.id))
  const extra = activities.filter(item => item.owner_id === ownerId && item.type === 'subtask' &&
    !item.archived_at && item.status !== 'done' && item.parent_id !== null && parents.has(item.parent_id) && !planned.has(item.id))
  return [...operationalEntries(entries, groups), ...extra]
}

export const NO_CURRENT_KR = 'no-current-kr'
export type ProgramContributor = { entry: SprintEntry; group?: StoryGroup }
export type ProgramResult = { kr: StrategicNode; contributors: ProgramContributor[]; hasWorkInProgress: boolean }
export type ProgramObjective = { objective: StrategicNode; results: ProgramResult[] }
export type SprintProgram = {
  objectives: ProgramObjective[]
  results: ProgramResult[]
  unlinked: ProgramContributor[]
  /** Deduplicated active links for every Sprint entry, including inherited links. */
  currentKrIdsByActivity: Map<string, Set<string>>
}
export function sprintProgram(entries: SprintEntry[], activities: Activity[], groups: StoryGroup[], strategy: StrategySnapshot, ownerId: string, date = new Date()): SprintProgram {
  const currentKrs = availableCurrentKrs(strategy, ownerId, date)
  const currentKrIds = new Set(currentKrs.map(kr => kr.id))
  const byId = new Map(activities.filter(item => item.owner_id === ownerId && !item.archived_at).map(item => [item.id, item]))
  const currentKrIdsByActivity = new Map<string, Set<string>>()
  const validEntries = entries.filter(entry => byId.has(entry.id) && !entry.archived_at)
  for (const entry of validEntries) {
    const activity = byId.get(entry.id)!
    currentKrIdsByActivity.set(entry.id, new Set(linkedKeyResults(activity, strategy).filter(kr => currentKrIds.has(kr.id)).map(kr => kr.id)))
  }
  const groupsById = new Map(groups.map(group => [group.story.id, group]))
  const plannedStoryIds = new Set(validEntries.filter(entry => entry.type === 'story').map(entry => entry.id))
  // One root per KR: children are displayed within their Story, not counted as duplicate Story contributors.
  const contributors = validEntries.filter(entry => entry.type !== 'subtask' || !plannedStoryIds.has(entry.parent_id ?? '')).sort(compareSprintEntries)
    .map(entry => ({ entry, group: groupsById.get(entry.id) }))
  const results: ProgramResult[] = currentKrs.flatMap(kr => {
    const linked = contributors.filter(({ entry }) => currentKrIdsByActivity.get(entry.id)?.has(kr.id))
    return linked.length ? [{ kr, contributors: linked, hasWorkInProgress: linked.some(({ entry, group }) => entry.status === 'in_progress' || group?.plannedChildren.some(child => child.status === 'in_progress')) }] : []
  })
  const objectives = new Map<string, ProgramObjective>()
  const nodes = new Map(strategy.nodes.map(node => [node.id, node]))
  for (const result of results) {
    const objective = nodes.get(result.kr.parent_id ?? '')
    if (!objective) continue
    const group = objectives.get(objective.id) ?? { objective, results: [] }
    group.results.push(result)
    objectives.set(objective.id, group)
  }
  return { objectives: [...objectives.values()], results,
    unlinked: contributors.filter(({ entry }) => !currentKrIdsByActivity.get(entry.id)?.size), currentKrIdsByActivity }
}
export function filterOperationalEntries(entries: SprintEntry[], storyId: string | null, krId: string | null, program: SprintProgram) {
  return entries.filter(entry => {
    if (storyId && entry.parent_id !== storyId) return false
    const ids = program.currentKrIdsByActivity.get(entry.id) ?? (entry.type === 'subtask' && entry.parent_id ? program.currentKrIdsByActivity.get(entry.parent_id) : undefined)
    return !krId || (krId === NO_CURRENT_KR ? !ids?.size : ids?.has(krId))
  })
}
