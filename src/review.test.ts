import { describe, expect, it } from 'vitest'
import { applyOperation, makeOperation, type Snapshot } from './offline/model'
import { activeCandidates, newReview, reviewBaseline, reviewIssue, reviewMetrics, reviewStrategy, sameReviewBaseline } from './review'
import type { Activity } from './domain'

const owner = '00000000-0000-0000-0000-000000000221'
const story: Activity = { id:'story', owner_id:owner, title:'Story', description:'Esito\nAcceptance Criteria:\n- Verificato', type:'story',
  parent_id:null, priority:'high', rank:1024, status:'todo', estimate_points:5, estimate_minutes:null, due_date:null,
  created_at:'', updated_at:'', archived_at:null, legacy_wip:false, sync_version:1 }
const child: Activity = { ...story, id:'child', title:'Subtask', type:'subtask', parent_id:'story', estimate_points:null,
  estimate_minutes:45, status:'done' }
const task: Activity = { ...story, id:'task', title:'Task', type:'task', estimate_points:null, estimate_minutes:60, status:'blocked' }
function fixture(goal: string | null = 'Consegnare'): Snapshot {
  return { activities:[story,child,task], sprints:[{ id:'s', owner_id:owner, starts_on:'2026-01-05', ends_on:'2026-01-11',
    goal, capacity_minutes:480, capacity_sp:5, closed_at:null, closed_metrics:null, created_at:'', updated_at:'', sync_version:1,
    lifecycle_state:'active' }], links:['story','child','task'].map(activity_id => ({ sprint_id:'s', activity_id, owner_id:owner,
    added_at:'2026-01-05T00:00:00Z', closed_snapshot:null })), sessions:[{id:'one',owner_id:owner,activity_id:'child',sprint_id:'s',
    started_at:'2026-01-06T10:00:00Z',ended_at:'2026-01-06T10:45:00Z'}], strategy:{ nodes:[], strategicLinks:[], strategicUpdates:[] } }
}
describe('Sprint Review', () => {
  it('calcola risultati deterministici senza doppio conteggio dei figli né SP parziali', () => {
    const snapshot = fixture()
    const metrics = reviewMetrics(snapshot,snapshot.sprints[0])
    expect(metrics).toMatchObject({planned_sp:5,completed_sp:0,actual_seconds:2700,total_count:3,completed_count:1,
      independent_task_estimate_minutes:60})
  })
  it('richiede esito e motivazione manuale, e ogni residuo anche quando non esiste Goal', () => {
    const snapshot = fixture()
    const review = newReview(snapshot,snapshot.sprints[0])
    expect(reviewIssue(snapshot,snapshot.sprints[0],review)).toMatch(/Valuta/)
    review.assessment='partial'; review.rationale='Lavoro residuo'
    expect(reviewIssue(snapshot,snapshot.sprints[0],review)).toMatch(/Story/)
    review.decisions={story:{action:'keep',confirmed:true},task:{action:'keep',confirmed:true}}
    expect(reviewIssue(snapshot,snapshot.sprints[0],review)).toBeNull()
    const noGoal = fixture(null), noGoalReview = newReview(noGoal,noGoal.sprints[0])
    noGoalReview.decisions=structuredClone(review.decisions)
    expect(noGoalReview.assessment).toBe('undefined')
    expect(reviewIssue(noGoal,noGoal.sprints[0],noGoalReview)).toBeNull()
  })
  it('invalida la conferma quando Goal, composizione, attività o tempo cambiano', () => {
    const original = fixture(), content = newReview(original,original.sprints[0])
    for (const change of [
      (snapshot: Snapshot) => { snapshot.sprints[0].sync_version = 2 },
      (snapshot: Snapshot) => { snapshot.activities[0].sync_version = 2 },
      (snapshot: Snapshot) => { snapshot.sessions.push({ ...snapshot.sessions[0], id:'second' }) },
      (snapshot: Snapshot) => { snapshot.links.pop() }
    ]) {
      const changed = structuredClone(original); change(changed)
      expect(reviewBaseline(changed,changed.sprints[0])).not.toEqual(content.baseline)
      expect(reviewIssue(changed,changed.sprints[0],content)).toMatch(/cambiati/)
    }
  })
  it('riapre la bozza JSONB con ordine delle chiavi diverso senza segnalare dati obsoleti', () => {
    const snapshot = fixture(null), content = newReview(snapshot,snapshot.sprints[0])
    content.decisions={story:{action:'keep',confirmed:true},task:{action:'keep',confirmed:true}}
    const baseline = content.baseline
    content.baseline = { links:baseline.links, strategy:baseline.strategy, sessions:baseline.sessions.map(item => ({
      ended_ms:item.ended_ms, started_ms:item.started_ms, id:item.id })), activities:baseline.activities,
      sprint_version:baseline.sprint_version }
    expect(sameReviewBaseline(content.baseline,reviewBaseline(snapshot,snapshot.sprints[0]))).toBe(true)
    expect(reviewIssue(snapshot,snapshot.sprints[0],content)).toBeNull()
  })
  it('conserva storico prima degli adattamenti e crea candidati senza pianificare', () => {
    let snapshot = fixture()
    const content = newReview(snapshot,snapshot.sprints[0])
    content.assessment='partial'; content.rationale='Confermato manualmente'
    content.decisions={ story:{action:'refine',confirmed:true,fields:{title:'Story residua',estimate_points:3}},
      task:{action:'archive',confirmed:true} }
    content.adaptations=[{id:'new-task',kind:'create',confirmed:true,fields:{title:'Nuovo Task',description:'',type:'task',
      parent_id:null,priority:'medium',status:'todo',estimate_points:null,estimate_minutes:null,due_date:null}}]
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'review_save',{sprint_id:'s',content},'save'))
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'review_finalize',{sprint_id:'s',content,at:'2026-01-11T18:00:00Z'},'finish'))
    expect(snapshot.reviews?.[0].before_snapshot.activities).toEqual(expect.arrayContaining([expect.objectContaining({title:'Story'})]))
    expect(snapshot.activities.find(item => item.id==='story')?.title).toBe('Story residua')
    expect(snapshot.activities.find(item => item.id==='task')?.archived_at).toBeTruthy()
    expect(snapshot.activities.find(item => item.id==='new-task')?.status).toBe('todo')
    expect(snapshot.links).toHaveLength(3)
    expect(activeCandidates(snapshot).map(item => item.activity_id)).toEqual(['story'])
    expect(snapshot.sprints[0].closed_metrics?.completed_sp).toBe(0)
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'sprint_create',{id:'next',owner_id:owner,
      fields:{starts_on:'2026-01-12',ends_on:'2026-01-18',goal:null,capacity_minutes:60,capacity_sp:3}},'next-op'))
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'sprint_add',{sprint_id:'next',activity_id:'story'},'plan-op'))
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'sprint_remove',{sprint_id:'next',activity_id:'child'},'remove-child'))
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'sprint_remove',{sprint_id:'next',activity_id:'story'},'remove-op'))
    expect(activeCandidates(snapshot)).toHaveLength(0)
    expect(snapshot.reviews?.[0].content.decisions.story.action).toBe('refine')
  })
  it('raggruppa KR ereditati una volta per ID e non attribuisce risultati allo Sprint', () => {
    const snapshot = fixture()
    const objective = { id:'obj', owner_id:owner, kind:'objective' as const, parent_id:'annual', title:'Objective',
      description:'', year:2026,quarter:1,horizon:null,expected_result:null,metric:null,unit:null,baseline:null,target:null,
      current_value:null,qualitative:null,direction:null,mode:null,auto_metric:null,due_date:null,weight:1,weighted:false,
      archived_at:null,created_at:'',updated_at:'',sync_version:1 }
    const kr = { ...objective,id:'kr',kind:'kr' as const,parent_id:'obj',title:'KR',metric:'Count',unit:'items',baseline:0,target:2,
      current_value:1,direction:'increase' as const,mode:'manual' as const }
    snapshot.strategy = { nodes:[objective,kr],strategicLinks:[{id:'link',owner_id:owner,kr_id:'kr',activity_id:'story',
      linked_at:'2026-01-01T00:00:00Z',removed_at:null,sync_version:1}],strategicUpdates:[] }
    const rows = reviewStrategy(snapshot,snapshot.sprints[0])
    expect(rows).toHaveLength(1)
    expect(rows[0].activities.map(item => item.id)).toEqual(['story','child'])
    expect(rows[0].kr.current_value).toBe(1)
  })
})
