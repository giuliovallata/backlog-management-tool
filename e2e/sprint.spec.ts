import { expect, test, type Page } from '@playwright/test'

const userId = '00000000-0000-0000-0000-000000000041'
const user = { id: userId, email: 'owner@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: userId, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.signature`
const sprint = { id: 's', owner_id: userId, starts_on: '2026-01-05', ends_on: '2026-01-11', goal: 'Obiettivo settimanale', capacity_minutes: 480, capacity_sp: 5, closed_at: null, closed_metrics: null, created_at: '', updated_at: '' }
const activity = { id: 'a', owner_id: userId, title: 'Story pianificata', description: '', type: 'story', parent_id: null, priority: 'highest', rank: 1024, status: 'todo', estimate_points: 3, estimate_minutes: null, due_date: null, archived_at: null, legacy_wip: false, created_at: '', updated_at: '' }
const links = [{ sprint_id: 's', activity_id: 'a', owner_id: userId, added_at: '', closed_snapshot: null }]

async function openBoard(page: Page) {
  const state = { activities: [{ ...activity }], links: [...links], savedPoints: null as number | null }
  await page.route('https://example.supabase.co/**', async route => {
    const url = new URL(route.request().url())
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } })
    if (url.pathname === '/auth/v1/token') return json({ access_token: token, refresh_token: 'test-refresh', token_type: 'bearer', expires_in: 3600, user })
    if (url.pathname === '/auth/v1/user') return json(user)
    if (url.pathname === '/rest/v1/rpc/is_authorized') return json(true)
    if (url.pathname === '/rest/v1/activities') {
      if (route.request().method() === 'POST') {
        const input = route.request().postDataJSON()
        state.savedPoints = input.estimate_points
        state.activities.push({ ...activity, ...input, id: 'new-story', rank: 2048 })
        return json({ id: 'new-story' })
      }
      return json(state.activities)
    }
    if (url.pathname === '/rest/v1/sprints') return json([sprint])
    if (url.pathname === '/rest/v1/sprint_activities') return json(state.links)
    if (url.pathname === '/rest/v1/rpc/add_sprint_activity') {
      const input = route.request().postDataJSON()
      state.links.push({ sprint_id: input.p_sprint_id, activity_id: input.p_activity_id, owner_id: userId, added_at: '', closed_snapshot: null })
      return json(null)
    }
    if (url.pathname === '/rest/v1/time_sessions') return json([])
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' })
  })
  await page.goto('/')
  await page.getByLabel('Email').fill('owner@example.test')
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button', { name: 'Accedi' }).click()
  await expect(page.getByRole('heading', { name: 'Obiettivo settimanale' })).toBeVisible()
  return state
}

test('Kanban a quattro colonne desktop e Product Backlog raggiungibile', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBoard(page)
  await expect(page.locator('.kanban-column')).toHaveCount(4)
  const columns = await page.locator('.kanban').evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length)
  expect(columns).toBe(4)
  await expect(page.getByText('Story pianificata')).toBeVisible()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await expect(page.getByRole('heading', { name: 'Le tue attività' })).toBeVisible()
})

test('Kanban in sezioni verticali su viewport Android', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openBoard(page)
  const columns = await page.locator('.kanban').evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length)
  expect(columns).toBe(1)
  await expect(page.getByRole('heading', { name: 'In Progress' })).toBeVisible()
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(width).toBeLessThanOrEqual(390)
})

test('5 SP restano invariati dopo scroll, pianificazione, riapertura e ricaricamento', async ({ page }) => {
  const state = await openBoard(page)
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await page.getByRole('button', { name: /Nuova attività/ }).click()
  await page.getByLabel('Titolo *').fill('Story da 5 SP')
  const points = page.getByLabel('Stima (SP)')
  await points.fill('5')
  await points.hover()
  for (let index = 0; index < 17; index++) await page.mouse.wheel(0, 100)
  await expect(points).toHaveValue('5')
  await page.getByRole('button', { name: 'Salva' }).click()
  await expect(page.getByRole('heading', { name: 'Story da 5 SP' })).toBeVisible()
  expect(state.savedPoints).toBe(5)
  await page.getByRole('button', { name: 'Sprint', exact: true }).click()
  await page.getByLabel('Attività da aggiungere').selectOption('new-story')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Aggiungi', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Story da 5 SP' })).toBeVisible()
  await expect(page.getByText('SP pianificati').locator('..')).toContainText('8')
  expect(state.activities.find(item => item.id === 'new-story')?.estimate_points).toBe(5)
  await page.locator('.kanban-card').filter({ hasText: 'Story da 5 SP' }).getByRole('button', { name: 'Apri' }).click()
  await expect(page.getByLabel('Stima (SP)')).toHaveValue('5')
  await page.getByRole('button', { name: 'Chiudi', exact: true }).click()
  await page.reload()
  await expect(page.getByText('SP pianificati').locator('..')).toContainText('8')
  await page.locator('.kanban-card').filter({ hasText: 'Story da 5 SP' }).getByRole('button', { name: 'Apri' }).click()
  await expect(page.getByLabel('Stima (SP)')).toHaveValue('5')
})
