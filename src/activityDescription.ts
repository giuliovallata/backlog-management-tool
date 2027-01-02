import { useState } from 'react'
import { descriptionSections } from './readiness'
import type { ActivityType } from './domain'

/** Keep the wire format used by readiness, offline sync, RPCs and historical snapshots.
 *  Preserve legacy text verbatim if the user has not edited it. */
export function combineStoryDescription(summary: string, criteria: string): string {
  return criteria.trim() ? [summary.trim(), 'Acceptance Criteria:\n' + criteria.trim()].filter(Boolean).join('\n\n') : summary
}

export function useActivityDescription(initial: string, type: ActivityType) {
  const [original, setOriginal] = useState(initial)
  const [fields, setFields] = useState(() => type === 'story' ? descriptionSections(initial) : {summary:initial, criteria:''})
  const [dirty, setDirty] = useState(false)
  const description = dirty ? (type === 'story' ? combineStoryDescription(fields.summary, fields.criteria) : fields.summary) : original
  return {
    description, fields,
    setSummary: (summary: string) => { setFields(previous => ({...previous,summary})); setDirty(true) },
    setCriteria: (criteria: string) => { setFields(previous => ({...previous,criteria})); setDirty(true) },
    changeType: (next: ActivityType) => {
      if (next === type) return
      setOriginal(description)
      setFields(next === 'story' ? descriptionSections(description) : {summary:description,criteria:''})
      setDirty(false)
    }
  }
}
