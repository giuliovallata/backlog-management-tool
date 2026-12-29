import { parseStoryPoints, sortActivities, type Activity } from './domain'

export function descriptionSections(description: string): { summary: string; criteria: string } {
  const match = /(?:^|\n)[ \t]*(?:Criteri di accettazione|Acceptance Criteria)[ \t]*:/i.exec(description)
  if (!match || match.index === undefined) return { summary: description.trim(), criteria: '' }
  return { summary: description.slice(0, match.index).trim(), criteria: description.slice(match.index + match[0].length).trim() }
}

export function acceptanceCriteria(description: string): string[] {
  return descriptionSections(description).criteria.split(/\r?\n/)
    .map(line => line.replace(/^[ \t]*(?:[-*•]|\d+[.)])[ \t]*/, '').trim())
    .filter(Boolean)
}

export function formatRefinedDescription(summary: string, criteria: string[]): string {
  const description = summary.trim()
  const items = criteria.map(item => item.trim()).filter(Boolean)
  return items.length ? `${description}${description ? '\n\n' : ''}Acceptance Criteria:\n${items.map(item => `- ${item}`).join('\n')}` : description
}

export function missingReadyCriteria(activity: Pick<Activity, 'description' | 'estimate_points'>): string[] {
  const { summary } = descriptionSections(activity.description)
  const parsed = activity.estimate_points === null ? null : parseStoryPoints(String(activity.estimate_points))
  return [
    ...(!summary ? ['Descrizione'] : []),
    ...(acceptanceCriteria(activity.description).length === 0 ? ['almeno un Acceptance Criterion'] : []),
    ...(parsed?.points === null || parsed?.points === undefined || parsed.error ? ['stima Story Point valida'] : [])
  ]
}

export function readyIssue(activity: Pick<Activity, 'description' | 'estimate_points'>): string | null {
  const missing = missingReadyCriteria(activity)
  return missing.length ? `Story da rifinire: mancano ${missing.join(', ')}.` : null
}

export function refinementStories(activities: Activity[], filter: 'all' | 'ready' | 'missing'): Activity[] {
  return sortActivities(activities.filter(item => item.type === 'story' && item.status !== 'done' && !item.archived_at &&
    (filter === 'all' || (readyIssue(item) === null) === (filter === 'ready'))))
}
