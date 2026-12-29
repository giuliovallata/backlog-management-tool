import type { Activity } from './domain'
import { linkedKeyResults, type StrategySnapshot } from './strategy'

export default function StrategicLabels({ activity, strategy }: { activity: Activity; strategy: StrategySnapshot }) {
  const keyResults = linkedKeyResults(activity, strategy)
  if (!keyResults.length) return null
  return <span className="kr-labels" aria-label="Key Result collegati">
    {keyResults.map(kr => <span className="kr-label" key={kr.id} title={`Key Result ${kr.year} Q${kr.quarter}: ${kr.title}`}>
      {kr.title}
    </span>)}
  </span>
}
