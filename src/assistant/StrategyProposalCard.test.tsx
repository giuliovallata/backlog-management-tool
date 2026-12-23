import { cleanup,fireEvent,render,screen,within } from '@testing-library/react'
import { afterEach,describe,expect,it,vi } from 'vitest'
import type { Snapshot } from '../offline/model'
import type { StrategicNode } from '../strategy'
import type { ProposedStrategy } from './contracts'
import StrategyProposalCard from './StrategyProposalCard'

const owner='owner'
const base:StrategicNode={id:'vision',owner_id:owner,kind:'vision',parent_id:null,title:'Direzione',description:'',year:null,quarter:null,
  horizon:null,expected_result:null,metric:null,unit:null,baseline:null,target:null,current_value:null,qualitative:null,direction:null,
  mode:null,auto_metric:null,due_date:null,weight:1,weighted:false,archived_at:null,created_at:'',updated_at:'',sync_version:1}
const annual:StrategicNode={...base,id:'annual',kind:'annual',parent_id:'vision',title:'Crescita',year:2028}
const objective:StrategicNode={...base,id:'objective',kind:'objective',parent_id:'annual',title:'Visibilità',year:2028,quarter:2}
const kr:StrategicNode={...base,id:'kr',kind:'kr',parent_id:'objective',title:'Contenuti',year:2028,quarter:2,metric:'Pubblicazioni',unit:'contenuti',baseline:0,target:10,current_value:3,direction:'increase',mode:'conversational'}
const activity:Snapshot['activities'][number]={id:'activity',owner_id:owner,title:'Scrivere articoli',description:'',type:'task',parent_id:null,
  priority:'none',rank:1,status:'todo',estimate_points:null,estimate_minutes:null,due_date:null,created_at:'',updated_at:'',archived_at:null,
  legacy_wip:false,sync_version:1}
const snapshot:Snapshot={activities:[activity],sprints:[],links:[],sessions:[],strategy:{nodes:[base,annual,objective,kr],strategicLinks:[],strategicUpdates:[]}}
afterEach(()=>{cleanup();vi.restoreAllMocks()})
function show(action:ProposedStrategy,options:{stale?:boolean; offline?:boolean}={}) {
  const onConfirm=vi.fn(),onReject=vi.fn()
  const view=render(<StrategyProposalCard action={action} snapshot={snapshot} busy={false} stale={Boolean(options.stale)} offline={Boolean(options.offline)}
    complete onConfirm={onConfirm} onReject={onReject}/>)
  return {...view,onConfirm,onReject}
}
describe('scheda di conferma strategica',()=>{
  it('creazione KR: nomi leggibili, campi ammessi, periodo derivato e nessuna conferma ridondante',()=>{
    const node={...kr,id:'new',title:'Nuovo KR',current_value:null}
    const {container,onConfirm}=show({kind:'strategy',operation:'create',node})
    expect(screen.getByText('Crea Key Result: Nuovo KR')).toBeTruthy()
    expect(screen.getByText(/Direzione → Crescita → Visibilità → Nuovo KR/)).toBeTruthy()
    expect(container.textContent).not.toContain('parent_id')
    expect(container.textContent).not.toContain('objective')
    expect(container.textContent).not.toContain('"kind"')
    expect(screen.queryByLabelText('Dati della proposta')).toBeNull()
    expect(screen.queryByLabelText('Identificatore')).toBeNull()
    fireEvent.change(screen.getByLabelText('Target'),{target:{value:'12,5'}})
    fireEvent.click(screen.getByRole('button',{name:'Conferma proposta'}))
    expect(onConfirm).toHaveBeenCalledOnce()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({operation:'create',node:{target:12.5,year:2028,quarter:2,parent_id:'objective'}})
  })
  it('modifica: mostra precedente e proposto, rifiuta input invalido e non altera campi protetti',()=>{
    const {onConfirm,onReject}=show({kind:'strategy',operation:'update',nodeId:'kr',fields:{target:12,title:'Contenuti nuovi'}})
    const target=screen.getByLabelText('Target')
    expect(within(target.closest('.strategy-proposal-field') as HTMLElement).getByText(/Target:/).textContent).toContain('10 contenuti → 12 contenuti')
    fireEvent.change(target,{target:{value:'non numero'}})
    fireEvent.click(screen.getByRole('button',{name:'Conferma proposta'}))
    expect(screen.getByRole('alert').textContent).toContain('numero valido')
    expect(onConfirm).not.toHaveBeenCalled()
    fireEvent.change(target,{target:{value:'15'}})
    fireEvent.click(screen.getByRole('button',{name:'Conferma proposta'}))
    expect(onConfirm.mock.calls[0][0]).toMatchObject({operation:'update',fields:{target:15,title:'Contenuti nuovi'}})
    expect(onConfirm.mock.calls[0][0].fields).not.toHaveProperty('owner_id')
    fireEvent.click(screen.getByRole('button',{name:'Rifiuta'}))
    expect(onReject).toHaveBeenCalledOnce()
  })
  it('valore: mostra corrente, target e unità; accetta la virgola italiana',()=>{
    const {onConfirm}=show({kind:'strategy',operation:'value',nodeId:'kr',value:4,qualitative:null})
    expect(screen.getByText(/Valore corrente:/).textContent).toContain('3 contenuti → 4 contenuti')
    expect(screen.getByText(/Target:/).textContent).toContain('10 contenuti')
    fireEvent.change(screen.getByLabelText('Nuovo valore'),{target:{value:'4,5'}})
    fireEvent.click(screen.getByRole('button',{name:'Conferma proposta'}))
    expect(onConfirm.mock.calls[0][0]).toMatchObject({operation:'value',value:4.5})
  })
  it('collegamento: nomi e azione, nessun UUID; proposta obsoleta non confermabile',()=>{
    const action:ProposedStrategy={kind:'strategy',operation:'link',nodeId:'kr',activityId:'activity',linkAction:'add'}
    const {container,onConfirm}=show(action,{stale:true})
    expect(container.textContent).toContain('Contenuti')
    expect(container.textContent).toContain('Scrivere articoli')
    expect(container.textContent).not.toContain('activity')
    expect(screen.getByRole('button',{name:'Conferma proposta'}).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button',{name:'Conferma proposta'}))
    expect(onConfirm).not.toHaveBeenCalled()
  })
  it('attivazione regola automatica richiede anteprima e conferma dedicata',()=>{
    const confirm=vi.spyOn(window,'confirm').mockReturnValue(false)
    const {onConfirm}=show({kind:'strategy',operation:'create',node:{...kr,id:'auto',current_value:null,mode:'automatic',auto_metric:'hours'}})
    fireEvent.click(screen.getByRole('button',{name:'Conferma proposta'}))
    expect(confirm).toHaveBeenCalledOnce()
    expect(confirm.mock.calls[0][0]).toContain('Anteprima:')
    expect(onConfirm).not.toHaveBeenCalled()
    confirm.mockRestore()
  })
  it('blocca periodo di un padre con discendenti e scadenza non valida',()=>{
    const annualView=show({kind:'strategy',operation:'update',nodeId:'annual',fields:{year:2029}})
    fireEvent.click(screen.getByRole('button',{name:'Conferma proposta'}))
    expect(screen.getByRole('alert').textContent).toContain('periodo dei discendenti')
    expect(annualView.onConfirm).not.toHaveBeenCalled()
    annualView.unmount()
    const created=show({kind:'strategy',operation:'create',node:{...kr,id:'dated',current_value:null,due_date:'2028-02-31'}})
    fireEvent.click(screen.getByRole('button',{name:'Conferma proposta'}))
    expect(screen.getByRole('alert').textContent).toContain('Scadenza non valida')
    expect(created.onConfirm).not.toHaveBeenCalled()
  })
  it('mostra la regola per una modifica automatica e richiede conferma',()=>{
    const confirm=vi.spyOn(window,'confirm').mockReturnValue(true)
    const {onConfirm}=show({kind:'strategy',operation:'update',nodeId:'kr',fields:{mode:'automatic'}})
    expect(screen.getByLabelText('Regola automatica')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Regola automatica'),{target:{value:'done_count'}})
    fireEvent.click(screen.getByRole('button',{name:'Conferma proposta'}))
    expect(confirm).toHaveBeenCalledOnce()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({operation:'update',fields:{mode:'automatic',auto_metric:'done_count'}})
  })
})
