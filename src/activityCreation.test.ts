import { describe, expect, it } from 'vitest'
import { activityCreationOperations } from './activityCreation'
import type { ActivityInput } from './domain'
import { applyOperation, makeOperation, type Snapshot } from './offline/model'
import { entriesForSprint, productBacklogActivities, sprintMetrics, type Sprint } from './sprint'
import { visibleOperationalEntries, sprintStoryGroups } from './sprintBoard'
import { activity, child } from './test/sprintBoardFixtures'

const parent = activity('parent')
const existingChild = child('existing', parent.id)
const sprint: Sprint = { id:'s', owner_id:'u', starts_on:'2027-01-01', ends_on:'2027-01-07', goal:'Goal', capacity_minutes:480, capacity_sp:10, closed_at:null, closed_metrics:null, created_at:'',updated_at:'',sync_version:1,lifecycle_state:'active' }
const membership = {sprint_id:sprint.id,activity_id:parent.id,owner_id:'u',added_at:'',closed_snapshot:null}
const makeBase = ():Snapshot => ({activities:[parent,existingChild],sprints:[sprint],links:[membership],sessions:[]})
const input:ActivityInput = {title:'Nuovo Subtask',type:'subtask',parent_id:parent.id,description:'',priority:'none',status:'todo',estimate_points:null,estimate_minutes:50,due_date:'2027-01-05'}
function applyCreation(snapshot:Snapshot, fields:ActivityInput=input) {
  return activityCreationOperations(snapshot,fields,'u','new').reduce((state,operation) =>
    applyOperation(state,makeOperation(state,operation.kind,operation.data)),snapshot)
}

describe('Creazione Subtask di una Story pianificata',()=>{
  it('accoda una sola creazione atomica e proietta subito il figlio nella Kanban, non il padre',()=>{
    const base=makeBase()
    const operations=activityCreationOperations(base,input,'u','new')
    expect(operations.map(op=>op.kind)).toEqual(['activity_create'])
    const next=applyCreation(base)
    expect(next.activities.find(a=>a.id==='new')).toMatchObject({status:'todo',parent_id:parent.id,estimate_minutes:50})
    expect(next.links.map(l=>l.activity_id)).toEqual([parent.id,'new'])
    const entries=entriesForSprint(sprint,next.links,next.activities)
    const groups=sprintStoryGroups(entries,next.activities)
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({story:{id:parent.id},plannedChildren:[{id:'new'}],outsideIncomplete:1})
    expect(visibleOperationalEntries(entries,groups,next.activities,'u').map(item=>item.id)).toEqual(['new','existing'])
    expect(productBacklogActivities(next.activities,next.sprints,next.links)).toEqual([])
    expect(next.sessions).toEqual([])
    expect(sprintMetrics(sprint,entries,[])).toMatchObject({planned_sp:3,independent_task_estimate_minutes:0})
    expect(base.links).toHaveLength(1)
    expect(base.activities).toHaveLength(2)
  })
  it('non aggiunge figli esistenti, Story libere o associazioni di Sprint Draft/conclusi',()=>{
    const base=makeBase()
    for(const snapshot of [{...base,links:[]},{...base,sprints:[{...sprint,lifecycle_state:'draft' as const}]},{...base,sprints:[{...sprint,lifecycle_state:'closed' as const,closed_at:'2027-01-08'}]},{...base,sprints:[{...sprint,owner_id:'altro'}]}]) {
      expect(activityCreationOperations(snapshot,input,'u','new').map(op=>op.kind)).toEqual(['activity_create'])
    }
    const next=applyCreation({...base,links:[]},{...input,estimate_minutes:null})
    expect(next.links).toHaveLength(0)
    expect(productBacklogActivities(next.activities,next.sprints,next.links).map(a=>a.id)).toContain('new')
    expect(activityCreationOperations(base,{...input,type:'task',parent_id:null},'u','task').map(op=>op.kind)).toEqual(['activity_create'])
  })
  it('crea e include il figlio anche senza stima',()=>{
    const base=makeBase()
    const next=applyCreation(base,{...input,estimate_minutes:null})
    const entries=entriesForSprint(sprint,next.links,next.activities)
    expect(next.activities.find(a=>a.id==='new')).toMatchObject({estimate_minutes:null,status:'todo'})
    expect(next.links.map(link=>link.activity_id)).toEqual([parent.id,'new'])
    expect(sprintMetrics(sprint,entries,[]).total_count).toBe(2)
    expect(visibleOperationalEntries(entries,sprintStoryGroups(entries,next.activities),next.activities,'u').map(a=>a.id)).toEqual(['new','existing'])
    expect(base.activities).toHaveLength(2)
    expect(base.links).toHaveLength(1)
  })
  it('non cambia WIP, timer o stato della Story già in corso',()=>{
    const base=makeBase()
    const session={id:'open',owner_id:'u',activity_id:parent.id,sprint_id:sprint.id,started_at:'2027-01-02T10:00:00Z',ended_at:null}
    const snapshot:Snapshot={...base,activities:[{...parent,status:'in_progress'},existingChild],sessions:[session]}
    const next=applyCreation(snapshot)
    expect(next.activities.filter(item=>item.status==='in_progress').map(item=>item.id)).toEqual([parent.id])
    expect(next.sessions).toEqual([session])
    expect(next.activities.find(item=>item.id==='new')?.status).toBe('todo')
  })
})

it('aggiunge tutti i figli non archiviati alla selezione della Story, anche Done e senza stima',()=>{
  const base=makeBase()
  const snapshot:Snapshot={...base,links:[],activities:[parent,existingChild,child('missing',parent.id,{estimate_minutes:null}),child('done',parent.id,{status:'done'}),child('archived',parent.id,{archived_at:'2027-01-01'}),child('other','other-parent')]}
  const next=applyOperation(snapshot,makeOperation(snapshot,'sprint_add',{sprint_id:sprint.id,activity_id:parent.id}))
  expect(next.links.map(l=>l.activity_id)).toEqual([parent.id,'existing','missing','done'])
  expect(next.sessions).toEqual([])
  expect(next.sprints[0].sync_version).toBe(5)
  expect(next.activities.find(a=>a.id==='missing')?.estimate_minutes).toBeNull()
  const edited=applyOperation(next,makeOperation(next,'activity_update',{id:'missing',fields:{description:'Rifinimento'}}))
  expect(edited.activities.find(a=>a.id==='missing')?.description).toBe('Rifinimento')
})
