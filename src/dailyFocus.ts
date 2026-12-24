import { orderedChildren, priorities, type Activity, type Priority } from './domain'
import type { Snapshot } from './offline/model'
import { sprintState, type TimeSession } from './sprint'

export type FocusProposal = {
  activityId: string; title: string; type: Activity['type']; status: Activity['status'];
  priority: Priority; source: 'Sprint' | 'Product Backlog'; durationMinutes: number | null;
  partial: boolean; reason: string; fingerprint: string
}
export type FocusResult = { proposal: FocusProposal | null; question: string | null; message: string | null; requestedActivityId?: string }
export type IndicativeDurations = ReadonlyMap<string, number>

export function parseFocusDuration(raw: string): number | null {
  const text = raw.trim().toLocaleLowerCase('it-IT').replace(',', '.')
  const minutes = /^(\d+)\s*(?:minuto|minuti|min|m)$/.exec(text)
  const hours = /^(\d+(?:\.\d+)?)\s*(?:ora|ore|h)$/.exec(text)
  if (!minutes && !hours) return null
  const value = minutes ? Number(minutes[1]) : Number(hours?.[1]) * 60
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

function attributedSeconds(sessions: TimeSession[], activityId: string, now: number): number {
  const ranges = sessions.filter(item => item.activity_id === activityId).map(item => [Date.parse(item.started_at), item.ended_at ? Date.parse(item.ended_at) : now] as const)
    .filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end) && end > start)
    .sort((a, b) => a[0] - b[0])
  let total = 0, end = -Infinity
  for (const [start, stop] of ranges) { total += Math.max(0, stop - Math.max(start, end)); end = Math.max(end, stop) }
  return total / 1000
}

function hasUnresolvedOverlap(sessions: TimeSession[], activityId: string, now: number): boolean {
  const own = sessions.filter(item => item.activity_id === activityId)
  const others = sessions.filter(item => item.activity_id !== activityId)
  return own.some(a => others.some(b => Date.parse(a.started_at) < (b.ended_at ? Date.parse(b.ended_at) : now) &&
    Date.parse(b.started_at) < (a.ended_at ? Date.parse(a.ended_at) : now)))
}

function signature(snapshot: Snapshot): string {
  return JSON.stringify({ activities: [...snapshot.activities].sort((a,b) => a.id.localeCompare(b.id))
      .map(item => [item.id,item.sync_version,item.status,item.parent_id,item.priority,item.rank,item.subtask_rank,item.estimate_points,item.estimate_minutes,item.archived_at]),
    active: snapshot.sprints.filter(item => sprintState(item) === 'active').sort((a,b) => a.id.localeCompare(b.id)).map(item => [item.id,item.sync_version]),
    links: [...snapshot.links].sort((a,b) => a.sprint_id.localeCompare(b.sprint_id) || a.activity_id.localeCompare(b.activity_id)).map(item => [item.sprint_id,item.activity_id]),
    sessions: [...snapshot.sessions].sort((a,b) => a.id.localeCompare(b.id)).map(item => [item.id,item.started_at,item.ended_at]) })
}

export function focusFingerprint(snapshot: Snapshot): string { return signature(snapshot) }

export function selectDailyFocus(snapshot: Snapshot, slotMinutes: number, indicative: IndicativeDurations = new Map(),
  excluded: ReadonlySet<string> = new Set(), now = Date.now()): FocusResult {
  if (!Number.isSafeInteger(slotMinutes) || slotMinutes <= 0) return { proposal: null, question: 'Quanto tempo hai a disposizione? Indica minuti o ore, per esempio 45 minuti o 1 ora.', message: null }
  if ([...indicative].some(([id, minutes]) => !id || !Number.isSafeInteger(minutes) || minutes <= 0)) return { proposal: null, question: 'Indica una durata positiva per la singola sessione.', message: null }
  const active = snapshot.sprints.find(item => sprintState(item) === 'active')
  const linked = new Set(snapshot.links.filter(item => item.sprint_id === active?.id).map(item => item.activity_id))
  const live = snapshot.activities.filter(item => !item.archived_at)
  const fingerprint = signature(snapshot)
  const candidate = (item: Activity, source: 'Sprint' | 'Product Backlog', partial: boolean, durationMinutes: number | null, reason: string, parent?: Activity): FocusProposal => ({
    activityId: item.id, title: item.title, type: item.type, status: item.status,
    priority: parent?.priority ?? item.priority, source, durationMinutes, partial, reason, fingerprint
  })
  const current = live.find(item => item.status === 'in_progress' && !excluded.has(item.id))
  if (current) {
    const storyWithoutChildren = current.type === 'story' && orderedChildren(live, current.id).length === 0
    if (storyWithoutChildren && !indicative.has(current.id)) {
      return { proposal: null, question: `Per “${current.title}” il tempo residuo non è attendibile. Quanto vorresti dedicare a questa singola sessione?`, message: null, requestedActivityId: current.id }
    }
    const remaining = current.type === 'story' || current.estimate_minutes === null || hasUnresolvedOverlap(snapshot.sessions, current.id, now)
      ? null : Math.max(0, current.estimate_minutes - attributedSeconds(snapshot.sessions, current.id, now) / 60)
    const parent = current.parent_id ? live.find(item => item.id === current.parent_id) : undefined
    const sessionDuration = storyWithoutChildren ? indicative.get(current.id) ?? null : null
    return { proposal: candidate(current, linked.has(current.id) ? 'Sprint' : 'Product Backlog', storyWithoutChildren || remaining !== null && remaining > slotMinutes,
      sessionDuration ?? (remaining && remaining > 0 ? Math.ceil(remaining) : null),
      `${linked.has(current.id) ? 'Continua l’attività già In Progress.' : 'Attività In Progress fuori Sprint: conferma la regolarizzazione nello Sprint prima di proseguire.'}${storyWithoutChildren ? ' Durata indicativa dichiarata per questa sessione; il residuo non è noto.' : remaining === null || remaining <= 0 ? ' Il residuo non è noto.' : remaining > slotMinutes ? ' Lo slot è più breve della stima residua.' : ''}`, parent), question: null, message: null }
  }
  const options = live.filter(item => item.status === 'todo' && !excluded.has(item.id) && item.type !== 'story').map(item => {
    const parent = item.parent_id ? live.find(story => story.id === item.parent_id) : undefined
    return { item, parent, source: linked.has(item.id) ? 'Sprint' as const : 'Product Backlog' as const,
      remaining: item.estimate_minutes === null || hasUnresolvedOverlap(snapshot.sessions, item.id, now)
        ? null : item.estimate_minutes - attributedSeconds(snapshot.sessions, item.id, now) / 60 }
  }).filter(option => !option.item.parent_id || option.parent?.status === 'todo')
  const storyOptions = live.filter(item => item.type === 'story' && item.status === 'todo' && !excluded.has(item.id)).flatMap(item => {
    if (orderedChildren(live, item.id).length) return []
    return [{ item, parent: undefined, source: linked.has(item.id) ? 'Sprint' as const : 'Product Backlog' as const, remaining: null }]
  })
  const all = [...options, ...storyOptions]
  if (!all.length) return { proposal: null, question: null, message: 'Nessuna attività To Do eseguibile. Se una Story ha solo Subtask bloccati o completati, chiariscine lo stato.' }
  const priority = (option: typeof all[number]) => priorities.indexOf(option.parent?.priority ?? option.item.priority)
  const rank = (option: typeof all[number]) => option.parent?.rank ?? option.item.rank
  const childOrder = new Map(live.filter(item => item.type === 'story').flatMap(story =>
    orderedChildren(live, story.id).map((child, index) => [child.id, index] as const)))
  const childRank = (option: typeof all[number]) => childOrder.get(option.item.id) ?? 0
  const duration = (option: typeof all[number]) => option.remaining !== null && option.remaining > 0
    ? option.remaining : indicative.get(option.item.id) ?? null
  const compare = (a: typeof all[number], b: typeof all[number]) => priority(a) - priority(b) ||
    (a.parent?.id && a.parent.id === b.parent?.id ? childRank(a) - childRank(b) : 0) ||
    ((duration(b) ?? -Infinity) - (duration(a) ?? -Infinity)) || rank(a) - rank(b) || a.item.id.localeCompare(b.item.id)
  for (const source of ['Sprint', 'Product Backlog'] as const) {
    const scoped = all.filter(option => option.source === source)
    if (!scoped.length) continue
    const unknown = scoped.filter(option => duration(option) === null).sort(compare)[0]
    const compatible = scoped.filter(option => duration(option) !== null && (duration(option) as number) <= slotMinutes).sort(compare)
    if (unknown && (!compatible.length || priority(unknown) < priority(compatible[0]))) {
      return { proposal: null, question: `Per “${unknown.item.title}” il tempo residuo non è attendibile. Quanto vorresti dedicare a questa singola sessione?`, message: null, requestedActivityId: unknown.item.id }
    }
    if (compatible.length) {
      const selected = compatible[0], remaining = duration(selected)
      const uncertain = selected.remaining === null || selected.remaining <= 0
      return { proposal: candidate(selected.item, source, uncertain, remaining === null ? null : Math.ceil(remaining),
        selected.parent ? `Subtask della Story “${selected.parent.title}”, secondo l’ordine dei figli.${uncertain ? ' La durata è indicativa per questa sessione.' : ''}` : uncertain ? 'Durata indicativa per questa sessione; il completamento non è prevedibile.' : 'Priorità e durata compatibili con lo slot.', selected.parent), question: null, message: null }
    }
  }
  const scoped = all.filter(option => option.source === (all.some(item => item.source === 'Sprint') ? 'Sprint' : 'Product Backlog'))
    .sort((a, b) => priority(a) - priority(b) ||
      (a.parent?.id && a.parent.id === b.parent?.id ? childRank(a) - childRank(b) : 0) ||
      rank(a) - rank(b) || a.item.id.localeCompare(b.item.id))
  const selected = scoped[0]
  if (duration(selected) === null) return { proposal: null, question: `Per “${selected.item.title}” il tempo residuo non è attendibile. Quanto vorresti dedicare a questa singola sessione?`, message: null, requestedActivityId: selected.item.id }
  return { proposal: candidate(selected.item, selected.source, true,
    Math.ceil(duration(selected) as number),
    'Sessione parziale: non si prevede il completamento nello slot disponibile.', selected.parent), question: null, message: null }
}
