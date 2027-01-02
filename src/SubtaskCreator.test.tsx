import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import SubtaskCreator from './SubtaskCreator'
import { activity } from './test/sprintBoardFixtures'
const {save}=vi.hoisted(()=>({save:vi.fn(async()=>{})}))
vi.mock('./api',()=>({saveActivity:save}))
afterEach(()=>{cleanup();vi.clearAllMocks()})
const parent=activity('Story pianificata')

it('avvisa dell’inclusione e consente di creare un Subtask stimato',async()=>{
  const refresh=vi.fn(async()=>{}),onClose=vi.fn()
  render(<SubtaskCreator parent={parent} inActiveSprint ownerId="u" stories={[parent]} refresh={refresh} onClose={onClose}/>)
  expect(screen.getByText(/sarà aggiunto automaticamente allo Sprint Backlog/)).toBeVisible()
  fireEvent.change(screen.getByLabelText('Titolo *'),{target:{value:'Figlio'}})
  fireEvent.change(screen.getByLabelText('Stima minuti'),{target:{value:'50'}})
  fireEvent.click(screen.getByRole('button',{name:'Crea Subtask'}))
  await waitFor(()=>expect(onClose).toHaveBeenCalledTimes(1))
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({parent_id:parent.id,status:'todo',estimate_minutes:50}),'u')
  expect(refresh).toHaveBeenCalledTimes(1)
})
it('lascia facoltativa la stima di un Subtask di una Story fuori Sprint',async()=>{
  const close=vi.fn()
  render(<SubtaskCreator parent={parent} inActiveSprint={false} ownerId="u" stories={[parent]} refresh={vi.fn(async()=>{})} onClose={close}/>)
  expect(screen.getByText(/nasce in To Do nel Product Backlog/)).toBeVisible()
  fireEvent.change(screen.getByLabelText('Titolo *'),{target:{value:'Figlio libero'}})
  fireEvent.click(screen.getByRole('button',{name:'Crea Subtask'}))
  await waitFor(()=>expect(close).toHaveBeenCalledTimes(1))
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({parent_id:parent.id,estimate_minutes:null}),'u')
})

it('salva il nuovo Subtask senza stima nella Story pianificata',async()=>{
  const close=vi.fn()
  render(<SubtaskCreator parent={parent} inActiveSprint ownerId="u" stories={[parent]} refresh={vi.fn(async()=>{})} onClose={close}/>)
  expect(screen.getByText(/senza stima sarà Da pianificare/)).toBeVisible()
  fireEvent.change(screen.getByLabelText('Titolo *'),{target:{value:'Figlio'}})
  fireEvent.click(screen.getByRole('button',{name:'Crea Subtask'}))
  await waitFor(()=>expect(close).toHaveBeenCalledTimes(1))
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({parent_id:parent.id,estimate_minutes:null}),'u')
})
