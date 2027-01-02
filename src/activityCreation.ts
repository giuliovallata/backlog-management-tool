import type { ActivityInput } from './domain'
import type { OperationKind, Snapshot } from './offline/model'
import { sprintState, type Sprint } from './sprint'

type CreationContext = Pick<Snapshot, 'activities' | 'sprints' | 'links'>
export type CreationOperation = { kind: OperationKind; data: Record<string, unknown> }

/** Only a live, owned parent actually assigned to the active Sprint qualifies. */
export function activeSprintForParent(snapshot: CreationContext, ownerId: string, parentId: string | null): Sprint | undefined {
  const parent = snapshot.activities.find(item => item.id === parentId && item.owner_id === ownerId && item.type === 'story' && !item.archived_at)
  if (!parent) return undefined
  return snapshot.sprints.find(sprint => sprint.owner_id === ownerId && !sprint.closed_at && sprintState(sprint) === 'active' &&
    snapshot.links.some(link => link.sprint_id === sprint.id && link.activity_id === parent.id && link.owner_id === ownerId))
}

export const plannedSubtaskEstimateIssue = 'Inserisci una stima in ore o minuti: il nuovo Subtask sarà aggiunto allo Sprint attivo.'

/** Plan just the new child, never previously unplanned children or the parent itself. */
export function activityCreationOperations(snapshot: CreationContext, input: ActivityInput, ownerId: string, id: string): CreationOperation[] {
  const sprint = input.type === 'subtask' ? activeSprintForParent(snapshot, ownerId, input.parent_id) : undefined
  if (sprint && input.estimate_minutes === null) throw new Error(plannedSubtaskEstimateIssue)
  const operations: CreationOperation[] = [{ kind: 'activity_create', data: { id, owner_id: ownerId, fields: { ...input, title: input.title.trim() } } }]
  if (sprint) operations.push({ kind: 'sprint_add', data: { sprint_id: sprint.id, activity_id: id } })
  return operations
}
