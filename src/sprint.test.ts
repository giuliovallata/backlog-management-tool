import { describe, expect, it } from 'vitest'
import { entriesForSprint, formatDuration, productBacklogActivities, sessionSeconds, sprintMetrics, storySeconds, type Sprint, type SprintActivity, type TimeSession } from './sprint'
import type { Activity } from './domain'

const sprint: Sprint = { id: 's', owner_id: 'u', starts_on: '2026-01-05', ends_on: '2026-01-11', goal: null, capacity_minutes: 480, capacity_sp: 5, closed_at: null, closed_metrics: null, created_at: '', updated_at: '' }
const base: Activity = { id: 'story', owner_id: 'u', title: 'Story', description: '', type: 'story', parent_id: null, priority: 'high', rank: 1024, status: 'done', estimate_points: 3, estimate_minutes: null, due_date: null, archived_at: null, legacy_wip: false, created_at: '', updated_at: '' }
const story = base
const child: Activity = { ...base, id: 'child', title: 'Subtask', type: 'subtask', parent_id: 'story', estimate_points: null, estimate_minutes: 30, status: 'todo' }
const task: Activity = { ...base, id: 'task', title: 'Task', type: 'task', estimate_points: null, estimate_minutes: 60, status: 'todo' }
const activities = [story, child, task]
const links: SprintActivity[] = activities.map(activity => ({ sprint_id: 's', activity_id: activity.id, owner_id: 'u', added_at: '', closed_snapshot: null }))
const sessions: TimeSession[] = [
  { id: 'a', owner_id: 'u', activity_id: 'story', sprint_id: 's', started_at: '2026-01-05T10:00:00Z', ended_at: '2026-01-05T10:30:00Z' },
  { id: 'b', owner_id: 'u', activity_id: 'child', sprint_id: 's', started_at: '2026-01-05T11:00:00Z', ended_at: '2026-01-05T11:15:00Z' },
  { id: 'c', owner_id: 'u', activity_id: 'task', sprint_id: 's', started_at: '2026-01-05T12:00:00Z', ended_at: null }
]

describe('metriche Sprint e sessioni', () => {
  it('somma tempo diretto e Subtask una sola volta e non converte SP in ore', () => {
    const entries = entriesForSprint(sprint, links, activities)
    const now = Date.parse('2026-01-05T12:15:00Z')
    const metrics = sprintMetrics(sprint, entries, sessions, now)
    expect(metrics).toMatchObject({ actual_seconds: 3600, independent_task_estimate_minutes: 60, planned_sp: 3, completed_sp: 3, total_count: 3, completed_count: 1 })
    expect(storySeconds('story', activities, sessions, now)).toBe(2700)
    expect(sessionSeconds(sessions[2], now)).toBe(900)
    expect(formatDuration(metrics.actual_seconds)).toBe('1:00:00')
  })
  it('usa snapshot e metriche finali dopo modifiche alle attività', () => {
    const closed: Sprint = { ...sprint, closed_at: '2026-01-12T00:00:00Z', closed_metrics: { capacity_minutes: 480, capacity_sp: 5, actual_seconds: 3600, independent_task_estimate_minutes: 60, planned_sp: 3, completed_sp: 3, total_count: 3, completed_count: 1 } }
    const snapshots = links.map((link, index) => ({ ...link, closed_snapshot: { title: activities[index].title, type: activities[index].type, parent_id: activities[index].parent_id, priority: activities[index].priority, rank: activities[index].rank, status: activities[index].status, estimate_points: activities[index].estimate_points, estimate_minutes: activities[index].estimate_minutes, archived_at: null } }))
    const changed = [{ ...story, title: 'Nuovo titolo', status: 'todo' as const }, child, task]
    expect(entriesForSprint(closed, snapshots, changed)[0].title).toBe('Story')
    expect(sprintMetrics(closed, entriesForSprint(closed, snapshots, changed), [], Date.now()).completed_sp).toBe(3)
  })
})

describe('separazione Product Backlog e Sprint Backlog', () => {
  it('esclude solo la membership attiva e mantiene la gerarchia senza modificare i dati', () => {
    const freeTask = {...task, id:'free'}
    const all = [story, child, task, freeTask, {...task, id:'archived', archived_at:'2026-01-01'}]
    const draft: Sprint = {...sprint, id:'draft', lifecycle_state:'draft'}
    const assignment = [...links.filter(link=>link.activity_id !== 'child'), {...links[2], sprint_id:'draft', activity_id:'free'}]
    expect(productBacklogActivities(all, [sprint,draft], assignment).map(item=>item.id)).toEqual(['free'])
    expect(all).toHaveLength(5)
    expect(assignment).toHaveLength(3)
    expect(productBacklogActivities(all,[sprint,draft],assignment.filter(link=>link.activity_id!=='story')).map(item=>item.id)).toEqual(['story','child','free'])
  })
  it('distingue uno Sprint chiuso da uno attivo: i residui tornano nel backlog', () => {
    const closed: Sprint = {...sprint, lifecycle_state:'closed', closed_at:'2026-01-12'}
    const next: Sprint = {...sprint,id:'next',lifecycle_state:'active'}
    expect(productBacklogActivities(activities,[closed,next],[...links,{...links[0],sprint_id:'next'}]).map(item=>item.id)).toEqual(['task'])
    expect(productBacklogActivities(activities,[closed],links)).toEqual(activities)
  })
})
