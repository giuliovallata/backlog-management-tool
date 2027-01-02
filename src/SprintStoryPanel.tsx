import ActivityDueDate from './ActivityDueDate'
import type { Activity } from './domain'
import { formatStoryPoints, priorityLabels, statusLabels } from './domain'
import { readyIssue } from './readiness'
import type { SprintEntry } from './sprint'
import type { StoryGroup } from './sprintBoard'
import StrategicLabels from './StrategicLabels'
import type { StrategySnapshot } from './strategy'

export function StoryDelivery({ group }: { group: StoryGroup }) {
  const { story, plannedChildren, completedChildren, outsideIncomplete, readyForVerification } = group
  const total = plannedChildren.length
  return <div className="story-delivery">
    {total ? <><div className="story-delivery-line"><span>{completedChildren}/{total} Subtask Done nello Sprint</span><strong>{Math.round(completedChildren / total * 100)}%</strong></div>
      <progress value={completedChildren} max={total} aria-label={`Subtask completati di ${story.title} nello Sprint`}/></> : <span>Nessun Subtask pianificato nello Sprint</span>}
    {plannedChildren.some(child => child.status === 'in_progress' || child.status === 'blocked') && <span>{(['in_progress', 'blocked'] as const).map(status => { const count = plannedChildren.filter(child => child.status === status).length; return count ? `${count} ${statusLabels[status]}` : '' }).filter(Boolean).join(' · ')}</span>}
    {outsideIncomplete > 0 && <span>{outsideIncomplete} Subtask da pianificare (fuori Sprint)</span>}
    {readyForVerification && <span className="story-verification">Da verificare · Acceptance Criteria</span>}
    {story.status === 'done' && !group.allChildrenDone && <span className="story-attention">Story Done con Subtask ancora incompleti</span>}
  </div>
}

export default function SprintStoryPanel({ groups, activities, strategy, selected, expanded, setExpanded, selectStory, openActivity, remove, busy }: {
  groups: StoryGroup[]; activities: Activity[]; strategy: StrategySnapshot; selected: string | null; expanded: boolean;
  setExpanded: (expanded: boolean) => void; selectStory: (id: string | null) => void;
  openActivity: (activity: Activity) => void; remove: (entry: SprintEntry) => Promise<void>; busy: boolean;
}) {
  const byId = new Map(activities.map(activity => [activity.id, activity]))
  return <aside className="sprint-story-panel" aria-label="User Story dello Sprint">
    <button className="secondary story-panel-toggle" type="button" aria-expanded={expanded} aria-controls="sprint-story-list" onClick={() => setExpanded(!expanded)}>
      <span>User Story <small>{groups.length}</small></span><span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>
    {expanded && <div id="sprint-story-list" className="sprint-story-list">
      <button type="button" className="secondary story-filter-all" aria-pressed={!selected} onClick={() => selectStory(null)}>Tutte le attività</button>
      {groups.map(group => {
        const { story } = group
        const activity = byId.get(story.id)
        if (!activity) return null
        return <article className={`sprint-story-card${story.id === selected ? ' sprint-story-selected' : ''}`} key={story.id}>
          <button type="button" className="card-open story-card-open" aria-label={`Apri dettaglio ${story.title}`} onClick={() => openActivity(activity)}>
            <span className="badges"><span>{priorityLabels[story.priority]}</span><span>{story.estimate_points === null ? 'SP mancanti' : `${formatStoryPoints(story.estimate_points)} SP`}</span><span>{statusLabels[story.status]}</span></span>
            <span className="card-title">{story.title}</span><ActivityDueDate date={activity.due_date}/><StrategicLabels activity={activity} strategy={strategy}/>
            {readyIssue(activity) && <span className="story-attention">Story già nello Sprint, ora Da rifinire. Il collegamento resta valido.</span>}
          </button>
          <StoryDelivery group={group}/>
          <div className="story-card-actions">
            <button type="button" className="secondary" aria-pressed={story.id === selected} aria-label={`Mostra Subtask di ${story.title}`} onClick={() => selectStory(story.id === selected ? null : story.id)}>{story.id === selected ? 'Subtask selezionati' : 'Mostra Subtask'}</button>
            {group.readyForVerification && <button type="button" className="quiet" aria-label={`Verifica Acceptance Criteria di ${story.title}`} onClick={() => openActivity(activity)}>Verifica criteri</button>}
            {!group.plannedChildren.length && <button type="button" className="quiet danger" disabled={busy} aria-label={`Rimuovi ${story.title} dallo Sprint`} title="Rimuovi dallo Sprint" onClick={() => void remove(story)}>×</button>}
          </div>
        </article>
      })}
    </div>}
  </aside>
}
