import { describe, expect, it } from 'vitest'
import { parseReviewAdvice } from './review'

describe('proposte AI Review', () => {
  const allowed = new Set(['activity-a'])
  it('ammette riflessioni e adattamenti strutturati senza eseguirli', () => {
    expect(parseReviewAdvice({reflections:['Osservazione: un Task è rimasto bloccato.'],suggestions:[
      {kind:'update',activity_id:'activity-a',title:'Chiarire dipendenza',description:'Indicare l’ostacolo'}
    ]},allowed).suggestions).toHaveLength(1)
  })
  it('rifiuta stime, esiti Goal, KR e attività non autorizzate', () => {
    for (const description of ['Stima 3 SP','2 ore','Goal raggiunto','Cambia target KR'])
      expect(() => parseReviewAdvice({reflections:[],suggestions:[{kind:'create',type:'task',title:'Azione',description}]},allowed)).toThrow()
    expect(() => parseReviewAdvice({reflections:[],suggestions:[{kind:'archive',activity_id:'foreign',title:'Altro',description:'Archiviare'}]},allowed)).toThrow()
    expect(() => parseReviewAdvice({reflections:[],suggestions:[{kind:'create',type:'story',title:'Nuova',description:'Contenuto',estimate_points:5}]},allowed)).toThrow()
  })
})
