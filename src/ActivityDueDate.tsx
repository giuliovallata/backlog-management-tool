/** Render the date-only database value without timezone conversion. */
export default function ActivityDueDate({ date }: { date?: string | null }) {
  if (!date) return null
  const [year, month, day] = date.split('-')
  return <time className="card-due" dateTime={date}>Scadenza {day}/{month}/{year}</time>
}
