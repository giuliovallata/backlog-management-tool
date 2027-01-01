import {describe,expect,it} from 'vitest'
import {applyOperation,makeOperation,type Snapshot} from './offline/model'
import type {FinalReview} from './review'
import type {Sprint} from './sprint'
import {newRetro,retroIssue,retroPending,retroTimeBreakdown,type RetroContent} from './retrospective'
const owner='00000000-0000-0000-0000-000000000271',sprintId='20000000-0000-0000-0000-000000000271'
const sprint:Sprint={id:sprintId,owner_id:owner,starts_on:'2026-01-01',ends_on:'2026-01-07',goal:'Goal',capacity_minutes:120,capacity_sp:3,
  lifecycle_state:'closed',closed_at:'2026-01-08T00:00:00Z',closed_metrics:null,created_at:'',updated_at:'',sync_version:2}
const review={sprint_id:sprintId,owner_id:owner,finalized_at:'2026-01-08T00:00:00Z',retro_required:true,
  content:{assessment:'achieved',rationale:'Manuale',decisions:{},adaptations:[],baseline:{sprint_version:1,activities:[],sessions:[],strategy:[],links:[]}},
  before_snapshot:{activities:[],sessions:[]},strategy_snapshot:{},metrics:{capacity_minutes:120,capacity_sp:3,actual_seconds:0,independent_task_estimate_minutes:0,
    planned_sp:0,completed_sp:0,total_count:0,completed_count:0},applied_adaptations:[]} as FinalReview
const fixture=():Snapshot=>({activities:[],sprints:[sprint],links:[],sessions:[],reviews:[review],retroDrafts:[],retrospectives:[],retroImprovements:[]})
const answered=(snapshot:Snapshot,id=sprintId):RetroContent=>{const content=newRetro(snapshot,id);content.answers=[{text:'Bene',none:false},{text:'',none:true},{text:'Migliorare',none:false}];return content}
describe('Sprint Retrospective',()=>{
  it('separa il tempo congelato di Task, Story e Subtask senza duplicare sessioni',()=>{
    const frozen={...review,metrics:{...review.metrics,actual_seconds:180},before_snapshot:{activities:[
      {id:'task',type:'task'},{id:'story',type:'story'},{id:'child',type:'subtask'}],sessions:[
      {id:'one',sprint_id:sprintId,activity_id:'task',started_at:'2026-01-01T10:00:00Z',ended_at:'2026-01-01T10:01:00Z'},
      {id:'one',sprint_id:sprintId,activity_id:'task',started_at:'2026-01-01T10:00:00Z',ended_at:'2026-01-01T10:01:00Z'},
      {id:'two',sprint_id:sprintId,activity_id:'story',started_at:'2026-01-01T10:01:00Z',ended_at:'2026-01-01T10:02:00Z'},
      {id:'three',sprint_id:sprintId,activity_id:'child',started_at:'2026-01-01T10:02:00Z',ended_at:'2026-01-01T10:03:00Z'}]}}
    expect(retroTimeBreakdown(frozen)).toEqual({task:60,story:60,subtask:60,unclassified:0})
    frozen.before_snapshot.sessions[3].started_at='2026-01-01T10:01:30Z'
    expect(retroTimeBreakdown(frozen)).toBeNull()
  })
  it('blocca Planning solo per Review nuove e consente esplicito nessun miglioramento',()=>{
    const snapshot=fixture(),content=answered(snapshot)
    expect(retroPending(snapshot)?.sprint_id).toBe(sprintId)
    expect(retroIssue(snapshot,sprint,content)).toMatch(/Motiva/)
    content.no_action_reason='Nessuna azione utile';expect(retroIssue(snapshot,sprint,content)).toBeNull()
    snapshot.reviews![0].retro_required=false;expect(retroPending(snapshot)).toBeNull()
  })
  it('salva bozza, crea un solo Task To Do alla finalizzazione e conserva evidenze',()=>{
    let snapshot=fixture();const content=answered(snapshot)
    content.new_action={problem:'Interruzioni',title:'Blocchi di lavoro',expected_result:'Più continuità',criterion:'Due blocchi protetti',priority:'none',estimate_minutes:null}
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'retro_save',{sprint_id:sprintId,content}))
    expect(snapshot.activities).toHaveLength(0)
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'retro_finalize',{sprint_id:sprintId,content,new_task_id:'task-1'}))
    expect(snapshot.activities).toMatchObject([{id:'task-1',status:'todo',estimate_minutes:null}])
    expect(snapshot.retrospectives?.[0].evidence.review.finalized_at).toBe(review.finalized_at)
    expect(snapshot.retroImprovements?.filter(item=>item.cycle_state==='current')).toHaveLength(1)
    expect(retroPending(snapshot)).toBeNull()
  })
  it('verifica manualmente l’azione precedente senza dedurre efficacia da Done',()=>{
    let snapshot=fixture();const content=answered(snapshot)
    content.new_action={problem:'Interruzioni',title:'Blocchi',expected_result:'Focus',criterion:'Due blocchi',priority:'low',estimate_minutes:20}
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'retro_save',{sprint_id:sprintId,content}))
    snapshot=applyOperation(snapshot,makeOperation(snapshot,'retro_finalize',{sprint_id:sprintId,content,new_task_id:'task-1'}))
    snapshot.activities[0].status='done'
    const nextSprint={...sprint,id:'next',starts_on:'2026-01-09',ends_on:'2026-01-15'}
    snapshot.sprints.push(nextSprint);snapshot.reviews?.push({...review,sprint_id:'next',finalized_at:'2026-01-16T00:00:00Z'})
    const next=answered(snapshot,'next')
    expect(retroIssue(snapshot,nextSprint,next)).toMatch(/Valuta/)
    next.verification={result:'ineffective',evidence:'Non ha ridotto le interruzioni',decision:'keep'}
    expect(retroIssue(snapshot,nextSprint,next)).toBeNull()
    snapshot.activities[0].sync_version=2
    expect(retroIssue(snapshot,nextSprint,next)).toMatch(/cambiate/)
  })
})
