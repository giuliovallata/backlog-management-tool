import ActivityDueDate from './ActivityDueDate'
import { formatEstimateMinutes, formatStoryPoints, priorityLabels, statusLabels, type Activity } from './domain'
import { krProgress, objectiveProgress, type StrategySnapshot } from './strategy'
import { NO_CURRENT_KR, type ProgramContributor, type SprintProgram } from './sprintBoard'
import { StoryDelivery } from './SprintStoryPanel'
import type { SyncStatus } from './offline/client'
import type { SprintEntry } from './sprint'
import type { StrategicNode } from './strategy'

const number = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 })
const metricNumber = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 6 })
const modeLabels = { manual: 'Manuale', conversational: 'Conversazionale', automatic: 'Automatica' }
function WorkCard({ contributor, byId, openActivity }: { contributor: ProgramContributor; byId: Map<string, Activity>; openActivity: (activity: Activity) => void }) {
  const { entry, group } = contributor
  function activityCard(item: SprintEntry, child = false) {
    const activity = byId.get(item.id)
    return <button key={item.id} type="button" className={`card-open program-activity-open${child ? ' program-child' : ''}`} disabled={!activity} aria-label={`Apri dettaglio ${item.title}`} onClick={() => activity && openActivity(activity)}>
      <span className="badges"><span>{item.type === 'story' ? 'User Story' : item.type === 'subtask' ? 'Subtask' : 'Task'}</span><span>{statusLabels[item.status]}</span>{!child && <span>{priorityLabels[item.priority]}</span>}
        <span>{item.type === 'story' ? item.estimate_points === null ? 'SP mancanti' : `${formatStoryPoints(item.estimate_points)} SP` : item.estimate_minutes === null ? 'Stima mancante' : formatEstimateMinutes(item.estimate_minutes)}</span></span>
      <span className="card-title">{item.title}</span><ActivityDueDate date={activity?.due_date}/>
    </button>
  }
  return <article className="program-work-card">{activityCard(entry)}{group && <>
    <StoryDelivery group={group}/>
    {group.plannedChildren.length > 0 && <details className="program-children"><summary>Subtask nello Sprint ({group.plannedChildren.length})</summary><div>{group.plannedChildren.map(child => activityCard(child, true))}</div></details>}
    {group.readyForVerification && <button className="quiet program-verify" type="button" onClick={() => { const activity = byId.get(entry.id); if (activity) openActivity(activity) }}>Verifica Acceptance Criteria</button>}
  </>}</article>
}

export default function SprintProgramBoard({ program, activities, strategy, syncStatus, openActivity, openKeyResult, filterKanban }: {
  program: SprintProgram; activities: Activity[]; strategy: StrategySnapshot; syncStatus: SyncStatus;
  openActivity: (activity: Activity) => void; openKeyResult?: (node: StrategicNode) => void; filterKanban: (krId: string) => void;
}) {
  const byId = new Map(activities.map(activity => [activity.id, activity]))
  const activeCount = program.results.filter(result => result.hasWorkInProgress).length
  const provisional = syncStatus.phase !== 'online' || syncStatus.pending > 0 || syncStatus.conflicts > 0
  return <section className="sprint-program-board" aria-label="Program Board dello Sprint">
    <div className="program-heading"><div><h2>Program Board</h2><p>Key Result del trimestre corrente collegati allo Sprint</p></div><div className="badges"><span>{program.results.length} KR collegati</span><span>{activeCount} con lavoro In Progress</span></div></div>
    {provisional && <p className="warning program-sync-note" role="status">Dati locali: il progresso può essere provvisorio fino alla sincronizzazione.</p>}
    {!program.results.length && <p className="program-empty">Nessun Key Result del trimestre corrente collegato alle attività dello Sprint.</p>}
    {program.objectives.map(({ objective, results }) => {
      const progress = objectiveProgress(objective.id, strategy.nodes)
      return <section className="program-objective" key={objective.id} aria-label={`Objective ${objective.title}`}>
        <header className="program-objective-header"><div><p className="eyebrow">OBJECTIVE · {objective.year} Q{objective.quarter}</p><h3>{objective.title}</h3></div><div className="program-objective-progress"><small>Progresso Objective (tutti i KR)</small><strong>{progress.value === null || !Number.isFinite(progress.value) ? 'Non misurato' : `${number.format(progress.value)}%`}</strong>{!progress.complete && progress.total > 0 && <small>Copertura {progress.measured}/{progress.total}</small>}</div></header>
        <div className="program-kr-grid">{results.map(({ kr, contributors, hasWorkInProgress }) => {
          const progress = krProgress(kr)
          return <article className="program-kr-card" key={kr.id} aria-label={`Key Result ${kr.title}`}>
            <header className="program-kr-header"><div><h4>{openKeyResult ? <button className="quiet program-kr-title" type="button" aria-label={`Apri dettaglio ${kr.title}`} onClick={() => openKeyResult(kr)}>{kr.title}</button> : kr.title}</h4><small>{kr.metric || 'Key Result'}{kr.mode && ` · ${modeLabels[kr.mode]}`}</small></div>{hasWorkInProgress && <span className="program-active">Lavoro In Progress</span>}</header>
            <ActivityDueDate date={kr.due_date}/>
            <div className="program-kr-outcome"><div><small>Progresso del KR</small><span>{kr.current_value === null || kr.current_value === undefined ? 'Non misurato' : metricNumber.format(kr.current_value)} / {kr.target === null || kr.target === undefined ? '—' : metricNumber.format(kr.target)} {kr.unit}</span></div>
              <strong>{progress && Number.isFinite(progress.raw) ? `${number.format(progress.raw)}%` : 'Non misurato'}</strong></div>
            {progress && Number.isFinite(progress.raw) && <><progress value={progress.capped} max={100} aria-label={`Progresso del Key Result ${kr.title}`}/>{progress.raw > 100 && <span className="story-verification">Oltre target</span>}{progress.raw < 0 && <span className="story-attention">Regressione rispetto alla baseline</span>}</>}
            <div className="program-contributors-heading"><strong>Lavoro dello Sprint ({contributors.length})</strong><button className="secondary" type="button" aria-label={`Filtra Kanban per ${kr.title}`} onClick={() => filterKanban(kr.id)}>Filtra Kanban</button></div>
            {contributors.map(contributor => <WorkCard key={contributor.entry.id} contributor={contributor} byId={byId} openActivity={openActivity}/>)}
          </article>
        })}</div>
      </section>
    })}
    {program.unlinked.length > 0 && <section className="program-unlinked" aria-label="Attività senza KR del trimestre"><div className="program-contributors-heading"><h3>Attività senza KR del trimestre ({program.unlinked.length})</h3><button className="secondary" type="button" onClick={() => filterKanban(NO_CURRENT_KR)}>Filtra Kanban</button></div><div className="program-kr-grid">{program.unlinked.map(contributor => <WorkCard key={contributor.entry.id} contributor={contributor} byId={byId} openActivity={openActivity}/>)}</div></section>}
  </section>
}
