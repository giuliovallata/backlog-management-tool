import { useState } from 'react'
import { changeActivityKrs, removeStrategicLink } from './api'
import type { Activity } from './domain'
import { availableCurrentKrs, currentQuarter, type StrategySnapshot } from './strategy'

function KrLabels({ids,strategy}: {ids: Iterable<string>;strategy:StrategySnapshot}) {
  const values=[...ids]
  return values.length ? <div className="kr-labels">{values.map(id=><span className="kr-label" key={id}>{strategy.nodes.find(node=>node.id===id)?.title ?? 'Key Result non disponibile'}</span>)}</div> : null
}

function CurrentKrPicker({strategy,ownerId,selected,toggle,busy,children}: {
  strategy:StrategySnapshot;ownerId:string;selected:Set<string>;toggle:(id:string)=>void;busy:boolean;children?:React.ReactNode
}) {
  const candidates=availableCurrentKrs(strategy,ownerId)
  const {year,quarter}=currentQuarter()
  return <details className="activity-kr-picker">
    <summary>Seleziona Key Result</summary>
    <p>{year} Q{quarter} · {candidates.filter(kr=>selected.has(kr.id)).length} selezionati</p>
    {candidates.length===0 ? <p>Nessun Key Result disponibile nel trimestre corrente.</p> : <div className="activity-kr-list">{candidates.map(kr=>{
      const objective=strategy.nodes.find(node=>node.id===kr.parent_id)?.title ?? 'Objective non disponibile'
      return <label key={kr.id} className="activity-kr-option"><input type="checkbox" aria-label={`Seleziona ${objective} → ${kr.title}`} checked={selected.has(kr.id)} disabled={busy} onChange={()=>toggle(kr.id)}/><span className="activity-kr-name">{kr.title}<small>{objective}</small></span></label>
    })}</div>}
    {children}
  </details>
}

export function NewActivityKrPicker({strategy,ownerId,selected,onChange,busy}: {
  strategy:StrategySnapshot;ownerId:string;selected:Set<string>;onChange:(ids:Set<string>)=>void;busy:boolean
}) {
  return <section className="activity-strategy-links"><h3>Key Results</h3>
    <KrLabels ids={selected} strategy={strategy}/>
    {!selected.size && <p>Nessun Key Result selezionato.</p>}
    <CurrentKrPicker strategy={strategy} ownerId={ownerId} selected={selected} busy={busy} toggle={id=>{
      const next=new Set(selected); if(next.has(id))next.delete(id);else next.add(id);onChange(next)
    }}><p>I collegamenti saranno salvati insieme all’attività.</p></CurrentKrPicker>
  </section>
}

export default function ActivityStrategyLinks({ activity, strategy, refresh, changes, setChanges, formBusy, onBusyChange, inActiveSprint = false }: {
  activity: Activity; strategy: StrategySnapshot; refresh: () => Promise<void>; inActiveSprint?: boolean;
  changes:Map<string,boolean>;setChanges:React.Dispatch<React.SetStateAction<Map<string,boolean>>>;formBusy:boolean;onBusyChange:(value:boolean)=>void
}) {
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const inherited=activity.type==='subtask'
  const ownerActivityId=inherited ? activity.parent_id : activity.id
  const links=strategy.strategicLinks.filter(link=>link.activity_id===ownerActivityId && link.owner_id===activity.owner_id)
    .sort((a,b)=>b.linked_at.localeCompare(a.linked_at)||b.id.localeCompare(a.id))
  const active=new Set(links.filter(link=>!link.removed_at).map(link=>link.kr_id))
  const selected=new Set(active)
  for(const [id,checked] of changes){if(checked)selected.add(id);else selected.delete(id)}
  const candidates=availableCurrentKrs(strategy,activity.owner_id)
  const addIds=[...changes].filter(([id,checked])=>checked && !active.has(id)).map(([id])=>id)
  const removeIds=links.filter(link=>!link.removed_at && changes.get(link.kr_id)===false).map(link=>link.id)
  const count=addIds.length+removeIds.length
  function label(krId:string){
    const kr=strategy.nodes.find(node=>node.id===krId)
    return `${strategy.nodes.find(node=>node.id===kr?.parent_id)?.title ?? 'Objective non disponibile'} → ${kr?.title ?? 'Key Result non disponibile'}`
  }
  function toggle(id:string){
    const checked=!selected.has(id)
    setChanges(previous=>{
      const next=new Map(previous);if(checked===active.has(id))next.delete(id);else next.set(id,checked);return next
    });setError('');setNotice('')
  }
  async function confirm(){
    if(busy||formBusy||!count)return
    if([...changes.keys()].some(id=>!candidates.some(kr=>kr.id===id))){setError('Il trimestre o i Key Result disponibili sono cambiati. Annulla e seleziona di nuovo.');return}
    if(!window.confirm(`Confermare i collegamenti a “${activity.title}”? ${addIds.length} da aggiungere, ${removeIds.length} da rimuovere. Lo storico resterà disponibile; il progresso automatico userà gli eventi successivi ai nuovi collegamenti.`))return
    setBusy(true);onBusyChange(true);setError('');setNotice('')
    try{await changeActivityKrs(activity.id,addIds,removeIds);setChanges(new Map());await refresh();setNotice('Collegamenti salvati localmente; verifica la sincronizzazione.')}
    catch(cause){setError(cause instanceof Error?cause.message:'Aggiornamento dei collegamenti non riuscito')}
    finally{setBusy(false);onBusyChange(false)}
  }
  async function remove(id:string,name:string){
    if(busy||formBusy||!window.confirm(`Rimuovere il collegamento a “${name}”? Lo storico resterà consultabile.`))return
    setBusy(true);onBusyChange(true);setError('');setNotice('')
    try{await removeStrategicLink(id);setChanges(new Map());await refresh();setNotice('Collegamento rimosso localmente; verifica la sincronizzazione.')}
    catch(cause){setError(cause instanceof Error?cause.message:'Rimozione non riuscita')}
    finally{setBusy(false);onBusyChange(false)}
  }
  return <section className="activity-strategy-links"><h3>Key Results</h3>
    {!inherited && !activity.archived_at && inActiveSprint && <p>Puoi collegare o scollegare Key Result anche durante lo Sprint attivo.</p>}
    <KrLabels ids={active} strategy={strategy}/>
    {inherited && <p>I Subtask ereditano i collegamenti della Story; modifica i link nella scheda della Story.</p>}
    {!active.size && <p>Nessun Key Result collegato.</p>}
    {!inherited && !activity.archived_at && <CurrentKrPicker strategy={strategy} ownerId={activity.owner_id} selected={selected} toggle={toggle} busy={busy||formBusy}>
      {changes.size>0 && <p>Conferma qui o salva la scheda per applicare la selezione.</p>}
      {changes.size>0 && <div className="actions">{count>0 && <button type="button" disabled={busy||formBusy} onClick={()=>void confirm()}>Conferma collegamenti ({count})</button>}<button type="button" className="secondary" disabled={busy||formBusy} onClick={()=>{setChanges(new Map());setError('')}}>Annulla selezione</button></div>}
    </CurrentKrPicker>}
    {links.length>0 && <details><summary>Collegamenti e storico ({links.length})</summary><ul>
      {links.map(link=>{
        const kr=strategy.nodes.find(node=>node.id===link.kr_id)
        const editable=!inherited && !activity.archived_at && !link.removed_at && !kr?.archived_at
        return <li key={link.id}><span>{label(link.kr_id)} · {link.removed_at?'rimosso':'attivo'}{inherited && ' · ereditato dalla Story'} · dal {new Date(link.linked_at).toLocaleString('it-IT')}{link.removed_at && ` · rimosso il ${new Date(link.removed_at).toLocaleString('it-IT')}`}</span>
          {editable && <button type="button" className="quiet" disabled={busy || formBusy || changes.size>0} onClick={()=>void remove(link.id,label(link.kr_id))}>Rimuovi</button>}</li>
      })}</ul></details>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert" className="error">{error}</p>}
  </section>
}
