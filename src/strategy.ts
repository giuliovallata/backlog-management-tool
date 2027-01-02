import type { Activity } from './domain'
import type { TimeSession } from './sprint'

export type NodeKind = 'values' | 'vision' | 'annual' | 'objective' | 'kr'
export type KrDirection = 'increase' | 'decrease' | 'binary'
export type KrMode = 'manual' | 'conversational' | 'automatic'
export type AutoMetric = 'hours' | 'done_count'
export type StrategicNode = {
  id: string; owner_id: string; kind: NodeKind; parent_id: string | null;
  title: string; description: string; year: number | null; quarter: number | null;
  horizon: string | null; expected_result: string | null;
  metric: string | null; unit: string | null; baseline: number | null;
  target: number | null; current_value: number | null; qualitative: string | null;
  direction: KrDirection | null; mode: KrMode | null; auto_metric: AutoMetric | null;
  due_date: string | null; weight: number; weighted: boolean;
  archived_at: string | null; created_at: string; updated_at: string; sync_version: number;
}
export type StrategicLink = { id: string; owner_id: string; kr_id: string; activity_id: string; linked_at: string; removed_at: string | null; sync_version: number }
export type StrategicUpdate = { id: string; owner_id: string; node_id: string; value: number | null; qualitative: string | null; origin: 'manual' | 'assistant' | 'automatic'; at: string; operation_id: string }
export type StrategicChange = { id: string; owner_id: string; node_id: string; operation_id: string; before_data: StrategicNode | null; after_data: StrategicNode; at: string }
export type StrategySnapshot = { nodes: StrategicNode[]; strategicLinks: StrategicLink[]; strategicUpdates: StrategicUpdate[]; strategicChanges?: StrategicChange[] }
export const emptyStrategy = (): StrategySnapshot => ({ nodes: [], strategicLinks: [], strategicUpdates: [], strategicChanges: [] })

export function validateNode(node: StrategicNode, nodes: StrategicNode[]): string | null {
  if (!node.title.trim() || node.title.length > 200 || node.description.length > 5000) return 'Titolo o descrizione non validi'
  const parent = nodes.find(item => item.id === node.parent_id)
  const parentKind: Record<NodeKind, NodeKind | null> = { values: null, vision: 'values', annual: 'vision', objective: 'annual', kr: 'objective' }
  if (node.kind === 'vision' || node.kind === 'values') {
    if (node.year || node.quarter || node.kind === 'values' && node.parent_id || node.kind === 'vision' && node.parent_id && (!parent || parent.kind !== 'values' || parent.owner_id !== node.owner_id || parent.archived_at)) return 'Gerarchia strategica non valida'
    if (node.kind === 'values' && (!node.description.trim() || node.title !== 'Valori personali')) return 'Inserisci i valori in un unico campo'
    if (node.due_date && (!/^\d{4}-\d{2}-\d{2}$/.test(node.due_date) || Number.isNaN(Date.parse(node.due_date)) || new Date(node.due_date).toISOString().slice(0,10) !== node.due_date || node.due_date > localReviewDate())) return 'Data di revisione non valida'
    if (node.kind === 'values' && !node.due_date) return 'Definisci la data di revisione dei valori'
    if (node.metric || node.unit || node.baseline !== null || node.target !== null || node.current_value !== null) return 'La visione è qualitativa'
    if (!node.archived_at && nodes.some(item => item.kind === node.kind && item.owner_id === node.owner_id && !item.archived_at && item.id !== node.id)) return 'Esiste già un elemento corrente di questo tipo'
  } else if (!parent || parent.kind !== parentKind[node.kind] || parent.owner_id !== node.owner_id || parent.archived_at) return 'Gerarchia strategica non valida'
  if (node.kind === 'annual') {
    if (!Number.isInteger(node.year) || (node.year ?? 0) < 2000 || (node.year ?? 0) > 2200 || node.quarter !== null) return 'Anno non valido'
    if (node.metric && (!node.unit || node.baseline === null || node.target === null || node.baseline === node.target)) return 'Indicatore annuale incompleto'
    if (!node.metric && (node.unit || node.baseline !== null || node.target !== null || node.current_value !== null)) return 'Indicatore annuale incompleto'
  }
  if (node.kind === 'objective' && (node.metric || node.baseline !== null || node.target !== null || node.current_value !== null)) return 'L’Objective usa il progresso dei KR'
  if (node.kind === 'objective' || node.kind === 'kr') {
    const annual = node.kind === 'objective' ? node : nodes.find(item => item.id === parent?.parent_id)
    if (!Number.isInteger(node.year) || !Number.isInteger(node.quarter) || (node.quarter ?? 0) < 1 || (node.quarter ?? 0) > 4 ||
      node.year !== annual?.year || (node.kind === 'objective' && node.year !== parent?.year) ||
      (node.kind === 'kr' && (node.year !== parent?.year || node.quarter !== parent?.quarter))) return 'Periodo non coerente con la gerarchia'
  }
  if (node.kind === 'kr') {
    if (!node.metric || !node.unit || !node.direction || !node.mode || !Number.isFinite(node.weight) || node.weight <= 0) return 'KR incompleto'
    if (node.direction === 'binary') {
      if (node.baseline !== 0 || node.target !== 1 || (node.current_value !== null && ![0, 1].includes(node.current_value))) return 'Il KR binario usa 0 o 1'
    } else if (node.baseline === null || node.target === null || node.baseline === node.target ||
      !Number.isFinite(node.baseline) || !Number.isFinite(node.target) ||
      (node.direction === 'increase' && node.target < node.baseline) || (node.direction === 'decrease' && node.target > node.baseline)) return 'Baseline e target non validi'
    if (node.mode === 'automatic' && !node.auto_metric || node.mode !== 'automatic' && node.auto_metric) return 'Regola automatica non valida'
  }
  return null
}

/** The existing due_date is the explicit last-review date for qualitative roots only.
 * Calendar months, clamped to the last day (31 August -> 28/29 February). */
export function localReviewDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`
}
export function nextStrategicReview(last: string | null): string | null {
  if (!last || !/^\d{4}-\d{2}-\d{2}$/.test(last)) return null
  const [year, month, day] = last.split('-').map(Number)
  const target = new Date(Date.UTC(year, month - 1 + 6, 1))
  const end = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth()+1, 0)).getUTCDate()
  target.setUTCDate(Math.min(day,end))
  return target.toISOString().slice(0,10)
}
export function strategicReviewDue(node: StrategicNode, date = localReviewDate()): boolean {
  if (node.archived_at || !['values','vision'].includes(node.kind)) return false
  const next = nextStrategicReview(node.due_date)
  return !next || next <= date
}

export function krProgress(node: StrategicNode): { raw: number; capped: number; reached: boolean } | null {
  if (node.kind !== 'kr' || node.current_value === null || node.baseline === null || node.target === null) return null
  const raw = node.direction === 'binary' ? node.current_value === 1 ? 100 : 0 :
    (node.current_value - node.baseline) / (node.target - node.baseline) * 100
  return { raw, capped: Math.max(0, Math.min(100, raw)), reached: raw >= 100 }
}
export function objectiveProgress(objectiveId: string, nodes: StrategicNode[]) {
  const objective = nodes.find(item => item.id === objectiveId)
  const children = nodes.filter(item => item.parent_id === objectiveId && item.kind === 'kr' && !item.archived_at)
  const values = children.map(krProgress)
  const measured = children.filter((_, index) => values[index] !== null)
  const totalWeight = measured.reduce((sum, item) => sum + (objective?.weighted ? item.weight : 1), 0)
  const value = totalWeight ? measured.reduce((sum, item) => sum + (krProgress(item)?.capped ?? 0) * (objective?.weighted ? item.weight : 1), 0) / totalWeight : null
  return { value, measured: measured.length, total: children.length, complete: children.length > 0 && measured.length === children.length }
}
export function inheritedLinks(activity: Activity, links: StrategicLink[]): Array<StrategicLink & { inherited: boolean }> {
  const ownerId = activity.type === 'subtask' ? activity.parent_id : activity.id
  return links.filter(link => link.activity_id === ownerId && !link.removed_at).map(link => ({ ...link, inherited: activity.type === 'subtask' }))
}

export function currentQuarter(date = new Date()): { year: number; quarter: number } {
  return { year: date.getUTCFullYear(), quarter: Math.floor(date.getUTCMonth() / 3) + 1 }
}

export function availableCurrentKrs(strategy: StrategySnapshot, ownerId: string, date = new Date()): StrategicNode[] {
  const { year, quarter } = currentQuarter(date)
  const nodes = new Map(strategy.nodes.map(node => [node.id, node]))
  return strategy.nodes.filter(kr => {
    const objective = nodes.get(kr.parent_id ?? '')
    return kr.kind === 'kr' && kr.owner_id === ownerId && !kr.archived_at && kr.year === year && kr.quarter === quarter &&
      objective?.kind === 'objective' && objective.owner_id === ownerId && !objective.archived_at &&
      objective.year === year && objective.quarter === quarter
  }).sort((a, b) => {
    const parentA = nodes.get(a.parent_id ?? '')?.title ?? ''
    const parentB = nodes.get(b.parent_id ?? '')?.title ?? ''
    return parentA.localeCompare(parentB, 'it') || a.title.localeCompare(b.title, 'it') || a.id.localeCompare(b.id)
  })
}

export function linkedKeyResults(activity: Activity, strategy: StrategySnapshot): StrategicNode[] {
  const nodes = new Map(strategy.nodes.map(node => [node.id, node]))
  const found = new Map<string, StrategicNode>()
  for (const link of inheritedLinks(activity, strategy.strategicLinks)) {
    const kr = nodes.get(link.kr_id)
    const objective = nodes.get(kr?.parent_id ?? '')
    if (link.owner_id === activity.owner_id && kr?.kind === 'kr' && kr.owner_id === activity.owner_id && !kr.archived_at &&
      objective?.kind === 'objective' && objective.owner_id === activity.owner_id && !objective.archived_at) {
      found.set(kr.id, kr)
    }
  }
  return [...found.values()].sort((a, b) => (a.year ?? 0) - (b.year ?? 0) ||
    (a.quarter ?? 0) - (b.quarter ?? 0) ||
    (nodes.get(a.parent_id ?? '')?.title ?? '').localeCompare(nodes.get(b.parent_id ?? '')?.title ?? '', 'it') ||
    a.title.localeCompare(b.title, 'it') || a.id.localeCompare(b.id))
}
export function automaticValue(kr: StrategicNode, links: StrategicLink[], activities: Activity[], sessions: TimeSession[], complete: boolean): number | null {
  if (kr.kind !== 'kr' || kr.mode !== 'automatic' || !kr.auto_metric || !complete || !kr.year || !kr.quarter) return null
  const from = Date.parse(`${kr.year}-${String((kr.quarter - 1) * 3 + 1).padStart(2, '0')}-01T00:00:00Z`)
  const to = kr.quarter === 4 ? Date.parse(`${kr.year + 1}-01-01T00:00:00Z`) : Date.parse(`${kr.year}-${String(kr.quarter * 3 + 1).padStart(2, '0')}-01T00:00:00Z`)
  const linked = links.filter(link => link.kr_id === kr.id && (kr.auto_metric === 'hours' || !link.removed_at))
  const relevant = new Map<string, Array<[number,number]>>()
  for (const link of linked) {
    const since = Math.max(from, Date.parse(link.linked_at))
    const until = Math.min(to,link.removed_at ? Date.parse(link.removed_at) : to)
    if (until <= since) continue
    for (const item of activities.filter(item => item.id === link.activity_id || item.parent_id === link.activity_id && item.type === 'subtask')) {
      relevant.set(item.id, [...relevant.get(item.id) ?? [],[since,until]])
    }
  }
  if (kr.auto_metric === 'done_count') return [...relevant].filter(([id, windows]) => {
    const item = activities.find(row => row.id === id)
    return item?.status === 'done' && item.status_changed_at && windows.some(([since,until]) =>
      until === to && Date.parse(item.status_changed_at as string) >= since && Date.parse(item.status_changed_at as string) < until)
  }).length
  const seen = new Set<string>()
  let milliseconds = 0
  for (const session of sessions) {
    const windows = relevant.get(session.activity_id)
    if (!windows || !session.ended_at || seen.has(session.id)) continue
    seen.add(session.id)
    const segments = windows.map(([since,until]): [number,number] => [Math.max(since,Date.parse(session.started_at)),Math.min(until,Date.parse(session.ended_at as string))])
      .filter(([start,end]) => end > start).sort((a,b) => a[0]-b[0])
    let end = -Infinity
    for (const [start,stop] of segments) { milliseconds += Math.max(0,stop-Math.max(start,end)); end = Math.max(end,stop) }
  }
  return Math.round(milliseconds / 36000) / 100
}
