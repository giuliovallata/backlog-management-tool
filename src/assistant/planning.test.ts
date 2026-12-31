import { expect,it } from 'vitest'
import { parsePlanningAdvice } from './planning'

it('accetta solo Goal e attività autorizzate senza campi di stima o azioni implicite',() => {
  expect(parsePlanningAdvice({suggestions:[{kind:'goal',text:'Consegna',reason:'Impatto'},
    {kind:'activity',activity_id:'ready',reason:'Priorità alta'}]},new Set(['ready'])).suggestions).toHaveLength(2)
  expect(() => parsePlanningAdvice({suggestions:[{kind:'activity',activity_id:'not-ready',reason:'Prova'}]},new Set(['ready']))).toThrow()
  expect(() => parsePlanningAdvice({suggestions:[{kind:'goal',text:'X',reason:'Y',estimate_points:5}]},new Set())).toThrow()
  expect(() => parsePlanningAdvice({suggestions:[{kind:'goal',text:'Completa in 2 ore',reason:'Y'}]},new Set())).toThrow()
})
