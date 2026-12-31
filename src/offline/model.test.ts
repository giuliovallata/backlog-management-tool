import { describe, expect, it } from 'vitest'
import { applyOperation, emptySnapshot, makeOperation, type Snapshot } from './model'
import type { Activity } from '../domain'
import { newReview } from '../review'

const owner = '00000000-0000-0000-0000-000000000071'
const story: Activity = {
  id: 'a', owner_id: owner, title: 'Story', description: 'Risultato\nAcceptance Criteria:\n- Esito verificabile', type: 'story', parent_id: null,
  priority: 'high', rank: 1024, status: 'todo', estimate_points: 5, estimate_minutes: null,
  due_date: null, archived_at: null, legacy_wip: false, created_at: '', updated_at: '', sync_version: 1
}
const task: Activity = { ...story, id: 'b', title: 'Task', type: 'task', priority: 'medium',
  estimate_points: null, estimate_minutes: 60 }

describe('proiezione locale offline', () => {
  it('mantiene identità e parentela delle attività create prima della sincronizzazione', () => {
    let snapshot = emptySnapshot()
    const createStory = makeOperation(snapshot, 'activity_create', { id: 'local-story', owner_id: owner,
      fields: { title: 'Nuova Story', description: '', type: 'story', parent_id: null,
        priority: 'high', status: 'todo', estimate_points: 5, estimate_minutes: null, due_date: null } }, 'op-1')
    snapshot = applyOperation(snapshot, createStory)
    const createSubtask = makeOperation(snapshot, 'activity_create', { id: 'local-subtask', owner_id: owner,
      fields: { title: 'Subtask', description: '', type: 'subtask', parent_id: 'local-story',
        priority: 'medium', status: 'todo', estimate_points: null, estimate_minutes: 30, due_date: null } }, 'op-2')
    snapshot = applyOperation(snapshot, createSubtask)
    expect(snapshot.activities.map(item => item.id)).toEqual(['local-story', 'local-subtask'])
    expect(snapshot.activities[1].parent_id).toBe('local-story')
    expect(createStory.id).not.toBe(createSubtask.id)
  })
  it('conserva stime al minuto offline e richiede stima/Story per la pianificazione manuale', () => {
    let data: Snapshot = { activities: [story, { ...task, id: 'fifty', estimate_minutes: 50 },
      { ...task, id: 'eighty', estimate_minutes: 80 }, { ...task, id: 'missing', estimate_minutes: null },
      { ...task, id: 'child', type: 'subtask', parent_id: story.id, estimate_minutes: 75 }],
      sprints: [{ id: 's', owner_id: owner, starts_on: '2026-03-02', ends_on: '2026-03-08', goal: null,
        capacity_minutes: 120, capacity_sp: 5, closed_at: null, closed_metrics: null, created_at: '', updated_at: '', lifecycle_state: 'active' }],
      links: [], sessions: [] }
    expect(() => applyOperation(data, makeOperation(data, 'sprint_add', { sprint_id: 's', activity_id: 'missing' }))).toThrow('Stima necessaria')
    expect(() => applyOperation(data, makeOperation(data, 'sprint_add', { sprint_id: 's', activity_id: 'child' }))).toThrow('User Story')
    for (const id of ['a', 'fifty', 'eighty', 'child']) data = applyOperation(data, makeOperation(data, 'sprint_add', { sprint_id: 's', activity_id: id }))
    expect(data.activities.filter(item => ['fifty', 'eighty', 'child'].includes(item.id)).map(item => item.estimate_minutes)).toEqual([50, 80, 75])
    expect(data.links.map(link => link.activity_id)).toEqual(['a', 'fifty', 'eighty', 'child'])
  })

  it('applica WIP 1, sessioni e chiusura Sprint con timestamp registrati', () => {
    let snapshot: Snapshot = { activities: [story, task], sprints: [{ id: 's', owner_id: owner,
      starts_on: '2026-03-02', ends_on: '2026-03-08', goal: null, capacity_minutes: 480,
      capacity_sp: 8, closed_at: null, closed_metrics: null, created_at: '', updated_at: '', sync_version: 1,
      lifecycle_state: 'active' }], links: [], sessions: [] }
    snapshot = applyOperation(snapshot, makeOperation(snapshot, 'sprint_add', { sprint_id: 's', activity_id: 'a' }, 'op-1'))
    snapshot = applyOperation(snapshot, makeOperation(snapshot, 'sprint_add', { sprint_id: 's', activity_id: 'b' }, 'op-2'))
    snapshot = applyOperation(snapshot, makeOperation(snapshot, 'transition', {
      activity_id: 'a', status: 'in_progress', at: '2026-03-02T10:00:00Z', new_session_id: 'session-a'
    }, 'op-3'))
    const switchData = { activity_id: 'b', status: 'in_progress', at: '2026-03-02T10:30:00Z', new_session_id: 'session-b' }
    const beforeSwitch = JSON.stringify(snapshot)
    expect(() => applyOperation(snapshot, makeOperation(snapshot, 'transition', switchData, 'unconfirmed'))).toThrow('Conferma prima il cambio')
    expect(JSON.stringify(snapshot)).toBe(beforeSwitch)
    snapshot = applyOperation(snapshot, makeOperation(snapshot, 'transition', { ...switchData, confirmed_switch_from_id: 'a' }, 'op-4'))
    expect(snapshot.activities.filter(item => item.status === 'in_progress').map(item => item.id)).toEqual(['b'])
    expect(snapshot.sessions.find(item => item.id === 'session-a')?.ended_at).toBe('2026-03-02T10:30:00Z')
    expect(() => applyOperation(snapshot, makeOperation(snapshot, 'transition', {
      activity_id: 'a', status: 'in_progress', at: '2026-03-02T10:45:00Z', new_session_id: 'stale', confirmed_switch_from_id: 'a'
    }, 'stale'))).toThrow('è cambiata')
    expect(() => applyOperation(snapshot, makeOperation(snapshot, 'sprint_close', { id: 's', at: '2026-03-02T11:00:00Z' }, 'blocked-close'))).toThrow('Sprint Review')
    snapshot = applyOperation(snapshot, makeOperation(snapshot, 'transition', {
      activity_id: 'b', status: 'todo', at: '2026-03-02T11:00:00Z', new_session_id: null
    }, 'op-5'))
    const review = newReview(snapshot, snapshot.sprints[0])
    review.decisions = { a: { action:'keep', confirmed:true }, b: { action:'keep', confirmed:true } }
    snapshot = applyOperation(snapshot, makeOperation(snapshot, 'review_save', { sprint_id:'s', content:review }, 'op-6'))
    snapshot = applyOperation(snapshot, makeOperation(snapshot, 'review_finalize', { sprint_id:'s', content:review, at:'2026-03-02T11:00:00Z' }, 'op-7'))
    expect(snapshot.sessions.find(item => item.id === 'session-b')?.ended_at).toBe('2026-03-02T11:00:00Z')
    expect(snapshot.sprints[0].closed_metrics?.actual_seconds).toBe(3600)
    expect(snapshot.sprints[0].closed_metrics?.planned_sp).toBe(5)
    expect(snapshot.sprints[0].lifecycle_state).toBe('closed')
  })

  it('conserva uno Sprint concorrente come Draft senza perdere le associazioni', () => {
    const base: Snapshot = { activities: [story], sprints: [{ id: 'remote', owner_id: owner,
      starts_on: '2026-03-02', ends_on: '2026-03-08', goal: null, capacity_minutes: 480,
      capacity_sp: 8, closed_at: null, closed_metrics: null, created_at: '', updated_at: '', lifecycle_state: 'active' }],
      links: [], sessions: [] }
    const draft = applyOperation(base, makeOperation(base, 'sprint_create_draft', { id: 'local', owner_id: owner,
      fields: { starts_on: '2026-03-09', ends_on: '2026-03-15', goal: null, capacity_minutes: 240, capacity_sp: 4 }
    }, 'op-1'))
    const withStory = applyOperation(draft, makeOperation(draft, 'sprint_add_draft', {
      sprint_id: 'local', activity_id: 'a'
    }, 'op-2'))
    expect(withStory.sprints.map(item => item.lifecycle_state)).toEqual(['active', 'draft'])
    expect(withStory.links).toHaveLength(1)
  })

  it('richiede Sprint attivo e include atomicamente il solo Subtask prima della transizione', () => {
    const child: Activity = { ...task, id: 'child', type: 'subtask', parent_id: story.id, subtask_rank: 1024 }
    const active: Snapshot = { activities: [story, child], sprints: [{ id: 's', owner_id: owner,
      starts_on: '2026-03-02', ends_on: '2026-03-08', goal: null, capacity_minutes: 480,
      capacity_sp: 8, closed_at: null, closed_metrics: null, created_at: '', updated_at: '', sync_version: 1,
      lifecycle_state: 'active' }], links: [], sessions: [] }
    const plain = makeOperation(active, 'transition', { activity_id: child.id, status: 'in_progress', at: '2026-03-02T10:00:00Z', new_session_id: 'session' })
    expect(() => applyOperation(active, plain)).toThrow('Conferma prima l’inclusione')
    expect(active.links).toHaveLength(0)
    const compound = makeOperation(active, 'transition', { ...plain.data, include_sprint_id: 's' })
    const after = applyOperation(active, compound)
    expect(after.links.map(link => link.activity_id)).toEqual(['child'])
    expect(after.sessions).toMatchObject([{ activity_id: 'child', sprint_id: 's' }])
    expect(after.activities.find(item => item.id === story.id)?.status).toBe('todo')
    expect(() => applyOperation({ ...active, sprints: [] }, compound)).toThrow('Crea o attiva uno Sprint')
  })

  it('blocca ogni nuova inclusione di Story non Ready senza mutare link, WIP o sessioni', () => {
    for (const description of ['', 'Risultato\nAcceptance Criteria:\n\t', '- * 2)\nAcceptance Criteria:\n- Risultato']) {
      const notReady = { ...story, description }
      const active: Snapshot = { activities: [notReady], sprints: [{ id: 's', owner_id: owner,
        starts_on: '2026-03-02', ends_on: '2026-03-08', goal: null, capacity_minutes: 480, capacity_sp: 8,
        closed_at: null, closed_metrics: null, created_at: '', updated_at: '', lifecycle_state: 'active' }], links: [], sessions: [] }
      const before = JSON.stringify(active)
      for (const kind of ['sprint_add', 'sprint_add_draft', 'in_progress_include'] as const) {
        const state = kind === 'sprint_add_draft' ? { ...active, sprints: active.sprints.map(item => ({ ...item, lifecycle_state: 'draft' as const })) } :
          kind === 'in_progress_include' ? { ...active, activities: [{ ...notReady, status: 'in_progress' as const }] } : active
        expect(() => applyOperation(state, makeOperation(state, kind, { sprint_id: 's', activity_id: 'a' }))).toThrow('Story da rifinire')
      }
      const transition = makeOperation(active, 'transition', { activity_id: 'a', status: 'in_progress',
        include_sprint_id: 's', at: '2026-03-02T10:00:00Z', new_session_id: 'new-session' })
      expect(() => applyOperation(active, transition)).toThrow('Story da rifinire')
      expect(JSON.stringify(active)).toBe(before)
    }
  })

  it('riordina i Subtask indipendentemente da Story e priorità', () => {
    const a: Activity = { ...task, id: 'a-child', type: 'subtask', parent_id: story.id, priority: 'highest', subtask_rank: 1024 }
    const b: Activity = { ...task, id: 'b-child', type: 'subtask', parent_id: story.id, priority: 'low', subtask_rank: 2048 }
    const before: Snapshot = { activities: [story, a, b], sprints: [], links: [], sessions: [] }
    const after = applyOperation(before, makeOperation(before, 'subtask_reorder', { parent_id: story.id, ids: [b.id, a.id] }))
    expect(after.activities.find(item => item.id === b.id)?.subtask_rank).toBe(1024)
    expect(after.activities.find(item => item.id === a.id)?.priority).toBe('highest')
    expect(after.activities.find(item => item.id === story.id)?.rank).toBe(story.rank)
  })
})
