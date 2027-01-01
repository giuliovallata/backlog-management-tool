import { useState } from 'react'
import type { OfflineClient, TimeAllocation, TimeChoice } from './offline/client'
import type { SyncOperation } from './offline/model'
import type { RequestTransitionConfirmation } from './TransitionConfirmation'

function show(value: unknown): string {
  if (value === null || value === undefined) return '—'
  return typeof value === 'string' ? value : JSON.stringify(value)
}
function customValue(field: string, value: string): unknown {
  if (['estimate_points','estimate_minutes','baseline','target','weight','year','quarter'].includes(field)) return value.trim() ? Number(value.replace(',', '.')) : null
  if (field === 'weighted') return value.trim().toLowerCase() === 'true'
  if (['parent_id','due_date'].includes(field)) return value.trim() || null
  return value
}

function ConflictCard({ op, client, report, requestTransitionConfirmation }: { op: SyncOperation; client: OfflineClient; report: (message: string) => void; requestTransitionConfirmation: RequestTransitionConfirmation }) {
  const [choices, setChoices] = useState<Record<string, 'local' | 'remote' | 'custom'>>({})
  const [custom, setCustom] = useState<Record<string, string>>({})
  const [allocations, setAllocations] = useState<Record<string, TimeAllocation | ''>>({})
  const [cuts, setCuts] = useState<Record<string, string>>({})
  const [keep, setKeep] = useState('')
  const [correctedAt, setCorrectedAt] = useState('')
  const [busy, setBusy] = useState(false)
  const fields = op.conflict?.reason === 'field_conflict'
    ? op.conflict.fields as Record<string, { base: unknown; local: unknown; remote: unknown }> : null
  const time = client.timeConflict(op.id)
  async function run(action: () => Promise<void>) {
    setBusy(true)
    try { await action() }
    catch (cause) { report(cause instanceof Error ? cause.message : 'Risoluzione non riuscita') }
    finally { setBusy(false) }
  }
  return <article className="conflict-card">
    <h3>{op.kind.replaceAll('_', ' ')} · {show(op.data.id ?? op.data.activity_id ?? op.data.sprint_id)}</h3>
    <p>Operazione locale del {new Date(op.createdAt).toLocaleString('it-IT')}. La decisione resta in sospeso finché non viene confermata dal server.</p>
    {fields ? <>
      {Object.entries(fields).map(([field, values]) => <div className="conflict-field" key={field}>
        <strong>{field}</strong><p>Originale: {show(values.base)} · Locale: {show(values.local)} · Remoto: {show(values.remote)}</p>
        <label>Valore da conservare<select aria-label={`Risoluzione ${field}`} value={choices[field] ?? ''}
          onChange={event => setChoices(previous => ({ ...previous, [field]: event.target.value as 'local' | 'remote' | 'custom' }))}>
          <option value="">Scegli</option><option value="local">Locale</option><option value="remote">Remoto</option><option value="custom">Nuovo valore</option>
        </select></label>
        {choices[field] === 'custom' && <label>Nuovo valore per {field}<input value={custom[field] ?? ''} onChange={event => setCustom(previous => ({ ...previous, [field]: event.target.value }))}/></label>}
      </div>)}
      <button disabled={busy || Object.keys(fields).some(field => !choices[field])} onClick={() => {
        if (!window.confirm('Confermare la risoluzione dei campi?')) return
        void run(() => client.resolveFields(op.id, Object.fromEntries(Object.keys(fields).map(field => [field, {
          mode: choices[field], value: choices[field] === 'custom' ? customValue(field, custom[field] ?? '') : undefined
        }]))))
      }}>Conferma i campi</button>
    </> : op.kind !== 'planning_activate' && ['active_sprint_exists','active_sprint_changed'].includes(String(op.conflict?.reason)) ? <>
      <p>Sprint locale: {show(op.data.fields)}. Sprint remoto: {show(op.conflict?.remote)}.</p>
      <div className="actions"><button disabled={busy} onClick={() => {
        if (window.confirm('Mantenere attivo lo Sprint locale e conservare quello remoto come Draft?')) void run(() => client.resolveSprint(op.id, 'local'))
      }}>Attivo locale</button><button disabled={busy} onClick={() => {
        if (window.confirm('Mantenere attivo lo Sprint remoto e conservare quello locale come Draft?')) void run(() => client.resolveSprint(op.id, 'remote'))
      }}>Attivo remoto</button></div>
    </> : time && ['session_overlap','wip_changed','session_changed','session_set_changed','other_session_overlap','invalid_split','remote_overlap_invalid'].includes(String(op.conflict?.reason)) ? <>
      <p>Sessione locale: {time.local.activity_id}, {new Date(time.local.started_at).toLocaleString('it-IT')} → {time.local.ended_at ? new Date(time.local.ended_at).toLocaleString('it-IT') : 'in corso'}.</p>
      <p>I periodi non sovrapposti restano alle rispettive attività. Scegli per ogni tratto condiviso: nessuna scelta viene applicata senza conferma.</p>
      {time.remotes.map((remote, index) => <div className="conflict-field" key={remote.id}>
        <p>Sessione remota {index + 1}: {remote.activity_id}, {new Date(remote.started_at).toLocaleString('it-IT')} → {remote.ended_at ? new Date(remote.ended_at).toLocaleString('it-IT') : 'in corso'}.</p>
        <label>Attribuisci il periodo sovrapposto<select aria-label={time.remotes.length === 1 ? 'Attribuzione tempo sovrapposto' : `Attribuzione tempo sovrapposto ${index + 1}`}
          value={allocations[remote.id] ?? ''} onChange={event => setAllocations(previous => ({ ...previous, [remote.id]: event.target.value as TimeAllocation | '' }))}>
          <option value="">Scegli</option><option value="remote">Attività remota</option><option value="local">Attività locale</option>
          <option value="split_remote_first">Dividi: remota, poi locale</option><option value="split_local_first">Dividi: locale, poi remota</option>
        </select></label>
        {allocations[remote.id]?.startsWith('split_') && <label>Momento effettivo del cambio<input
          aria-label={time.remotes.length === 1 ? 'Momento del cambio' : `Momento del cambio ${index + 1}`}
          type="datetime-local" step={1} value={cuts[remote.id] ?? ''}
          onChange={event => setCuts(previous => ({ ...previous, [remote.id]: event.target.value }))}/></label>}
      </div>)}
      {time.bothOpen && <label>Attività da mantenere In Progress<select aria-label="Attività In Progress da mantenere" value={keep} onChange={event => setKeep(event.target.value)}>
        <option value="">Scegli</option><option value={time.remotes.find(session => !session.ended_at)?.activity_id}>Remota</option><option value={time.local.activity_id}>Locale</option>
      </select></label>}
      <button disabled={busy || time.remotes.some(remote => !allocations[remote.id] ||
        (allocations[remote.id]?.startsWith('split_') && !cuts[remote.id])) || (time.bothOpen && !keep)} onClick={() => {
        if (!window.confirm('Confermare la riconciliazione del tempo e dell’attività corrente? Le sessioni originali resteranno nella traccia delle decisioni.')) return
        const remoteOpen = time.remotes.find(session => !session.ended_at)
        const keepId = time.bothOpen ? keep : remoteOpen?.activity_id ?? (!time.local.ended_at ? time.local.activity_id : null)
        const choices: TimeChoice[] = time.remotes.map(remote => ({ remote_session_id: remote.id,
          allocation: allocations[remote.id] as TimeAllocation,
          cut_at: cuts[remote.id] ? new Date(cuts[remote.id]).toISOString() : null }))
        void run(() => client.resolveTime(op.id, choices, keepId))
      }}>Conferma riconciliazione</button>
    </> : op.kind === 'planning_activate' ? <>
      <p>Il piano non è stato attivato sul server: {show(op.conflict?.reason)}. La bozza resta disponibile. Verifica lo Sprint remoto, aggiorna i dati e conferma di nuovo dopo la Review se è ancora attivo.</p>
      <button disabled={busy} onClick={() => {
        if (window.confirm('Annullare solo questa attivazione locale in conflitto e conservare la bozza Planning remota?')) void run(() => client.resolveGeneric(op.id,'remote'))
      }}>Conserva bozza e rivedi Planning</button>
    </> : op.kind === 'retro_finalize' ? <>
      <p>La Retrospective non è stata finalizzata sul server: {show(op.conflict?.reason)}. La bozza resta disponibile; verifica l’azione precedente e conferma di nuovo.</p>
      <button disabled={busy} onClick={() => {
        if (window.confirm('Annullare solo questa finalizzazione locale in conflitto e tornare alla bozza Retro remota?')) void run(() => client.resolveGeneric(op.id,'remote'))
      }}>Riapri Retrospective con dati remoti</button>
    </> : op.kind === 'review_finalize' ? <>
      <p>La Review non è stata finalizzata sul server: {show(op.conflict?.reason)}. La bozza resta disponibile. Riaprila, aggiorna i dati e riconferma le decisioni interessate prima di tentare di nuovo.</p>
      <button disabled={busy} onClick={() => {
        if (window.confirm('Annullare solo questa chiusura locale in conflitto e tornare alla bozza Review remota?')) void run(() => client.resolveGeneric(op.id,'remote'))
      }}>Riapri Review con dati remoti</button>
    </> : op.conflict?.reason === 'invalid_time' ? <>
      <p>L’orario registrato non è coerente con le sessioni confermate: {show(op.data.at)}. La modifica resta in attesa.</p>
      <label>Orario effettivo confermato<input type="datetime-local" aria-label="Orario effettivo" value={correctedAt} onChange={event => setCorrectedAt(event.target.value)}/></label>
      <button disabled={busy || !correctedAt} onClick={() => {
        if (window.confirm('Confermare l’orario effettivo? La correzione sarà registrata.')) void run(() => client.resolveClock(op.id, new Date(correctedAt).toISOString()))
      }}>Conferma orario</button>
    </> : ['session_overlap','wip_changed','session_changed','session_set_changed','other_session_overlap','invalid_split','remote_overlap_invalid'].includes(String(op.conflict?.reason)) ? <>
      <p>Le sessioni originali non sono ancora disponibili per una riconciliazione sicura. La modifica resta in attesa; ricarica online per aggiornare i dati.</p>
    </> : <>
      <p>Locale: {show(op.data)}. Remoto: {show(op.conflict?.remote)}. Motivo: {show(op.conflict?.reason)}.</p>
      {op.kind === 'transition' && <p>Un nuovo tentativo userà lo Sprint attivo {client.confirmedSnapshot().sprints.find(item => item.lifecycle_state === 'active')?.goal || client.confirmedSnapshot().sprints.find(item => item.lifecycle_state === 'active')?.id || 'non disponibile'} e potrebbe includere l’attività. Attività remota In Progress: {client.confirmedSnapshot().activities.find(item => item.status === 'in_progress' && !item.legacy_wip)?.title || 'nessuna'}. Conferma soltanto dopo aver verificato stato, timer e orario originale.</p>}
      <div className="actions"><button disabled={busy} onClick={() => {
        if (op.kind === 'transition') {
          const snapshot = client.confirmedSnapshot()
          const current = snapshot.activities.find(item => item.status === 'in_progress' && item.id !== op.data.activity_id && !item.legacy_wip)
          const target = snapshot.activities.find(item => item.id === op.data.activity_id)
          const switching = op.data.status === 'in_progress' && Boolean(current)
          const message = switching
            ? `Interrompere il timer di “${current?.title}”, riportarla a To Do e avviare “${target?.title ?? op.data.activity_id}” In Progress? Il server verificherà nuovamente stato e sessioni.`
            : `Riprova il cambio di stato di “${target?.title ?? op.data.activity_id}” a ${op.data.status} con lo Sprint remoto mostrato? Il server verificherà nuovamente stato e sessioni.`
          void requestTransitionConfirmation(switching ? 'Conferma cambio attività' : 'Conferma transizione', message)
            .then(confirmed => { if (confirmed) void run(() => client.resolveGeneric(op.id, 'local', current?.id ?? null)) })
          return
        }
        if (window.confirm('Riprova l’operazione locale sullo stato remoto aggiornato?')) void run(() => client.resolveGeneric(op.id, 'local'))
      }}>Mantieni locale</button><button disabled={busy} onClick={() => {
        if (window.confirm('Conservare il valore remoto? La decisione sarà registrata.')) void run(() => client.resolveGeneric(op.id, 'remote'))
      }}>Mantieni remoto</button></div>
    </>}
  </article>
}

export default function ConflictPanel({ client, report, requestTransitionConfirmation }: { client: OfflineClient; report: (message: string) => void; requestTransitionConfirmation: RequestTransitionConfirmation }) {
  const conflicts = client.conflicts()
  if (!conflicts.length) return null
  return <section className="conflicts" aria-label="Conflitti di sincronizzazione">
    <h2>Conflitti da risolvere ({conflicts.length})</h2>
    <p>Le altre operazioni indipendenti possono continuare a sincronizzarsi. Puoi rinviare la decisione senza perdere la modifica locale.</p>
    {conflicts.map(op => <ConflictCard key={op.id} op={op} client={client} report={report} requestTransitionConfirmation={requestTransitionConfirmation}/>)}
  </section>
}
