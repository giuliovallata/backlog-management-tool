import type { ActivityType } from './domain'
import type { useActivityDescription } from './activityDescription'

export function ActivityDescriptionFields({type, value, descriptionLabel = 'Descrizione'}: {
  type: ActivityType; value: ReturnType<typeof useActivityDescription>; descriptionLabel?: string
}) {
  return <>
    <label>{descriptionLabel}<textarea rows={5} value={value.fields.summary} onChange={event => value.setSummary(event.target.value)}/></label>
    {type === 'story' && <label>Acceptance Criteria<textarea rows={4} value={value.fields.criteria} onChange={event => value.setCriteria(event.target.value)}/><small>Inserisci un criterio per riga.</small></label>}
  </>
}
