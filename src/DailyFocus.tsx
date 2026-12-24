import { useEffect, useRef, useState, type FormEvent } from 'react'
import { includeInProgress, offlineClient, transitionActivity } from './api'
import { focusFingerprint, parseFocusDuration, selectDailyFocus, type FocusProposal, type FocusResult } from './dailyFocus'
import { priorityLabels, statusLabels, type Activity } from './domain'
import type { Snapshot } from './offline/model'

export default function DailyFocus({ snapshot, offline, refresh, request }: { snapshot: Snapshot; offline: boolean; refresh: () => Promise<void>; request?: string }) {
  const requestDuration = request ? /\b\d+(?:[,.]\d+)?\s*(?:minuto|minuti|min|ora|ore|h)\b/i.exec(request)?.[0] ?? '' : ''
  const [minutes, setMinutes] = useState(requestDuration)
  const [indicative, setIndicative] = useState('')
  const [indicativeFor, setIndicativeFor] = useState<string | null>(null)
  const [indicativeById, setIndicativeById] = useState<Map<string, number>>(new Map())
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [proposal, setProposal] = useState<FocusProposal | null>(null)
  const [message, setMessage] = useState(request ? requestDuration ? 'Durata riconosciuta dalla richiesta. Controllala e genera la proposta.' : 'Indica la durata disponibile prima di chiedere una proposta.' : '')
  const [busy, setBusy] = useState(false)
  const slot = parseFocusDuration(minutes)
  const hint = indicative ? parseFocusDuration(indicative) : null
  const fingerprint = focusFingerprint(snapshot)
  const searchFingerprint = useRef(fingerprint)
  useEffect(() => {
    if (searchFingerprint.current === fingerprint) return
    searchFingerprint.current = fingerprint
    setIndicativeById(new Map()); setIndicativeFor(null); setIndicative(''); setExcluded(new Set()); setProposal(null)
    setMessage('I dati sono cambiati. Genera una nuova proposta con durate aggiornate.')
  }, [fingerprint])
  function showResult(result: FocusResult) {
    setProposal(result.proposal)
    setMessage(result.question ?? result.message ?? '')
    const target = result.requestedActivityId ?? (result.proposal?.activityId === indicativeFor ? indicativeFor : null)
    if (target !== indicativeFor) { setIndicativeFor(target); setIndicative('') }
  }
  function choose(event?: FormEvent) {
    event?.preventDefault()
    if (indicativeFor && indicative && hint === null) { setProposal(null); setMessage('Indica una durata positiva in minuti o ore per questa singola sessione.'); return }
    const durations = new Map(indicativeById)
    if (indicativeFor) { if (hint !== null) durations.set(indicativeFor, hint); else durations.delete(indicativeFor) }
    setIndicativeById(durations)
    showResult(selectDailyFocus(snapshot, slot ?? 0, durations, excluded))
  }
  async function start() {
    if (!proposal) return
    const latest = offlineClient?.snapshot() ?? snapshot
    if (proposal.fingerprint !== focusFingerprint(latest)) { setMessage('I dati sono cambiati. Genera una nuova proposta prima di iniziare.'); setProposal(null); return }
    const activity = latest.activities.find(item => item.id === proposal.activityId)
    if (!activity || activity.archived_at || activity.status !== proposal.status) { setMessage('Attività non più disponibile. Genera una nuova proposta.'); setProposal(null); return }
    if (activity.status === 'in_progress') {
      if (proposal.source === 'Product Backlog') {
        const sprint = latest.sprints.find(item => item.lifecycle_state === 'active' || !item.lifecycle_state && !item.closed_at)
        if (!sprint) { setMessage('Crea o attiva uno Sprint prima di proseguire.'); return }
        if (!window.confirm(`Includere “${activity.title}” nello Sprint attivo senza alterare sessioni o stato?`)) return
        if (proposal.fingerprint !== focusFingerprint(offlineClient?.snapshot() ?? snapshot)) { setProposal(null); setMessage('I dati sono cambiati durante la conferma. Genera una nuova proposta.'); return }
        try { await includeInProgress(sprint.id, activity.id); searchFingerprint.current = focusFingerprint(offlineClient?.snapshot() ?? snapshot); await refresh(); setProposal(null); setIndicativeById(new Map()); setIndicativeFor(null); setIndicative(''); setExcluded(new Set()); setMessage(activity.legacy_wip ? 'Inclusione registrata. Completa la regolarizzazione esplicita per riprendere il timer.' : 'Inclusione registrata; il timer esistente prosegue.') }
        catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Inclusione non riuscita') }
        return
      }
      setMessage(activity.legacy_wip ? 'Regolarizza esplicitamente l’attività precedente per riprendere il timer.' : 'L’attività è già In Progress: il timer esistente prosegue senza una nuova sessione.')
      return
    }
    setBusy(true)
    try {
      let result = await transitionActivity(activity.id, 'in_progress')
      if (result.requires_confirmation) {
        const capacity = activity.type === 'subtask' ? 'Il Subtask non aumenta ore o SP pianificati.' : activity.type === 'story' ? `Aggiunge ${activity.estimate_points ?? 'SP non stimati'} SP pianificati.` : `Aggiunge ${activity.estimate_minutes ?? 'durata non stimata'} minuti di Task indipendenti.`
        const inclusion = result.requires_inclusion ? `Includere “${activity.title}” nello Sprint “${result.sprint_title}” e iniziare? ${capacity} ` : ''
        const switching = result.current_id ? `Fermare “${result.current_title}” e riportarla a To Do?` : ''
        if (!window.confirm(inclusion + switching)) return
        if (proposal.fingerprint !== focusFingerprint(offlineClient?.snapshot() ?? snapshot)) {
          setProposal(null); setMessage('I dati sono cambiati durante la conferma. Genera una nuova proposta.'); return
        }
        result = await transitionActivity(activity.id, 'in_progress', Boolean(result.current_id), result.current_id ?? null,
          Boolean(result.requires_inclusion), result.sprint_id ?? null)
      }
      if (result.changed) { searchFingerprint.current = focusFingerprint(offlineClient?.snapshot() ?? snapshot); await refresh(); setProposal(null); setIndicativeById(new Map()); setIndicativeFor(null); setIndicative(''); setExcluded(new Set()); setMessage(offline ? 'Avvio provvisorio registrato offline; attendi la sincronizzazione.' : 'Avvio registrato. Attendi la conferma della sincronizzazione.') }
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Avvio non riuscito. Genera una nuova proposta.'); setProposal(null) }
    finally { setBusy(false) }
  }
  const item: Activity | undefined = proposal ? snapshot.activities.find(row => row.id === proposal.activityId) : undefined
  return <section className="daily-focus"><h2>Daily Focus</h2><p>Una sola proposta in base al tempo che dichiari. Nessuna attività viene modificata prima della conferma.</p>
    {offline && <p>Offline: proposta su dati locali potenzialmente non aggiornati.</p>}
    <form onSubmit={choose}><label>Tempo disponibile<input aria-label="Tempo disponibile" placeholder="45 minuti o 1 ora" value={minutes} onChange={event => { setMinutes(event.target.value); setProposal(null); setExcluded(new Set()); setIndicativeFor(null); setIndicative(''); setIndicativeById(new Map()) }} /></label>
      {indicativeFor && <label>Durata indicativa per “{snapshot.activities.find(row => row.id === indicativeFor)?.title ?? 'attività richiesta'}”<input aria-label="Durata indicativa" placeholder="Es. 30 minuti" value={indicative} onChange={event => { setIndicative(event.target.value); setProposal(null) }}/></label>}
      <button>Proponi attività</button></form>
    {message && <p role="status">{message}</p>}
    {proposal && item && <article className="focus-proposal"><h3>{proposal.title}</h3><p>{proposal.type === 'story' ? 'User Story' : proposal.type === 'task' ? 'Task' : 'Subtask'} · {statusLabels[proposal.status]} · {priorityLabels[proposal.priority]} · {proposal.source}</p>
      <p>{proposal.durationMinutes === null ? 'Durata non certa' : `Durata residua o indicativa: ${proposal.durationMinutes} minuti`}</p><p>{proposal.reason}</p>
      <div className="actions"><button disabled={busy} onClick={() => void start()}>{proposal.status === 'in_progress' ? 'Prosegui attività' : 'Inizia attività'}</button>
        <button className="secondary" disabled={busy} onClick={() => { const next = new Set(excluded).add(proposal.activityId); setExcluded(next); showResult(selectDailyFocus(snapshot, slot ?? 0, indicativeById, next)) }}>Proponi alternativa</button>
        <button className="quiet" disabled={busy} onClick={() => { setProposal(null); setMessage('Proposta annullata. Nessuna modifica applicata.') }}>Annulla</button></div></article>}
    {excluded.size > 0 && <button className="quiet" onClick={() => { setExcluded(new Set()); setProposal(null); setIndicativeFor(null); setIndicative(''); setIndicativeById(new Map()); setMessage('Ricerca azzerata.') }}>Ricomincia la ricerca</button>}
  </section>
}
