import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'

const fakeUser = { id: 'user-1', email: 'owner@example.test' }
const { signIn, signOut, rpc, list, save, remove, reorder, unsubscribe } = vi.hoisted(() => ({
  signIn: vi.fn(), signOut: vi.fn(), rpc: vi.fn(), list: vi.fn(), save: vi.fn(), remove: vi.fn(), reorder: vi.fn(), unsubscribe: vi.fn()
}))
vi.mock('./api', () => ({
  configured: true,
  supabase: { auth: { getUser: () => Promise.resolve({ data: { user: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe } } }), signInWithPassword: signIn, signOut }, rpc },
  listActivities: list, saveActivity: save, deleteActivity: remove, reorderActivities: reorder
}))

describe('accesso e creazione', () => {
  afterEach(cleanup)
  beforeEach(() => {
    vi.clearAllMocks()
    signIn.mockResolvedValue({ data: { user: fakeUser }, error: null })
    signOut.mockResolvedValue({ error: null })
    rpc.mockResolvedValue({ data: true, error: null })
    list.mockResolvedValue([])
    save.mockResolvedValue(undefined)
    remove.mockResolvedValue(undefined)
    reorder.mockResolvedValue(undefined)
  })
  it('richiede login e salva una User Story manuale', async () => {
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Accedi' })).toBeInTheDocument()
    expect(screen.queryByText('Le tue attività')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'owner@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Accedi' }))
    fireEvent.click(await screen.findByRole('button', { name: /Nuova attività/ }))
    fireEvent.change(screen.getByLabelText('Titolo *'), { target: { value: '  Prima story  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salva' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ title: '  Prima story  ', type: 'story', status: 'todo' }), fakeUser.id, undefined))
    expect(list).toHaveBeenCalled()
  })
  it('rifiuta un account fuori dalla allowlist', async () => {
    rpc.mockResolvedValue({ data: false, error: null })
    render(<App />)
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'other@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Accedi' }))
    expect(await screen.findByText('Questo account non è autorizzato.')).toBeInTheDocument()
    expect(signOut).toHaveBeenCalled()
    expect(screen.queryByText('Le tue attività')).not.toBeInTheDocument()
  })
  it('modifica, riordina ed elimina con conferma', async () => {
    const first = { id: 'a', owner_id: fakeUser.id, title: 'Prima', description: '', type: 'task', parent_id: null, priority: 'high', rank: 1024, status: 'todo', estimate_points: null, estimate_minutes: null, due_date: null, created_at: '', updated_at: '' }
    const second = { ...first, id: 'b', title: 'Seconda', rank: 2048 }
    list.mockResolvedValue([first, second])
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<App />)
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'owner@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Accedi' }))
    expect(await screen.findByText('Prima')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sposta giù Prima' }))
    await waitFor(() => expect(reorder).toHaveBeenCalledWith('high', ['b', 'a']))
    fireEvent.click(screen.getAllByRole('button', { name: 'Apri' })[0])
    fireEvent.change(screen.getByLabelText('Titolo *'), { target: { value: 'Prima aggiornata' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salva' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ title: 'Prima aggiornata' }), fakeUser.id, 'a'))
    fireEvent.click(screen.getAllByRole('button', { name: 'Elimina' })[0])
    await waitFor(() => expect(remove).toHaveBeenCalledWith('a'))
    expect(window.confirm).toHaveBeenCalled()
    vi.restoreAllMocks()
  })
})
