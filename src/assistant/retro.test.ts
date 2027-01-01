import {describe,expect,it} from 'vitest'
import {parseRetroAdvice} from './retro'
describe('AI Retrospective',()=>{
  it('accetta domande e azione senza scritture o stime',()=>{
    expect(parseRetroAdvice({questions:['Quale impedimento hai osservato?'],action:{problem:'Interruzioni',title:'Proteggere blocchi',expected_result:'Continuità',criterion:'Due blocchi senza interruzioni'}}).action?.title).toBe('Proteggere blocchi')
    expect(()=>parseRetroAdvice({questions:[],action:{problem:'Interruzioni',title:'Proteggere blocchi',expected_result:'Continuità',criterion:'Due blocchi',estimate_minutes:30}})).toThrow()
    expect(()=>parseRetroAdvice({questions:['È stato efficace?'],action:null})).toThrow()
  })
})
