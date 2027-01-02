import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { combineStoryDescription, useActivityDescription } from './activityDescription'
import { readyIssue } from './readiness'
import type { ActivityType } from './domain'

afterEach(cleanup)
describe('campi Story separati, persistenza compatibile', () => {
  it('legge entrambi i formati legacy e preserva il testo esatto senza modifiche', () => {
    const original='  Descrizione\n\nCriteri di accettazione: \n1. Verifica A\n* Verifica B\n'
    const { result } = renderHook(()=>useActivityDescription(original,'story'))
    expect(result.current.fields).toEqual({summary:'Descrizione',criteria:'1. Verifica A\n* Verifica B'})
    expect(result.current.description).toBe(original)
    act(()=>result.current.setSummary('Nuova descrizione'))
    expect(result.current.description).toBe('Nuova descrizione\n\nAcceptance Criteria:\n1. Verifica A\n* Verifica B')
    expect(readyIssue({description:result.current.description,estimate_points:3})).toBeNull()
  })
  it('conserva spazi e nuove righe durante la digitazione e permette di svuotare AC',()=>{
    const {result}=renderHook(()=>useActivityDescription('Descrizione\nAcceptance Criteria:\n- A','story'))
    act(()=>result.current.setCriteria('A\n\n'))
    expect(result.current.fields.criteria).toBe('A\n\n')
    act(()=>result.current.setCriteria(''))
    expect(result.current.description).toBe('Descrizione')
    expect(readyIssue({description:result.current.description,estimate_points:3})).toContain('Acceptance Criterion')
  })
  it('non perde i criteri se l’utente cambia tipo e poi torna alla Story',()=>{
    const { result, rerender }=renderHook(({type}:{type:ActivityType})=>useActivityDescription('Descrizione\nAcceptance Criteria:\n- A',type),{initialProps:{type:'story' as ActivityType}})
    act(()=>result.current.changeType('task'))
    rerender({type:'task'})
    expect(result.current.fields.summary).toContain('- A')
    act(()=>result.current.changeType('story'))
    rerender({type:'story'})
    expect(result.current.fields.criteria).toBe('- A')
    expect(combineStoryDescription('', '- A')).toBe('Acceptance Criteria:\n- A')
  })
})
