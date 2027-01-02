import { describe,expect,it } from 'vitest'
import { applyOperation,makeOperation,type Snapshot } from './offline/model'
import type { Activity } from './domain'
import type { FinalReview } from './review'
import type { Sprint } from './sprint'
import { forecastStoryPoints,newPlanning,planningBaseline,planningIssue,planningSummary,samePlanningBaseline } from './sprintPlanning'

const owner='00000000-0000-0000-0000-000000000251'
const story:Activity={id:'story',owner_id:owner,title:'Story',description:'Risultato\nAcceptance Criteria:\n- Test',type:'story',
  parent_id:null,priority:'high',rank:1024,status:'todo',estimate_points:3,estimate_minutes:null,due_date:null,
  created_at:'',updated_at:'',archived_at:null,legacy_wip:false,sync_version:1}
const child:Activity={...story,id:'child',title:'Figlio',type:'subtask',parent_id:'story',estimate_points:null,estimate_minutes:40}
const task:Activity={...story,id:'task',title:'Indipendente',type:'task',estimate_points:null,estimate_minutes:90}
const closed=(id:string):Sprint => ({id,owner_id:owner,starts_on:'2026-01-01',ends_on:'2026-01-07',goal:'Goal',capacity_minutes:120,
  capacity_sp:4,closed_at:`2026-01-0${id.slice(-1)}T12:00:00Z`,closed_metrics:null,created_at:'',updated_at:'',lifecycle_state:'closed',sync_version:2})
function fixture():Snapshot { return {activities:[story,child,task],sprints:[],links:[],sessions:[],strategy:{nodes:[],strategicLinks:[],strategicUpdates:[]}} }
function review(id:string,done:boolean,valid=true):FinalReview {
  return {sprint_id:id,owner_id:owner,content:{baseline:{sprint_version:1,activities:[],sessions:[],strategy:[],links:[]},assessment:'achieved',rationale:'',decisions:{},adaptations:[]},
    before_snapshot:{ activities:[{...story,status:done ? 'done' : 'todo'},{...child,status:'done'},task],
      sessions:[{id:`${id}-story`,activity_id:'story',started_at:'2026-01-02T10:00:00Z',ended_at:valid ? '2026-01-02T11:00:00Z' : null},
        {id:`${id}-child`,activity_id:'child',started_at:'2026-01-02T11:00:00Z',ended_at:'2026-01-02T11:30:00Z'},
        {id:`${id}-task`,activity_id:'task',started_at:'2026-01-02T11:30:00Z',ended_at:'2026-01-02T15:00:00Z'}]},
    strategy_snapshot:{},metrics:{capacity_minutes:120,capacity_sp:4,actual_seconds:0,independent_task_estimate_minutes:90,planned_sp:3,completed_sp:0,total_count:3,completed_count:0},
    applied_adaptations:[],finalized_at:'2026-01-07T12:00:00Z'}
}
describe('Sprint Planning',() => {
  it('separa Task, Subtask e SP e richiede Goal, Ready, stime ed eccedenza confermata',() => {
    const snapshot=fixture(),content=newPlanning(snapshot,new Date('2026-01-08T12:00:00Z'))
    content.selected_ids=['story','child','task'];content.capacity_minutes=60;content.capacity_sp=2
    expect(planningIssue(snapshot,content)).toMatch(/Goal/)
    content.goal='  Consegnare  '
    expect(planningSummary(snapshot,content)).toMatchObject({taskMinutes:90,subtaskMinutes:40,selectedSp:3,timeOverrun:true,spOverrun:true})
    expect(planningIssue(snapshot,content)).toMatch(/superamento/)
    content.confirmed_overrun=true
    expect(planningIssue(snapshot,content)).toBeNull()
    const bad=structuredClone(snapshot);bad.activities[0].description='-  '
    expect(planningIssue(bad,{...content,baseline:planningBaseline(bad)})).toMatch(/rifinire/)
  })
  it('la bozza non scrive attività e attivazione offline congela il piano una sola volta',() => {
    let snapshot=fixture(),content=newPlanning(snapshot,new Date('2026-01-08T12:00:00Z'))
    content={...content,goal:'Consegna',capacity_minutes:120,capacity_sp:4,selected_ids:['story','task']}
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'planning_save',{owner_id:owner,content},'save'))
    expect(snapshot.links).toHaveLength(0)
    expect(snapshot.planningDrafts?.[0].revision).toBe(1)
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'planning_activate',{content,new_sprint_id:'next'},'activate'))
    expect(snapshot.sprints[0].lifecycle_state).toBe('active')
    expect(snapshot.links.map(item => item.activity_id)).toEqual(['story','task','child'])
    expect(snapshot.initialPlans?.[0].snapshot.activities).toHaveLength(3)
    expect(snapshot.sessions).toHaveLength(0)
    expect(snapshot.planningDrafts).toEqual([])
  })
  it('invalida la bozza quando cambiano attività, Sprint o strategia',() => {
    const snapshot=fixture(),baseline=planningBaseline(snapshot)
    const changed=structuredClone(snapshot);changed.activities[0].sync_version=2
    expect(samePlanningBaseline(baseline,planningBaseline(changed))).toBe(false)
    const reordered={links:baseline.links,candidates:baseline.candidates,strategy:baseline.strategy,sprints:baseline.sprints,activities:baseline.activities.map(item => ({version:item.version,id:item.id}))}
    expect(samePlanningBaseline(reordered,baseline)).toBe(true)
  })
  it('usa solo gli ultimi quattro snapshot affidabili, include zero SP e deduplica i Subtask',() => {
    const snapshot=fixture(),content=newPlanning(snapshot)
    content.capacity_minutes=210;content.selected_ids=['task']
    snapshot.sprints=['1','2','3','4','5'].map(closed)
    snapshot.reviews=['1','2','3','4','5'].map(id => review(id,id!=='2',id!=='4'))
    const result=forecastStoryPoints(snapshot,content)
    expect(result.samples.map(item => item.sprint_id)).toEqual(['5','3','2','1'])
    expect(result.samples.find(item => item.sprint_id==='2')?.done_sp).toBe(0)
    expect(result.samples[0].story_minutes).toBe(90)
    expect(result.suggested_sp).toBe(4)
    const missing=structuredClone(snapshot);missing.activities[2].estimate_minutes=null
    expect(forecastStoryPoints(missing,content).suggested_sp).toBeNull()
    missing.activities[2].estimate_minutes=90;missing.reviews=[]
    expect(forecastStoryPoints(missing,content).suggested_sp).toBeNull()
    const overlap=structuredClone(snapshot)
    const sessions=(overlap.reviews?.[0].before_snapshot.sessions ?? []) as Array<{activity_id:string;started_at:string}>
    sessions.find(item => item.activity_id==='task')!.started_at='2026-01-02T11:15:00Z'
    expect(forecastStoryPoints(overlap,content).samples.map(item => item.sprint_id)).toEqual(['5','3','2'])
  })
  it('non rimuove attività In Progress e mantiene lo snapshot dopo ripianificazione',() => {
    let snapshot=fixture(),content=newPlanning(snapshot)
    content={...content,goal:'Goal',capacity_minutes:120,capacity_sp:4,selected_ids:['story','task']}
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'planning_save',{owner_id:owner,content}))
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'planning_activate',{content,new_sprint_id:'next'}))
    const initial=structuredClone(snapshot.initialPlans)
    const op=makeOperation(snapshot,'planning_replan',{sprint_id:'next',remaining_minutes:30,source:'manual',changes:[{activity_id:'task',action:'remove'}]})
    snapshot=applyOperation(snapshot,op)
    expect(snapshot.links.map(item => item.activity_id)).toEqual(['story','child'])
    expect(snapshot.replans?.[0].remaining_minutes).toBe(30)
    expect(snapshot.initialPlans).toEqual(initial)
  })
})
