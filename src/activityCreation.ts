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

/** Membership is now assigned atomically by the activity-create operation. */
export function activityCreationOperations(_snapshot: CreationContext, input: ActivityInput, ownerId: string, id: string): CreationOperation[] {
  return [{ kind: 'activity_create', data: { id, owner_id: ownerId, fields: { ...input, title: input.title.trim() } } }]
}
