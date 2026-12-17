import { useState } from 'react'
import type { OfflineClient } from './offline/client'
import type { SyncOperation } from './offline/model'

function show(value: unknown): string {
  if (value === null || value === undefined) return '—'
  return typeof value === 'string' ? value : JSON.stringify(value)
}
function customValue(field: string, value: string): unknown {
  if (['estimate_points','estimate_minutes'].includes(field)) return value.trim() ? Number(value.replace(',', '.')) : null
  if (['parent_id','due_date'].includes(field)) return value.trim() || null
  return value
}

function ConflictCard({ op, client, report }: { op: SyncOperation; client: OfflineClient; report: (message: string) => void }) {
  const [choices, setChoices] = useState<Record<string, 'local' | 'remote' | 'custom'>>({})
  const [custom, setCustom] = useState<Record<string, string>>({})
  const [allocation, setAllocation] = useState<'remote' | 'local' | 'split_remote_first' | 'split_local_first' | ''>('')
  const [cutAt, setCutAt] = useState('')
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
    </> : ['active_sprint_exists','active_sprint_changed'].includes(String(op.conflict?.reason)) ? <>
      <p>Sprint locale: {show(op.data.fields)}. Sprint remoto: {show(op.conflict?.remote)}.</p>
      <div className="actions"><button disabled={busy} onClick={() => {
        if (window.confirm('Mantenere attivo lo Sprint locale e conservare quello remoto come Draft?')) void run(() => client.resolveSprint(op.id, 'local'))
      }}>Attivo locale</button><button disabled={busy} onClick={() => {
        if (window.confirm('Mantenere attivo lo Sprint remoto e conservare quello locale come Draft?')) void run(() => client.resolveSprint(op.id, 'remote'))
      }}>Attivo remoto</button></div>
    </> : time && ['session_overlap','wip_changed','session_changed'].includes(String(op.conflict?.reason)) ? <>
      <p>Sessione remota: {time.remote.activity_id}, {new Date(time.remote.started_at).toLocaleString('it-IT')} → {time.remote.ended_at ? new Date(time.remote.ended_at).toLocaleString('it-IT') : 'in corso'}.</p>
      <p>Sessione locale: {time.local.activity_id}, {new Date(time.local.started_at).toLocaleString('it-IT')} → {time.local.ended_at ? new Date(time.local.ended_at).toLocaleString('it-IT') : 'in corso'}.</p>
      <p>I periodi non sovrapposti restano alle rispettive attività. Il tratto condiviso viene attribuito una sola volta dopo la conferma.</p>
      <label>Attribuisci il periodo sovrapposto<select aria-label="Attribuzione tempo sovrapposto" value={allocation} onChange={event => setAllocation(event.target.value as typeof allocation)}>
        <option value="">Scegli</option><option value="remote">Attività remota</option><option value="local">Attività locale</option>
        <option value="split_remote_first">Dividi: remota, poi locale</option><option value="split_local_first">Dividi: locale, poi remota</option>
      </select></label>
      {allocation.startsWith('split_') && <label>Momento effettivo del cambio<input aria-label="Momento del cambio" type="datetime-local" value={cutAt} onChange={event => setCutAt(event.target.value)}/></label>}
      {time.bothOpen && <label>Attività da mantenere In Progress<select aria-label="Attività In Progress da mantenere" value={keep} onChange={event => setKeep(event.target.value)}>
        <option value="">Scegli</option><option value={time.remote.activity_id}>Remota</option><option value={time.local.activity_id}>Locale</option>
      </select></label>}
      <button disabled={busy || !allocation || (allocation.startsWith('split_') && !cutAt) || (time.bothOpen && !keep)} onClick={() => {
        if (!window.confirm('Confermare la riconciliazione del tempo e dell’attività corrente? Le sessioni originali resteranno nella traccia delle decisioni.')) return
        const keepId = time.bothOpen ? keep : !time.remote.ended_at ? time.remote.activity_id : !time.local.ended_at ? time.local.activity_id : null
        void run(() => client.resolveTime(op.id, allocation as Exclude<typeof allocation, ''>, cutAt ? new Date(cutAt).toISOString() : null, keepId))
      }}>Conferma riconciliazione</button>
    </> : op.conflict?.reason === 'invalid_time' ? <>
      <p>L’orario registrato non è coerente con le sessioni confermate: {show(op.data.at)}. La modifica resta in attesa.</p>
      <label>Orario effettivo confermato<input type="datetime-local" aria-label="Orario effettivo" value={correctedAt} onChange={event => setCorrectedAt(event.target.value)}/></label>
      <button disabled={busy || !correctedAt} onClick={() => {
        if (window.confirm('Confermare l’orario effettivo? La correzione sarà registrata.')) void run(() => client.resolveClock(op.id, new Date(correctedAt).toISOString()))
      }}>Conferma orario</button>
    </> : ['session_overlap','wip_changed','other_session_overlap'].includes(String(op.conflict?.reason)) ? <>
      <p>Le sessioni originali non sono ancora disponibili per una riconciliazione sicura. La modifica resta in attesa; ricarica online per aggiornare i dati.</p>
    </> : <>
      <p>Locale: {show(op.data)}. Remoto: {show(op.conflict?.remote)}. Motivo: {show(op.conflict?.reason)}.</p>
      <div className="actions"><button disabled={busy} onClick={() => {
        if (window.confirm('Riprova l’operazione locale sullo stato remoto aggiornato?')) void run(() => client.resolveGeneric(op.id, 'local'))
      }}>Mantieni locale</button><button disabled={busy} onClick={() => {
        if (window.confirm('Conservare il valore remoto? La decisione sarà registrata.')) void run(() => client.resolveGeneric(op.id, 'remote'))
      }}>Mantieni remoto</button></div>
    </>}
  </article>
}

export default function ConflictPanel({ client, report }: { client: OfflineClient; report: (message: string) => void }) {
  const conflicts = client.conflicts()
  if (!conflicts.length) return null
  return <section className="conflicts" aria-label="Conflitti di sincronizzazione">
    <h2>Conflitti da risolvere ({conflicts.length})</h2>
    <p>Le altre operazioni indipendenti possono continuare a sincronizzarsi. Puoi rinviare la decisione senza perdere la modifica locale.</p>
    {conflicts.map(op => <ConflictCard key={op.id} op={op} client={client} report={report}/>)}
  </section>
}
