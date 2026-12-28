import type { Activity } from './domain'
import { linkedObjectives, type StrategySnapshot } from './strategy'

export default function StrategicLabels({ activity, strategy }: { activity: Activity; strategy: StrategySnapshot }) {
  const objectives = linkedObjectives(activity, strategy)
  if (!objectives.length) return null
  return <span className="objective-labels" aria-label="Objective collegati">
    {objectives.map(objective => <span className="objective-label" key={objective.id} title={`Objective ${objective.year} Q${objective.quarter}: ${objective.title}`}>
      <span className="objective-period">{objective.year} · Q{objective.quarter}</span> {objective.title}
    </span>)}
  </span>
}
