import { useEffect, useRef, useState } from 'react'
import { formatEstimateMinutes, orderedChildren, statusLabels, type Activity } from './domain'
import { formatDuration, sessionSeconds, type TimeSession } from './sprint'
import type { StrategySnapshot } from './strategy'
import StrategicLabels from './StrategicLabels'
import { linkedKeyResults } from './strategy'

export function StoryProgress({ childrenList }: { childrenList: Activity[] }) {
  if (!childrenList.length) return null
  const done = childrenList.filter(child => child.status === 'done').length
  const blocked = childrenList.filter(child => child.status === 'blocked').length
  const running = childrenList.find(child => child.status === 'in_progress')
  return <span className="story-progress">
    <span>{done} di {childrenList.length} completati</span>
    {blocked > 0 && <span className="blocked-count">{blocked} {blocked === 1 ? 'bloccato' : 'bloccati'}</span>}
    {running && <span className="current-child">In corso · {running.title}</span>}
  </span>
}

// Keep full labels when the shared heading scrolls away or observation is unavailable.
export function BacklogLabels({activity,strategy}:{activity:Activity;strategy:StrategySnapshot}) {
  const marker = useRef<HTMLSpanElement>(null)
  const [shared, setShared] = useState(false)
  const hasLinks = linkedKeyResults(activity,strategy).length > 0
  useEffect(() => {
    if (!activity.parent_id || !hasLinks || typeof IntersectionObserver === 'undefined') return
    const parent = marker.current?.closest('.subtask-list')?.parentElement
    const heading = parent?.querySelector(':scope > .card-row .kr-labels')
    if (!heading) return
    const observer = new IntersectionObserver(([entry]) => setShared(entry.intersectionRatio >= .99), {threshold:[0,.99]})
    observer.observe(heading)
    return () => observer.disconnect()
  },[activity.parent_id,hasLinks])
  if (!hasLinks) return null
  return <span ref={marker} className="backlog-labels">
    {activity.parent_id && shared ? <span className="inherit-note">KR · Ereditati dalla Story</span> : <StrategicLabels activity={activity} strategy={strategy}/>}
  </span>
}

type ContextProps = {
  activity: Activity; items: Activity[]; sessions: TimeSession[]; now: number
  sprintIds: Set<string>; visit: (target: Activity) => void
}

export function ActivityContext({activity,items,sessions,now,sprintIds,visit}: ContextProps) {
  const children = activity.type === 'story' ? orderedChildren(items,activity.id) : []
  const parent = items.find(item => item.id === activity.parent_id && !item.archived_at)
  const own = sessions.filter(row => row.activity_id === activity.id)
  const family = new Map(items.filter(item => item.parent_id === activity.id).map(item => [item.id,item]))
  const total = (rows:TimeSession[]) => formatDuration(rows.reduce((sum,row) => sum + sessionSeconds(row,now),0))
  const rows = sessions.filter(row => row.activity_id === activity.id || family.has(row.activity_id))
  return <>
    {parent && <button className="secondary related-card" type="button" onClick={()=>visit(parent)}>User Story · {parent.title}</button>}
    {children.length > 0 && <section className="related"><h3>Subtask</h3>
      <StoryProgress childrenList={children}/>
      {children.map(child => <button key={child.id} className="secondary related-card" type="button" onClick={()=>visit(child)}>
        <strong>{child.title}</strong>
        <span>{statusLabels[child.status]} · {sprintIds.has(child.id) ? 'Nello Sprint attivo' : 'Fuori Sprint'}</span>
        <span>Stima {formatEstimateMinutes(child.estimate_minutes) || 'assente'} · Registrato {total(sessions.filter(row=>row.activity_id===child.id))}</span>
      </button>)}
    </section>}
    <section className="editor-sessions"><h3>Tempo registrato · tutti gli Sprint e fuori Sprint</h3>
      <p>Tempo diretto {total(own)}</p>
      {activity.type==='story' && <>
        {!own.length && <p>Nessuna sessione diretta sulla Story</p>}
        <p>Subtask {total(rows.filter(row=>row.activity_id!==activity.id))}</p>
        <strong>Story e Subtask {total(rows)}</strong>
      </>}
      {rows.some(row=>!row.ended_at) && <p className="current-child">Timer attivo incluso nel totale</p>}
      <details><summary>Sessioni precedenti ({rows.filter(row=>row.ended_at).length}){rows.some(row=>!row.ended_at) && ' e in corso'}</summary>
        {!rows.length ? <p>Nessuna sessione registrata.</p> : <ul>{rows.map(row=>{
          const child=family.get(row.activity_id)
          return <li key={row.id}>{child ? child.title + (child.archived_at?' (archiviato)':'') : activity.title} · {new Date(row.started_at).toLocaleString('it-IT')} → {row.ended_at ? new Date(row.ended_at).toLocaleString('it-IT') : 'in corso'} · {total([row])}</li>
        })}</ul>}
      </details>
    </section>
  </>
}
