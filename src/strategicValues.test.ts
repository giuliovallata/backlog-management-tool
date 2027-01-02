import { expect, it } from 'vitest'
import { nextStrategicReview, strategicReviewDue, validateNode, type StrategicNode } from './strategy'
import { applyOperation, emptySnapshot, makeOperation } from './offline/model'
import { node } from './test/sprintBoardFixtures'

const vision = node('vision','vision',{year:null,quarter:null,metric:null,unit:null,baseline:null,target:null,current_value:null,direction:null,mode:null,due_date:null})
const values:StrategicNode={...vision,id:'values',kind:'values',title:'Valori personali',description:'Famiglia\nCrescita',due_date:'2026-01-31'}
it('limita i valori a un unico elemento personale e collega la visione esistente preservandola',()=>{
  const base=emptySnapshot();base.strategy!.nodes=[vision]
  expect(validateNode(values,base.strategy!.nodes)).toBeNull()
  const next=applyOperation(base,makeOperation(base,'strategy_create',{id:values.id,owner_id:values.owner_id,fields:values}))
  expect(next.strategy!.nodes.find(n=>n.id===vision.id)).toMatchObject({parent_id:values.id,title:vision.title,due_date:null})
  expect(validateNode({...values,id:'second'},next.strategy!.nodes)).toMatch(/già/)
  expect(validateNode({...values,description:'   '},[])).toMatch(/unico campo/)
  expect(validateNode({...vision,parent_id:values.id},[values])).toBeNull()
  expect(base.strategy!.nodes[0].parent_id).toBeNull()
})
it('richiede revisione dopo sei mesi di calendario, incluse date a fine mese e data mancante',()=>{
  expect(nextStrategicReview('2026-08-31')).toBe('2027-02-28')
  expect(nextStrategicReview('2027-08-31')).toBe('2028-02-29')
  expect(strategicReviewDue(values,'2026-07-30')).toBe(false)
  expect(strategicReviewDue(values,'2026-07-31')).toBe(true)
  expect(strategicReviewDue(vision,'2026-01-01')).toBe(true)
  expect(strategicReviewDue({...vision,archived_at:'2026-01-01'},'2026-09-01')).toBe(false)
})
