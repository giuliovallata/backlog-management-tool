// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onRequestPost } from '../../functions/api/refine'
import type { Env } from '../../functions/_lib/shared'

const env: Env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'public-test',
  SUPABASE_SERVICE_ROLE_KEY: 'server-only-test', OPENAI_API_KEY: 'provider-test', AI_ENABLED: 'true', AI_ENV: 'preview',
  AI_TEXT_MODEL: 'gpt-6-luna', AI_TRANSCRIBE_MODEL: 'gpt-transcribe', AI_TEXT_INPUT_USD_PER_MILLION: '0.1',
  AI_TEXT_CACHED_INPUT_USD_PER_MILLION: '0.01', AI_TEXT_CACHE_WRITE_USD_PER_MILLION: '0.125',
  AI_TEXT_OUTPUT_USD_PER_MILLION: '0.5', AI_TRANSCRIBE_USD_PER_MINUTE: '0.0045' }
const owner = '00000000-0000-0000-0000-000000000221'
const storyId = '30000000-0000-0000-0000-000000000221'
const story = { id: storyId, owner_id: owner, type: 'story', title: 'Story autorizzata', status: 'todo', archived_at: null,
  description: 'Risultato\nAcceptance Criteria:\n- Verificato', estimate_points: null }
const child = { ...story, id: '30000000-0000-0000-0000-000000000222', type: 'subtask', parent_id: storyId,
  title: 'Subtask esistente', description: 'Dettaglio Subtask' }
const request = (activityId = storyId) => new Request('https://app.test/api/refine', { method: 'POST',
  headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' }, body: JSON.stringify({ activityId }) })

function mockNetwork(directive: unknown, reservation = 'reserved') {
  const calls: string[] = []
  const handler = vi.fn(async (input: string | URL | Request) => {
    const url = String(input); calls.push(url)
    const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
    if (url.endsWith('/auth/v1/user')) return response({ id: owner })
    if (url.endsWith('/rpc/is_authorized')) return response(true)
    if (url.endsWith('/rpc/reserve_ai_usage')) return response({ status: reservation })
    if (url.endsWith('/rpc/finish_ai_usage')) return new Response(null, { status: 204 })
    if (url.includes('/activities?')) return response([story, child, { ...story, id: 'private', owner_id: 'other', title: 'Altra persona' }])
    if (url.includes('/strategic_nodes?')) return response([
      { id: 'kr', owner_id: owner, kind: 'kr', parent_id: 'objective', title: 'KR legato', archived_at: null },
      { id: 'objective', owner_id: owner, kind: 'objective', title: 'Objective padre', archived_at: null }])
    if (url.includes('/strategic_links?')) return response([{ activity_id: storyId, kr_id: 'kr', removed_at: null, owner_id: owner }])
    if (url.includes('/sprints?') || url.includes('/sprint_activities?') || url.includes('/time_sessions?') ||
      url.includes('/strategic_updates?') || url.includes('/strategic_changes?')) return response([])
    if (url.endsWith('/v1/chat/completions')) return response({ choices: [{ message: { content: JSON.stringify(directive) } }],
      usage: { prompt_tokens: 100, completion_tokens: 40 } })
    return response({}, 404)
  })
  vi.stubGlobal('fetch', handler)
  return calls
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Pages Function Refinement con API simulate', () => {
  it('invia solo il contesto autorizzato, riserva il budget e restituisce proposte senza scritture', async () => {
    const calls = mockNetwork({ suggestions: [{ kind: 'criterion', text: 'Esito controllabile' },
      { kind: 'subtask', text: 'Preparare la prova' }], warnings: ['Chiarire il risultato'] })
    const response = await onRequestPost({ request: request(), env })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ suggestions: [{ kind: 'criterion' }, { kind: 'subtask' }] })
    expect(calls.findIndex(item => item.endsWith('/rpc/reserve_ai_usage'))).toBeLessThan(calls.findIndex(item => item.endsWith('/v1/chat/completions')))
    expect(calls.some(item => item.endsWith('/rpc/finish_ai_usage'))).toBe(true)
    expect(calls.some(item => item.includes('apply_offline_operation') || item.includes('apply_strategic_operation'))).toBe(false)
    const call = vi.mocked(fetch).mock.calls.find(([input]) => String(input).endsWith('/v1/chat/completions'))
    const body = JSON.parse(String(call?.[1]?.body)) as { messages: Array<{ content: string }> }
    const context = body.messages[1].content
    expect(context).toContain('Verificato')
    expect(context).toContain('Subtask esistente')
    expect(context).toContain('KR legato')
    expect(context).toContain('Objective padre')
    expect(context).not.toContain('Altra persona')
    expect(context).not.toContain('estimate_points')
  })
  it('rifiuta stime strutturate dopo contabilizzazione, senza applicarle', async () => {
    const calls = mockNetwork({ suggestions: [{ kind: 'subtask', text: 'Preparare', estimate_minutes: 30 }], warnings: [] })
    const response = await onRequestPost({ request: request(), env })
    expect(response.status).toBe(422)
    expect(calls.some(item => item.endsWith('/rpc/finish_ai_usage'))).toBe(true)
    expect(calls.some(item => item.includes('apply_offline_operation'))).toBe(false)
  })
  it('blocca budget esaurito, Story non autorizzata e AI disabilitata prima del provider', async () => {
    const calls = mockNetwork({ suggestions: [], warnings: [] }, 'budget_exhausted')
    expect((await onRequestPost({ request: request(), env })).status).toBe(429)
    expect(calls.some(item => item.includes('api.openai.com'))).toBe(false)
    mockNetwork({ suggestions: [], warnings: [] })
    expect((await onRequestPost({ request: request('30000000-0000-0000-0000-000000000299'), env })).status).toBe(404)
    const disabledCalls = mockNetwork({ suggestions: [], warnings: [] })
    expect((await onRequestPost({ request: request(), env: { ...env, AI_ENABLED: 'false' } })).status).toBe(503)
    expect(disabledCalls.some(item => item.includes('api.openai.com'))).toBe(false)
  })
})
