import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import SprintPanel from './SprintPanel'
import type { Sprint, SprintActivity } from './sprint'
import type { Activity } from './domain'
import type { Snapshot } from './offline/model'
import { activity, child, task, strategyFixture } from './test/sprintBoardFixtures'

vi.mock('./api',()=>({offlineClient:{snapshot:()=>undefined}}))
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks()})
const sprint:Sprint={id:'s',owner_id:'u',goal:'Obiettivo',starts_on:'2027-01-01',ends_on:'2027-01-07',capacity_minutes:480,capacity_sp:10,closed_at:null,closed_metrics:null,created_at:'',updated_at:''}
const online={phase:'online' as const,pending:0,conflicts:0,lastSyncAt:null,message:null,initialized:true}
function setup(activities:Activity[], plannedIds=activities.map(item=>item.id), offline=false) {
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2027-01-02T12:00:00Z'))
  const links:SprintActivity[]=plannedIds.map(activity_id=>({activity_id,sprint_id:sprint.id,owner_id:'u',added_at:'',closed_snapshot:null}))
  const data:Snapshot={activities,sprints:[sprint],links,sessions:[],strategy:strategyFixture()}
  const props={view:'sprint' as const,ownerId:'u',...data,strategy:data.strategy!,refresh:vi.fn(async()=>{}),report:vi.fn(),changeStatus:vi.fn(async()=>true),requestTransitionConfirmation:vi.fn(async()=>true),openActivity:vi.fn(),openKeyResult:vi.fn(),syncStatus:offline?{...online,phase:'offline' as const,pending:1}:online}
  return { ...render(<SprintPanel {...props}/>), props }
}
const kanban=()=>screen.getByRole('region',{name:'Kanban dello Sprint'})
const sidebar=()=>screen.getByRole('complementary',{name:'User Story dello Sprint'})
const card=(title:string)=>`Apri dettaglio ${title}`

it('separa la Story, consente focus/collapse/reset, mantiene la card autonoma e le scadenze',()=>{
  const story=activity('Story A')
  const {props}=setup([story,child('A1','Story A'),task('Task B'),activity('Story autonoma')])
  expect(within(sidebar()).getByRole('button',{name:card('Story A')})).toBeVisible()
  expect(within(kanban()).queryByRole('button',{name:card('Story A')})).not.toBeInTheDocument()
  expect(within(kanban()).getByRole('button',{name:card('Story autonoma')})).toBeVisible()
  expect(within(sidebar()).getByText('Scadenza 20/01/2027')).toBeVisible()
  fireEvent.click(within(sidebar()).getByRole('button',{name:'Mostra Subtask di Story A'}))
  expect(within(kanban()).getByRole('button',{name:card('A1')})).toBeVisible()
  expect(within(kanban()).queryByRole('button',{name:card('Task B')})).not.toBeInTheDocument()
  fireEvent.click(within(sidebar()).getByRole('button',{name:/^User Story/}))
  expect(within(sidebar()).queryByRole('button',{name:card('Story A')})).not.toBeInTheDocument()
  expect(within(kanban()).getByRole('button',{name:card('A1')})).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'Azzera filtri'}))
  expect(within(kanban()).getByRole('button',{name:card('Task B')})).toBeVisible()
  expect(props.changeStatus).not.toHaveBeenCalled()
})
it('al completamento di tutti i Subtask propone la verifica manuale senza cambiare stato, poi reagisce al nuovo snapshot',()=>{
  const story=activity('Story A'), a1=child('A1','Story A',{status:'done'}), a2=child('A2','Story A')
  const {props,rerender}=setup([story,a1,a2])
  expect(within(sidebar()).getByText('1/2 Subtask Done nello Sprint')).toBeVisible()
  const button=within(kanban()).getByRole('button',{name:'Cambia stato di A2'})
  fireEvent.click(button);fireEvent.click(within(kanban()).getByRole('button',{name:'Done'}))
  expect(props.changeStatus).toHaveBeenCalledExactlyOnceWith(a2,'done')
  rerender(<SprintPanel {...props} activities={[story,a1,{...a2,status:'done'}]}/>)
  expect(within(sidebar()).getByText('Da verificare · Acceptance Criteria')).toBeVisible()
  fireEvent.click(within(sidebar()).getByRole('button',{name:'Verifica Acceptance Criteria di Story A'}))
  expect(props.openActivity).toHaveBeenCalledWith(story)
  expect(props.changeStatus).toHaveBeenCalledTimes(1)
  rerender(<SprintPanel {...props} activities={[{...story,status:'done'},a1,{...a2,status:'done'}]}/>)
  expect(within(sidebar()).queryByText('Da verificare · Acceptance Criteria')).not.toBeInTheDocument()
})
it('Program Board mostra valore reale, KR multipli/incompleti, navigazione e filtro, senza scritture',()=>{
  const {props}=setup([activity('Story A'),child('A1','Story A',{status:'in_progress'}),task('Task B')])
  fireEvent.click(screen.getByRole('button',{name:/^Program Board/}))
  const program=screen.getByRole('region',{name:'Program Board dello Sprint'})
  const krA=within(program).getByRole('article',{name:'Key Result KR A'})
  expect(within(krA).getByText('25%')).toBeVisible()
  expect(within(krA).getByText('Lavoro In Progress')).toBeVisible()
  expect(within(krA).getAllByRole('button',{name:card('Story A')})).toHaveLength(1)
  const krB=within(program).getByRole('article',{name:'Key Result KR B'})
  expect(within(krB).getByText('Non misurato',{exact:true})).toBeVisible()
  expect(within(program).getByRole('region',{name:'Attività senza KR del trimestre'})).toHaveTextContent('Task B')
  fireEvent.click(within(krA).getByRole('button',{name:'Apri dettaglio KR A'}))
  expect(props.openKeyResult).toHaveBeenCalledWith(expect.objectContaining({id:'KR A'}))
  fireEvent.click(within(krA).getByRole('button',{name:'Filtra Kanban per KR A'}))
  expect(within(kanban()).getByRole('button',{name:card('A1')})).toBeVisible()
  expect(within(kanban()).queryByRole('button',{name:card('Task B')})).not.toBeInTheDocument()
  expect(props.changeStatus).not.toHaveBeenCalled()
})
it('la Story in corso direttamente resta raggiungibile anche fuori dalle colonne e i dati offline sono marcati',()=>{
  const {props}=setup([activity('Story A',{status:'in_progress'}),child('A1','Story A'),task('Task B')],undefined,true)
  const open=screen.getByRole('button',{name:'Apri attività In Progress Story A'})
  fireEvent.click(open)
  expect(props.openActivity).toHaveBeenCalledWith(expect.objectContaining({id:'Story A',status:'in_progress'}))
  fireEvent.click(screen.getByRole('button',{name:/^Program Board/}))
  expect(screen.getByText('Dati locali: il progresso può essere provvisorio fino alla sincronizzazione.')).toBeVisible()
})
it('mostra figli non pianificati come schede To Do autonome anche col toggle chiuso, senza scritture',()=>{
  const story=activity('Story A'), pending=child('Da fare','Story A',{estimate_minutes:null}), planned=child('Pianificato','Story A')
  const {props,rerender}=setup([story,pending,planned,child('Storico','Story A',{status:'done'}),child('Archiviato','Story A',{archived_at:'2027-01-01'}),activity('Story libera'),child('Figlio libero','Story libera')],[story.id,planned.id])
  const todo=()=>kanban().querySelector('.kanban-column[data-status="todo"]') as HTMLElement
  const pendingCard=()=>within(todo()).getByRole('button',{name:card('Da fare')})
  expect(pendingCard()).toHaveTextContent('Da pianificare')
  expect(within(sidebar()).queryByRole('button',{name:card('Da fare')})).not.toBeInTheDocument()
  for (const name of ['Story A','Storico','Archiviato','Figlio libero']) expect(within(kanban()).queryByRole('button',{name:card(name)})).not.toBeInTheDocument()
  expect(within(kanban()).queryByRole('button',{name:'Rimuovi Da fare dallo Sprint'})).not.toBeInTheDocument()
  fireEvent.click(within(sidebar()).getByRole('button',{name:'Mostra Subtask di Story A'}))
  fireEvent.click(within(sidebar()).getByRole('button',{name:/^User Story/}))
  expect(pendingCard()).toBeVisible()
  fireEvent.change(screen.getByRole('combobox',{name:'Filtra Kanban per Key Result'}),{target:{value:'KR A'}})
  expect(pendingCard()).toBeVisible()
  fireEvent.click(pendingCard())
  expect(props.openActivity).toHaveBeenCalledWith(pending)
  expect(props.changeStatus).not.toHaveBeenCalled()
  fireEvent.click(within(kanban()).getByRole('button',{name:'Cambia stato di Da fare'}))
  fireEvent.click(within(kanban()).getByRole('button',{name:'In Progress'}))
  expect(props.changeStatus).toHaveBeenCalledExactlyOnceWith(pending,'in_progress')
  rerender(<SprintPanel {...props} links={[...props.links,{...props.links[0],activity_id:pending.id}]}/>)
  expect(within(todo()).getAllByRole('button',{name:card('Da fare')})).toHaveLength(1)
  expect(pendingCard()).not.toHaveTextContent('Da pianificare')
})
