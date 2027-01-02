import ActivityDueDate from './ActivityDueDate'
import { useState, type FormEvent } from 'react'
import type { Activity } from './domain'
import type { TimeSession } from './sprint'
import { archiveStrategicNode, createStrategicNode, removeStrategicLink, restoreStrategicNode, updateStrategicNode, updateStrategicValue } from './api'
import { automaticValue, krProgress, localReviewDate, nextStrategicReview, objectiveProgress, strategicReviewDue, validateNode, type NodeKind, type StrategicNode, type StrategySnapshot } from './strategy'
import type { SyncStatus } from './offline/client'
import StrategyActivityPicker from './StrategyActivityPicker'

type Props = { initialNodeId?: string | null; ownerId: string; strategy: StrategySnapshot; activities: Activity[]; sessions: TimeSession[]; status: SyncStatus;
  refresh: () => Promise<void>; openAssistant: () => void }
const kinds: Record<NodeKind, string> = { values: 'Valori', vision: 'Visione', annual: 'Obiettivo annuale', objective: 'Objective', kr: 'Key Result' }
const child: Record<NodeKind, NodeKind | null> = { values: 'vision', vision: 'annual', annual: 'objective', objective: 'kr', kr: null }
const currentYear = new Date().getUTCFullYear()
const currentQuarter = Math.floor(new Date().getUTCMonth() / 3) + 1
function blank(kind: NodeKind, parent: StrategicNode | null, ownerId: string): StrategicNode {
  const year = kind === 'annual' ? currentYear : parent?.year ?? null
  const quarter = kind === 'objective' ? currentQuarter : kind === 'kr' ? parent?.quarter ?? null : null
  return { id: crypto.randomUUID(), owner_id: ownerId, kind, parent_id: parent?.id ?? null,
    title: kind === 'values' ? 'Valori personali' : '', description: '', year, quarter, horizon: null, expected_result: null,
    metric: kind === 'kr' ? '' : null, unit: kind === 'kr' ? '' : null, baseline: kind === 'kr' ? 0 : null,
    target: kind === 'kr' ? 1 : null, current_value: null, qualitative: null,
    direction: kind === 'kr' ? 'increase' : null, mode: kind === 'kr' ? 'manual' : null, auto_metric: null,
    due_date: kind === 'values' || kind === 'vision' ? localReviewDate() : null, weight: 1, weighted: false, archived_at: null, created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(), sync_version: 1 }
}
function displayProgress(node: StrategicNode, nodes: StrategicNode[]): string {
  if (node.kind === 'kr') {
    const result = krProgress(node)
    return result ? `${result.raw.toFixed(1)}%${result.raw > 100 ? ' · oltre target' : result.raw < 0 ? ' · regressione' : ''}` : 'Non misurato'
  }
  if (node.kind === 'objective') {
    const result = objectiveProgress(node.id, nodes)
    return result.value === null ? 'Dato non disponibile' : `${result.value.toFixed(1)}%${result.complete ? '' : ` · copertura ${result.measured}/${result.total}`}`
  }
  return ''
}

export default function StrategicPanel({ initialNodeId, ownerId, strategy, activities, sessions, status, refresh, openAssistant }: Props) {
  const [openedAt] = useState(() => Date.now())
  const [yearFilter, setYearFilter] = useState(String(currentYear))
  const [quarterFilter, setQuarterFilter] = useState('all')
  const [showArchived, setShowArchived] = useState(false)
  const [expanded, setExpanded] = useState<string[]>(() => strategy.nodes.filter(item => item.kind === "values" && !item.archived_at).map(item => item.id))
  const initialNode = strategy.nodes.find(node => node.id === initialNodeId && node.owner_id === ownerId && !node.archived_at) ?? null
  const [editor, setEditor] = useState<StrategicNode | null>(() => initialNode ? {...initialNode} : null)
  const [original, setOriginal] = useState<StrategicNode | null>(initialNode)
  const [valueText, setValueText] = useState(initialNode?.current_value?.toString() ?? '')
  const [qualitative, setQualitative] = useState(initialNode?.qualitative ?? '')
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState('')
  const nodes = strategy.nodes
  const currentValues = nodes.find(item => item.kind === "values" && item.owner_id === ownerId && !item.archived_at)
  const currentVision = nodes.find(item => item.kind === "vision" && item.owner_id === ownerId && !item.archived_at)
  const dueReviews = [currentValues,currentVision].filter((item): item is StrategicNode => Boolean(item && strategicReviewDue(item)))
  const complete = status.phase === 'online' && status.pending === 0
  const activeLinks = strategy.strategicLinks.filter(item => !item.removed_at)
  function toggle(id: string) { setExpanded(previous => previous.includes(id) ? previous.filter(item => item !== id) : [...previous, id]) }
  function open(node: StrategicNode) { setOriginal(node); setEditor({ ...node }); setValueText(node.current_value?.toString() ?? ''); setQualitative(node.qualitative ?? ''); setLocalError('') }
  function add(kind: NodeKind, parent: StrategicNode | null) { setOriginal(null); setEditor(blank(kind, parent, ownerId)); setValueText(''); setQualitative(''); setLocalError('') }
  function patch(changes: Partial<StrategicNode>) { setEditor(previous => previous ? { ...previous, ...changes } : null) }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!editor) return
    if ((editor.kind === "values" || editor.kind === "vision") && !editor.due_date) { setLocalError("Definisci la data di ultima revisione"); return }
    const message = validateNode(editor, nodes.filter(item => item.id !== editor.id))
    if (message) { setLocalError(message); return }
    if (editor.kind === 'kr' && editor.mode === 'automatic' && (!original || original.mode !== 'automatic' || original.auto_metric !== editor.auto_metric)) {
      const preview = automaticValue(editor, strategy.strategicLinks, activities, sessions, true)
      if (!window.confirm(`Attivare la regola “${editor.auto_metric === 'hours' ? 'ore effettive' : 'attività Done'}” per ${editor.year} Q${editor.quarter}? Anteprima ${preview ?? 'non disponibile'} ${editor.unit ?? ''}${!complete ? ' (provvisoria)' : ''}. Il valore verrà ricalcolato senza ulteriori conferme.`)) return
    }
    setBusy(true); setLocalError('')
    try {
      if (original) {
        const allowed = ['title','description','parent_id','year','quarter','horizon','expected_result','metric','unit','baseline','target','direction','mode','auto_metric','due_date','weight','weighted'] as const
        const fields = Object.fromEntries(allowed.filter(key => original[key] !== editor[key]).map(key => [key, editor[key]]))
        if (Object.keys(fields).length) await updateStrategicNode(editor.id, fields)
      } else {
        const { id: _id, owner_id: _owner, archived_at: _archive, created_at: _created, updated_at: _updated, sync_version: _version, ...fields } = editor
        void [_id, _owner, _archive, _created, _updated, _version]
        const id = await createStrategicNode(fields, ownerId)
        if (editor.kind === "values") setExpanded(previous=>[...previous,id])
      }
      await refresh(); setEditor(null)
    } catch (cause) { setLocalError(cause instanceof Error ? cause.message : 'Salvataggio non riuscito') }
    finally { setBusy(false) }
  }
  async function valueSave() {
    if (!editor || !original) return
    const value = valueText.trim() ? Number(valueText.replace(',', '.')) : null
    if (value !== null && !Number.isFinite(value)) { setLocalError('Valore non valido'); return }
    setBusy(true)
    try { await updateStrategicValue(editor.id, value, qualitative || null); await refresh(); setEditor(null) }
    catch (cause) { setLocalError(cause instanceof Error ? cause.message : 'Aggiornamento non riuscito') }
    finally { setBusy(false) }
  }
  async function archive(restore: boolean) {
    if (!editor || !original) return
    if (!window.confirm(`${restore ? 'Riattivare' : 'Archiviare'} “${editor.title}”? I dati e i collegamenti resteranno nello storico.`)) return
    setBusy(true)
    try { if (restore) await restoreStrategicNode(editor.id); else await archiveStrategicNode(editor.id); await refresh(); setEditor(null) }
    catch (cause) { setLocalError(cause instanceof Error ? cause.message : 'Operazione non riuscita') }
    finally { setBusy(false) }
  }
  async function removeLink(id: string) {
    if (!editor) return
    if (!window.confirm('Rimuovere il collegamento? Resterà consultabile nello storico.')) return
    setBusy(true)
    try { await removeStrategicLink(id); await refresh() }
    catch (cause) { setLocalError(cause instanceof Error ? cause.message : 'Collegamento non riuscito') }
    finally { setBusy(false) }
  }
  function tree(node: StrategicNode, depth: number): React.ReactNode {
    const children = nodes.filter(item => item.parent_id === node.id && (showArchived || !item.archived_at))
    const visible = node.kind === 'values' || node.kind === 'vision' || (yearFilter === 'all' || node.year === Number(yearFilter)) &&
      (quarterFilter === 'all' || node.kind === 'annual' || node.quarter === Number(quarterFilter))
    if (!visible) return null
    const progress = displayProgress(node, nodes)
    const lastValueAt = strategy.strategicUpdates.filter(item => item.node_id === node.id)
      .reduce((latest,item) => item.at > latest ? item.at : latest,node.created_at)
    const stale = node.kind === 'kr' && openedAt - Date.parse(lastValueAt) > 14 * 86400000
    const overdue = node.kind === 'kr' && node.due_date && node.due_date < new Date().toISOString().slice(0, 10) && !krProgress(node)?.reached
    const associated = node.kind === 'kr' ? activeLinks.filter(item => item.kr_id === node.id) : []
    const activityIds = [...new Set(associated.flatMap(link => [link.activity_id, ...activities.filter(item => item.parent_id === link.activity_id).map(item => item.id)]))]
    return <div key={node.id} className="strategy-branch" style={{ marginInlineStart: depth ? 'min(3vw, 1.5rem)' : 0 }}>
      <div className="strategy-node"><button type="button" className="quiet strategy-toggle" aria-label={`${expanded.includes(node.id) ? 'Comprimi' : 'Espandi'} ${node.title}`} aria-expanded={expanded.includes(node.id)} onClick={() => toggle(node.id)}>{expanded.includes(node.id) ? '▾' : '▸'}</button>
        <button type="button" className="strategy-node-open" aria-label={`Apri dettaglio ${node.title}`} onClick={() => open(node)}><small>{kinds[node.kind]}{node.year && ` · ${node.year}`}{node.quarter && ` Q${node.quarter}`}{node.archived_at && ' · Archiviato'}</small><span className="strategy-title" role="heading" aria-level={3}>{node.title}</span>
          {node.kind === 'kr' && <p>{node.metric} · {node.current_value ?? '—'} / {node.target} {node.unit} · {node.mode}</p>}
          {(node.kind === 'values' || node.kind === 'vision') && !node.archived_at && <p className={strategicReviewDue(node) ? 'attention' : undefined}>{strategicReviewDue(node) ? 'Revisione semestrale da effettuare' : 'Prossima revisione: '+new Date(nextStrategicReview(node.due_date)+'T12:00:00').toLocaleDateString('it-IT')}</p>}
          {progress && <p>{progress}</p>}{stale && <p className="attention">Valore non aggiornato da 14 giorni</p>}{overdue && <p className="attention">Scadenza superata</p>}
        </button></div>
      {expanded.includes(node.id) && <div className="strategy-children">{node.description && (node.kind === 'values' ? <p className="values-list">{node.description}</p> : <p>{node.description}</p>)}
        {node.kind === 'annual' && <p>Risultato atteso: {node.expected_result || '—'} · Indicatore annuale: {node.current_value ?? 'non misurato'} {node.unit ?? ''} · Valutazione: {node.qualitative || '—'}</p>}
        {node.kind === 'kr' && <p>Attività correlate: {activityIds.filter(id => activities.find(item => item.id === id)?.status === 'done').length} Done / {activityIds.length} totali{activityIds.length > 0 && ` · ${activityIds.map(id => activities.find(item => item.id === id)?.title).join(', ')}`}</p>}
        {children.map(item => tree(item, depth + 1))}
        {child[node.kind] && !node.archived_at && !(node.kind === 'values' && currentVision) && <button className="quiet" onClick={() => add(child[node.kind] as NodeKind, node)}>+ {kinds[child[node.kind] as NodeKind]}</button>}
      </div>}</div>
  }
  return <main className="content strategy-page"><div className="heading"><div><p className="eyebrow">STRATEGIA PERSONALE</p><h1>Obiettivi</h1><p>Valori, visione, risultati annuali, OKR trimestrali e lavoro collegato.</p></div><button onClick={openAssistant}>Assistente AI</button></div>
    {status.phase === 'offline' && <p role="status">Offline: modifiche locali e valori automatici provvisori.</p>}
    {status.phase === 'error' && <p role="alert">Errore di sincronizzazione. Controlla l’indicatore e riprova.</p>}
    {status.phase === 'conflict' && <p role="alert">Conflitti strategici da risolvere prima di considerare definitivi i risultati.</p>}
    <div className="strategy-filters"><label>Anno<select value={yearFilter} onChange={event => setYearFilter(event.target.value)}><option value="all">Tutti</option>{[...new Set([currentYear,...nodes.map(item => item.year).filter((value): value is number => value !== null)])].sort((a,b) => b-a).map(year => <option key={year} value={year}>{year}</option>)}</select></label>
      <label>Trimestre<select value={quarterFilter} onChange={event => setQuarterFilter(event.target.value)}><option value="all">Tutti</option>{[1,2,3,4].map(quarter => <option key={quarter} value={quarter}>Q{quarter}</option>)}</select></label>
      <label><input type="checkbox" checked={showArchived} onChange={event => setShowArchived(event.target.checked)}/> Includi archiviati</label></div>
    {dueReviews.length > 0 && <div className="warning" role="status"><strong>Revisione semestrale</strong> {dueReviews.map(node => <button key={node.id} type="button" className="quiet" onClick={()=>open(node)}>Rivedi {node.kind === 'values' ? 'i valori' : 'la visione'}</button>)}</div>}
    {!currentValues && <button onClick={() => add('values', null)}>+ Definisci valori</button>}
    {!currentVision && <button onClick={() => add('vision', currentValues ?? null)}>+ Definisci visione</button>}
    {nodes.length === 0 && <div className="empty"><h2>Nessun obiettivo</h2><p>Definisci i valori personali e la visione per iniziare.</p></div>}
    {nodes.filter(item => (item.kind === 'values' || item.kind === 'vision' && !item.parent_id) && (showArchived || !item.archived_at)).map(item => tree(item, 0))}
    {editor && <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget) setEditor(null) }}><section className="sheet strategy-sheet" role="dialog" aria-modal="true" aria-label={`${original ? 'Modifica' : 'Crea'} ${kinds[editor.kind]}`}>
      <header className="sheet-header"><h2>{kinds[editor.kind]}</h2><button className="quiet" aria-label="Chiudi" onClick={() => setEditor(null)}>✕</button></header>
      <form className="form" onSubmit={save}>{editor.kind !== "values" && <label>Titolo *<input required maxLength={200} disabled={Boolean(editor.archived_at)} value={editor.title} onChange={event => patch({ title: event.target.value })}/></label>}
        <label>{editor.kind === "values" ? "Lista dei valori personali *" : "Descrizione"}<textarea required={editor.kind === "values"} maxLength={5000} rows={editor.kind === "values" ? 7 : 3} disabled={Boolean(editor.archived_at)} value={editor.description} onChange={event => patch({ description: event.target.value })}/></label>
        {editor.kind !== 'vision' && editor.kind !== 'values' && <label>{editor.kind === 'annual' ? 'Visione' : editor.kind === 'objective' ? 'Obiettivo annuale' : 'Objective'} *<select required disabled={Boolean(editor.archived_at)} value={editor.parent_id ?? ''} onChange={event => {
          const parent=nodes.find(item => item.id === event.target.value)
          patch({ parent_id: parent?.id ?? null,
            ...(editor.kind === 'objective' || editor.kind === 'kr' ? { year: parent?.year ?? null } : {}),
            ...(editor.kind === 'kr' ? { quarter: parent?.quarter ?? null } : {}) })
        }}><option value="">Seleziona</option>{nodes.filter(item => !item.archived_at && item.kind === (editor.kind === 'annual' ? 'vision' : editor.kind === 'objective' ? 'annual' : 'objective')).map(item => <option key={item.id} value={item.id}>{item.title}{item.year ? ` · ${item.year}${item.quarter ? ` Q${item.quarter}` : ''}` : ''}</option>)}</select></label>}
      {editor.kind === 'kr' && <section className="strategy-extra linked-activities"><h3>Attività collegate</h3>{!original && <p>Salva il Key Result per collegare le attività.</p>}{original && <><ul>{strategy.strategicLinks.filter(item => item.kr_id === editor.id).map(item => <li key={item.id}>{activities.find(activity => activity.id === item.activity_id)?.title ?? 'Attività'}{activities.find(activity => activity.id === item.activity_id)?.due_date && <> · <ActivityDueDate date={activities.find(activity => activity.id === item.activity_id)?.due_date}/></>} · {item.removed_at ? 'rimosso' : 'attivo'} · dal {new Date(item.linked_at).toLocaleString('it-IT')} {!item.removed_at && !editor.archived_at && !activities.find(activity => activity.id === item.activity_id)?.archived_at && <button type="button" className="quiet" disabled={busy} onClick={() => void removeLink(item.id)}>Rimuovi</button>}</li>)}</ul>
        {!editor.archived_at && <StrategyActivityPicker key={editor.id} kr={editor} activities={activities} links={strategy.strategicLinks} refresh={refresh}/>}</>}</section>}
        {(editor.kind === 'values' || editor.kind === 'vision') && <section className="strategy-extra"><h3>Revisione semestrale</h3><label>Data ultima revisione *<input type="date" required max={localReviewDate()} disabled={Boolean(editor.archived_at)} value={editor.due_date ?? ''} onChange={event=>patch({due_date:event.target.value||null})}/></label>
          <p>Prossima revisione: {nextStrategicReview(editor.due_date) ? new Date(nextStrategicReview(editor.due_date)+'T12:00:00').toLocaleDateString('it-IT') : 'da definire'}</p>
          {!editor.archived_at && <button type="button" className="secondary" onClick={()=>patch({due_date:localReviewDate()})}>Conferma revisione oggi</button>}</section>}
        {editor.kind === 'vision' && <label>Orizzonte facoltativo<input disabled={Boolean(editor.archived_at)} value={editor.horizon ?? ''} onChange={event => patch({ horizon: event.target.value || null })}/></label>}
        {editor.kind === 'annual' && <><label>Anno<input type="number" min="2000" max="2200" disabled={Boolean(editor.archived_at)} value={editor.year ?? ''} onChange={event => patch({ year: Number(event.target.value) })}/></label><label>Risultato atteso<textarea disabled={Boolean(editor.archived_at)} value={editor.expected_result ?? ''} onChange={event => patch({ expected_result: event.target.value || null })}/></label></>}
        {editor.kind === 'objective' && <><p>Anno {editor.year}</p><label>Trimestre<select disabled={Boolean(editor.archived_at)} value={editor.quarter ?? currentQuarter} onChange={event => patch({ quarter: Number(event.target.value) })}>{[1,2,3,4].map(quarter => <option key={quarter} value={quarter}>Q{quarter}</option>)}</select></label><label><input type="checkbox" disabled={Boolean(editor.archived_at)} checked={editor.weighted} onChange={event => patch({ weighted: event.target.checked })}/> Media ponderata dei KR</label></>}
        {editor.kind === 'kr' && <><p>Anno {editor.year} · Q{editor.quarter}</p><label>Direzione<select disabled={Boolean(editor.archived_at)} value={editor.direction ?? 'increase'} onChange={event => patch({ direction: event.target.value as StrategicNode['direction'], ...(event.target.value === 'binary' ? { baseline: 0, target: 1, current_value: null } : {}) })}><option value="increase">Crescente</option><option value="decrease">Decrescente</option><option value="binary">Binario</option></select></label>
          <label>Modalità<select disabled={Boolean(editor.archived_at)} value={editor.mode ?? 'manual'} onChange={event => patch({ mode: event.target.value as StrategicNode['mode'], auto_metric: event.target.value === 'automatic' ? 'hours' : null, current_value: null })}><option value="manual">Manuale</option><option value="conversational">Conversazionale</option><option value="automatic">Automatica</option></select></label>
          {editor.mode === 'automatic' && <><label>Regola<select disabled={Boolean(editor.archived_at)} value={editor.auto_metric ?? 'hours'} onChange={event => patch({ auto_metric: event.target.value as StrategicNode['auto_metric'] })}><option value="hours">Ore effettive</option><option value="done_count">Attività Done</option></select></label><p>Periodo: trimestre {editor.year} Q{editor.quarter}; attività collegate dopo il collegamento. Valore in anteprima: {automaticValue(editor, strategy.strategicLinks, activities, sessions, true) ?? 'non disponibile'} {editor.unit ?? ''}{!complete && ' · provvisorio finché la sincronizzazione non è completa'}</p></>}
          <label>Peso positivo<input type="number" min="0.01" step="any" disabled={Boolean(editor.archived_at)} value={editor.weight} onChange={event => patch({ weight: Number(event.target.value) })}/></label>
          <label>Scadenza<input type="date" disabled={Boolean(editor.archived_at)} value={editor.due_date ?? ''} onChange={event => patch({ due_date: event.target.value || null })}/></label></>}
        {(editor.kind === 'annual' || editor.kind === 'kr') && <><div className="form-grid"><label>Metrica {editor.kind === 'kr' && '*'}<input required={editor.kind === 'kr'} disabled={Boolean(editor.archived_at)} value={editor.metric ?? ''} onChange={event => patch({ metric: event.target.value || null })}/></label><label>Unità {editor.kind === 'kr' && '*'}<input required={editor.kind === 'kr'} disabled={Boolean(editor.archived_at)} value={editor.unit ?? ''} onChange={event => patch({ unit: event.target.value || null })}/></label></div>
          {editor.metric && <div className="form-grid"><label>Baseline<input type="number" step="any" disabled={Boolean(editor.archived_at) || editor.direction === 'binary'} value={editor.baseline ?? ''} onChange={event => patch({ baseline: event.target.value ? Number(event.target.value) : null })}/></label><label>Target<input type="number" step="any" disabled={Boolean(editor.archived_at) || editor.direction === 'binary'} value={editor.target ?? ''} onChange={event => patch({ target: event.target.value ? Number(event.target.value) : null })}/></label></div>}</>}
        {localError && <p role="alert" className="error">{localError}</p>}
        {!editor.archived_at && <div className="actions"><button type="button" className="secondary" onClick={() => setEditor(null)}>Annulla</button><button disabled={busy}>{busy ? 'Salvataggio…' : 'Salva'}</button></div>}
      </form>
      {original && (editor.kind === 'annual' || editor.kind === 'kr') && <section className="form strategy-extra"><h3>Misurazione</h3>
        {editor.kind === 'kr' && editor.mode === 'automatic' ? <p>Valore derivato dai dati confermati: {automaticValue(editor, strategy.strategicLinks, activities, sessions, complete) ?? 'non disponibile'} {editor.unit ?? ''}</p> : editor.kind === 'kr' && editor.mode === 'conversational' ? <p>Il valore conversazionale richiede una proposta confermata. <button className="quiet" onClick={() => { setEditor(null); openAssistant() }}>Apri assistente</button></p> : <><label>Valore corrente<input type="text" inputMode="decimal" disabled={Boolean(editor.archived_at)} value={valueText} onChange={event => setValueText(event.target.value)}/></label><label>Valutazione qualitativa<textarea disabled={Boolean(editor.archived_at)} value={qualitative} onChange={event => setQualitative(event.target.value)}/></label>{!editor.archived_at && <button disabled={busy} onClick={() => void valueSave()}>Registra valore</button>}</>}
        <details><summary>Storico valori ({strategy.strategicUpdates.filter(item => item.node_id === editor.id).length})</summary><ul>{strategy.strategicUpdates.filter(item => item.node_id === editor.id).sort((a,b) => a.at.localeCompare(b.at)).map(item => <li key={item.id}>{new Date(item.at).toLocaleString('it-IT')} · {item.origin}: {item.value ?? '—'} {item.qualitative ?? ''}</li>)}</ul></details></section>}
      {original && <section className="form strategy-extra"><details><summary>Storico modifiche ({strategy.strategicChanges?.filter(item => item.node_id === editor.id).length ?? 0})</summary><ul>{strategy.strategicChanges?.filter(item => item.node_id === editor.id).sort((a,b) => a.at.localeCompare(b.at)).map(item => <li key={item.id}>{new Date(item.at).toLocaleString('it-IT')} · {item.before_data ? Object.keys(item.after_data).filter(key => !['sync_version','updated_at'].includes(key) && JSON.stringify(item.after_data[key as keyof StrategicNode]) !== JSON.stringify(item.before_data?.[key as keyof StrategicNode])).join(', ') || 'Modifica' : 'Creazione'}</li>)}</ul></details></section>}
      {original && <div className="form actions">{editor.archived_at ? <button className="secondary" disabled={busy} onClick={() => void archive(true)}>Riattiva</button> : <button className="danger secondary" disabled={busy} onClick={() => void archive(false)}>Archivia</button>}</div>}
    </section></div>}
  </main>
}
