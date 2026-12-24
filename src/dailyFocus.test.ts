import { describe, expect, it } from 'vitest'
import { focusFingerprint, parseFocusDuration, selectDailyFocus } from './dailyFocus'
import type { Activity } from './domain'
import type { Snapshot } from './offline/model'

const owner = 'owner'
const base: Activity = { id: 'a', owner_id: owner, title: 'A', description: '', type: 'task', parent_id: null,
  priority: 'high', rank: 1024, status: 'todo', estimate_points: null, estimate_minutes: 60,
  due_date: null, archived_at: null, legacy_wip: false, created_at: '2026-01-01', updated_at: '', sync_version: 1 }
const activity = (id: string, changes: Partial<Activity> = {}): Activity => ({ ...base, id, title: id, ...changes })
const snapshot = (activities: Activity[], sprintIds: string[] = [], sessions: Snapshot['sessions'] = []): Snapshot => ({
  activities, sprints: [{ id: 's', owner_id: owner, starts_on: '2026-01-01', ends_on: '2026-01-07', goal: null,
    capacity_minutes: 480, capacity_sp: 8, closed_at: null, closed_metrics: null, created_at: '', updated_at: '', sync_version: 1, lifecycle_state: 'active' }],
  links: sprintIds.map(activity_id => ({ sprint_id: 's', activity_id, owner_id: owner, added_at: '', closed_snapshot: null })), sessions
})

describe('Daily Focus deterministico', () => {
  it('richiede una durata positiva dichiarata', () => {
    expect(parseFocusDuration('1 ora')).toBe(60)
    expect(parseFocusDuration('1,25 h')).toBe(75)
    expect(parseFocusDuration('45 minuti')).toBe(45)
    expect(parseFocusDuration('45')).toBeNull()
    expect(selectDailyFocus(snapshot([activity('a')]), 0).question).toMatch(/Quanto tempo/)
  })
  it('prosegue WIP prima di qualsiasi candidato senza duplicare sessioni', () => {
    const data = snapshot([activity('a', { status: 'in_progress' }), activity('b', { priority: 'highest', estimate_minutes: 15 })], ['a','b'])
    expect(selectDailyFocus(data, 30).proposal).toMatchObject({ activityId: 'a', status: 'in_progress', partial: true })
    expect(data.sessions).toHaveLength(0)
  })
  it('sceglie prima un candidato compatibile nello Sprint, poi priorità e durata', () => {
    const data = snapshot([activity('a', { estimate_minutes: 45 }), activity('b', { priority: 'highest', estimate_minutes: 30 }), activity('c', { priority: 'highest', estimate_minutes: 45 })], ['a'])
    expect(selectDailyFocus(data, 45).proposal?.activityId).toBe('a')
    expect(selectDailyFocus(snapshot(data.activities), 45).proposal?.activityId).toBe('c')
  })
  it('usa il residuo effettivo senza contare due volte intervalli ripetuti', () => {
    const sessions: Snapshot['sessions'] = [
      { id: 'one', owner_id: owner, activity_id: 'a', sprint_id: 's', started_at: '2026-01-01T10:00:00Z', ended_at: '2026-01-01T10:20:00Z' },
      { id: 'two', owner_id: owner, activity_id: 'a', sprint_id: 's', started_at: '2026-01-01T10:10:00Z', ended_at: '2026-01-01T10:30:00Z' }
    ]
    expect(selectDailyFocus(snapshot([activity('a')], ['a'], sessions), 30).proposal?.durationMinutes).toBe(30)
  })
  it('non tratta un overlap tra attività non riconciliato come tempo attribuibile certo', () => {
    const sessions: Snapshot['sessions'] = [
      { id: 'one', owner_id: owner, activity_id: 'a', sprint_id: 's', started_at: '2026-01-01T10:00:00Z', ended_at: '2026-01-01T10:30:00Z' },
      { id: 'two', owner_id: owner, activity_id: 'b', sprint_id: 's', started_at: '2026-01-01T10:15:00Z', ended_at: '2026-01-01T10:45:00Z' }
    ]
    expect(selectDailyFocus(snapshot([activity('a', { priority: 'highest' }), activity('b')], ['a','b'], sessions), 45).question).toMatch(/non è attendibile/)
  })
  it('chiede durata indicativa per Story senza figli e per stima esaurita', () => {
    const story = activity('story', { type: 'story', estimate_minutes: null, estimate_points: 5 })
    expect(selectDailyFocus(snapshot([story]), 45).question).toMatch(/singola sessione/)
    expect(selectDailyFocus(snapshot([story]), 45, 30).proposal).toMatchObject({ activityId: 'story', partial: true })
    const exhausted = snapshot([activity('a', { estimate_minutes: 15 })], [], [
      { id: 'one', owner_id: owner, activity_id: 'a', sprint_id: null, started_at: '2026-01-01T10:00:00Z', ended_at: '2026-01-01T10:30:00Z' }
    ])
    expect(selectDailyFocus(exhausted, 45).question).toMatch(/non è attendibile/)
  })
  it('propone un solo Subtask della Story e rispetta l’ordine interno', () => {
    const story = activity('story', { type: 'story', priority: 'highest', estimate_minutes: null, estimate_points: 5 })
    const first = activity('first', { type: 'subtask', parent_id: story.id, priority: 'low', subtask_rank: 1024, estimate_minutes: 30 })
    const second = activity('second', { type: 'subtask', parent_id: story.id, priority: 'high', subtask_rank: 2048, estimate_minutes: 40 })
    expect(selectDailyFocus(snapshot([story, second, first]), 45).proposal?.activityId).toBe('first')
    expect(selectDailyFocus(snapshot([story, first, second]), 45, null, new Set(['first'])).proposal?.activityId).toBe('second')
  })
  it('usa una sessione parziale dello Sprint e restituisce uno stato vuoto comprensibile', () => {
    const data = snapshot([activity('a', { estimate_minutes: 90 }), activity('b', { estimate_minutes: 15 })], ['a'])
    expect(selectDailyFocus(data, 30).proposal).toMatchObject({ activityId: 'b', partial: false })
    expect(selectDailyFocus(snapshot([activity('a', { estimate_minutes: 90 })], ['a']), 30).proposal).toMatchObject({ activityId: 'a', partial: true })
    expect(selectDailyFocus(snapshot([activity('a', { status: 'blocked' })]), 30).message).toMatch(/Nessuna attività/)
  })
  it('invalida la proposta quando cambiano stima, rank o appartenenza Sprint', () => {
    const data = snapshot([activity('a'), activity('b')], ['a'])
    const original = selectDailyFocus(data, 60).proposal?.fingerprint
    expect(original).toBe(focusFingerprint({ ...data, activities: [...data.activities].reverse() }))
    expect(original).not.toBe(focusFingerprint(snapshot([activity('a', { estimate_minutes: 45 }), activity('b')], ['a'])))
    expect(original).not.toBe(focusFingerprint(snapshot([activity('a', { rank: 2048 }), activity('b')], ['a'])))
    expect(original).not.toBe(focusFingerprint(snapshot(data.activities, ['b'])))
  })
})
