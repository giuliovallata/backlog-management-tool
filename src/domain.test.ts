import { describe, expect, it } from 'vitest'
import { formatHours, movedIds, parseQuarterHours, sortActivities, validateActivity, type Activity, type ActivityInput } from './domain'

const story = { id: 's', owner_id: 'u', title: 'Story', description: '', type: 'story', parent_id: null, priority: 'high', rank: 1024, status: 'todo', estimate_points: null, estimate_minutes: null, due_date: null, created_at: '', updated_at: '' } as Activity
const input: ActivityInput = { title: 'Nuova', description: '', type: 'story', parent_id: null, priority: 'none', status: 'todo', estimate_points: null, estimate_minutes: null, due_date: null }

describe('regole backlog', () => {
  it('converte ore intere e quarti con virgola italiana senza cifre spurie', () => {
    expect(parseQuarterHours('1')).toEqual({ minutes: 60, error: null })
    expect(parseQuarterHours('0,25')).toEqual({ minutes: 15, error: null })
    expect(parseQuarterHours('1,75')).toEqual({ minutes: 105, error: null })
    expect(parseQuarterHours('1.25')).toEqual({ minutes: 75, error: null })
    expect(parseQuarterHours('')).toEqual({ minutes: null, error: null })
    expect(formatHours(75)).toBe('1,25')
    for (const invalid of ['0', '0,1', '0,76', '1,01', '1,234', '-0,25']) {
      expect(parseQuarterHours(invalid).error).not.toBeNull()
    }
  })
  it('richiede titolo e parent valido, e impedisce stime incoerenti', () => {
    expect(validateActivity({ ...input, title: '   ' }, [story])).toMatch(/titolo/)
    expect(validateActivity({ ...input, type: 'subtask' }, [story])).toMatch(/User Story/)
    expect(validateActivity({ ...input, type: 'subtask', parent_id: 's', estimate_minutes: 60 }, [story])).toBeNull()
    expect(validateActivity({ ...input, estimate_minutes: 60 }, [story])).toMatch(/SP/)
    expect(validateActivity({ ...input, estimate_points: -1 }, [story])).toMatch(/positiva/)
  })
  it('ordina prima per priorità poi per rank e sposta solo nel livello', () => {
    const items = [{ ...story, id: 'a', rank: 2048 }, { ...story, id: 'b' }, { ...story, id: 'c', priority: 'highest' as const }]
    expect(sortActivities(items).map(item => item.id)).toEqual(['c', 'b', 'a'])
    expect(movedIds(items, items[0], -1)).toEqual(['a', 'b'])
    expect(movedIds(items, items[2], -1)).toBeNull()
  })
})
