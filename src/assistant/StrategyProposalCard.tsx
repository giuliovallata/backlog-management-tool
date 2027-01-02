import { useState } from 'react'
import type { Snapshot } from '../offline/model'
import { automaticValue, validateNode, type StrategicNode } from '../strategy'
import type { ProposedStrategy } from './contracts'

type Props={action: ProposedStrategy; snapshot: Snapshot; busy: boolean; stale: boolean; offline: boolean;
  complete: boolean;
  onConfirm: (action: ProposedStrategy) => void; onReject: () => void}
const kinds={values:'Valori',vision:'Visione',annual:'Obiettivo annuale',objective:'Objective',kr:'Key Result'} as const
const labels: Record<string,string>={title:'Titolo',description:'Descrizione',parent_id:'Obiettivo padre',year:'Anno',quarter:'Trimestre',
  horizon:'Orizzonte',expected_result:'Risultato atteso',metric:'Metrica',unit:'Unità',baseline:'Baseline',target:'Target',
  direction:'Direzione',mode:'Modalità',auto_metric:'Regola automatica',due_date:'Scadenza',weight:'Peso',weighted:'Media ponderata'}
const createFields: Record<StrategicNode['kind'],string[]>={
  values:['description','due_date'],
  vision:['title','description','horizon'],
  annual:['parent_id','title','description','year','expected_result','metric','unit','baseline','target'],
  objective:['parent_id','title','description','quarter','weighted'],
  kr:['parent_id','title','description','metric','unit','baseline','target','direction','mode','auto_metric','weight','due_date']
}
const numeric=new Set(['year','quarter','baseline','target','weight'])
const optionalNumeric=new Set(['baseline','target'])
const options: Record<string,Array<[string,string]>>={
  direction:[['increase','Crescente'],['decrease','Decrescente'],['binary','Binaria']],
  mode:[['manual','Manuale'],['conversational','Conversazionale'],['automatic','Automatica']],
  auto_metric:[['hours','Ore effettive'],['done_count','Attività Done']],
  quarter:[[1,'Q1'],[2,'Q2'],[3,'Q3'],[4,'Q4']].map(([value,label])=>[String(value),String(label)])
}
const number=(value: number): string => new Intl.NumberFormat('it-IT',{maximumFractionDigits:6}).format(value)
function display(key: string,value: unknown,unit?: string|null): string {
  if (value===null || value===undefined || value==='') return '—'
  if (key==='weighted') return value ? 'Sì' : 'No'
  if (key==='quarter') return `Q${value}`
  if (key==='due_date') {
    const date=new Date(`${value}T00:00:00Z`)
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value)) && !Number.isNaN(date.getTime()) && date.toISOString().slice(0,10)===value ?
      new Intl.DateTimeFormat('it-IT',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(date) : 'Data non valida'
  }
  if (options[key]) return options[key].find(([id])=>id===String(value))?.[1] ?? '—'
  if (numeric.has(key) && typeof value==='string' && /^-?\d+(?:[.,]\d+)?$/.test(value)) value=Number(value.replace(',','.'))
  if (typeof value==='number') return `${number(value)}${['baseline','target'].includes(key) && unit ? ` ${unit}` : ''}`
  return String(value)
}
function parseNumber(value: unknown,optional: boolean): number|null {
  const raw=String(value ?? '').trim()
  if (!raw && optional) return null
  if (!/^-?\d+(?:[.,]\d+)?$/.test(raw)) throw new Error('Inserisci un numero valido')
  const parsed=Number(raw.replace(',','.'))
  if (!Number.isFinite(parsed)) throw new Error('Inserisci un numero valido')
  return parsed
}
function nodePath(node: StrategicNode, nodes: StrategicNode[]): string {
  const parts=[node.title]
  let parent=nodes.find(item=>item.id===node.parent_id)
  while (parent && parts.length<4) { parts.unshift(parent.title); parent=nodes.find(item=>item.id===parent?.parent_id) }
  return parts.join(' → ')
}
function initial(action: ProposedStrategy): Record<string,unknown> {
  if (action.operation==='create') return {...action.node}
  if (action.operation==='update') return {...action.fields,
    ...(action.fields?.mode==='automatic' && action.fields.auto_metric===undefined ? {auto_metric:'hours'} : {}),
    ...(action.fields?.direction==='binary' ? {baseline:0,target:1} : {})}
  if (action.operation==='value') return {value:action.value,qualitative:action.qualitative}
  return {}
}

export default function StrategyProposalCard({action,snapshot,busy,stale,offline,complete,onConfirm,onReject}: Props) {
  const [form,setForm]=useState<Record<string,unknown>>(()=>initial(action))
  const [error,setError]=useState('')
  const nodes=snapshot.strategy?.nodes ?? []
  const current=action.operation==='create' ? action.node : nodes.find(item=>item.id===action.nodeId && !item.archived_at)
  const title=action.operation==='create' ? `Crea ${current ? kinds[current.kind] : 'elemento'}` :
    action.operation==='update' ? `Modifica ${current ? kinds[current.kind] : 'elemento'}` :
      action.operation==='value' ? 'Aggiorna valore' : action.linkAction==='add' ? 'Collega attività' : 'Rimuovi collegamento'
  const fields=action.operation==='create' && current ? createFields[current.kind] : action.operation==='update' ?
    Object.keys(action.fields ?? {}).filter(key=>key in labels && !(current?.kind==='objective' && key==='year') &&
      !(current?.kind==='kr' && (key==='year' || key==='quarter'))) : []
  if (current?.kind==='kr' && action.operation==='update') {
    if (form.mode==='automatic' && fields.includes('mode') && !fields.includes('auto_metric')) fields.push('auto_metric')
    if (fields.includes('direction') && form.direction==='binary') for (const key of ['baseline','target']) if (!fields.includes(key)) fields.push(key)
  }
  const shownFields=fields.filter(key=>key!=='auto_metric' || (form.mode ?? current?.mode)==='automatic')
  const parentKind=current?.kind==='annual' ? 'vision' : current?.kind==='objective' ? 'annual' : 'objective'
  const parentCandidates=nodes.filter(item=>item.kind===parentKind && !item.archived_at)
  const parent=nodes.find(item=>item.id===(form.parent_id ?? current?.parent_id))
  const period=current?.kind==='annual' ? `Anno ${form.year ?? current.year ?? '—'}` :
    current?.kind==='objective' || current?.kind==='kr' ? `${parent?.year ?? current.year ?? '—'} · Q${current.kind==='kr' ? parent?.quarter ?? current.quarter ?? '—' : form.quarter ?? current.quarter ?? '—'}` : null
  const activity=action.operation==='link' ? snapshot.activities.find(item=>item.id===action.activityId && !item.archived_at) : null
  const linked=action.operation==='link' ? snapshot.strategy?.strategicLinks.find(item=>
    item.kr_id===action.nodeId && item.activity_id===action.activityId && !item.removed_at) : null
  const previousPeriod=current?.kind==='annual' ? `Anno ${current.year ?? '—'}` :
    current?.kind==='objective' || current?.kind==='kr' ? `${current.year ?? '—'} · Q${current.quarter ?? '—'}` : null
  function patch(key:string,value:unknown) {
    setError('')
    setForm(previous=>{
      const next={...previous,[key]:value}
      if (key==='direction' && value==='binary') { next.baseline=0; next.target=1 }
      if (key==='mode') next.auto_metric=value==='automatic' ? previous.auto_metric ?? 'hours' : null
      return next
    })
  }
  function control(key:string) {
    const value=form[key]
    if (key==='parent_id') return <select value={String(value ?? current?.parent_id ?? '')} onChange={event=>patch(key,event.target.value)}>
      <option value="">Seleziona</option>{parentCandidates.map(item=><option key={item.id} value={item.id}>{item.title}{item.year ? ` · ${item.year}${item.quarter ? ` Q${item.quarter}` : ''}` : ''}</option>)}
    </select>
    if (key==='weighted') return <input type="checkbox" checked={Boolean(value)} onChange={event=>patch(key,event.target.checked)}/>
    if (options[key]) return <select value={String(value ?? '')} onChange={event=>patch(key,key==='quarter' ? Number(event.target.value) : event.target.value)}>
      {options[key].map(([id,name])=><option value={id} key={id}>{name}</option>)}
    </select>
    if (key==='description' || key==='expected_result') return <textarea rows={3} maxLength={5000} value={String(value ?? '')} onChange={event=>patch(key,event.target.value)}/>
    return <input type={key==='due_date' ? 'date' : 'text'} inputMode={numeric.has(key) ? 'decimal' : undefined}
      maxLength={numeric.has(key) ? 24 : key==='title' ? 200 : undefined} value={String(value ?? '')} onChange={event=>patch(key,event.target.value)}/>
  }
  function confirm() {
    setError('')
    try {
      if (action.operation==='create' || action.operation==='update') {
        if (!current) throw new Error('Obiettivo non disponibile: chiedi una nuova proposta')
        const changes: Record<string,unknown>={}
        for (const key of shownFields) changes[key]=numeric.has(key) ? parseNumber(form[key],optionalNumeric.has(key)) :
          key==='weighted' ? Boolean(form[key]) : key==='parent_id' || key==='horizon' || key==='expected_result' || key==='metric' || key==='unit' || key==='due_date' || key==='auto_metric' ? form[key] || null : form[key]
        if (current.kind==='objective' || current.kind==='kr') {
          const chosen=nodes.find(item=>item.id===(changes.parent_id ?? current.parent_id))
          if (chosen && (action.operation==='create' || changes.parent_id && changes.parent_id!==current.parent_id)) {
            changes.year=chosen.year; if (current.kind==='kr') changes.quarter=chosen.quarter
          }
        }
        if (current.kind==='kr' && changes.direction==='binary') { changes.baseline=0; changes.target=1 }
        if (current.kind==='kr' && 'mode' in changes) changes.auto_metric=changes.mode==='automatic' ? changes.auto_metric ?? 'hours' : null
        const candidate={...current,...changes} as StrategicNode
        if (candidate.due_date && display('due_date',candidate.due_date)==='Data non valida') throw new Error('Scadenza non valida')
        if (action.operation==='update' && (candidate.year!==current.year || candidate.quarter!==current.quarter) &&
          nodes.some(item=>item.parent_id===current.id)) throw new Error('Modifica prima il periodo dei discendenti')
        const issue=validateNode(candidate,nodes.filter(item=>item.id!==current.id))
        if (issue) throw new Error(issue)
        const activates=candidate.kind==='kr' && candidate.mode==='automatic' &&
          (action.operation==='create' || current.mode!=='automatic' || current.auto_metric!==candidate.auto_metric)
        if (activates) {
          const preview=automaticValue(candidate,snapshot.strategy?.strategicLinks ?? [],snapshot.activities,snapshot.sessions,complete)
          if (!window.confirm(`Attivare la regola “${candidate.auto_metric==='hours' ? 'Ore effettive' : 'Attività Done'}” per ${period}? Anteprima: ${preview===null ? 'non disponibile' : `${number(preview)} ${candidate.unit ?? ''}`}${complete ? '' : ' (dati locali provvisori)'}. I ricalcoli successivi non richiedono conferma.`)) return
        }
        onConfirm(action.operation==='create' ? {...action,node:candidate} : {...action,fields:changes as Partial<StrategicNode>})
        return
      }
      if (action.operation==='value') {
        if (!current || !['annual','kr'].includes(current.kind) || current.kind==='kr' && current.mode==='automatic') throw new Error('Valore non modificabile')
        const value=parseNumber(form.value,true)
        if (current.direction==='binary' && value!==null && value!==0 && value!==1) throw new Error('Il KR binario accetta solo 0 o 1')
        onConfirm({...action,value,qualitative:String(form.qualitative ?? '').trim() || null})
        return
      }
      if (!current || current.kind!=='kr' || !activity || activity.type==='subtask' || action.linkAction==='remove' && !linked || action.linkAction==='add' && linked)
        throw new Error('Collegamento non disponibile: chiedi una nuova proposta')
      onConfirm(action)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Proposta non valida') }
  }
  return <div className="strategy-proposal-card">
    <h3>{title}: {current?.title ?? 'Obiettivo non disponibile'}</h3>
    {current && <p><strong>Percorso:</strong> {nodePath(current,nodes)}</p>}
    {period && <p><strong>Periodo:</strong> {action.operation==='update' && previousPeriod!==period ? `${previousPeriod} → ${period}` : period}</p>}
    {action.operation==='create' && current && <p>Il nuovo elemento sarà aggiunto alla gerarchia indicata. Nessun valore corrente viene registrato automaticamente.</p>}
    {action.operation==='update' && current && <p>Verifica i valori prima di applicare la modifica. I risultati storici restano consultabili.</p>}
    {(action.operation==='create' || action.operation==='update') && current && <div className="strategy-proposal-fields">{shownFields.map(key=><div className="strategy-proposal-field" key={key}>
      {action.operation==='update' && <p>{labels[key]}: <strong>{key==='parent_id' ? nodes.find(item=>item.id===current.parent_id)?.title ?? '—' : display(key,current[key as keyof StrategicNode],current.unit)}</strong> → <strong>{key==='parent_id' ? nodes.find(item=>item.id===form[key])?.title ?? '—' : display(key,form[key],String(form.unit ?? current.unit ?? ''))}</strong></p>}
      <label>{labels[key]}{control(key)}</label>
    </div>)}</div>}
    {(action.operation==='create' || action.operation==='update') && current?.kind==='kr' && form.mode==='automatic' && <p>La regola userà {display('auto_metric',form.auto_metric ?? current.auto_metric)} nel trimestre indicato, solo per attività collegate e dati confermati. L’attivazione richiede un’ulteriore conferma.</p>}
    {action.operation==='value' && current && <div className="strategy-proposal-fields">
      <p>Valore corrente: {display('baseline',current.current_value,current.unit)} → {display('target',form.value,current.unit)}</p>
      <p>Target: {display('target',current.target,current.unit)} · Periodo: {period ?? 'non applicabile'}</p>
      <label>Nuovo valore<input type="text" inputMode="decimal" value={String(form.value ?? '')} onChange={event=>patch('value',event.target.value)}/></label>
      <label>Valutazione qualitativa<textarea rows={3} value={String(form.qualitative ?? '')} onChange={event=>patch('qualitative',event.target.value)}/></label>
    </div>}
    {action.operation==='link' && <p>{action.linkAction==='add' ? 'Aggiungere' : 'Rimuovere'} il collegamento tra <strong>{current?.title ?? 'Key Result non disponibile'}</strong> e <strong>{activity?.title ?? 'attività non disponibile'}</strong>. Stato, priorità, stime e Sprint non cambiano.</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {stale && <p role="alert">La proposta è obsoleta o in conflitto. Chiedi una nuova proposta.</p>}
    <div className="actions"><button type="button" className="secondary" onClick={onReject}>Rifiuta</button>
      <button type="button" disabled={busy || stale || offline || !current} onClick={confirm}>{busy ? 'Applicazione…' : 'Conferma proposta'}</button></div>
  </div>
}
