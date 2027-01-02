import { useState } from 'react'
import { addStrategicLink, removeStrategicLink } from './api'
import type { Activity } from './domain'
import { availableCurrentKrs, currentQuarter, type StrategySnapshot } from './strategy'

export default function ActivityStrategyLinks({ activity, strategy, refresh, inActiveSprint = false }: {
  activity: Activity; strategy: StrategySnapshot; refresh: () => Promise<void>; inActiveSprint?: boolean
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const inherited = activity.type === 'subtask'
  const ownerActivityId = inherited ? activity.parent_id : activity.id
  const links = strategy.strategicLinks.filter(link => link.activity_id === ownerActivityId && link.owner_id === activity.owner_id)
    .sort((a, b) => b.linked_at.localeCompare(a.linked_at) || b.id.localeCompare(a.id))
  const active = new Set(links.filter(link => !link.removed_at).map(link => link.kr_id))
  const candidates = availableCurrentKrs(strategy, activity.owner_id).filter(kr => !active.has(kr.id))
  const { year, quarter } = currentQuarter()
  function label(krId: string): string {
    const kr = strategy.nodes.find(node => node.id === krId)
    const objective = strategy.nodes.find(node => node.id === kr?.parent_id)
    return `${objective?.title ?? 'Objective non disponibile'} → ${kr?.title ?? 'Key Result non disponibile'}`
  }
  function objectiveTitle(krId: string): string {
    const kr = strategy.nodes.find(node => node.id === krId)
    return strategy.nodes.find(node => node.id === kr?.parent_id)?.title ?? 'Objective non disponibile'
  }
  async function addSelected() {
    const ids = candidates.filter(kr => selected.has(kr.id) && !active.has(kr.id)).map(kr => kr.id)
    if (busy) return
    if (ids.length !== selected.size) { setError('La selezione è cambiata durante la sincronizzazione. Annullala e scegli di nuovo i Key Result disponibili.'); return }
    if (!ids.length || !window.confirm(`Collegare ${ids.length} Key Result a “${activity.title}”? Il progresso automatico userà solo gli eventi successivi al collegamento.`)) return
    setBusy(true); setError(''); setNotice('')
    const completed: string[] = []
    try {
      for (const id of ids) {
        try { await addStrategicLink(id, activity.id); completed.push(id) }
        catch (cause) {
          setError(`Collegamento “${label(id)}” non riuscito: ${cause instanceof Error ? cause.message : 'errore sconosciuto'}. ${completed.length} già accodati; gli altri restano selezionati.`)
          break
        }
      }
      setSelected(previous => new Set([...previous].filter(id => !completed.includes(id))))
      if (completed.length) setNotice(`${completed.length} ${completed.length === 1 ? 'collegamento accodato' : 'collegamenti accodati'}; verifica la sincronizzazione.`)
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Aggiornamento dei collegamenti non riuscito') }
    finally { setBusy(false) }
  }
  async function remove(id: string, name: string) {
    if (busy || !window.confirm(`Rimuovere il collegamento a “${name}”? Lo storico resterà consultabile.`)) return
    setBusy(true); setError(''); setNotice('')
    try { await removeStrategicLink(id); await refresh(); setNotice('Collegamento rimosso localmente; verifica la sincronizzazione.') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Rimozione non riuscita') }
    finally { setBusy(false) }
  }
  return <section className="activity-strategy-links"><h3>Risultati strategici</h3>
    {!inherited && !activity.archived_at && inActiveSprint && <p>Puoi collegare o scollegare Key Result anche durante lo Sprint attivo.</p>}
    {active.size > 0 && <div className="kr-labels">{[...active].map(id=><span className="kr-label" key={id}>{strategy.nodes.find(node=>node.id===id)?.title ?? 'Key Result non disponibile'}</span>)}</div>}
    {inherited && <p>I Subtask ereditano i collegamenti della Story; modifica i link nella scheda della Story.</p>}
    {links.length === 0 ? <p>Nessun Key Result collegato.</p> : <details><summary>Collegamenti e storico ({links.length})</summary><ul>
      {links.map(link => {
        const kr = strategy.nodes.find(node => node.id === link.kr_id)
        const editable = !inherited && !activity.archived_at && !link.removed_at && !kr?.archived_at
        return <li key={link.id}><span>{label(link.kr_id)} · {link.removed_at ? 'rimosso' : 'attivo'}{inherited && ' · ereditato dalla Story'} · dal {new Date(link.linked_at).toLocaleString('it-IT')}{link.removed_at && ` · rimosso il ${new Date(link.removed_at).toLocaleString('it-IT')}`}</span>
          {editable && <button type="button" className="quiet" disabled={busy} onClick={() => void remove(link.id, label(link.kr_id))}>Rimuovi</button>}</li>
      })}</ul></details>}
    {!inherited && !activity.archived_at && <div className="activity-kr-picker"><p>Key Result disponibili: {year} Q{quarter}. Salva prima eventuali modifiche della scheda.</p>
      {candidates.length === 0 ? <p>Nessun Key Result disponibile nel trimestre corrente.</p> : <div className="activity-kr-list">{candidates.map(kr => <label key={kr.id} className="activity-kr-option"><input type="checkbox" aria-label={`Seleziona ${label(kr.id)}`} checked={selected.has(kr.id)} disabled={busy} onChange={() => setSelected(previous => {
        const next = new Set(previous); if (next.has(kr.id)) next.delete(kr.id); else next.add(kr.id); return next
      })}/><span className="activity-kr-name">{kr.title}<small>Objective: {objectiveTitle(kr.id)}</small></span></label>)}</div>}
      {selected.size > 0 && <div className="actions"><button type="button" disabled={busy} onClick={() => void addSelected()}>Conferma collegamenti ({selected.size})</button><button type="button" className="secondary" disabled={busy} onClick={() => setSelected(new Set())}>Annulla selezione</button></div>}
    </div>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert" className="error">{error}</p>}
  </section>
}
