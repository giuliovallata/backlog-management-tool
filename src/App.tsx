import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { User } from '@supabase/supabase-js'
import { configured, deleteActivity, listActivities, reorderActivities, saveActivity, supabase } from './api'
import { formatHours, movedIds, parseQuarterHours, priorities, priorityLabels, sortActivities, statusLabels, typeLabels, validateActivity, type Activity, type ActivityInput, type ActivityType, type Priority, type Status } from './domain'

const blank: ActivityInput = { title: '', description: '', type: 'story', parent_id: null, priority: 'none', status: 'todo', estimate_points: null, estimate_minutes: null, due_date: null }

function Editor({ activity, stories, ownerId, onClose, onSaved }: { activity: Activity | null; stories: Activity[]; ownerId: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState<ActivityInput>(activity ? { title: activity.title, description: activity.description, type: activity.type, parent_id: activity.parent_id, priority: activity.priority, status: activity.status, estimate_points: activity.estimate_points, estimate_minutes: activity.estimate_minutes, due_date: activity.due_date } : blank)
  const [hours, setHours] = useState(formatHours(activity?.estimate_minutes ?? null))
  const [hoursDirty, setHoursDirty] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  function patch(changes: Partial<ActivityInput>) { setForm(previous => ({ ...previous, ...changes })) }
  async function submit(event: FormEvent) {
    event.preventDefault()
    const parsedHours = form.type === 'story'
      ? { minutes: null, error: null }
      : activity && !hoursDirty && form.type === activity.type
        ? { minutes: form.estimate_minutes, error: null }
        : parseQuarterHours(hours)
    if (parsedHours.error) { setError(parsedHours.error); return }
    const input = { ...form, estimate_minutes: parsedHours.minutes }
    const message = validateActivity(input, stories)
    if (message) { setError(message); return }
    setBusy(true); setError('')
    try { await saveActivity(input, ownerId, activity?.id); await onSaved(); onClose() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Salvataggio non riuscito') }
    finally { setBusy(false) }
  }
  return <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="sheet" role="dialog" aria-modal="true" aria-label={activity ? 'Modifica attività' : 'Nuova attività'}>
      <header className="sheet-header"><h2>{activity ? 'Modifica attività' : 'Nuova attività'}</h2><button className="quiet" type="button" onClick={onClose} aria-label="Chiudi">✕</button></header>
      <form onSubmit={submit} className="form">
        <label>Titolo *<input autoFocus maxLength={200} required value={form.title} onChange={event => patch({ title: event.target.value })}/></label>
        <label>Tipo<select value={form.type} onChange={event => { const type = event.target.value as ActivityType; patch({ type, parent_id: null, estimate_points: null, estimate_minutes: null }); setHours(''); setHoursDirty(true) }}>
          {Object.entries(typeLabels).map(([key, value]) => <option value={key} key={key}>{value}</option>)}</select></label>
        {form.type === 'subtask' && <label>User Story *<select required value={form.parent_id ?? ''} onChange={event => patch({ parent_id: event.target.value || null })}><option value="">Seleziona una story</option>{stories.map(story => <option key={story.id} value={story.id}>{story.title}</option>)}</select></label>}
        <label>Descrizione<textarea rows={5} value={form.description} onChange={event => patch({ description: event.target.value })}/></label>
        <div className="form-grid"><label>Priorità<select value={form.priority} onChange={event => patch({ priority: event.target.value as Priority })}>{priorities.map(priority => <option value={priority} key={priority}>{priorityLabels[priority]}</option>)}</select></label>
        <label>Stato<select value={form.status} onChange={event => patch({ status: event.target.value as Status })}>{Object.entries(statusLabels).map(([key, value]) => <option value={key} key={key}>{value}</option>)}</select></label></div>
        <div className="form-grid">{form.type === 'story'
          ? <label>Stima (SP)<input type="number" min="0.01" step="0.01" value={form.estimate_points ?? ''} onChange={event => patch({ estimate_points: event.target.value === '' ? null : Number(event.target.value) })}/></label>
          : <label>Stima (ore)<input type="text" inputMode="decimal" placeholder="Es. 1,25" value={hours} onChange={event => { setHours(event.target.value); setHoursDirty(true) }}/><small>Facoltativa, in incrementi di 0,25 ore</small></label>}
        <label>Scadenza<input type="date" value={form.due_date ?? ''} onChange={event => patch({ due_date: event.target.value || null })}/></label></div>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button type="button" className="secondary" onClick={onClose}>Annulla</button><button disabled={busy}>{busy ? 'Salvataggio…' : 'Salva'}</button></div>
      </form>
    </section>
  </div>
}

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [checking, setChecking] = useState(configured)
  const [items, setItems] = useState<Activity[]>([])
  const [editor, setEditor] = useState<Activity | 'new' | null>(null)
  const [error, setError] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loginBusy, setLoginBusy] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const refresh = useCallback(async () => { setItems(sortActivities(await listActivities())) }, [])
  useEffect(() => {
    if (!supabase) return
    const client = supabase
    let active = true
    async function check(next: User | null) {
      if (!active) return
      if (next) {
        const { data, error: authError } = await client.rpc('is_authorized')
        if (!active) return
        if (authError || !data) { setError('Questo account non è autorizzato.'); await client.auth.signOut(); setUser(null); setItems([]) }
        else setUser(next)
      } else { setUser(null); setItems([]) }
      setChecking(false)
    }
    void client.auth.getUser().then(({ data }) => check(data.user))
    const { data: subscription } = client.auth.onAuthStateChange((_event, session) => { if (!session) void check(null) })
    return () => { active = false; subscription.subscription.unsubscribe() }
  }, [])
  // The fetch resolves asynchronously before it updates the activity list.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (user) void refresh().catch(cause => setError(cause instanceof Error ? cause.message : 'Caricamento non riuscito')) }, [user, refresh])

  async function login(event: FormEvent) {
    event.preventDefault(); if (!supabase) return
    setLoginBusy(true); setError('')
    const { data, error: loginError } = await supabase.auth.signInWithPassword({ email, password })
    if (loginError) setError('Accesso non riuscito. Controlla email e password.')
    else if (data.user) {
      const { data: allowed, error: authError } = await supabase.rpc('is_authorized')
      if (authError || !allowed) { await supabase.auth.signOut(); setError('Questo account non è autorizzato.') }
      else setUser(data.user)
    }
    setLoginBusy(false)
  }
  async function remove(item: Activity) {
    if (items.some(child => child.parent_id === item.id)) { setError('Elimina prima i Subtask di questa User Story.'); return }
    if (!window.confirm(`Eliminare “${item.title}”?`)) return
    setBusyId(item.id); setError('')
    try { await deleteActivity(item.id); await refresh() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Eliminazione non riuscita') }
    finally { setBusyId(null) }
  }
  async function move(item: Activity, direction: -1 | 1) {
    const ids = movedIds(items, item, direction)
    if (!ids) return
    setBusyId(item.id); setError('')
    try { await reorderActivities(item.priority, ids); await refresh() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Riordinamento non riuscito') }
    finally { setBusyId(null) }
  }
  if (!configured) return <main className="center"><h1>Configurazione necessaria</h1><p>Imposta le variabili VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY. Consulta il README.</p></main>
  if (checking) return <main className="center">Verifica accesso…</main>
  if (!user) return <main className="center"><div className="login"><div className="eyebrow">BACKLOG PERSONALE</div><h1>Accedi</h1><p>Usa l’account autorizzato per visualizzare le tue attività.</p><form onSubmit={login}><label>Email<input type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)}/></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)}/></label>{error && <p className="error" role="alert">{error}</p>}<button disabled={loginBusy}>{loginBusy ? 'Accesso…' : 'Accedi'}</button></form></div></main>
  const stories = items.filter(item => item.type === 'story')
  return <div className="app"><header className="topbar"><div><div className="eyebrow">WORKSPACE PERSONALE</div><strong>Product Backlog</strong></div><button className="secondary" onClick={() => { void supabase?.auth.signOut().then(() => { setUser(null); setItems([]) }) }}>Esci</button></header>
    <main className="content"><div className="heading"><div><p className="eyebrow">INCREMENTO 01</p><h1>Le tue attività</h1><p>Organizza il lavoro per priorità e apri le schede per modificarlo.</p></div><button onClick={() => setEditor('new')}>+ Nuova attività</button></div>
      {error && <p className="error banner" role="alert">{error} <button className="quiet" onClick={() => setError('')}>Chiudi</button></p>}
      {items.length === 0 && <div className="empty"><h2>Il backlog è vuoto</h2><p>Crea una User Story o un Task per iniziare.</p></div>}
      {priorities.map(priority => { const group = items.filter(item => item.priority === priority); if (!group.length) return null; return <section className="group" key={priority}><h2><span className={`dot ${priority}`}></span>{priorityLabels[priority]} <small>{group.length}</small></h2><div className="cards">{group.map((item, index) => <article className="card" key={item.id}><div className="card-main"><div className="badges"><span>{typeLabels[item.type]}</span><span>{statusLabels[item.status]}</span>{item.estimate_points !== null && <span>{item.estimate_points} SP</span>}{item.estimate_minutes !== null && <span>{formatHours(item.estimate_minutes)} h</span>}</div><h3>{item.title}</h3>{item.parent_id && <p>↳ {stories.find(story => story.id === item.parent_id)?.title ?? 'User Story'}</p>}{item.description && <p className="description">{item.description}</p>}{item.due_date && <p>Scadenza {item.due_date}</p>}</div><div className="card-actions"><button className="quiet" aria-label={`Sposta su ${item.title}`} disabled={busyId !== null || index === 0} onClick={() => void move(item, -1)}>↑</button><button className="quiet" aria-label={`Sposta giù ${item.title}`} disabled={busyId !== null || index === group.length - 1} onClick={() => void move(item, 1)}>↓</button><button className="quiet" onClick={() => setEditor(item)}>Apri</button><button className="quiet danger" disabled={busyId !== null} onClick={() => void remove(item)}>Elimina</button></div></article>)}</div></section> })}
    </main>{editor && <Editor key={editor === 'new' ? 'new' : editor.id} activity={editor === 'new' ? null : editor} stories={stories} ownerId={user.id} onClose={() => setEditor(null)} onSaved={refresh}/>}</div>
}
