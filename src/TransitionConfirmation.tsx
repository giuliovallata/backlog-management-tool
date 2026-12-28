import { useCallback, useEffect, useRef, useState } from 'react'
import type { TransitionResult } from './api'
import type { Activity } from './domain'

export type RequestTransitionConfirmation = (title: string, message: string) => Promise<boolean>

export function transitionConfirmation(result: TransitionResult, activity: Activity): { title: string; message: string } {
  const parts: string[] = []
  if (result.requires_inclusion) {
    const capacity = activity.type === 'subtask' ? 'Il Subtask non aggiunge ore o SP pianificati.'
      : activity.type === 'story' ? `Aggiunge ${activity.estimate_points ?? 'SP non stimati'} SP pianificati.`
        : `Aggiunge ${activity.estimate_minutes ?? 'durata non stimata'} minuti di Task indipendenti.`
    parts.push(`Includere “${activity.title}” nello Sprint “${result.sprint_title}”? ${capacity}`)
  }
  if (result.current_id) {
    parts.push(`Interrompere il timer di “${result.current_title}” e riportarla a To Do; avviare “${activity.title}” In Progress con un nuovo timer?`)
  }
  return { title: result.current_id ? 'Conferma cambio attività' : 'Conferma inclusione nello Sprint', message: parts.join(' ') }
}

export function useTransitionConfirmation() {
  const pending = useRef<((answer: boolean) => void) | null>(null)
  const [prompt, setPrompt] = useState<{ title: string; message: string } | null>(null)
  const request = useCallback<RequestTransitionConfirmation>((title, message) => {
    if (pending.current) return Promise.resolve(false)
    return new Promise(resolve => { pending.current = resolve; setPrompt({ title, message }) })
  }, [])
  const answer = useCallback((accepted: boolean) => {
    const resolve = pending.current
    pending.current = null
    setPrompt(null)
    resolve?.(accepted)
  }, [])
  useEffect(() => () => { pending.current?.(false); pending.current = null }, [])
  const dialog = prompt && <div className="transition-confirm-overlay">
    <section className="transition-confirm" role="alertdialog" aria-modal="true" aria-labelledby="transition-confirm-title" aria-describedby="transition-confirm-message" onKeyDown={event => { if (event.key === 'Escape') answer(false) }}>
      <h2 id="transition-confirm-title">{prompt.title}</h2>
      <p id="transition-confirm-message">{prompt.message}</p>
      <div className="actions"><button className="secondary" autoFocus onClick={() => answer(false)}>Annulla</button><button onClick={() => answer(true)}>{prompt.title === 'Conferma cambio attività' ? 'Conferma cambio' : prompt.title === 'Conferma inclusione nello Sprint' ? 'Conferma inclusione' : 'Conferma transizione'}</button></div>
    </section>
  </div>
  return { request, dialog }
}
