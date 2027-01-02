import { describe, expect, it } from 'vitest'
import type { SprintEntry } from './sprint'
import { filterOperationalEntries, NO_CURRENT_KR, operationalEntries, sprintProgram, sprintStoryGroups } from './sprintBoard'
import { krProgress } from './strategy'

import { activity, child, task, node, link, strategyFixture } from './test/sprintBoardFixtures'
const date=new Date('2027-01-02T00:00:00Z')
const ids=(entries:SprintEntry[])=>entries.map(entry=>entry.id)

describe('Sprint Backlog operativo',()=>{
  it('separa tutte le Story con figli non archiviati, mantiene Task e Story senza figli, non nasconde i Subtask pianificati',()=>{
    const entries=[activity('Story A'),child('A1','Story A'),activity('Story B'),task('Task B'),activity('Story C'),activity('Story D',{priority:'highest'})]
    const activities=[...entries,child('Fuori','Story B'),child('Archiviato','Story C',{archived_at:'2027-01-01'}),child('Fuori D','Story D')]
    const previous=structuredClone(activities)
    const groups=sprintStoryGroups(entries,activities)
    expect(groups.map(group=>group.story.id)).toEqual(['Story D','Story A','Story B'])
    expect(ids(operationalEntries(entries,groups))).toEqual(['A1','Task B','Story C'])
    expect(groups.find(group=>group.story.id==='Story B')).toMatchObject({plannedChildren:[],outsideIncomplete:1,readyForVerification:false})
    expect(activities).toEqual(previous)
  })
  it('mostra progresso solo dei figli nello Sprint e richiede verifica manuale anche con figli completati precedentemente',()=>{
    const story=activity('Story A'), a1=child('A1','Story A',{status:'done'}), a2=child('A2','Story A',{status:'done'}), outside=child('Fuori','Story A',{status:'done'})
    const entries=[story,a1,a2]
    const groups=sprintStoryGroups(entries,[...entries,outside])
    expect(groups[0]).toMatchObject({completedChildren:2,outsideIncomplete:0,readyForVerification:true})
    expect(story.status).toBe('todo')
    expect(sprintStoryGroups(entries,[...entries,{...outside,status:'blocked'}])[0]).toMatchObject({readyForVerification:false,outsideIncomplete:1})
    expect(sprintStoryGroups([ {...story,status:'done'},a1,a2 ],[...entries,outside])[0].readyForVerification).toBe(false)
    expect(sprintStoryGroups([story,{...a1,status:'todo'},a2],[story,{...a1,status:'todo'},a2,outside])[0]).toMatchObject({completedChildren:1,readyForVerification:false})
  })
})
describe('Program Board dello Sprint',()=>{
  it('raggruppa KR attivi del trimestre per Objective, deduplica per ID e per Story, eredita link senza inventare metriche',()=>{
    const entries=[activity('Story A'),child('A1','Story A',{status:'in_progress'}),child('A2','Story A'),task('Task B'),activity('Story senza figli')]
    const activities=[...entries,activity('Fuori Sprint')]
    const strategy=strategyFixture()
    strategy.strategicLinks.push(link('5','Fuori Sprint','KR B'),link('6','Story senza figli','KR A',{removed_at:'2027-01-02'}))
    const initial=structuredClone(strategy)
    const program=sprintProgram(entries,activities,sprintStoryGroups(entries,activities),strategy,'u',date)
    expect(program.objectives.map(item=>item.objective.id)).toEqual(['Objective'])
    expect(program.results.map(item=>item.kr.id)).toEqual(['KR A','KR B'])
    for (const result of program.results) {
      expect(result.contributors.map(item=>item.entry.id)).toEqual(['Story A'])
      expect(result.contributors[0].group?.plannedChildren.map(item=>item.id)).toEqual(['A1','A2'])
      expect(result.hasWorkInProgress).toBe(true)
    }
    expect(program.unlinked.map(item=>item.entry.id)).toEqual(['Story senza figli','Task B'])
    expect([...program.currentKrIdsByActivity.get('A1')!]).toEqual(['KR A','KR B'])
    expect(krProgress(program.results[0].kr)?.raw).toBe(25)
    expect(krProgress(program.results[1].kr)).toBeNull()
    expect(strategy).toEqual(initial)
  })
  it('esclude KR archiviati, Objective archiviati, link rimossi e owner estranei',()=>{
    const entries=[activity('Story A'),task('Altro owner',{owner_id:'other'})]
    const strategy=strategyFixture({nodes:[node('Objective','objective'),node('KR A','kr',{parent_id:'Objective',archived_at:'2027-01-01'}),node('KR B','kr',{parent_id:'Objective',owner_id:'other'}),node('Objective archiviato','objective',{archived_at:'2027-01-01'}),node('KR C','kr',{parent_id:'Objective archiviato'})],strategicLinks:[link('1','Story A','KR A'),link('2','Story A','KR B'),link('3','Story A','KR C'),link('4','Altro owner','KR A',{owner_id:'other'})]})
    const program=sprintProgram(entries,entries,[],strategy,'u',date)
    expect(program.results).toEqual([])
    expect(program.unlinked.map(item=>item.entry.id)).toEqual(['Story A'])
  })
  it('filtra le attività operative per Story e KR inclusi gli ereditati, senza contare una Story due volte',()=>{
    const entries=[activity('Story A'),child('A1','Story A'),activity('Story B'),child('B1','Story B'),task('Task B'),activity('Story autonoma')]
    const groups=sprintStoryGroups(entries,entries)
    const program=sprintProgram(entries,entries,groups,strategyFixture(),'u',date)
    const cards=operationalEntries(entries,groups)
    expect(ids(filterOperationalEntries(cards,'Story A',null,program))).toEqual(['A1'])
    expect(ids(filterOperationalEntries(cards,null,'KR A',program))).toEqual(['A1'])
    expect(ids(filterOperationalEntries(cards,'Story B','KR A',program))).toEqual([])
    expect(ids(filterOperationalEntries(cards,null,NO_CURRENT_KR,program))).toEqual(['B1','Task B','Story autonoma'])
    expect(ids(filterOperationalEntries(cards,null,null,program))).toEqual(ids(cards))
  })
})
