import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import SprintPanel from './SprintPanel'
import type { Activity } from './domain'
import type { Sprint, SprintActivity } from './sprint'
import type { Snapshot } from './offline/model'

const { snapshot } = vi.hoisted(()=>({snapshot:vi.fn<()=>Snapshot>()}))
vi.mock('./api',()=>({offlineClient:{snapshot}}))
afterEach(cleanup)

it('legge la scadenza dello storico solo dalla Review congelata, non dall’attività corrente',()=>{
  const activity:Activity={id:'a',owner_id:'u',title:'Story storica',description:'',type:'story',parent_id:null,priority:'high',rank:1,status:'done',estimate_points:3,estimate_minutes:null,due_date:'2027-04-20',archived_at:null,legacy_wip:false,created_at:'',updated_at:''}
  const sprint:Sprint={id:'s',owner_id:'u',starts_on:'2027-01-01',ends_on:'2027-01-07',goal:null,capacity_minutes:480,capacity_sp:3,closed_at:'2027-01-08T12:00:00Z',closed_metrics:null,created_at:'',updated_at:''}
  const links:SprintActivity[]=[{sprint_id:'s',activity_id:'a',owner_id:'u',added_at:'',closed_snapshot:activity}]
  const strategy={nodes:[],strategicLinks:[],strategicUpdates:[]}
  const data={activities:[activity],sprints:[sprint],links,sessions:[],strategy}
  snapshot.mockReturnValue({...data,reviews:[{sprint_id:'s',owner_id:'u',content:{assessment:'achieved',rationale:'',decisions:{},adaptations:[]},before_snapshot:{sprint,activities:[{...activity,due_date:'2027-01-05'}]},strategy_snapshot:{rows:[]},metrics:{completed_count:1,total_count:1,completed_sp:3,planned_sp:3,actual_seconds:0},applied_adaptations:[],finalized_at:'2027-01-08T12:00:00Z'}]} as unknown as Snapshot)
  const props={view:'history' as const,ownerId:'u',...data,refresh:async()=>{},report:vi.fn(),changeStatus:async()=>false,requestTransitionConfirmation:async()=>false,openActivity:vi.fn(),syncStatus:{phase:'online' as const,pending:0,conflicts:0,lastSyncAt:null,message:null,initialized:true}}
  const {rerender}=render(<SprintPanel {...props}/>)
  const card=()=>screen.getByRole('button',{name:'Apri dettaglio Story storica'})
  expect(within(card()).getByText('Scadenza 05/01/2027')).toBeInTheDocument()
  expect(within(card()).queryByText('Scadenza 20/04/2027')).not.toBeInTheDocument()
  snapshot.mockReturnValue(data)
  rerender(<SprintPanel {...props}/>)
  expect(within(card()).queryByText(/Scadenza/)).not.toBeInTheDocument()
})
