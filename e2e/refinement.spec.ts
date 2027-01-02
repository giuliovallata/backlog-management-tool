import { expect, test, type Page } from '@playwright/test'

test.use({ hasTouch: true })

const owner = '00000000-0000-0000-0000-000000000231'
const user = { id: owner, email: 'refinement@example.test', aud: 'authenticated', role: 'authenticated',
  app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: owner, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.signature`
const story = { id: '30000000-0000-0000-0000-000000000231', owner_id: owner, title: 'Story da preparare', description: '',
  type: 'story', parent_id: null, priority: 'highest', rank: 1024, status: 'todo', estimate_points: null,
  estimate_minutes: null, due_date: null, archived_at: null, legacy_wip: false, created_at: '', updated_at: '', sync_version: 1 }
const ready = { ...story, id: '30000000-0000-0000-0000-000000000232', title: 'Story Ready', priority: 'high', rank: 2048,
  description: 'Risultato chiaro\nAcceptance Criteria:\n- Risultato verificato', estimate_points: 3 }
const child = { ...story, id: '30000000-0000-0000-0000-000000000233', title: 'Subtask esistente', type: 'subtask',
  parent_id: story.id, priority: 'none', rank: 1024, subtask_rank: 1024, estimate_minutes: null }
const sprint = { id: '20000000-0000-0000-0000-000000000231', owner_id: owner, starts_on: '2026-01-05',
  ends_on: '2026-01-11', goal: 'Sprint di test', capacity_minutes: 480, capacity_sp: 8, closed_at: null,
  closed_metrics: null, created_at: '', updated_at: '', sync_version: 1, lifecycle_state: 'active' }

async function open(page: Page) {
  const state = { activities: [{ ...story }, { ...ready }, { ...child }, { ...story, id: 'done', title: 'Story Done', status: 'done' },
    { ...story, id: 'task', title: 'Task indipendente', type: 'task', estimate_minutes: 30, estimate_points: null }] as Array<typeof story>,
    sprintLinks: [] as Array<Record<string, unknown>>, operations: [] as string[], aiCalls: 0 }
  await page.route('https://example.supabase.co/**', async route => {
    const url = new URL(route.request().url())
    const reply = (value: unknown) => route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify(value), headers: { 'access-control-allow-origin': '*' } })
    if (url.pathname === '/auth/v1/token') return reply({ access_token: token, refresh_token: 'refresh-test', token_type: 'bearer', expires_in: 3600, user })
    if (url.pathname === '/auth/v1/user') return reply(user)
    if (url.pathname === '/rest/v1/rpc/is_authorized') return reply(true)
    if (url.pathname === '/rest/v1/activities') return reply(state.activities)
    if (url.pathname === '/rest/v1/sprints') return reply([sprint])
    if (url.pathname === '/rest/v1/sprint_activities') return reply(state.sprintLinks)
    if (url.pathname === '/rest/v1/time_sessions' || url.pathname.startsWith('/rest/v1/strategic_') || ['/rest/v1/sprint_review_drafts','/rest/v1/sprint_reviews','/rest/v1/review_candidates','/rest/v1/sprint_planning_drafts','/rest/v1/sprint_plans','/rest/v1/sprint_replans','/rest/v1/sprint_retro_drafts','/rest/v1/sprint_retrospectives','/rest/v1/retro_improvements'].includes(url.pathname)) return reply([])
    if (url.pathname === '/rest/v1/rpc/apply_offline_operation') {
      const request = route.request().postDataJSON()
      state.operations.push(request.p_kind)
      const data = request.p_data
      if (request.p_kind === 'activity_update') Object.assign(state.activities.find(item => item.id === data.id) ?? {}, data.fields)
      if (request.p_kind === 'activity_create') state.activities.push({ ...child, ...data.fields, id: data.id, subtask_rank: 2048 })
      if (request.p_kind === 'activity_archive') {
        const target = state.activities.find(item => item.id === data.id)
        if (target) target.archived_at = data.at
      }
      if (request.p_kind === 'subtask_reorder') data.ids.forEach((id: string, index: number) => {
        const target = state.activities.find(item => item.id === id)
        if (target) target.subtask_rank = (index + 1) * 1024
      })
      if (request.p_kind === 'sprint_add') state.sprintLinks.push({ sprint_id: sprint.id, activity_id: data.activity_id, owner_id: owner, added_at: '' })
      return reply({ status: 'applied' })
    }
    return route.fulfill({ status: 404, body: '{}' })
  })
  await page.route('**/api/refine', async route => {
    state.aiCalls += 1
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      suggestions: [{ kind: 'description', text: 'Descrizione suggerita' },
        { kind: 'criterion', text: 'Criterio suggerito' }, { kind: 'subtask', text: 'Subtask suggerito' }],
      warnings: ['Chiarire il risultato finale'] }) })
  })
  await page.goto('/')
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password').fill('mock-password')
  await page.getByRole('button', { name: 'Accedi' }).click()
  await expect(page.getByRole('button', { name: 'Product Backlog' })).toBeVisible()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  return state
}

test('US11 Refinement manuale: filtri, bozza, AC, Subtask, conferma e riepilogo', async ({ page }) => {
  const state = await open(page)
  await expect(page.getByRole('button', { name: 'Refinement' })).toBeVisible()
  await expect(page.locator('.card').filter({ hasText: 'Story da preparare' }).first()).toContainText('Da rifinire')
  await page.getByRole('button', { name: 'Refinement' }).click()
  const list = page.getByRole('region', { name: 'User Story da rifinire' })
  await expect(list.getByRole('button')).toHaveCount(2)
  await page.getByLabel('Mostra Story').selectOption('ready')
  await expect(list.getByRole('button')).toHaveCount(1)
  await page.getByLabel('Mostra Story').selectOption('missing')
  await list.getByRole('button', { name: /Story da preparare/ }).click()
  const editor = page.getByRole('region', { name: 'Bozza Refinement' })
  await editor.getByLabel('Titolo *').fill('Story rifinita')
  await editor.locator(':scope > label textarea').fill('Risultato da ottenere')
  await editor.getByRole('button', { name: '+ Acceptance Criterion' }).click()
  await editor.getByRole('textbox', { name: 'Acceptance Criterion 1' }).fill('Il risultato è verificato')
  await editor.getByLabel('Stima (SP), solo manuale').fill('3,5')
  await editor.getByRole('button', { name: '+ Subtask' }).click()
  await editor.getByLabel('Titolo').last().fill('Nuovo Subtask')
  await editor.getByLabel('Stima minuti, solo manuale').last().fill('50')
  expect(state.operations).toHaveLength(0)
  page.once('dialog', dialog => dialog.dismiss())
  await editor.getByRole('button', { name: 'Salva Refinement' }).click()
  expect(state.operations).toHaveLength(0)
  page.once('dialog', dialog => dialog.accept())
  await editor.getByRole('button', { name: 'Salva Refinement' }).click()
  await expect(editor.getByText('Ready · tutti i criteri obbligatori sono presenti.')).toBeVisible()
  await expect(page.locator('.refinement-summary')).toContainText('1 Story distinte salvate · 1 passate a Ready')
  await expect.poll(() => state.activities.find(item => item.id === story.id)?.estimate_points).toBe(3.5)
  expect(state.activities.find(item => item.id === story.id)?.description).toContain('Acceptance Criteria:\n- Il risultato è verificato')
  await expect.poll(() => state.activities.filter(item => item.parent_id === story.id).length).toBe(2)
  await page.getByRole('button', { name: 'Torna al Product Backlog' }).click()
  await expect(page.locator('.card').filter({ hasText: 'Story rifinita' }).first()).toContainText('Ready')
})

test('US11 bozza non salvata, proposte AI singole e messaggio offline su Android', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const state = await open(page)
  await page.getByRole('button', { name: 'Refinement' }).tap()
  const list = page.getByRole('region', { name: 'User Story da rifinire' })
  await list.getByRole('button', { name: /Story da preparare/ }).tap()
  const editor = page.getByRole('region', { name: 'Bozza Refinement' })
  await editor.locator(':scope > label textarea').fill('Bozza non salvata')
  page.once('dialog', dialog => dialog.dismiss())
  await list.getByRole('button', { name: /Story Ready/ }).tap()
  await expect(editor.locator(':scope > label textarea')).toHaveValue('Bozza non salvata')
  await context.setOffline(true)
  await expect(editor.getByRole('button', { name: 'Suggerisci miglioramenti con AI' })).toBeDisabled()
  await expect(editor.getByText(/Assistente non disponibile offline/)).toBeVisible()
  expect(state.aiCalls).toBe(0)
  await context.setOffline(false)
  await editor.getByRole('button', { name: 'Suggerisci miglioramenti con AI' }).tap()
  await expect(editor.getByLabel('Proposta criterion')).toHaveValue('Criterio suggerito')
  await editor.locator('.refinement-suggestion').filter({ hasText: 'Acceptance Criterion' }).getByRole('button', { name: 'Rifiuta' }).tap()
  await editor.locator('.refinement-suggestion').filter({ hasText: 'Descrizione' }).getByRole('button', { name: 'Accetta nella bozza' }).tap()
  await expect(editor.locator(':scope > label textarea')).toHaveValue('Descrizione suggerita')
  expect(state.operations).toHaveLength(0)
  page.once('dialog', dialog => dialog.dismiss())
  await page.getByRole('button', { name: 'Torna al Product Backlog' }).tap()
  await expect(editor).toBeVisible()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Torna al Product Backlog' }).tap()
  await expect(editor).toHaveCount(0)
  expect(state.operations).toHaveLength(0)
})

test('US11 Story non Ready bloccata dalla scheda e salvata offline senza perdere la coda', async ({ page, context }) => {
  const state = await open(page)
  await page.getByRole('button', { name: 'Apri dettaglio Story da preparare' }).click()
  const sheet = page.getByRole('dialog', { name: 'Modifica attività' })
  await sheet.getByRole('button', { name: 'Aggiungi allo Sprint' }).click()
  await expect(sheet.getByRole('alert')).toContainText('Story da rifinire')
  expect(state.sprintLinks).toHaveLength(0)
  await sheet.getByRole('button', { name: 'Chiudi' }).click()
  await page.getByRole('button', { name: 'Refinement' }).click()
  await page.getByRole('region', { name: 'User Story da rifinire' }).getByRole('button', { name: /Story da preparare/ }).click()
  const editor = page.getByRole('region', { name: 'Bozza Refinement' })
  await editor.locator(':scope > label textarea').fill('Descrizione offline')
  await editor.getByRole('button', { name: '+ Acceptance Criterion' }).click()
  await editor.getByRole('textbox', { name: 'Acceptance Criterion 1' }).fill('Verifica offline')
  await editor.getByLabel('Stima (SP), solo manuale').fill('2')
  await context.setOffline(true)
  page.once('dialog', dialog => dialog.accept())
  await editor.getByRole('button', { name: 'Salva Refinement' }).click()
  await expect(page.locator('.sync-indicator')).toContainText('in attesa')
  expect(state.operations).toHaveLength(0)
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await expect(page.locator('.card').filter({ hasText: 'Story da preparare' }).first()).toContainText('Ready')
  await context.setOffline(false)
  await expect.poll(() => state.operations.filter(kind => kind === 'activity_update').length).toBe(1)
  expect(state.activities.find(item => item.id === story.id)?.description).toContain('Verifica offline')
})

test('US11 associazione precedente resta nello Sprint con avviso se la Story perde Ready', async ({ page }) => {
  const state = await open(page)
  state.sprintLinks.push({ sprint_id: sprint.id, activity_id: story.id, owner_id: owner, added_at: '' })
  await page.reload()
  await page.getByRole('button', { name: 'Sprint Backlog', exact: true }).click()
  await expect(page.locator('.sprint-story-card').filter({ hasText: 'Story da preparare' }))
    .toContainText('Story già nello Sprint, ora Da rifinire. Il collegamento resta valido.')
  expect(state.sprintLinks).toHaveLength(1)
})

test('BUG-010 AC di soli tab o marcatori restano Da rifinire online e offline', async ({ page, context }) => {
  const state = await open(page)
  state.activities.push({ ...ready, id: '30000000-0000-0000-0000-000000000234', title: 'AC solo tab',
    description: 'Descrizione\nAcceptance Criteria:\n\t', rank: 3072 })
  state.activities.push({ ...ready, id: '30000000-0000-0000-0000-000000000235', title: 'AC solo marcatori',
    description: 'Descrizione\nCriteri di accettazione:\n- * • 2) ', rank: 4096 })
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  for (const title of ['AC solo tab', 'AC solo marcatori']) {
    await expect(page.locator('.card').filter({ hasText: title }).first()).toContainText('Da rifinire')
  }
  await page.getByRole('button', { name: 'Refinement' }).click()
  const list = page.getByRole('region', { name: 'User Story da rifinire' })
  await page.getByLabel('Mostra Story').selectOption('missing')
  await list.getByRole('button', { name: /AC solo tab/ }).click()
  await expect(page.getByRole('region', { name: 'Bozza Refinement' })).toContainText('almeno un Acceptance Criterion')
  await page.getByRole('button', { name: 'Torna al Product Backlog' }).click()
  await page.getByRole('button', { name: 'Sprint Backlog', exact: true }).click()
  await page.getByRole('button', { name: 'Espandi sezione' }).click()
  await expect(page.getByLabel('Seleziona AC solo tab')).toBeDisabled()
  await expect(page.getByLabel('Seleziona AC solo marcatori')).toBeDisabled()
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await page.getByRole('button', { name: 'Apri dettaglio AC solo tab' }).click()
  const sheet = page.getByRole('dialog', { name: 'Modifica attività' })
  await sheet.getByRole('button', { name: 'Aggiungi allo Sprint' }).click()
  await expect(sheet.getByRole('alert')).toContainText('almeno un Acceptance Criterion')
  expect(state.sprintLinks).toHaveLength(0)
  expect(state.operations).toHaveLength(0)
})
