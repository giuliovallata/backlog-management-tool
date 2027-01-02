import type { Activity } from './domain'
import type { Snapshot } from './offline/model'
import { readyIssue } from './readiness'
import { entriesForSprint, sprintState, type Sprint } from './sprint'
import { availableCurrentKrs } from './strategy'
import { retroPending } from './retrospective'

export type PlanningBaseline = {
  activities: { id: string; version: number }[]; sprints: { id: string; version: number; state: string }[];
  strategy: { id: string; version: number }[]; links: { id: string; version: number }[];
  candidates: { activity_id: string; sprint_id: string }[]
}
export type PlanningContent = {
  starts_on: string; ends_on: string; goal: string; capacity_minutes: number; capacity_sp: number;
  selected_ids: string[]; target_sprint_id: string | null; baseline: PlanningBaseline;
  forecast: { suggested_sp: number | null; source_sprint_ids: string[]; reason: string; samples: ForecastSample[] } | null;
  confirmed_overrun: boolean
}
export type PlanningDraft = { owner_id: string; content: PlanningContent; revision: number; updated_at: string }
export type InitialPlan = { sprint_id: string; owner_id: string; snapshot: Record<string, unknown>; activated_at: string }
export type SprintReplan = { id: string; sprint_id: string; owner_id: string; operation_id: string;
  previous_remaining_minutes: number | null; remaining_minutes: number; changes: { activity_id: string; action: 'remove' | 'add' }[];
  source: string; created_at: string }

const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id)
export function planningBaseline(snapshot: Snapshot): PlanningBaseline {
  return {
    activities: snapshot.activities.filter(item => !item.archived_at).map(item => ({ id: item.id, version: item.sync_version ?? 1 })).sort(byId),
    sprints: snapshot.sprints.filter(item => sprintState(item) !== 'closed').map(item => ({ id: item.id, version: item.sync_version ?? 1, state: sprintState(item) })).sort(byId),
    strategy: (snapshot.strategy?.nodes ?? []).filter(item => !item.archived_at).map(item => ({ id: item.id, version: item.sync_version })).sort(byId),
    links: (snapshot.strategy?.strategicLinks ?? []).filter(item => !item.removed_at).map(item => ({ id: item.id, version: item.sync_version })).sort(byId),
    candidates: (snapshot.reviewCandidates ?? []).filter(item => !item.superseded_at).map(item => ({ activity_id: item.activity_id, sprint_id: item.sprint_id }))
      .sort((a,b) => a.activity_id.localeCompare(b.activity_id) || a.sprint_id.localeCompare(b.sprint_id))
  }
}
export function samePlanningBaseline(a: PlanningBaseline | null | undefined, b: PlanningBaseline): boolean {
  return Boolean(a && a.activities?.length===b.activities.length && a.sprints?.length===b.sprints.length &&
    a.strategy?.length===b.strategy.length && a.links?.length===b.links.length && a.candidates?.length===b.candidates.length &&
    a.activities.every((item,index) => item.id===b.activities[index].id && item.version===b.activities[index].version) &&
    a.sprints.every((item,index) => item.id===b.sprints[index].id && item.version===b.sprints[index].version && item.state===b.sprints[index].state) &&
    a.strategy.every((item,index) => item.id===b.strategy[index].id && item.version===b.strategy[index].version) &&
    a.links.every((item,index) => item.id===b.links[index].id && item.version===b.links[index].version) &&
    a.candidates.every((item,index) => item.activity_id===b.candidates[index].activity_id && item.sprint_id===b.candidates[index].sprint_id))
}
function canonical(value:unknown):unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value==='object') return Object.fromEntries(Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([key,item]) => [key,canonical(item)]))
  return value
}
export function samePlanningContent(a:PlanningContent,b:PlanningContent):boolean { return JSON.stringify(canonical(a))===JSON.stringify(canonical(b)) }
function localDate(date: Date): string { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}` }
export function newPlanning(snapshot: Snapshot, now = new Date()): PlanningContent {
  const end = new Date(now.getFullYear(),now.getMonth(),now.getDate()+6)
  return { starts_on:localDate(now), ends_on:localDate(end), goal:'', capacity_minutes:0, capacity_sp:0,
    selected_ids:[], target_sprint_id:null, baseline:planningBaseline(snapshot), forecast:null, confirmed_overrun:false }
}
export function expandedPlanningIds(snapshot: Snapshot, ids: string[]): string[] {
  const selected = new Set(ids)
  for (const child of snapshot.activities) if (child.type === 'subtask' && !child.archived_at && child.parent_id && selected.has(child.parent_id)) selected.add(child.id)
  return [...selected]
}
export function planningSummary(snapshot: Snapshot, content: PlanningContent) {
  const selected = expandedPlanningIds(snapshot,content.selected_ids).flatMap(id => snapshot.activities.find(item => item.id === id) ?? [])
  const taskMinutes = selected.filter(item => item.type === 'task').reduce((sum,item) => sum+(item.estimate_minutes ?? 0),0)
  const subtaskMinutes = selected.filter(item => item.type === 'subtask').reduce((sum,item) => sum+(item.estimate_minutes ?? 0),0)
  const missingTaskEstimates = selected.filter(item => item.type === 'task' && item.estimate_minutes === null).map(item => item.id)
  const missingSubtaskEstimates = selected.filter(item => item.type === 'subtask' && item.estimate_minutes === null).map(item => item.id)
  const selectedSp = Math.round(selected.filter(item => item.type === 'story').reduce((sum,item) => sum+(item.estimate_points ?? 0)*100,0))/100
  return { selected, taskMinutes, subtaskMinutes, missingTaskEstimates, missingSubtaskEstimates, selectedSp,
    remainingForStoryMinutes:Math.max(0,content.capacity_minutes-taskMinutes),
    timeOverrun:taskMinutes>content.capacity_minutes, spOverrun:selectedSp>content.capacity_sp }
}
export function planningIssue(snapshot: Snapshot, content: PlanningContent): string | null {
  if(retroPending(snapshot))return 'Completa la Sprint Retrospective prima di attivare il prossimo Sprint.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(content.starts_on) || !/^\d{4}-\d{2}-\d{2}$/.test(content.ends_on) ||
    Number.isNaN(Date.parse(content.starts_on)) || Number.isNaN(Date.parse(content.ends_on)) ||
    new Date(content.starts_on).toISOString().slice(0,10)!==content.starts_on ||
    new Date(content.ends_on).toISOString().slice(0,10)!==content.ends_on ||
    content.ends_on<content.starts_on) return 'Controlla il periodo dello Sprint.'
  if (!content.goal.trim()) return 'Inserisci lo Sprint Goal.'
  if (!Number.isSafeInteger(content.capacity_minutes) || content.capacity_minutes<0 || content.capacity_minutes>2147483647 ||
    !Number.isFinite(content.capacity_sp) || content.capacity_sp<0 || content.capacity_sp>99999.99 ||
    Math.abs(content.capacity_sp*100-Math.round(content.capacity_sp*100))>1e-8) return 'Capacità non valida.'
  if (new Set(content.selected_ids).size!==content.selected_ids.length) return 'Attività duplicate nel piano.'
  const target = content.target_sprint_id ? snapshot.sprints.find(item => item.id===content.target_sprint_id) : null
  if (content.target_sprint_id && (!target || sprintState(target)!=='draft')) return 'Sprint Draft non più disponibile.'
  if (target && snapshot.links.some(link => link.sprint_id===target.id && !expandedPlanningIds(snapshot,content.selected_ids).includes(link.activity_id)))
    return 'Il Draft esistente contiene attività: conservale nel piano o gestiscile esplicitamente.'
  const selected = new Set(expandedPlanningIds(snapshot,content.selected_ids))
  for (const id of selected) {
    const item = snapshot.activities.find(activity => activity.id===id)
    if (!item || item.archived_at || item.status==='done' && item.type!=='subtask' || item.status==='in_progress') return 'Attività non disponibile per il Planning.'
    if (item.type==='story') { const issue = readyIssue(item); if (issue) return issue }
    if (item.type==='story' ? item.estimate_points===null : item.type==='task' && item.estimate_minutes===null) return 'Inserisci manualmente le stime mancanti prima di pianificare.'
    if (item.type==='subtask' && !selected.has(item.parent_id ?? '')) return 'Seleziona prima la Story padre del Subtask.'
  }
  if (snapshot.sprints.some(item => sprintState(item)==='active')) return 'Completa la Review dello Sprint attivo prima di attivare il piano.'
  const summary=planningSummary(snapshot,content)
  if ((summary.timeOverrun || summary.spOverrun) && !content.confirmed_overrun) return 'Conferma esplicitamente il superamento della capacità per questo piano.'
  if (!samePlanningBaseline(content.baseline,planningBaseline(snapshot))) return 'I dati sono cambiati. Aggiorna il piano e conferma di nuovo.'
  return null
}

export type ForecastSample = { sprint_id: string; starts_on: string; ends_on: string; done_sp: number; story_minutes: number; rate: number }
export function forecastStoryPoints(snapshot: Snapshot, content: PlanningContent): { samples: ForecastSample[]; suggested_sp: number | null; reason: string } {
  const recent = snapshot.sprints.filter(item => sprintState(item)==='closed').sort((a,b) =>
    (b.closed_at ?? '').localeCompare(a.closed_at ?? '') || b.id.localeCompare(a.id))
  const samples: ForecastSample[]=[]
  for (const sprint of recent) {
    if (samples.length===4) break
    const review=snapshot.reviews?.find(item => item.sprint_id===sprint.id)
    if (!review) continue
    const activities=(review.before_snapshot.activities ?? []) as Activity[]
    const sessions=(review.before_snapshot.sessions ?? []) as Array<{id:string;activity_id:string;started_at:string;ended_at:string|null}>
    const stories=activities.filter(item => item.type==='story')
    const storyIds=new Set(stories.map(item => item.id))
    const relevantIds=new Set(activities.filter(item => storyIds.has(item.id) || item.type==='subtask' && storyIds.has(item.parent_id ?? '')).map(item => item.id))
    const storySessions=sessions.filter(item => relevantIds.has(item.activity_id))
    if (!stories.length || !storySessions.length || new Set(sessions.map(item => item.id)).size!==sessions.length) continue
    const allIntervals=sessions.map(item => [Date.parse(item.started_at),Date.parse(item.ended_at ?? '')] as const).sort((a,b) => a[0]-b[0])
    if (allIntervals.some(([start,end],index) => !Number.isFinite(start) || !Number.isFinite(end) || end<=start || index>0 && start<allIntervals[index-1][1])) continue
    const intervals=storySessions.map(item => [Date.parse(item.started_at),Date.parse(item.ended_at ?? '')] as const)
      .sort((a,b) => a[0]-b[0])
    const storyMinutes=intervals.reduce((sum,[start,end]) => sum+(end-start)/60000,0)
    if (storyMinutes<=0) continue
    const doneSp=stories.filter(item => item.status==='done').reduce((sum,item) => sum+(item.estimate_points ?? 0),0)
    if (!Number.isFinite(doneSp) || doneSp<0) continue
    samples.push({ sprint_id:sprint.id, starts_on:sprint.starts_on, ends_on:sprint.ends_on, done_sp:doneSp,
      story_minutes:storyMinutes, rate:doneSp/storyMinutes })
  }
  const summary=planningSummary(snapshot,content)
  if (summary.missingTaskEstimates.length) return { samples,suggested_sp:null,reason:'Task indipendenti senza stima: previsione incompleta.' }
  if (samples.length<3) return { samples,suggested_sp:null,reason:'Meno di tre Sprint Closed recenti con tempo Story verificabile.' }
  const rates=samples.map(item => item.rate).sort((a,b) => a-b)
  const median=rates.length%2 ? rates[Math.floor(rates.length/2)] : (rates[rates.length/2-1]+rates[rates.length/2])/2
  return { samples,suggested_sp:Math.floor((median*summary.remainingForStoryMinutes+1e-9)*4)/4,
    reason:'Mediana dei tassi SP Done per minuto Story dei campioni validi; indicativa.' }
}

export function initialPlanSnapshot(snapshot: Snapshot, sprint: Sprint, content: PlanningContent): Record<string, unknown> {
  const entries=entriesForSprint(sprint,snapshot.links,snapshot.activities)
  const strategicLinks=(snapshot.strategy?.strategicLinks ?? []).filter(link => !link.removed_at && entries.some(entry =>
    (entry.type==='subtask' ? entry.parent_id : entry.id)===link.activity_id))
  const krIds=new Set(strategicLinks.map(item => item.kr_id))
  const nodeIds=new Set([...krIds,...(snapshot.strategy?.nodes ?? []).filter(item => krIds.has(item.id)).map(item => item.parent_id ?? '')])
  return { sprint:{ ...sprint }, capacity_minutes:content.capacity_minutes, capacity_sp:content.capacity_sp,
    activities:entries.map(entry => ({ ...snapshot.activities.find(item => item.id===entry.id) })),
    strategic_links:strategicLinks,strategic_nodes:(snapshot.strategy?.nodes ?? []).filter(item => nodeIds.has(item.id)),
    forecast:content.forecast, confirmed_overrun:content.confirmed_overrun }
}
export function activeQuarterKrs(snapshot: Snapshot, ownerId: string) {
  return availableCurrentKrs(snapshot.strategy ?? {nodes:[],strategicLinks:[],strategicUpdates:[]},ownerId)
}
