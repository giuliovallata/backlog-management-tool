import { useEffect, useRef, useState, type FormEvent } from 'react'
import { addStrategicLink, createActivity, createStrategicNode, offlineClient, removeStrategicLink, saveActivity, transitionActivity, updateStrategicNode, updateStrategicValue } from '../api'
import { formatEstimateMinutes, formatStoryPoints, parseEstimatedDuration, parseStoryPoints, priorities, priorityLabels, validateActivity, type ActivityInput, type Priority } from '../domain'
import type { Snapshot } from '../offline/model'
import type { SyncStatus } from '../offline/client'
import { askAssistant, fetchUsage, transcribe } from './client'
import { encodePcmWav } from './audio'
import type { AssistantTurn, ChatLine, Proposal, ProposedAction, UsageStatus } from './contracts'
import { validateNode } from '../strategy'
import StrategyProposalCard from './StrategyProposalCard'
import DailyFocus from '../DailyFocus'

type Props = { open: boolean; onClose: () => void; ownerId: string; snapshot: Snapshot;
  syncStatus: SyncStatus; refresh: () => Promise<void>; onWorkingChange: (working: boolean) => void }
type Progress = { proposalId: string; rootId: string; childIds: string[]; done: Set<string> }
const money = (micro: number) => new Intl.NumberFormat('it-IT', { style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:4 }).format(micro/1_000_000)
function proposalTitle(action: ProposedAction): string { return action.kind==='create' ? 'Crea attività' : action.kind==='update' ? 'Modifica attività' : action.kind==='status' ? 'Cambia stato' : 'Gestione strategica' }
function fieldLabel(key: string): string { return ({ title:'Titolo',description:'Descrizione',priority:'Priorità',estimate_points:'Stima SP',estimate_minutes:'Stima minuti',due_date:'Scadenza' } as Record<string,string>)[key] ?? key }
export default function AssistantPanel({ open,onClose,ownerId,snapshot,syncStatus,refresh,onWorkingChange }: Props) {
  const [lines,setLines] = useState<ChatLine[]>([])
  const [input,setInput] = useState('')
  const [focusRequest,setFocusRequest] = useState('')
  const [proposal,setProposal] = useState<Proposal|null>(null)
  const [draft,setDraft] = useState<Proposal|null>(null)
  const [selected,setSelected] = useState<boolean[]>([])
  const [rootEstimate,setRootEstimate] = useState('')
  const [childEstimates,setChildEstimates] = useState<string[]>([])
  const [updateEstimate,setUpdateEstimate] = useState('')
  const [usage,setUsage] = useState<UsageStatus|null>(null)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [audioState,setAudioState] = useState<'idle'|'recording'|'transcribing'>('idle')
  const [outcomes,setOutcomes] = useState<Record<string,string>>({})
  const request = useRef<AbortController|null>(null)
  const stream = useRef<MediaStream|null>(null)
  const context = useRef<AudioContext|null>(null)
  const source = useRef<MediaStreamAudioSourceNode|null>(null)
  const processor = useRef<ScriptProcessorNode|null>(null)
  const chunks = useRef<Float32Array[]>([])
  const samples = useRef(0)
  const captureGeneration = useRef(0)
  const timer = useRef<number|null>(null)
  const applying = useRef(false)
  const progress = useRef<Progress|null>(null)
  const offline = syncStatus.phase==='offline' || !navigator.onLine
  const budgetBlocked = Boolean(usage && (!usage.enabled || usage.remainingMicrousd <= 0))
  const working = busy || audioState!=='idle' || Boolean(proposal)
  useEffect(() => onWorkingChange(working), [working,onWorkingChange])
  useEffect(() => {
    if (!open || offline) return
    void fetchUsage().then(setUsage).catch(() => setUsage(null))
  }, [open,offline])
  useEffect(() => () => {
    captureGeneration.current++
    request.current?.abort()
    if (timer.current) window.clearTimeout(timer.current)
    source.current?.disconnect(); processor.current?.disconnect()
    stream.current?.getTracks().forEach(track => track.stop())
    void context.current?.close()
  }, [])
  const stale = Boolean(proposal?.base.some(base => (snapshot.activities.find(item => item.id===base.id)?.sync_version ?? snapshot.strategy?.nodes.find(item => item.id===base.id)?.sync_version) !== base.version ||
    offlineClient?.conflicts().some(op => JSON.stringify(op.data).includes(base.id))))

  function stopAudio(cancel: boolean) {
    captureGeneration.current++
    if (timer.current) { window.clearTimeout(timer.current); timer.current=null }
    source.current?.disconnect(); source.current=null
    if (processor.current) { processor.current.onaudioprocess=null; processor.current.disconnect(); processor.current=null }
    stream.current?.getTracks().forEach(track => track.stop())
    stream.current=null
    const rate=context.current?.sampleRate ?? 0
    void context.current?.close(); context.current=null
    const recorded=chunks.current; chunks.current=[]; samples.current=0
    if (cancel) { setAudioState('idle'); return }
    try {
      const audio=encodePcmWav(recorded,rate)
      setAudioState('transcribing')
      const controller=new AbortController(); request.current=controller
      void transcribe(audio,controller.signal).then(text => { setInput(text); setError('Trascrizione pronta: puoi correggerla prima di inviarla.') })
        .catch(cause => setError(cause instanceof Error ? cause.message : 'Trascrizione non riuscita'))
        .finally(() => { request.current=null; setAudioState('idle'); void fetchUsage().then(setUsage).catch(() => undefined) })
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Registrazione non valida'); setAudioState('idle') }
  }
  async function startAudio() {
    if (offline || busy) return
    const generation=++captureGeneration.current
    setError('')
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) throw new Error('Registrazione non disponibile; usa il testo')
      const media=await navigator.mediaDevices.getUserMedia({ audio:{channelCount:1,echoCancellation:true,noiseSuppression:true} })
      if (generation!==captureGeneration.current) { media.getTracks().forEach(track => track.stop()); return }
      stream.current=media
      const audioContext=new AudioContext(); context.current=audioContext
      const input=audioContext.createMediaStreamSource(media); source.current=input
      const capture=audioContext.createScriptProcessor(4096,1,1); processor.current=capture
      chunks.current=[]; samples.current=0
      capture.onaudioprocess=event => {
        const chunk=new Float32Array(event.inputBuffer.getChannelData(0))
        event.outputBuffer.getChannelData(0).fill(0)
        chunks.current.push(chunk); samples.current+=chunk.length
        if (samples.current/audioContext.sampleRate>20) { stopAudio(true); setError('Audio oltre 20 secondi; usa il testo') }
      }
      input.connect(capture); capture.connect(audioContext.destination)
      await audioContext.resume()
      if (generation!==captureGeneration.current) return
      setAudioState('recording')
      timer.current=window.setTimeout(() => stopAudio(false),19500)
    } catch (cause) {
      if (generation===captureGeneration.current) { stopAudio(true); setError(cause instanceof Error ? cause.message : 'Microfono non disponibile') }
    }
  }
  async function send(event: FormEvent) {
    event.preventDefault()
    const text=input.trim()
    if (!text || busy || offline) return
    if (/\b(cosa (?:posso|devo) fare|prossima attivit[aà]|daily focus|su cosa (?:lavoro|lavorare))\b/i.test(text)) {
      setFocusRequest(`${text} ${Date.now()}`)
      setLines(previous => [...previous,{ role:'user' as const,text },{ role:'assistant' as const,text:'Indica o verifica la durata e consulta la proposta Daily Focus.' }].slice(-12))
      setInput('')
      return
    }
    const controller=new AbortController(); request.current=controller
    setBusy(true); setError('')
    try {
      const turn: AssistantTurn = await askAssistant(text,lines.slice(-6),controller.signal)
      setLines(previous => [...previous,{ role:'user' as const,text },{ role:'assistant' as const,text:turn.text }].slice(-12))
      setInput('')
      if (turn.kind==='proposal') {
        setProposal(turn.proposal); setDraft(structuredClone(turn.proposal))
        setSelected(turn.proposal.action.kind==='create' ? turn.proposal.action.children.map(() => true) : [])
        if (turn.proposal.action.kind==='create') {
          const root=turn.proposal.action.root
          setRootEstimate(root.type==='story' ? formatStoryPoints(root.estimate_points) : formatEstimateMinutes(root.estimate_minutes))
          setChildEstimates(turn.proposal.action.children.map(child => formatEstimateMinutes(child.estimate_minutes)))
        } else if (turn.proposal.action.kind==='update') {
          const fields=turn.proposal.action.fields
          setUpdateEstimate(fields.estimate_points!==undefined ? formatStoryPoints(fields.estimate_points) : formatEstimateMinutes(fields.estimate_minutes ?? null))
        }
        setOutcomes({}); progress.current=null
      }
      else setProposal(null)
      void fetchUsage().then(setUsage).catch(() => undefined)
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Richiesta non riuscita')
        void fetchUsage().then(setUsage).catch(() => undefined)
      }
    }
    finally { request.current=null; setBusy(false) }
  }
  function updateRoot(changes: Partial<ActivityInput>) {
    setDraft(previous => previous?.action.kind==='create' ? { ...previous,action:{ ...previous.action,root:{ ...previous.action.root,...changes } } } : previous)
  }
  function updateChild(index: number, changes: Partial<ActivityInput>) {
    setDraft(previous => previous?.action.kind==='create' ? { ...previous,action:{ ...previous.action,
      children:previous.action.children.map((child,i) => i===index ? { ...child,...changes } : child) } } : previous)
  }
  function updateField(key: keyof ActivityInput, value: ActivityInput[keyof ActivityInput]) {
    setDraft(previous => previous?.action.kind==='update' ? { ...previous,action:{ ...previous.action,fields:{ ...previous.action.fields,[key]:value } } } : previous)
  }
  function updateStatus(status: ActivityInput['status']) {
    setDraft(previous => previous?.action.kind==='status' ? { ...previous,action:{ ...previous.action,status } } : previous)
  }
  function reject() { setProposal(null); setDraft(null); setOutcomes({}); progress.current=null }
  async function apply(actionOverride?: ProposedAction) {
    if (!draft || !proposal || applying.current || stale || offline) return
    applying.current=true; setBusy(true); setError('')
    try {
      const action=actionOverride ?? draft.action
      if (action.kind==='create') {
        const state = progress.current?.proposalId===proposal.id ? progress.current : {
          proposalId:proposal.id,rootId:crypto.randomUUID(),childIds:action.children.map(() => crypto.randomUUID()),done:new Set<string>() }
        progress.current=state
        const parsedRoot=action.root.type==='story' ? parseStoryPoints(rootEstimate) : parseEstimatedDuration(rootEstimate)
        if (parsedRoot.error) throw new Error(parsedRoot.error)
        const root={ ...action.root,estimate_points:'points' in parsedRoot ? parsedRoot.points : null,
          estimate_minutes:'minutes' in parsedRoot ? parsedRoot.minutes : null }
        const rootError=validateActivity(root,snapshot.activities.filter(item => item.type==='story' && !item.archived_at))
        if (rootError) throw new Error(rootError)
        if (!state.done.has('root')) {
          await createActivity(root,ownerId,state.rootId); state.done.add('root'); setOutcomes(previous => ({ ...previous,root:'Salvata localmente' }))
        }
        for (let index=0; index<action.children.length; index++) {
          if (!selected[index] || state.done.has(String(index))) continue
          const parsed=parseEstimatedDuration(childEstimates[index] ?? '')
          if (parsed.error) throw new Error(`Subtask ${index+1}: ${parsed.error}`)
          const child={ ...action.children[index],parent_id:state.rootId,priority:root.priority,estimate_minutes:parsed.minutes }
          const error=validateActivity(child,[...snapshot.activities,{ ...root,id:state.rootId,owner_id:ownerId } as Snapshot['activities'][number]])
          if (error) throw new Error(`Subtask ${index+1}: ${error}`)
          await createActivity(child,ownerId,state.childIds[index]); state.done.add(String(index))
          setOutcomes(previous => ({ ...previous,[String(index)]:'Salvato localmente' }))
        }
        setError('Proposta salvata localmente. Controlla l’indicatore di sincronizzazione per la conferma remota.')
      } else if (action.kind==='update') {
        const current=snapshot.activities.find(item => item.id===action.activityId && !item.archived_at)
        if (!current) throw new Error('Attività non più disponibile')
        const next={ ...current,...action.fields }
        if (next.due_date && !/^\d{4}-\d{2}-\d{2}$/.test(next.due_date)) throw new Error('Scadenza non valida')
        if (action.fields.estimate_points!==undefined || action.fields.estimate_minutes!==undefined) {
          const parsed=current.type==='story' ? parseStoryPoints(updateEstimate) : parseEstimatedDuration(updateEstimate)
          if (parsed.error) throw new Error(parsed.error)
          next.estimate_points='points' in parsed ? parsed.points : null
          next.estimate_minutes='minutes' in parsed ? parsed.minutes : null
        }
        const validation=validateActivity(next,snapshot.activities.filter(item => item.type==='story' && !item.archived_at))
        if (validation) throw new Error(validation)
        await saveActivity(next,ownerId,current.id)
        setError('Modifica salvata localmente; attendi la conferma remota.')
      } else if (action.kind==='status') {
        const current=snapshot.activities.find(item => item.id===action.activityId && !item.archived_at)
        if (!current) throw new Error('Attività non più disponibile')
        let result=await transitionActivity(current.id,action.status)
        if (result.requires_confirmation) {
          const capacity=current.type==='subtask' ? 'Il Subtask non aumenta ore o SP pianificati.' : current.type==='story' ? `Aggiunge ${current.estimate_points ?? 'SP non stimati'} SP pianificati.` : `Aggiunge ${current.estimate_minutes ?? 'durata non stimata'} minuti di Task indipendenti.`
          const inclusion=result.requires_inclusion ? `Includere “${current.title}” nello Sprint “${result.sprint_title}” e cambiare stato? ${capacity} ` : ''
          const switching=result.current_id ? `Fermare “${result.current_title}” e avviare “${current.title}”?` : ''
          if (!window.confirm(inclusion+switching)) return
          result=await transitionActivity(current.id,action.status,Boolean(result.current_id),result.current_id??null,Boolean(result.requires_inclusion),result.sprint_id??null)
        }
        if (!result.changed) setError('Lo stato era già aggiornato.')
        else setError('Stato salvato localmente; attendi la conferma remota.')
      } else {
        if (action.operation==='create') {
          const node=action.node
          if (!node || node.owner_id!==ownerId || node.current_value!==null) throw new Error('Proposta strategica non valida')
          const issue=validateNode(node,snapshot.strategy?.nodes ?? [])
          if (issue) throw new Error(issue)
          const { id: _id, owner_id: _owner, archived_at: _archive, created_at: _created, updated_at: _updated, sync_version: _version, ...fields }=node
          void [_id,_owner,_archive,_created,_updated,_version]
          await createStrategicNode(fields,ownerId)
        } else if (action.operation==='update') {
          const current=snapshot.strategy?.nodes.find(item => item.id===action.nodeId && !item.archived_at)
          if (!current) throw new Error('Obiettivo non disponibile')
          const fields=action.fields ?? {}
          if (!Object.keys(fields).length || Object.keys(fields).some(key=>!['title','description','parent_id','year','quarter','horizon','expected_result','metric','unit','baseline','target','direction','mode','auto_metric','due_date','weight','weighted'].includes(key)))
            throw new Error('Campi strategici non validi')
          const issue=validateNode({...current,...fields},snapshot.strategy?.nodes.filter(item => item.id!==current.id) ?? [])
          if (issue) throw new Error(issue)
          await updateStrategicNode(current.id,fields)
        } else if (action.operation==='value') {
          const value=action.value===null ? null : Number(action.value)
          if (value!==null && !Number.isFinite(value)) throw new Error('Valore non valido')
          await updateStrategicValue(String(action.nodeId),value,action.qualitative ?? null,'assistant')
        } else {
          const kr=snapshot.strategy?.nodes.find(item => item.id===action.nodeId && item.kind==='kr' && !item.archived_at)
          const activity=snapshot.activities.find(item => item.id===action.activityId && !item.archived_at && item.type!=='subtask')
          if (!kr || !activity || !['add','remove'].includes(String(action.linkAction))) throw new Error('Collegamento non valido')
          if (action.linkAction==='add') await addStrategicLink(kr.id,activity.id)
          else {
            const link=snapshot.strategy?.strategicLinks.find(item => item.kr_id===kr.id && item.activity_id===activity.id && !item.removed_at)
            if (!link) throw new Error('Collegamento non disponibile')
            await removeStrategicLink(link.id)
          }
        }
        setError('Proposta strategica salvata localmente; attendi la conferma remota.')
      }
      await refresh()
      setProposal(null); setDraft(null)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Applicazione non riuscita') }
    finally { applying.current=false; setBusy(false) }
  }
  function newConversation() { request.current?.abort(); stopAudio(true); setLines([]); setInput(''); reject(); setError('') }
  if (!open) return null
  return <aside className="assistant-panel" role="complementary" aria-label="Assistente AI">
    <header className="assistant-header"><h2>Assistente AI</h2><div className="actions"><button className="quiet" onClick={newConversation}>Nuova conversazione</button><button className="quiet" aria-label="Chiudi assistente" onClick={() => { stopAudio(true); onClose() }}>✕</button></div></header>
    {usage && <p className="assistant-usage">Budget {usage.environment}: {money(usage.usedMicrousd)} registrati, {money(usage.reservedMicrousd)} riservati, {money(usage.remainingMicrousd)} disponibili su {money(usage.limitMicrousd)} · {usage.monthUtc} UTC{usage.blockedByUnverified ? ' · Bloccato: consumo da verificare' : usage.blockedByOverrun ? ' · Bloccato per costo superiore alla riserva' : !usage.enabled && ' · AI non attiva'}</p>}
    {offline && <p role="status">Assistente non disponibile offline. Puoi continuare a usare backlog, Sprint e timer manualmente.</p>}
    {budgetBlocked && <p role="status">Assistente non disponibile: configurazione AI disattivata o budget mensile esaurito. Le funzioni manuali restano disponibili.</p>}
    {syncStatus.pending>0 && <p>Hai {syncStatus.pending} modifiche locali in attesa. Le risposte AI usano i dati confermati; controlla i conflitti prima di applicare una proposta.</p>}
    <div className="assistant-messages" aria-live="polite">{lines.map((line,index) => <p key={index} className={line.role}>{line.role==='user' ? 'Tu: ' : 'Assistente: '}{line.text}</p>)}{busy && <p>Elaborazione in corso…</p>}</div>
    {focusRequest && <div className="assistant-focus"><DailyFocus key={focusRequest} snapshot={snapshot} offline={offline} refresh={refresh} request={focusRequest}/><button className="quiet" onClick={() => setFocusRequest('')}>Chiudi Daily Focus</button></div>}
    {draft && proposal && <section className="assistant-proposal" aria-label="Proposta AI"><h3>{proposalTitle(draft.action)}</h3>
      {stale && <p role="alert">I dati dell’attività sono cambiati. Chiedi una nuova proposta prima di confermare.</p>}
      {draft.action.kind==='create' && <><p>Tipo: {draft.action.root.type}; parentela: {draft.action.root.parent_id ?? 'nessuna'}.</p>
        <label>Titolo proposto<input disabled={Boolean(outcomes.root)} value={draft.action.root.title} onChange={event => updateRoot({ title:event.target.value })}/></label>
        <label>Descrizione proposta<textarea disabled={Boolean(outcomes.root)} value={draft.action.root.description} onChange={event => updateRoot({ description:event.target.value })}/></label>
        <label>Priorità proposta<select disabled={Boolean(outcomes.root)} value={draft.action.root.priority} onChange={event => updateRoot({ priority:event.target.value as Priority })}>{priorities.map(item => <option value={item} key={item}>{priorityLabels[item]}</option>)}</select></label>
        <label>Stima proposta ({draft.action.root.type==='story' ? 'SP' : 'ore e minuti'})<input disabled={Boolean(outcomes.root)} placeholder={draft.action.root.type==='story' ? '5' : '50 min o 1 h 20 min'} value={rootEstimate} onChange={event => setRootEstimate(event.target.value)}/></label>
        <label>Scadenza proposta<input type="date" disabled={Boolean(outcomes.root)} value={draft.action.root.due_date ?? ''} onChange={event => updateRoot({ due_date:event.target.value || null })}/></label>
        {draft.action.children.map((child,index) => <div className="assistant-child" key={index}><label><input type="checkbox" checked={selected[index] ?? false} disabled={Boolean(outcomes[String(index)])} onChange={event => setSelected(previous => previous.map((value,i) => i===index ? event.target.checked : value))}/>
          Includi Subtask {index+1} {outcomes[String(index)] ?? ''}</label>
          <label>Titolo Subtask {index+1}<input disabled={Boolean(outcomes[String(index)])} value={child.title} onChange={event => updateChild(index,{ title:event.target.value })}/></label>
          <label>Descrizione Subtask {index+1}<textarea disabled={Boolean(outcomes[String(index)])} value={child.description} onChange={event => updateChild(index,{ description:event.target.value })}/></label>
          <label>Stima Subtask {index+1} (ore e minuti)<input disabled={Boolean(outcomes[String(index)])} placeholder="50 min o 1 h 20 min" value={childEstimates[index] ?? ''} onChange={event => setChildEstimates(previous => previous.map((value,i) => i===index ? event.target.value : value))}/></label></div>)}
        {outcomes.root && <p>Attività principale: {outcomes.root}</p>}
      </>}
      {draft.action.kind==='update' && <><p>Attività: {snapshot.activities.find(item => item.id===('activityId' in draft.action ? draft.action.activityId : ''))?.title ?? draft.action.activityId}</p>
        {Object.entries(draft.action.fields).map(([key,value]) => <label key={key}>{fieldLabel(key)}: {String(snapshot.activities.find(item => item.id===('activityId' in draft.action ? draft.action.activityId : ''))?.[key as keyof Snapshot['activities'][number]] ?? '—')} →
          {key==='priority' ? <select value={String(value)} onChange={event => updateField('priority',event.target.value as Priority)}>{priorities.map(item => <option key={item} value={item}>{priorityLabels[item]}</option>)}</select> :
          <input type={key==='due_date' ? 'date' : 'text'} value={key==='estimate_points' || key==='estimate_minutes' ? updateEstimate : value===null ? '' : String(value)}
            onChange={event => key==='estimate_points' || key==='estimate_minutes' ? setUpdateEstimate(event.target.value) : updateField(key as keyof ActivityInput,key==='due_date' ? event.target.value || null : event.target.value)}/>}</label>)}
      </>}
      {draft.action.kind==='status' && <><p>{snapshot.activities.find(item => item.id===('activityId' in draft.action ? draft.action.activityId : ''))?.title}: {snapshot.activities.find(item => item.id===('activityId' in draft.action ? draft.action.activityId : ''))?.status} → {draft.action.status}. {draft.action.status==='in_progress' && 'Potrebbe fermare l’attività corrente e avviare un timer dopo conferma.'}</p><label>Stato proposto<select value={draft.action.status} onChange={event => updateStatus(event.target.value as ActivityInput['status'])}><option value="todo">To Do</option><option value="in_progress">In Progress</option><option value="blocked">Blocked</option><option value="done">Done</option></select></label></>}
      {draft.action.kind==='strategy' && <StrategyProposalCard key={draft.id} action={draft.action} snapshot={snapshot} busy={busy} stale={stale} offline={offline}
        complete={syncStatus.phase==='online' && syncStatus.pending===0} onConfirm={edited=>void apply(edited)} onReject={reject}/>}
      {draft.action.kind!=='strategy' && <div className="actions"><button className="secondary" onClick={reject}>Rifiuta</button><button disabled={busy || stale || offline} onClick={() => void apply()}>{busy ? 'Applicazione…' : 'Conferma proposta'}</button></div>}
    </section>}
    {error && <p role="alert" className="error">{error}</p>}
    <form onSubmit={send} className="assistant-compose"><label>Scrivi all’assistente<textarea value={input} maxLength={1500} onChange={event => setInput(event.target.value)} disabled={offline || budgetBlocked}/></label>
      <div className="actions"><button type="button" className="secondary" disabled={offline || budgetBlocked || busy || audioState==='transcribing'} onClick={() => audioState==='recording' ? stopAudio(false) : void startAudio()}>{audioState==='recording' ? 'Termina registrazione' : audioState==='transcribing' ? 'Trascrizione…' : 'Registra voce'}</button>
        {audioState==='recording' && <button type="button" className="quiet" onClick={() => stopAudio(true)}>Annulla audio</button>}
        <button disabled={offline || budgetBlocked || busy || audioState!=='idle' || !input.trim()}>Invia</button>
        {busy && <button type="button" className="quiet" onClick={() => request.current?.abort()}>Interrompi</button>}</div>
    </form>
  </aside>
}
