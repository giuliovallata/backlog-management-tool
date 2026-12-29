import { describe, expect, it } from 'vitest'
import { descriptionSections, manualPlanningIssue, planningImpact } from './planning'
import type { Activity } from './domain'
import type { Sprint, SprintMetrics } from './sprint'

const base: Activity = { id: 'a', owner_id: 'owner', title: 'Story', description: 'Risultato\nAcceptance Criteria:\n- Verificato', type: 'story', parent_id: null,
  priority: 'high', rank: 1024, status: 'todo', estimate_points: 3, estimate_minutes: null, due_date: null,
  created_at: '', updated_at: '', archived_at: null, legacy_wip: false }
const sprint: Sprint = { id: 's', owner_id: 'owner', starts_on: '2026-01-01', ends_on: '2026-01-07', goal: null,
  capacity_minutes: 120, capacity_sp: 5, closed_at: null, closed_metrics: null, created_at: '', updated_at: '', lifecycle_state: 'active' }
const metrics: SprintMetrics = { capacity_minutes: 120, capacity_sp: 5, actual_seconds: 0,
  independent_task_estimate_minutes: 50, planned_sp: 3, completed_sp: 0, total_count: 2, completed_count: 0 }

describe('pianificazione manuale condivisa', () => {
  it('richiede Ready per la Story e la stima manuale per Task e Subtask', () => {
    expect(manualPlanningIssue({ ...base, estimate_points: null }, sprint, new Set())).toMatch(/stima Story Point/)
    expect(manualPlanningIssue({ ...base, description: '' }, sprint, new Set())).toMatch(/Descrizione/)
    expect(manualPlanningIssue({ ...base, description: 'Risultato\nAcceptance Criteria:\n\t' }, sprint, new Set())).toMatch(/Acceptance Criterion/)
    expect(manualPlanningIssue({ ...base, description: ' - *\nAcceptance Criteria:\n- Risultato' }, sprint, new Set())).toMatch(/Descrizione/)
    expect(manualPlanningIssue({ ...base, type: 'task', estimate_points: null, estimate_minutes: null }, sprint, new Set())).toMatch(/ore e minuti/)
    expect(manualPlanningIssue({ ...base, type: 'task', estimate_points: null, estimate_minutes: 50 }, sprint, new Set())).toBeNull()
    expect(manualPlanningIssue({ ...base, type: 'subtask', parent_id: 'story', estimate_points: null, estimate_minutes: 80 }, sprint, new Set())).toMatch(/User Story/)
    expect(manualPlanningIssue({ ...base, type: 'subtask', parent_id: 'story', estimate_points: null, estimate_minutes: 80 }, sprint, new Set(['story']))).toBeNull()
    expect(manualPlanningIssue({ ...base, status: 'in_progress' }, sprint, new Set())).toMatch(/Ferma/)
    expect(manualPlanningIssue(base, undefined, new Set())).toMatch(/Sprint/)
  })
  it('calcola il batch senza doppio conteggio dei Subtask', () => {
    const story = { ...base, id: 'new-story', estimate_points: 2 }
    const task = { ...base, id: 'task', type: 'task' as const, estimate_points: null, estimate_minutes: 80 }
    const child = { ...base, id: 'child', type: 'subtask' as const, parent_id: story.id, estimate_points: null, estimate_minutes: 50 }
    expect(planningImpact([story, task, child], metrics)).toEqual({ addedSp: 2, addedMinutes: 80,
      plannedSp: 5, taskMinutes: 130, exceeds: true })
  })
  it('mostra criteri presenti nella descrizione una sola volta', () => {
    expect(descriptionSections('Contesto\nCriteri di accettazione:\n- Risultato verificabile')).toEqual({
      summary: 'Contesto', criteria: '- Risultato verificabile' })
    expect(descriptionSections('Descrizione semplice')).toEqual({ summary: 'Descrizione semplice', criteria: '' })
  })
})
