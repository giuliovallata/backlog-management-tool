import { expect, test, type Page } from '@playwright/test'

const userId = '00000000-0000-0000-0000-000000000041'
const user = { id: userId, email: 'owner@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: userId, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.signature`
const sprint = { id: 's', owner_id: userId, starts_on: '2026-01-05', ends_on: '2026-01-11', goal: 'Obiettivo settimanale', capacity_minutes: 480, capacity_sp: 5, closed_at: null, closed_metrics: null, created_at: '', updated_at: '', sync_version: 1, lifecycle_state: 'active' as 'active' | 'draft' | 'closed' }
const activity = { id: 'a', owner_id: userId, title: 'Story pianificata', description: 'Risultato chiaro\nAcceptance Criteria:\n- Risultato verificato', type: 'story', parent_id: null, priority: 'highest', rank: 1024, status: 'todo', estimate_points: 3, estimate_minutes: null, due_date: null as string | null, archived_at: null, legacy_wip: false, created_at: '', updated_at: '', sync_version: 1 }
const links = [{ sprint_id: 's', activity_id: 'a', owner_id: userId, added_at: '', closed_snapshot: null }]

async function openBoard(page: Page, withSprint = true) {
  const state = { activities: [{ ...activity }], sprints: withSprint ? [{ ...sprint }] : [] as Array<typeof sprint>,
    links: withSprint ? [...links] : [] as typeof links, savedPoints: null as number | null,
    strategicNodes: [] as Array<Record<string, unknown>>, strategicLinks: [] as Array<Record<string, unknown>>,
    reviewDrafts: [] as Array<{ sprint_id:string; owner_id:string; content:Record<string,unknown>; revision:number; updated_at:string }>,
    reviews: [] as Array<Record<string,unknown>>, reviewCandidates: [] as Array<Record<string,unknown>>,
    planningDrafts: [] as Array<{owner_id:string;content:Record<string,unknown>;revision:number;updated_at:string}>,
    initialPlans: [] as Array<{sprint_id:string;owner_id:string;snapshot:Record<string,unknown>;activated_at:string}>,
    replans: [] as Array<Record<string,unknown>>,
    retroDrafts: [] as Array<{sprint_id:string;owner_id:string;content:Record<string,unknown>;revision:number;updated_at:string}>,
    retrospectives: [] as Array<Record<string,unknown>>,
    retroImprovements: [] as Array<Record<string,unknown>>,
    reviewSaveCalls: 0, reviewSaveDelayMs: 0,
    sessions: [] as Array<{ id: string; owner_id: string; activity_id: string; sprint_id: string | null; started_at: string; ended_at: string | null }>,
    receipts: new Set<string>(), injectFieldConflict: false, resolutions: 0,
    injectTimeConflict: false, timeResolution: null as Record<string, unknown> | null,
    dropReplyAfterApply: false, injectSprintConflict: false, injectPlanningConflict: false, injectSwitchConflict: false,
    injectReviewConflict: false,
    transitionRequests: [] as Array<Record<string, unknown>> }
  function linkActivity(sprintId:string,activityId:string) {
    const add=(id:string)=>{if(!state.links.some(link=>link.sprint_id===sprintId&&link.activity_id===id))state.links.push({sprint_id:sprintId,activity_id:id,owner_id:userId,added_at:'',closed_snapshot:null})}
    add(activityId)
    if(state.activities.find(a=>a.id===activityId)?.type==='story')state.activities.filter(a=>a.type==='subtask'&&a.parent_id===activityId&&!a.archived_at).forEach(a=>add(a.id))
  }
  await page.route('https://example.supabase.co/**', async route => {
    const url = new URL(route.request().url())
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } })
    if (url.pathname === '/auth/v1/token') return json({ access_token: token, refresh_token: 'test-refresh', token_type: 'bearer', expires_in: 3600, user })
    if (url.pathname === '/auth/v1/user') return json(user)
    if (url.pathname === '/rest/v1/rpc/is_authorized') return json(true)
    if (url.pathname === '/rest/v1/activities') return json(state.activities)
    if (url.pathname === '/rest/v1/sprints') return json(state.sprints)
    if (url.pathname === '/rest/v1/sprint_activities') return json(state.links)
    if (url.pathname === '/rest/v1/time_sessions') return json(state.sessions)
    if (url.pathname === '/rest/v1/strategic_nodes') return json(state.strategicNodes)
    if (url.pathname === '/rest/v1/strategic_links') return json(state.strategicLinks)
    if (url.pathname === '/rest/v1/sprint_review_drafts') return json(state.reviewDrafts)
    if (url.pathname === '/rest/v1/sprint_reviews') return json(state.reviews)
    if (url.pathname === '/rest/v1/review_candidates') return json(state.reviewCandidates)
    if (url.pathname === '/rest/v1/sprint_planning_drafts') return json(state.planningDrafts)
    if (url.pathname === '/rest/v1/sprint_plans') return json(state.initialPlans)
    if (url.pathname === '/rest/v1/sprint_replans') return json(state.replans)
    if (url.pathname === '/rest/v1/sprint_retro_drafts') return json(state.retroDrafts)
    if (url.pathname === '/rest/v1/sprint_retrospectives') return json(state.retrospectives)
    if (url.pathname === '/rest/v1/retro_improvements') return json(state.retroImprovements)
    if (['/rest/v1/strategic_updates','/rest/v1/strategic_changes'].includes(url.pathname)) return json([])
    if (url.pathname === '/rest/v1/rpc/reconcile_offline_sessions') {
      const input = route.request().postDataJSON()
      state.timeResolution = input
      state.receipts.add(input.p_operation_id)
      return json({ status: 'applied' })
    }
    if (url.pathname === '/rest/v1/rpc/apply_offline_operation') {
      const input = route.request().postDataJSON()
      if (state.receipts.has(input.p_operation_id)) return json({ status: 'applied' })
      if (input.p_kind==='planning_activate' && state.reviews.some(review=>review.retro_required && !state.retrospectives.some(retro=>retro.sprint_id===review.sprint_id)))
        return json({status:'conflict',reason:'retro_required'})
      if (input.p_kind==='retro_save') {
        const draft=state.retroDrafts.find(item=>item.sprint_id===input.p_data.sprint_id)
        if((draft?.revision??0)!==input.p_expected.revision)return json({status:'conflict',reason:'retro_draft_changed',remote:draft})
        if(draft){draft.content=input.p_data.content;draft.revision++}
        else state.retroDrafts.push({sprint_id:input.p_data.sprint_id,owner_id:userId,content:input.p_data.content,revision:1,updated_at:new Date().toISOString()})
        state.receipts.add(input.p_operation_id);return json({status:'applied'})
      }
      if(input.p_kind==='retro_abandon'){state.retroDrafts=state.retroDrafts.filter(item=>item.sprint_id!==input.p_data.sprint_id);state.receipts.add(input.p_operation_id);return json({status:'applied'})}
      if(input.p_kind==='retro_finalize') {
        const draft=state.retroDrafts.find(item=>item.sprint_id===input.p_data.sprint_id)
        if(!draft||draft.revision!==input.p_expected.revision)return json({status:'conflict',reason:'retro_draft_changed',remote:draft})
        const prior=state.retroImprovements.find(item=>item.cycle_state==='current')
        const previous=prior?{action:structuredClone(prior),task:structuredClone(state.activities.find(item=>item.id===prior.id))}:null
        if(prior&&['close','replace'].includes(input.p_data.content.verification?.decision)){prior.cycle_state='closed';prior.version=Number(prior.version)+1}
        const action=input.p_data.content.new_action,id=input.p_data.new_task_id
        if(action){state.activities.push({...activity,id,title:action.title,description:`Problema: ${action.problem}`,type:'task',priority:action.priority,
          estimate_points:null,estimate_minutes:action.estimate_minutes,status:'todo'});state.retroImprovements.push({id,owner_id:userId,source_sprint_id:input.p_data.sprint_id,
            problem:action.problem,action_title:action.title,expected_result:action.expected_result,verification_criterion:action.criterion,cycle_state:'current',version:1,created_at:new Date().toISOString(),ended_at:null})}
        state.retrospectives.push({sprint_id:input.p_data.sprint_id,owner_id:userId,content:input.p_data.content,
          evidence:{review:state.reviews.find(item=>item.sprint_id===input.p_data.sprint_id),plan:state.initialPlans.find(item=>item.sprint_id===input.p_data.sprint_id)??null,replans:state.replans.filter(item=>item.sprint_id===input.p_data.sprint_id)},
          previous_action:previous,created_action_id:action?id:null,finalized_at:new Date().toISOString()})
        state.retroDrafts=state.retroDrafts.filter(item=>item.sprint_id!==input.p_data.sprint_id)
        state.receipts.add(input.p_operation_id);return json({status:'applied'})
      }
      if (input.p_kind === 'sprint_close') return json({ status:'conflict', reason:'review_required' })
      if (input.p_kind === 'planning_save') {
        const draft=state.planningDrafts[0]
        if ((draft?.revision ?? 0)!==input.p_expected.revision) return json({status:'conflict',reason:'planning_draft_changed',remote:draft})
        if (draft) {draft.content=input.p_data.content;draft.revision++}
        else state.planningDrafts.push({owner_id:userId,content:input.p_data.content,revision:1,updated_at:new Date().toISOString()})
        state.receipts.add(input.p_operation_id);return json({status:'applied'})
      }
      if (input.p_kind === 'planning_abandon') {state.planningDrafts=[];state.receipts.add(input.p_operation_id);return json({status:'applied'})}
      if (input.p_kind === 'planning_activate') {
        if (state.injectSprintConflict) {
          state.injectSprintConflict=false
          state.sprints.push({...sprint,id:'remote-sprint',goal:'Sprint remoto'})
          return json({status:'conflict',reason:'active_sprint_exists'})
        }
        if (state.sprints.some(item => item.lifecycle_state==='active')) return json({status:'conflict',reason:'active_sprint_exists'})
        const content=input.p_data.content
        const id=input.p_data.new_sprint_id
        state.sprints.push({...sprint,...content,id,goal:content.goal,lifecycle_state:'active'})
        for(const activityId of content.selected_ids) linkActivity(id,activityId)
        state.initialPlans.push({sprint_id:id,owner_id:userId,snapshot:{...content,activities:state.activities.filter(item => state.links.some(link=>link.sprint_id===id&&link.activity_id===item.id))},activated_at:new Date().toISOString()})
        state.planningDrafts=[];state.receipts.add(input.p_operation_id);return json({status:'applied',sprint_id:id})
      }
      if (input.p_kind === 'planning_replan') {
        state.replans.push({id:input.p_operation_id,operation_id:input.p_operation_id,sprint_id:input.p_data.sprint_id,owner_id:userId,
          previous_remaining_minutes:null,remaining_minutes:input.p_data.remaining_minutes,changes:input.p_data.changes,source:input.p_data.source,created_at:new Date().toISOString()})
        for (const change of input.p_data.changes) if(change.action==='add') linkActivity(input.p_data.sprint_id,change.activity_id); else if (change.action==='remove') state.links=state.links.filter(link => !(link.sprint_id===input.p_data.sprint_id && link.activity_id===change.activity_id))
        state.receipts.add(input.p_operation_id);return json({status:'applied'})
      }
      if (input.p_kind === 'review_save') {
        state.reviewSaveCalls += 1
        if (state.reviewSaveDelayMs) await new Promise(resolve => setTimeout(resolve, state.reviewSaveDelayMs))
        const draft = state.reviewDrafts.find(item => item.sprint_id === input.p_data.sprint_id)
        if ((draft?.revision ?? 0) !== input.p_expected.revision) return json({ status:'conflict',reason:'review_draft_changed',remote:draft })
        if (draft) { draft.content = input.p_data.content; draft.revision += 1 }
        else state.reviewDrafts.push({ sprint_id:input.p_data.sprint_id, owner_id:userId,
          content:input.p_data.content, revision:1, updated_at:new Date().toISOString() })
        state.receipts.add(input.p_operation_id); return json({ status:'applied' })
      }
      if (input.p_kind === 'review_abandon') {
        state.reviewDrafts = state.reviewDrafts.filter(item => item.sprint_id !== input.p_data.sprint_id)
        state.receipts.add(input.p_operation_id); return json({ status:'applied' })
      }
      if (input.p_kind === 'review_finalize') {
        if (state.injectReviewConflict) { state.injectReviewConflict = false; return json({status:'conflict',reason:'review_snapshot_changed',remote:{sprint_version:2}}) }
        const draft = state.reviewDrafts.find(item => item.sprint_id === input.p_data.sprint_id)
        if (!draft || draft.revision !== input.p_expected.revision) return json({ status:'conflict',reason:'review_draft_changed',remote:draft })
        const target = state.sprints.find(item => item.id === input.p_data.sprint_id)
        if (!target || target.lifecycle_state !== 'active') return json({status:'conflict',reason:'review_sprint_changed'})
        const original = structuredClone(state.activities)
        target.closed_at = new Date().toISOString(); target.lifecycle_state = 'closed'
        const content = input.p_data.content as {decisions:Record<string,{action:string;fields?:Record<string,unknown>}>;adaptations:Array<{kind:string;id:string;activity_id?:string;fields?:Record<string,unknown>}>;baseline:unknown}
        state.reviews.push({ sprint_id:target.id,owner_id:userId,content,before_snapshot:{sprint:{...target,closed_at:null},activities:original,sessions:[]},
          strategy_snapshot:{rows:[]},metrics:{capacity_minutes:480,capacity_sp:5,planned_sp:3,completed_sp:0,actual_seconds:0,total_count:1,completed_count:0,independent_task_estimate_minutes:0},
          applied_adaptations:content.adaptations,finalized_at:new Date().toISOString(),retro_required:true })
        for (const [id, decision] of Object.entries(content.decisions)) {
          const activity = state.activities.find(item => item.id === id)
          if (decision.action === 'refine' && activity) Object.assign(activity,decision.fields)
          if (decision.action === 'archive' && activity) activity.archived_at = new Date().toISOString()
          if (['keep','refine'].includes(decision.action)) state.reviewCandidates.push({activity_id:id,sprint_id:target.id,owner_id:userId,review_id:input.p_operation_id,superseded_at:null})
        }
        for (const item of content.adaptations) {
          if (item.kind === 'create') state.activities.push({ ...activity,...item.fields,id:item.id,status:'todo',rank:2048 })
        }
        state.reviewDrafts = state.reviewDrafts.filter(item => item.sprint_id !== target.id)
        state.receipts.add(input.p_operation_id); return json({status:'applied'})
      }
      if (input.p_kind === 'transition' && state.injectTimeConflict) {
        state.injectTimeConflict = false
        const remoteSession = { id: 'remote-session', owner_id: userId, activity_id: 'remote-task', sprint_id: null,
          started_at: new Date(Date.now() - (state.sessions.length ? 100 : 60000)).toISOString(), ended_at: null }
        state.sessions.push(remoteSession)
        state.activities.push({ ...activity, id: 'remote-task', title: 'Attività remota', status: 'in_progress' })
        return json({ status: 'conflict', reason: 'wip_changed', remote: {
          activity: { id: 'remote-task', title: 'Attività remota' },
          session: remoteSession
        } })
      }
      if (input.p_kind === 'transition' && state.injectSwitchConflict) {
        state.injectSwitchConflict = false
        return json({ status: 'conflict', reason: 'switch_confirmation_required' })
      }
      if (input.p_kind === 'session_reconcile') state.timeResolution = input
      if (input.p_kind === 'sprint_create' && state.injectSprintConflict) {
        state.injectSprintConflict = false
        const remote = { ...sprint, id: 'remote-sprint', goal: 'Sprint remoto' }
        state.sprints.push(remote)
        return json({ status: 'conflict', reason: 'active_sprint_exists', remote })
      }
      if (input.p_kind === 'sprint_add' && state.injectPlanningConflict) {
        state.injectPlanningConflict = false
        return json({ status: 'conflict', reason: 'planning_changed', remote: { sprint: state.sprints[0], activity: state.activities.find(item => item.id === input.p_data.activity_id) } })
      }
      if (input.p_kind === 'sprint_create_draft' || input.p_kind === 'sprint_choose_active') {
        if (input.p_kind === 'sprint_choose_active') state.sprints.forEach(item => { if (item.lifecycle_state === 'active') item.lifecycle_state = 'draft' })
        state.sprints.push({ ...sprint, ...input.p_data.fields, id: input.p_data.id,
          lifecycle_state: input.p_kind === 'sprint_create_draft' ? 'draft' : 'active' })
      }
      if (input.p_kind === 'activity_create') {
        state.savedPoints = input.p_data.fields.estimate_points
        state.activities.push({ ...activity, ...input.p_data.fields, id: input.p_data.id, rank: 2048 })
        if(input.p_data.fields.type==='subtask') for(const link of [...state.links]) if(link.activity_id===input.p_data.fields.parent_id&&state.sprints.some(s=>s.id===link.sprint_id&&s.lifecycle_state!=='closed'))linkActivity(link.sprint_id,input.p_data.id)
      }
      if (input.p_kind === 'activity_update') {
        const target = state.activities.find(item => item.id === input.p_data.id)
        if (state.injectFieldConflict && target) {
          state.injectFieldConflict = false
          target.title = 'Titolo remoto'
          return json({ status: 'conflict', reason: 'field_conflict', fields: {
            title: { base: input.p_expected.fields.title, local: input.p_data.fields.title, remote: target.title }
          }, remote: target })
        }
        if (target) Object.assign(target, input.p_data.fields)
        if (input.p_data.resolution) state.resolutions += 1
      }
      if (input.p_kind === 'activity_archive') {
        const target = state.activities.find(item => item.id === input.p_data.id)
        if (target) target.archived_at = input.p_data.at
      }
      if (input.p_kind === 'sprint_add' && !state.links.some(link => link.sprint_id === input.p_data.sprint_id && link.activity_id === input.p_data.activity_id))
        linkActivity(input.p_data.sprint_id,input.p_data.activity_id)
      if (input.p_kind === 'sprint_remove') state.links = state.links.filter(link => !(link.sprint_id === input.p_data.sprint_id && link.activity_id === input.p_data.activity_id))
      if (input.p_kind === 'activity_reorder') (input.p_data.ids as string[]).forEach((id, index) => {
        const item = state.activities.find(activity => activity.id === id)
        if (item) item.rank = (index + 1) * 1024
      })
      if (input.p_kind === 'subtask_reorder') (input.p_data.ids as string[]).forEach((id, index) => {
        const child = state.activities.find(item => item.id === id)
        if (child) Object.assign(child, { subtask_rank: (index + 1) * 1024 })
      })
      if (input.p_kind === 'transition') {
        const current = state.activities.find(item => item.status === 'in_progress' && !item.legacy_wip)
        if ((input.p_expected.current_id ?? null) !== (current?.id ?? null)) return json({ status: 'conflict', reason: 'wip_changed' })
        if (input.p_data.status === 'in_progress' && current && current.id !== input.p_data.activity_id) {
          if (input.p_data.confirmed_switch_from_id !== current.id) return json({ status: 'conflict', reason: 'switch_confirmation_required' })
          current.status = 'todo'
          const previous = state.sessions.find(session => session.activity_id === current.id && !session.ended_at)
          if (previous) previous.ended_at = input.p_data.at
        }
        state.transitionRequests.push(input)
        if (input.p_data.include_sprint_id && !state.links.some(link => link.sprint_id === input.p_data.include_sprint_id && link.activity_id === input.p_data.activity_id))
          linkActivity(input.p_data.include_sprint_id,input.p_data.activity_id)
        const target = state.activities.find(item => item.id === input.p_data.activity_id)
        if (target) target.status = input.p_data.status
        if (input.p_data.status === 'in_progress') state.sessions.push({ id: input.p_data.new_session_id, owner_id: userId,
          activity_id: input.p_data.activity_id, sprint_id: input.p_data.include_sprint_id ?? state.links.find(link => link.activity_id === input.p_data.activity_id)?.sprint_id ?? null,
          started_at: input.p_data.at, ended_at: null })
      }
      state.receipts.add(input.p_operation_id)
      if (state.dropReplyAfterApply) { state.dropReplyAfterApply = false; return route.abort('failed') }
      return json({ status: 'applied' })
    }
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' })
  })
  await page.goto('/')
  await page.getByLabel('Email').fill('owner@example.test')
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button', { name: 'Accedi' }).click()
  await expect(page.getByRole('heading', { name: withSprint ? 'Obiettivo settimanale' : 'Sprint Backlog', exact: true })).toBeVisible()
  return state
}

async function dragCard(page: Page, title: string, status: 'todo' | 'in_progress' | 'blocked' | 'done') {
  const source = page.locator('.kanban-card').filter({ hasText: title }).locator('.kanban-open')
  const target = page.locator(`.kanban-column[data-status="${status}"]`)
  await source.scrollIntoViewIfNeeded()
  await target.scrollIntoViewIfNeeded()
  const from = await source.boundingBox(), to = await target.boundingBox()
  if (!from || !to) throw new Error('Kanban non visibile per il trascinamento')
  const x = from.x + from.width / 2, y = from.y + from.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 12, y + 10, { steps: 4 })
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 })
  await expect(target).toHaveClass(/kanban-column-over/)
  await page.mouse.up()
  // dnd-kit suppresses document click events for 50 ms after release.
  // Wait for that guard before simulating a separate confirmation click.
  await page.waitForTimeout(100)
}

test('Kanban a quattro colonne desktop e Product Backlog raggiungibile', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBoard(page)
  await expect(page.locator('.kanban-column')).toHaveCount(4)
  const columns = await page.locator('.kanban').evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length)
  expect(columns).toBe(4)
  await expect(page.getByRole('button', { name: 'Apri dettaglio Story pianificata' })).toBeVisible()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await expect(page.getByRole('heading', { name: 'Le tue attività' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Apri dettaglio Story pianificata' })).toHaveCount(0)
  await expect(page.getByText('Il Product Backlog è vuoto')).toBeVisible()
})

test('ENH-010 menu Stato nella scheda è utilizzabile da tastiera', async ({ page }) => {
  const state = await openBoard(page)
  const statusButton = page.getByRole('button', { name: 'Cambia stato di Story pianificata' })
  await statusButton.press('Enter')
  const menu = page.getByRole('group', { name: 'Nuovo stato di Story pianificata' })
  await expect(menu).toBeVisible()
  await menu.getByRole('button', { name: 'Blocked' }).press('Enter')
  await expect.poll(() => state.transitionRequests.length).toBe(1)
  expect(state.transitionRequests[0].p_data).toMatchObject({ activity_id: 'a', status: 'blocked' })
})

test('ENH-010 drop nella stessa colonna e fuori Kanban non scrive; dettaglio e stato sono accessibili da tastiera', async ({ page }) => {
  const state = await openBoard(page)
  const open = page.getByRole('button', { name: 'Apri dettaglio Story pianificata' })
  await expect(page.locator('.kanban-card select')).toHaveCount(0)
  await dragCard(page, 'Story pianificata', 'todo')
  expect(state.transitionRequests).toHaveLength(0)
  const source = page.locator('.kanban-card').filter({ hasText: 'Story pianificata' }).locator('.kanban-open')
  const hint = page.locator('.kanban-hint')
  const from = await source.boundingBox(), to = await hint.boundingBox()
  if (!from || !to) throw new Error('Kanban non visibile')
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 12, { steps: 4 })
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 })
  await page.mouse.up()
  expect(state.transitionRequests).toHaveLength(0)
  const cancelFrom = await source.boundingBox()
  if (!cancelFrom) throw new Error('Kanban non visibile dopo il drop non valido')
  await page.mouse.move(cancelFrom.x + cancelFrom.width / 2, cancelFrom.y + cancelFrom.height / 2)
  await page.mouse.down()
  await page.mouse.move(cancelFrom.x + cancelFrom.width / 2 + 12, cancelFrom.y + cancelFrom.height / 2 + 12, { steps: 4 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect(state.transitionRequests).toHaveLength(0)
  await expect(page.locator('.kanban-card-dragging')).toHaveCount(0)
  // Let the cancelled drag finish swallowing its synthetic click before using
  // the independent status control.
  await page.waitForTimeout(420)
  const statusButton = page.getByRole('button', { name: 'Cambia stato di Story pianificata' })
  await statusButton.click()
  const statusMenu = page.getByRole('group', { name: 'Nuovo stato di Story pianificata' })
  await expect(statusMenu).toBeVisible()
  await statusMenu.getByRole('button', { name: 'Blocked' }).click()
  await expect.poll(() => state.transitionRequests.length).toBe(1)
  expect(state.transitionRequests[0].p_data).toMatchObject({ activity_id: 'a', status: 'blocked' })
  await open.focus()
  await page.keyboard.press('Enter')
  const editor = page.getByRole('dialog', { name: 'Modifica attività' })
  await expect(editor).toBeVisible()
  await editor.getByLabel('Stato').selectOption('todo')
  await editor.getByRole('button', { name: 'Salva' }).click()
  await expect.poll(() => state.transitionRequests.length).toBe(2)
  expect(state.transitionRequests[1].p_data).toMatchObject({ activity_id: 'a', status: 'todo' })
})

test.describe('ENH-010 Android touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })
  test('tocco apre il dettaglio; pressione prolungata sposta la card nella colonna verticale', async ({ page }) => {
    const state = await openBoard(page)
    await page.evaluate(() => document.querySelector('.kanban')?.scrollIntoView({ block: 'start' }))
    const source = page.locator('.kanban-card').filter({ hasText: 'Story pianificata' }).locator('.kanban-open')
    await source.tap()
    await expect(page.getByRole('dialog', { name: 'Modifica attività' })).toBeVisible()
    expect(state.transitionRequests).toHaveLength(0)
    await page.getByRole('dialog', { name: 'Modifica attività' }).getByRole('button', { name: 'Chiudi' }).click()
    await page.evaluate(() => document.querySelector('.kanban')?.scrollIntoView({ block: 'start' }))
    const target = page.locator('.kanban-column[data-status="in_progress"]')
    const from = await source.boundingBox(), to = await target.boundingBox()
    if (!from || !to) throw new Error('Kanban mobile non visibile')
    const x = from.x + from.width / 2, y = from.y + from.height / 2
    const endX = to.x + to.width / 2, endY = to.y + to.height / 2
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] })
    await page.waitForTimeout(340)
    for (let step = 1; step <= 12; step++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (endX - x) * step / 12, y: y + (endY - y) * step / 12, id: 1 }] })
    }
    await expect(target).toHaveClass(/kanban-column-over/)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(() => state.transitionRequests.length).toBe(1)
    expect(state.transitionRequests[0].p_data).toMatchObject({ activity_id: 'a', status: 'in_progress' })
  })
  test('trascinamento touch scorre fino a una destinazione mobile fuori schermo', async ({ page }) => {
    const state = await openBoard(page)
    for (let index = 0; index < 10; index++) {
      const id = `scroll-task-${index}`
      state.activities.push({ ...activity, id, title: `Task scroll ${index}`, type: 'task', priority: 'medium',
        estimate_points: null, estimate_minutes: 30, rank: 2048 + index * 1024 })
      state.links.push({ sprint_id: 's', activity_id: id, owner_id: userId, added_at: '', closed_snapshot: null })
    }
    await page.reload()
    const source = page.locator('.kanban-card').filter({ hasText: 'Story pianificata' }).locator('.kanban-open')
    const target = page.locator('.kanban-column[data-status="done"]')
    await expect(source).toBeVisible()
    await source.scrollIntoViewIfNeeded()
    const from = await source.boundingBox()
    if (!from) throw new Error('Card mobile non visibile')
    const x = from.x + from.width / 2, y = from.y + from.height / 2
    const startScroll = await page.evaluate(() => window.scrollY)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] })
    try {
      await page.waitForTimeout(340)
      for (let step = 1; step <= 12; step++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (824 - y) * step / 12, id: 1 }] })
      }
      await expect(page.locator('.kanban-card-dragging')).toHaveCount(1)
      await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBeGreaterThan(startScroll + 100)
      for (let attempt = 0; attempt < 80; attempt++) {
        const box = await target.boundingBox()
        if (box && box.y + box.height / 2 < 700) break
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 824, id: 1 }] })
        await page.waitForTimeout(100)
      }
      const to = await target.boundingBox()
      if (!to || to.y + to.height / 2 >= 700) throw new Error('La destinazione Done non è stata raggiunta con lo scroll')
      for (let attempt = 0; attempt < 10; attempt++) {
        const box = await target.boundingBox()
        if (!box) break
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: box.y + box.height / 2, id: 1 }] })
        if ((await target.getAttribute('class'))?.includes('kanban-column-over')) break
        await page.waitForTimeout(100)
      }
      await expect(target).toHaveClass(/kanban-column-over/)
    } finally { await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) }
    await expect.poll(() => state.transitionRequests.length).toBe(1)
    expect(state.transitionRequests[0].p_data).toMatchObject({ activity_id: 'a', status: 'done' })
  })
})

test('ENH-012 label KR per ID, ereditate e aggiornate dopo sync offline', async ({ page, context }) => {
  const state = await openBoard(page)
  state.activities.push({ ...activity, id: 'child-label', title: 'Subtask con Objective', type: 'subtask', parent_id: 'a',
    priority: 'medium', estimate_points: null, estimate_minutes: 30, rank: 2048 },
    { ...activity, id: 'no-label', title: 'Task senza Objective', type: 'task', priority: 'low', estimate_points: null, estimate_minutes: 30, rank: 3072 })
  for (const id of ['child-label', 'no-label']) state.links.push({ sprint_id: 's', activity_id: id, owner_id: userId, added_at: '', closed_snapshot: null })
  state.strategicNodes.push(
    { id: 'objective-one', owner_id: userId, kind: 'objective', parent_id: 'annual', title: 'Consegne', year: 2026, quarter: 1, archived_at: null },
    { id: 'objective-two', owner_id: userId, kind: 'objective', parent_id: 'annual', title: 'Qualità', year: 2026, quarter: 1, archived_at: null },
    { id: 'kr-one', owner_id: userId, kind: 'kr', parent_id: 'objective-one', title: 'KR Consegne A', year: 2026, quarter: 1, archived_at: null },
    { id: 'kr-two', owner_id: userId, kind: 'kr', parent_id: 'objective-one', title: 'KR Consegne B', year: 2026, quarter: 1, archived_at: null },
    { id: 'kr-three', owner_id: userId, kind: 'kr', parent_id: 'objective-two', title: 'KR Qualità', year: 2026, quarter: 1, archived_at: null })
  for (const [index, krId] of ['kr-one', 'kr-two', 'kr-three'].entries()) state.strategicLinks.push({
    id: `label-link-${index}`, owner_id: userId, kr_id: krId, activity_id: 'a', linked_at: '2026-01-01T00:00:00Z', removed_at: null })
  state.strategicLinks.push({ id: 'duplicate-kr-link', owner_id: userId, kr_id: 'kr-one', activity_id: 'a', linked_at: '2026-01-01T00:00:00Z', removed_at: null })
  await page.reload()
  const story = page.locator('.sprint-story-card').filter({ has: page.getByRole('button', { name: 'Apri dettaglio Story pianificata', exact: true }) })
  const child = page.locator('.kanban-card').filter({ hasText: 'Subtask con Objective' })
  const unrelated = page.locator('.kanban-card').filter({ hasText: 'Task senza Objective' })
  await expect(story.locator('.kr-label')).toHaveCount(3)
  await expect(story.locator('.kr-label')).toContainText(['KR Consegne A','KR Consegne B','KR Qualità'])
  await expect(child.locator('.kr-label')).toHaveCount(3)
  await expect(unrelated.locator('.kr-labels')).toHaveCount(0)
  page.once('dialog', dialog => dialog.accept())
  await child.getByRole('button', { name: 'Rimuovi Subtask con Objective dallo Sprint' }).click()
  await expect(child).toHaveCount(1)
  await expect(child).toContainText('Da pianificare')
  await expect(child.locator('.kr-label')).toHaveCount(3)
  await expect(child.getByRole('button', { name: 'Rimuovi Subtask con Objective dallo Sprint' })).toHaveCount(0)
  await expect.poll(() => state.links.some(link => link.activity_id === 'child-label')).toBe(false)
  page.once('dialog', dialog => dialog.accept())
  await story.getByRole('button', { name: 'Rimuovi Story pianificata dallo Sprint' }).click()
  await expect(story).toHaveCount(0)
  await expect(child).toHaveCount(0)
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await expect(page.locator('.card').filter({ has: page.getByRole('button', { name: 'Apri dettaglio Story pianificata' }) }).first().locator('.kr-label')).toHaveCount(3)
  await page.getByRole('button', { name: 'Espandi Story pianificata' }).click()
  await expect(page.locator('.subtask-list .card').filter({ hasText: 'Subtask con Objective' }).locator('.kr-label')).toHaveCount(3)
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await expect(page.locator('.card').filter({ hasText: 'Story pianificata' }).first().locator('.kr-label').first()).toBeVisible()
  state.strategicLinks.forEach(link => { link.removed_at = '2026-01-02T00:00:00Z' })
  await context.setOffline(false)
  await expect(page.locator('.card').filter({ hasText: 'Story pianificata' }).first().locator('.kr-label')).toHaveCount(0)
})

test('ENH-010 rimozione Kanban e archiviazione nel dettaglio conservano conferme e storico', async ({ page }) => {
  const state = await openBoard(page)
  const card = page.locator('.kanban-card').filter({ hasText: 'Story pianificata' })
  const remove = card.getByRole('button', { name: 'Rimuovi Story pianificata dallo Sprint' })
  await expect(remove).toBeVisible()
  await expect(card.getByRole('button', { name: 'Apri', exact: true })).toHaveCount(0)
  page.once('dialog', dialog => dialog.dismiss())
  await remove.click()
  expect(state.links.some(link => link.activity_id === 'a')).toBe(true)
  page.once('dialog', dialog => dialog.accept())
  await remove.click()
  await expect.poll(() => state.links.some(link => link.activity_id === 'a')).toBe(false)
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  const backlog = page.locator('.card').filter({ hasText: 'Story pianificata' })
  await expect(backlog.locator('.badges')).not.toContainText('To Do')
  await expect(backlog.getByRole('button', { name: 'Archivia' })).toHaveCount(0)
  await backlog.getByRole('button', { name: 'Apri dettaglio Story pianificata' }).click()
  const editor = page.getByRole('dialog', { name: 'Modifica attività' })
  page.once('dialog', dialog => dialog.dismiss())
  await editor.getByRole('button', { name: 'Archivia attività' }).click()
  expect(state.activities.find(item => item.id === 'a')?.archived_at).toBeNull()
  page.once('dialog', dialog => dialog.accept())
  await editor.getByRole('button', { name: 'Archivia attività' }).click()
  await expect.poll(() => state.activities.find(item => item.id === 'a')?.archived_at).not.toBeNull()
  await expect(page.getByRole('button', { name: 'Apri dettaglio Story pianificata' })).toHaveCount(0)
})

for (const offline of [false, true]) test(`BUG-009 Kanban conferma cambio Task nello Sprint ${offline ? 'offline' : 'online'}`, async ({ page, context }) => {
  await page.addInitScript(() => { window.confirm = () => true })
  const state = await openBoard(page)
  state.activities[0].status = 'done'
  state.activities.push({ ...activity, id: 'task-a', title: 'Task corrente', type: 'task', priority: 'high', estimate_points: null, estimate_minutes: 50, status: 'in_progress', rank: 2048 },
    { ...activity, id: 'task-b', title: 'Task successivo', type: 'task', priority: 'medium', estimate_points: null, estimate_minutes: 40, rank: 3072 })
  state.links.push({ sprint_id: 's', activity_id: 'task-a', owner_id: userId, added_at: '', closed_snapshot: null },
    { sprint_id: 's', activity_id: 'task-b', owner_id: userId, added_at: '', closed_snapshot: null })
  state.sessions.push({ id: 'session-a', owner_id: userId, activity_id: 'task-a', sprint_id: 's', started_at: new Date(Date.now() - 60000).toISOString(), ended_at: null })
  await page.reload()
  await expect(page.locator('.kanban-card').filter({ hasText: 'Task corrente' })).toBeVisible()
  if (offline) { await context.setOffline(true); await page.reload() }
  await dragCard(page, 'Task successivo', 'in_progress')
  const prompt = page.getByRole('alertdialog', { name: 'Conferma cambio attività' })
  await expect(prompt).toContainText('Task corrente')
  await expect(prompt).toContainText('Task successivo')
  await expect(prompt).toContainText('timer')
  await prompt.getByRole('button', { name: 'Annulla' }).click()
  await expect(page.locator('.kanban-column[data-status="todo"] .kanban-card').filter({ hasText: 'Task successivo' })).toBeVisible()
  expect(state.transitionRequests).toHaveLength(0)
  expect(state.activities.find(item => item.id === 'task-a')?.status).toBe('in_progress')
  expect(state.activities.find(item => item.id === 'task-b')?.status).toBe('todo')
  expect(state.sessions.filter(session => !session.ended_at).map(session => session.id)).toEqual(['session-a'])
  await page.getByRole('button', { name: 'Cambia stato di Task successivo' }).click()
  await page.getByRole('group', { name: 'Nuovo stato di Task successivo' }).getByRole('button', { name: 'In Progress' }).click()
  await expect(prompt).toBeVisible()
  await prompt.getByRole('button', { name: 'Annulla' }).click()
  expect(state.transitionRequests).toHaveLength(0)
  await dragCard(page, 'Task successivo', 'in_progress')
  await expect(prompt).toBeVisible()
  await prompt.getByRole('button', { name: 'Conferma cambio' }).click()
  await expect(page.locator('.kanban-column[data-status="in_progress"] .kanban-card').filter({ hasText: 'Task successivo' })).toBeVisible()
  if (offline) {
    expect(state.transitionRequests).toHaveLength(0)
    await context.setOffline(false)
  }
  await expect.poll(() => state.transitionRequests.length).toBe(1)
  expect(state.transitionRequests[0].p_data).toMatchObject({ activity_id: 'task-b', status: 'in_progress', confirmed_switch_from_id: 'task-a' })
  expect(state.activities.find(item => item.id === 'task-a')?.status).toBe('todo')
  expect(state.activities.find(item => item.id === 'task-b')?.status).toBe('in_progress')
  expect(state.sessions.find(session => session.id === 'session-a')?.ended_at).not.toBeNull()
  expect(state.sessions.filter(session => !session.ended_at).map(session => session.activity_id)).toEqual(['task-b'])
})

test('BUG-009 editor combina inclusione e cambio WIP senza scrivere dopo annullamento', async ({ page }) => {
  const state = await openBoard(page)
  state.activities[0].status = 'done'
  state.activities.push({ ...activity, id: 'editor-current', title: 'Task corrente editor', type: 'task', priority: 'high', estimate_points: null, estimate_minutes: 50, status: 'in_progress' },
    { ...activity, id: 'editor-target', title: 'Task fuori Sprint editor', type: 'task', priority: 'medium', estimate_points: null, estimate_minutes: 40 })
  state.links.push({ sprint_id: 's', activity_id: 'editor-current', owner_id: userId, added_at: '', closed_snapshot: null })
  state.sessions.push({ id: 'editor-session', owner_id: userId, activity_id: 'editor-current', sprint_id: 's', started_at: new Date(Date.now() - 60000).toISOString(), ended_at: null })
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await page.locator('.card').filter({ hasText: 'Task fuori Sprint editor' }).locator('.card-open, .kanban-open').first().click()
  await page.getByLabel('Stato').selectOption('in_progress')
  await page.getByRole('dialog', { name: 'Modifica attività' }).getByRole('button', { name: 'Salva' }).click()
  const prompt = page.getByRole('alertdialog', { name: 'Conferma cambio attività' })
  await expect(prompt).toContainText('Includere')
  await expect(prompt).toContainText('Task corrente editor')
  await prompt.getByRole('button', { name: 'Annulla' }).click()
  expect(state.transitionRequests).toHaveLength(0)
  expect(state.links.some(link => link.activity_id === 'editor-target')).toBe(false)
  await page.getByRole('dialog', { name: 'Modifica attività' }).getByRole('button', { name: 'Salva' }).click()
  await prompt.getByRole('button', { name: 'Conferma cambio' }).click()
  await expect.poll(() => state.transitionRequests.length).toBe(1)
  expect(state.transitionRequests[0].p_data).toMatchObject({ activity_id: 'editor-target', include_sprint_id: 's', confirmed_switch_from_id: 'editor-current' })
  expect(state.links.filter(link => link.activity_id === 'editor-target')).toHaveLength(1)
  expect(state.activities.find(item => item.id === 'editor-current')?.status).toBe('todo')
})

test('BUG-009 conferma Kanban obsoleta mostra conflitto senza cambiare timer remoto', async ({ page }) => {
  const state = await openBoard(page)
  state.activities[0].status = 'done'
  state.activities.push({ ...activity, id: 'stale-a', title: 'Task A', type: 'task', priority: 'high', estimate_points: null, estimate_minutes: 50, status: 'in_progress' },
    { ...activity, id: 'stale-b', title: 'Task B', type: 'task', priority: 'medium', estimate_points: null, estimate_minutes: 40 })
  state.links.push({ sprint_id: 's', activity_id: 'stale-a', owner_id: userId, added_at: '', closed_snapshot: null },
    { sprint_id: 's', activity_id: 'stale-b', owner_id: userId, added_at: '', closed_snapshot: null })
  state.sessions.push({ id: 'stale-session-a', owner_id: userId, activity_id: 'stale-a', sprint_id: 's', started_at: new Date(Date.now() - 60000).toISOString(), ended_at: null })
  await page.reload()
  await dragCard(page, 'Task B', 'in_progress')
  const prompt = page.getByRole('alertdialog', { name: 'Conferma cambio attività' })
  await expect(prompt).toContainText('Task A')
  state.activities.find(item => item.id === 'stale-a')!.status = 'todo'
  state.activities.push({ ...activity, id: 'stale-c', title: 'Task remoto', type: 'task', priority: 'low', estimate_points: null, estimate_minutes: 30, status: 'in_progress' })
  state.sessions.find(session => session.id === 'stale-session-a')!.ended_at = new Date().toISOString()
  state.sessions.push({ id: 'stale-session-c', owner_id: userId, activity_id: 'stale-c', sprint_id: 's', started_at: new Date().toISOString(), ended_at: null })
  await prompt.getByRole('button', { name: 'Conferma cambio' }).click()
  await expect(page.getByRole('heading', { name: 'Conflitti da risolvere (1)' })).toBeVisible({timeout:15000})
  expect(state.transitionRequests).toHaveLength(0)
  expect(state.activities.find(item => item.id === 'stale-b')?.status).toBe('todo')
  expect(state.sessions.filter(session => !session.ended_at).map(session => session.activity_id)).toEqual(['stale-c'])
})

test('BUG-009 retry di un conflitto WIP richiede una nuova conferma legata allo stato remoto', async ({ page }) => {
  const state = await openBoard(page)
  state.activities[0].status = 'done'
  state.activities.push({ ...activity, id: 'retry-a', title: 'Task corrente retry', type: 'task', estimate_points: null, estimate_minutes: 50, status: 'in_progress' },
    { ...activity, id: 'retry-b', title: 'Task destinazione retry', type: 'task', estimate_points: null, estimate_minutes: 40 })
  for (const id of ['retry-a', 'retry-b']) state.links.push({ sprint_id: 's', activity_id: id, owner_id: userId, added_at: '', closed_snapshot: null })
  state.sessions.push({ id: 'retry-session', owner_id: userId, activity_id: 'retry-a', sprint_id: 's', started_at: new Date(Date.now() - 60000).toISOString(), ended_at: null })
  state.injectSwitchConflict = true
  await page.reload()
  await expect(page.getByRole('status').first()).toContainText('Online')
  await dragCard(page, 'Task destinazione retry', 'in_progress')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Conferma cambio' }).click()
  await expect(page.getByRole('heading', { name: 'Conflitti da risolvere (1)' })).toBeVisible({timeout:15000})
  expect(state.transitionRequests).toHaveLength(0)
  const retry = page.locator('.conflict-card').getByRole('button', { name: 'Mantieni locale' })
  await retry.click()
  const prompt = page.getByRole('alertdialog', { name: 'Conferma cambio attività' })
  await expect(prompt).toContainText('Task corrente retry')
  await expect(prompt).toContainText('Task destinazione retry')
  await prompt.getByRole('button', { name: 'Annulla' }).click()
  expect(state.transitionRequests).toHaveLength(0)
  await retry.click()
  await prompt.getByRole('button', { name: 'Conferma cambio' }).click()
  await expect.poll(() => state.transitionRequests.length).toBe(1)
  expect(state.transitionRequests[0].p_data).toMatchObject({ activity_id: 'retry-b', confirmed_switch_from_id: 'retry-a' })
  expect(state.sessions.filter(session => !session.ended_at).map(session => session.activity_id)).toEqual(['retry-b'])
})

test('Daily Focus manuale propone una sola attività dello Sprint e avvia solo dopo conferma', async ({ page }) => {
  const state = await openBoard(page)
  state.activities[0].status = 'done'
  state.activities.push({ ...activity, id: 'short-task', title: 'Task breve', type: 'task', priority: 'medium',
    estimate_points: null, estimate_minutes: 30, rank: 2048 })
  state.links.push({ sprint_id: 's', activity_id: 'short-task', owner_id: userId, added_at: '', closed_snapshot: null })
  await page.reload()
  await page.getByRole('button', { name: 'Apri Daily Focus' }).click()
  await page.getByLabel('Tempo disponibile').fill('45 minuti')
  await page.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(page.locator('.focus-proposal').getByRole('heading', { name: 'Task breve' })).toBeVisible()
  expect(state.transitionRequests).toHaveLength(0)
  await page.getByRole('button', { name: 'Inizia attività' }).click()
  await expect.poll(() => state.transitionRequests.length).toBe(1)
  expect(state.transitionRequests[0].p_data).toMatchObject({ activity_id: 'short-task', status: 'in_progress' })
  expect(state.sessions.filter(session => !session.ended_at)).toHaveLength(1)
})

for (const offline of [false, true]) test(`BUG-009 Daily Focus conferma cambio attività ${offline ? 'offline' : 'online'}`, async ({ page, context }) => {
  const state = await openBoard(page)
  state.activities[0].status = 'done'
  state.activities.push({ ...activity, id: 'focus-current', title: 'Focus corrente', type: 'task', priority: 'high', estimate_points: null, estimate_minutes: 80, status: 'in_progress' },
    { ...activity, id: 'focus-next', title: 'Focus alternativo', type: 'task', priority: 'medium', estimate_points: null, estimate_minutes: 30 })
  state.links.push({ sprint_id: 's', activity_id: 'focus-current', owner_id: userId, added_at: '', closed_snapshot: null },
    { sprint_id: 's', activity_id: 'focus-next', owner_id: userId, added_at: '', closed_snapshot: null })
  state.sessions.push({ id: 'focus-session', owner_id: userId, activity_id: 'focus-current', sprint_id: 's', started_at: new Date(Date.now() - 60000).toISOString(), ended_at: null })
  await page.reload()
  await expect(page.locator('.kanban-card')).toHaveCount(3)
  await expect(page.locator('.sync-indicator')).toContainText('Online')
  if (offline) { await context.setOffline(true); await page.reload() }
  await page.getByRole('button', { name: 'Apri Daily Focus' }).click()
  const focus = page.locator('.daily-focus')
  await focus.getByLabel('Tempo disponibile').fill('45 minuti')
  await focus.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(focus.locator('.focus-proposal')).toContainText('Focus corrente')
  await focus.getByRole('button', { name: 'Proponi alternativa' }).click()
  await expect(focus.locator('.focus-proposal')).toContainText('Focus alternativo')
  await focus.getByRole('button', { name: 'Inizia attività' }).click()
  const prompt = page.getByRole('alertdialog', { name: 'Conferma cambio attività' })
  await expect(prompt).toContainText('Focus corrente')
  await prompt.getByRole('button', { name: 'Annulla' }).click()
  expect(state.transitionRequests).toHaveLength(0)
  await focus.getByRole('button', { name: 'Inizia attività' }).click()
  await prompt.getByRole('button', { name: 'Conferma cambio' }).click()
  if (offline) { expect(state.transitionRequests).toHaveLength(0); await context.setOffline(false) }
  await expect.poll(() => state.transitionRequests.length).toBe(1)
  expect(state.transitionRequests[0].p_data).toMatchObject({ activity_id: 'focus-next', confirmed_switch_from_id: 'focus-current' })
  expect(state.sessions.filter(session => !session.ended_at).map(session => session.activity_id)).toEqual(['focus-next'])
})

test('Daily Focus online chiede una nuova durata per ogni alternativa senza stima', async ({ page }) => {
  const state = await openBoard(page)
  state.activities.push({ ...activity, id: 'unknown-b', title: 'Task B senza stima', type: 'task', priority: 'high',
    estimate_points: null, estimate_minutes: null, rank: 2048 })
  state.activities.push({ ...activity, id: 'unknown-c', title: 'Task C senza stima', type: 'task', priority: 'medium',
    estimate_points: null, estimate_minutes: null, rank: 3072 })
  await page.reload()
  await page.getByRole('button', { name: 'Apri Daily Focus' }).click()
  const focus = page.locator('.daily-focus')
  await focus.getByLabel('Tempo disponibile').fill('45 minuti')
  await focus.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(focus.getByText('Durata indicativa per “Story pianificata”')).toBeVisible()
  await focus.getByLabel('Durata indicativa').fill('30 minuti')
  await focus.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(focus.locator('.focus-proposal')).toContainText('Story pianificata')
  await focus.getByRole('button', { name: 'Proponi alternativa' }).click()
  await expect(focus.locator('.focus-proposal')).toHaveCount(0)
  await expect(focus.getByText('Durata indicativa per “Task B senza stima”')).toBeVisible()
  await expect(focus.getByLabel('Durata indicativa')).toHaveValue('')
  await focus.getByLabel('Durata indicativa').fill('20 minuti')
  await focus.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(focus.locator('.focus-proposal')).toContainText('Task B senza stima')
  await focus.getByRole('button', { name: 'Proponi alternativa' }).click()
  await expect(focus.locator('.focus-proposal')).toHaveCount(0)
  await expect(focus.getByText('Durata indicativa per “Task C senza stima”')).toBeVisible()
  await expect(focus.getByLabel('Durata indicativa')).toHaveValue('')
  expect(state.transitionRequests).toHaveLength(0)
  expect(state.activities.map(item => [item.estimate_points, item.estimate_minutes])).toEqual([[3, null], [null, null], [null, null]])
  expect(state.sprints[0]).toMatchObject({ capacity_minutes: 480, capacity_sp: 5 })
})

test('Daily Focus richiede conferma per inclusione atomica di un Task fuori Sprint', async ({ page }) => {
  const state = await openBoard(page)
  state.activities[0].status = 'done'
  state.activities.push({ ...activity, id: 'outside-task', title: 'Task fuori Sprint', type: 'task', priority: 'high',
    estimate_points: null, estimate_minutes: 30, rank: 2048 })
  await page.reload()
  await page.getByRole('button', { name: 'Apri Daily Focus' }).click()
  await page.getByLabel('Tempo disponibile').fill('45 minuti')
  await page.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(page.locator('.focus-proposal')).toContainText('Product Backlog')
  await page.getByRole('button', { name: 'Inizia attività' }).click()
  await expect(page.getByRole('alertdialog', { name: 'Conferma inclusione nello Sprint' })).toContainText('Includere')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Annulla' }).click()
  expect(state.transitionRequests).toHaveLength(0)
  expect(state.links.some(link => link.activity_id === 'outside-task')).toBe(false)
  await page.getByRole('button', { name: 'Inizia attività' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Conferma inclusione' }).click()
  await expect.poll(() => state.transitionRequests.length).toBe(1)
  expect(state.transitionRequests[0].p_data).toMatchObject({ activity_id: 'outside-task', include_sprint_id: 's', status: 'in_progress' })
  expect(state.links.filter(link => link.activity_id === 'outside-task')).toHaveLength(1)
})

test('Daily Focus offline accoda l’avvio e converge alla riconnessione', async ({ page, context }) => {
  const state = await openBoard(page)
  state.activities[0].status = 'done'
  state.activities.push({ ...activity, id: 'offline-task', title: 'Task offline', type: 'task', priority: 'high',
    estimate_points: null, estimate_minutes: 30, rank: 2048 })
  state.links.push({ sprint_id: 's', activity_id: 'offline-task', owner_id: userId, added_at: '', closed_snapshot: null })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Apri dettaglio Task offline' })).toBeVisible()
  await expect(page.locator('.sync-indicator')).toContainText('Online')
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Apri Daily Focus' }).click()
  await page.getByLabel('Tempo disponibile').fill('45 minuti')
  await page.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(page.locator('.focus-proposal')).toContainText('Task offline')
  await page.getByRole('button', { name: 'Inizia attività' }).click()
  await expect(page.getByText('Avvio provvisorio registrato offline')).toBeVisible()
  expect(state.transitionRequests).toHaveLength(0)
  await context.setOffline(false)
  await expect.poll(() => state.transitionRequests.length).toBe(1)
  expect(state.sessions.filter(session => !session.ended_at)).toHaveLength(1)
})

test('Daily Focus offline non riusa la durata dichiarata per altre attività senza stima', async ({ page, context }) => {
  const state = await openBoard(page)
  state.activities.push({ ...activity, id: 'offline-unknown-b', title: 'Task offline B', type: 'task', priority: 'high',
    estimate_points: null, estimate_minutes: null, rank: 2048 })
  state.activities.push({ ...activity, id: 'offline-unknown-c', title: 'Task offline C', type: 'task', priority: 'medium',
    estimate_points: null, estimate_minutes: null, rank: 3072 })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Apri dettaglio Story pianificata' })).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Apri Daily Focus' }).click()
  const focus = page.locator('.daily-focus')
  await focus.getByLabel('Tempo disponibile').fill('45 minuti')
  await focus.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(focus.getByText('Durata indicativa per “Story pianificata”')).toBeVisible()
  await focus.getByLabel('Durata indicativa').fill('30 minuti')
  await focus.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(focus.locator('.focus-proposal')).toContainText('Story pianificata')
  await focus.getByRole('button', { name: 'Proponi alternativa' }).click()
  await expect(focus.getByText('Durata indicativa per “Task offline B”')).toBeVisible()
  await expect(focus.getByLabel('Durata indicativa')).toHaveValue('')
  await focus.getByLabel('Durata indicativa').fill('15 minuti')
  await focus.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(focus.locator('.focus-proposal')).toContainText('Task offline B')
  await focus.getByRole('button', { name: 'Proponi alternativa' }).click()
  await expect(focus.getByText('Durata indicativa per “Task offline C”')).toBeVisible()
  await expect(focus.getByLabel('Durata indicativa')).toHaveValue('')
  await expect(page.locator('.sync-indicator')).not.toContainText('in attesa')
  expect(state.transitionRequests).toHaveLength(0)
  expect(state.activities.map(item => [item.estimate_points, item.estimate_minutes])).toEqual([[3, null], [null, null], [null, null]])
  expect(state.sprints[0]).toMatchObject({ capacity_minutes: 480, capacity_sp: 5 })
})

for (const offline of [false, true]) test(`BUG-008 Daily Focus conserva due durate, propone Task e lavoro parziale ${offline ? 'offline' : 'online'}`, async ({ page, context }) => {
  const state = await openBoard(page)
  state.activities.push({ ...activity, id: 'second-story', title: 'Seconda Story', estimate_points: 5, rank: 2048 })
  state.activities.push({ ...activity, id: 'fitting-task', title: 'Task compatibile', type: 'task', priority: 'high', estimate_points: null, estimate_minutes: 40, rank: 3072 })
  state.links.push({ sprint_id: 's', activity_id: 'second-story', owner_id: userId, added_at: '', closed_snapshot: null },
    { sprint_id: 's', activity_id: 'fitting-task', owner_id: userId, added_at: '', closed_snapshot: null })
  await page.reload()
  await expect(page.locator('.kanban-card')).toHaveCount(3)
  if (offline) { await context.setOffline(true); await page.reload() }
  await page.getByRole('button', { name: 'Apri Daily Focus' }).click()
  const focus = page.locator('.daily-focus')
  await focus.getByLabel('Tempo disponibile').fill('50 minuti')
  await focus.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(focus.getByText('Durata indicativa per “Story pianificata”')).toBeVisible()
  await focus.getByLabel('Durata indicativa').fill('80 minuti')
  await focus.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(focus.getByText('Durata indicativa per “Seconda Story”')).toBeVisible()
  await focus.getByLabel('Durata indicativa').fill('90 minuti')
  await focus.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(focus.locator('.focus-proposal')).toContainText('Task compatibile')
  await focus.getByRole('button', { name: 'Proponi alternativa' }).click()
  await expect(focus.locator('.focus-proposal')).toContainText('Story pianificata')
  await expect(focus.locator('.focus-proposal')).toContainText('Sessione parziale')
  await focus.getByRole('button', { name: 'Proponi alternativa' }).click()
  await expect(focus.locator('.focus-proposal')).toContainText('Seconda Story')
  await focus.getByRole('button', { name: 'Proponi alternativa' }).click()
  await expect(focus.locator('.focus-proposal')).toHaveCount(0)
  await expect(focus).toContainText('Nessuna attività To Do')
  await focus.getByRole('button', { name: 'Ricomincia la ricerca' }).click()
  await focus.getByRole('button', { name: 'Proponi attività' }).click()
  await expect(focus.getByText('Durata indicativa per “Story pianificata”')).toBeVisible()
  expect(state.transitionRequests).toHaveLength(0)
  expect(state.activities.map(item => item.estimate_points)).toEqual([3, 5, null])
  expect(state.sprints[0]).toMatchObject({ capacity_minutes: 480, capacity_sp: 5 })
})

test('ENH-007 conserva 50, 80 e 75 minuti in editor e offline Android', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const state = await openBoard(page)
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await page.getByRole('button', { name: /Nuova attività/ }).click()
  await page.getByLabel('Titolo *').fill('Task al minuto')
  await page.getByLabel('Tipo').selectOption('task')
  await page.getByLabel('Stima ore').fill('0')
  await page.getByLabel('Stima minuti').fill('60')
  await page.getByRole('button', { name: 'Salva' }).click()
  await expect(page.getByRole('alert')).toContainText('minuti da 0 a 59')
  await page.getByLabel('Stima minuti').fill('50')
  await page.getByRole('button', { name: 'Salva' }).click()
  await expect.poll(() => state.activities.find(item => item.title === 'Task al minuto')?.estimate_minutes).toBe(50)
  await page.locator('.card').filter({ hasText: 'Task al minuto' }).locator('.card-open, .kanban-open').first().click()
  await expect(page.getByLabel('Stima ore')).toHaveValue('0')
  await expect(page.getByLabel('Stima minuti')).toHaveValue('50')
  await page.getByLabel('Stima ore').fill('1')
  await page.getByLabel('Stima minuti').fill('20')
  await page.getByRole('button', { name: 'Salva' }).click()
  await expect.poll(() => state.activities.find(item => item.title === 'Task al minuto')?.estimate_minutes).toBe(80)
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await expect(page.locator('.card').filter({ hasText: 'Task al minuto' })).toContainText('1 h 20 min')
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await page.locator('.card').filter({ hasText: 'Task al minuto' }).locator('.card-open, .kanban-open').first().click()
  await page.getByLabel('Stima minuti').fill('15')
  await page.getByRole('button', { name: 'Salva' }).click()
  await expect(page.locator('.card').filter({ hasText: 'Task al minuto' })).toContainText('1 h 15 min')
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await page.locator('.card').filter({ hasText: 'Task al minuto' }).locator('.card-open, .kanban-open').first().click()
  await expect(page.getByLabel('Stima minuti')).toHaveValue('15')
  await page.getByRole('button', { name: 'Chiudi', exact: true }).click()
  expect(state.activities.find(item => item.title === 'Task al minuto')?.estimate_minutes).toBe(80)
  await context.setOffline(false)
  await expect.poll(() => state.activities.find(item => item.title === 'Task al minuto')?.estimate_minutes).toBe(75)
  expect(state.activities[0].estimate_points).toBe(3)
  expect(state.sprints[0].capacity_minutes).toBe(480)
})

test('ENH-008 lista gerarchica seleziona Story, figlio e Task con riepilogo e conferma', async ({ page }) => {
  const state = await openBoard(page)
  state.activities.push({ ...activity, id: 'new-story', title: 'Story da pianificare', description: 'Contesto\nCriteri di accettazione:\n- Risultato verificabile', estimate_points: 4, rank: 2048 })
  state.activities.push(Object.assign({ ...activity, id: 'new-child', title: 'Subtask da pianificare', type: 'subtask', parent_id: 'new-story',
    estimate_points: null, estimate_minutes: 50, rank: 3072 }, { subtask_rank: 1024 }))
  state.activities.push({ ...activity, id: 'new-task', title: 'Task da pianificare', type: 'task', priority: 'high', estimate_points: null, estimate_minutes: 80, rank: 4096 })
  state.activities.push({ ...activity, id: 'missing-task', title: 'Task senza stima', type: 'task', priority: 'low', estimate_points: null, estimate_minutes: null, rank: 5120 })
  await page.reload()
  const picker = page.locator('.planning')
  await expect(picker.getByRole('button', { name: 'Espandi sezione' })).toHaveAttribute('aria-expanded', 'false')
  await expect(picker.getByLabel('Cerca attività')).toBeHidden()
  await picker.getByRole('button', { name: 'Espandi sezione' }).click()
  await expect(picker.getByLabel('Seleziona Task senza stima')).toBeDisabled()
  await expect(picker).toContainText('Inserisci la stima in ore e minuti')
  await picker.getByLabel('Cerca attività').fill('Subtask da pianificare')
  await expect(picker).toContainText('Story da pianificare')
  await expect(picker.getByLabel('Seleziona Subtask da pianificare')).toBeVisible()
  await picker.getByLabel('Cerca attività').fill('')
  await expect(picker.getByLabel('Seleziona Subtask da pianificare')).toHaveCount(0)
  await picker.getByRole('button', { name: 'Espandi Subtask di Story da pianificare' }).click()
  await picker.locator('.planning-item').filter({ hasText: 'Story da pianificare' }).first()
    .locator(':scope > .planning-item-main > details > summary').click()
  await expect(picker.getByText('Risultato verificabile')).toBeVisible()
  await picker.getByLabel('Seleziona Story da pianificare').check()
  await expect(picker.getByLabel('Seleziona Subtask da pianificare')).toBeChecked()
  await expect(picker.getByLabel('Seleziona Subtask da pianificare')).toBeDisabled()
  await picker.getByLabel('Seleziona Task da pianificare').check()
  await expect(picker.locator('.planning-summary')).toContainText('+4 SP; +80 minuti')
  await picker.getByRole('button', { name: 'Comprimi sezione' }).click()
  await expect(picker.getByText('3 attività selezionate')).toBeVisible()
  await picker.getByRole('button', { name: 'Espandi sezione' }).click()
  await expect(picker.getByLabel('Seleziona Story da pianificare')).toBeChecked()
  await expect(picker.getByLabel('Seleziona Subtask da pianificare')).toBeChecked()
  await expect(picker.getByLabel('Seleziona Task da pianificare')).toBeChecked()
  page.once('dialog', dialog => dialog.dismiss())
  await picker.getByRole('button', { name: 'Conferma selezione' }).click()
  expect(state.links.filter(link => ['new-story', 'new-child', 'new-task'].includes(link.activity_id))).toHaveLength(0)
  page.once('dialog', dialog => { expect(dialog.message()).toContain('capacità'); void dialog.accept() })
  await picker.getByRole('button', { name: 'Conferma selezione' }).click()
  await expect.poll(() => state.links.filter(link => ['new-story', 'new-child', 'new-task'].includes(link.activity_id)).length).toBe(3)
  expect(state.links.filter(link => link.activity_id === 'new-child')).toHaveLength(1)
  await expect(picker.getByText('Esiti della selezione')).toBeVisible()
})

test('ENH-008 sezione chiusa di default conserva filtro e scelta su Android', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const state = await openBoard(page)
  state.activities.push({ ...activity, id: 'mobile-task', title: 'Task mobile da pianificare', type: 'task', priority: 'high', estimate_points: null, estimate_minutes: 50 })
  await page.reload()
  const picker = page.locator('.planning')
  await expect(picker.getByRole('button', { name: 'Espandi sezione' })).toBeVisible()
  await expect(picker.getByLabel('Cerca attività')).toBeHidden()
  await picker.getByRole('button', { name: 'Espandi sezione' }).click()
  await picker.getByLabel('Cerca attività').fill('mobile')
  await picker.getByLabel('Seleziona Task mobile da pianificare').check()
  await picker.getByRole('button', { name: 'Comprimi sezione' }).click()
  await expect(picker.getByText('1 attività selezionata')).toBeVisible()
  await picker.getByRole('button', { name: 'Espandi sezione' }).click()
  await expect(picker.getByLabel('Cerca attività')).toHaveValue('mobile')
  await expect(picker.getByLabel('Seleziona Task mobile da pianificare')).toBeChecked()
  expect(state.links.some(link => link.activity_id === 'mobile-task')).toBe(false)
})

test('ENH-009 scheda aggiunge e rimuove Task con conferma senza cambiare stato', async ({ page }) => {
  const state = await openBoard(page)
  state.activities.push({ ...activity, id: 'card-task', title: 'Task dalla scheda', type: 'task', priority: 'high', estimate_points: null, estimate_minutes: 50, rank: 2048 })
  state.activities.push({ ...activity, id: 'card-missing', title: 'Task senza stima', type: 'task', priority: 'medium', estimate_points: null, estimate_minutes: null, rank: 3072 })
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await page.locator('.card').filter({ hasText: 'Task senza stima' }).locator('.card-open, .kanban-open').first().click()
  await page.getByRole('button', { name: 'Aggiungi allo Sprint' }).click()
  await expect(page.getByRole('alert')).toContainText('stima in ore e minuti')
  await page.getByRole('button', { name: 'Chiudi', exact: true }).click()
  await page.locator('.card').filter({ hasText: 'Task dalla scheda' }).locator('.card-open, .kanban-open').first().click()
  page.once('dialog', dialog => dialog.dismiss())
  await page.getByRole('button', { name: 'Aggiungi allo Sprint' }).click()
  expect(state.links.some(link => link.activity_id === 'card-task')).toBe(false)
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Aggiungi allo Sprint' }).click()
  await expect.poll(() => state.links.some(link => link.activity_id === 'card-task')).toBe(true)
  await expect(page.getByText('Attività presente nello Sprint attivo.')).toBeVisible()
  await expect(page.locator('.card').filter({hasText: 'Task dalla scheda'})).toHaveCount(0)
  await page.getByRole('button', {name:'Chiudi', exact:true}).click()
  await page.getByRole('button', {name:'Sprint Backlog', exact:true}).click()
  await page.getByRole('button', {name:'Apri dettaglio Task dalla scheda', exact:true}).click()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Rimuovi dallo Sprint' }).click()
  await expect.poll(() => state.links.some(link => link.activity_id === 'card-task')).toBe(false)
  expect(state.activities.find(item => item.id === 'card-task')).toMatchObject({ status: 'todo', estimate_minutes: 50, priority: 'high' })
  expect(state.sessions).toHaveLength(0)
  await page.getByRole('button', {name:'Chiudi', exact:true}).click()
  await page.getByRole('button', {name:'Product Backlog'}).click()
  await expect(page.getByRole('button', {name:'Apri dettaglio Task dalla scheda', exact:true})).toBeVisible()
})

test('ENH-008 selezione Story e Subtask offline resta in coda e converge senza duplicati', async ({ page, context }) => {
  const state = await openBoard(page)
  state.activities.push({ ...activity, id: 'offline-story', title: 'Story offline da pianificare',
    description: 'Risultato offline\nAcceptance Criteria:\n- Risultato verificato', estimate_points: 2, rank: 2048 })
  state.activities.push(Object.assign({ ...activity, id: 'offline-child', title: 'Figlio offline da pianificare', type: 'subtask', parent_id: 'offline-story',
    estimate_points: null, estimate_minutes: 75, rank: 3072 }, { subtask_rank: 1024 }))
  await page.reload()
  await page.getByRole('button', { name: 'Espandi sezione' }).click()
  await expect(page.getByLabel('Seleziona Story offline da pianificare')).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Espandi sezione' }).click()
  await page.getByRole('button', { name: 'Espandi Subtask di Story offline da pianificare' }).click()
  await page.getByLabel('Seleziona Story offline da pianificare').check()
  await page.getByLabel('Seleziona Figlio offline da pianificare').check()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Conferma selezione' }).click()
  await expect(page.locator('.kanban-card').filter({ hasText: 'Figlio offline da pianificare' })).toBeVisible()
  expect(state.links.filter(link => ['offline-story', 'offline-child'].includes(link.activity_id))).toHaveLength(0)
  await context.setOffline(false)
  await expect.poll(() => state.links.filter(link => ['offline-story', 'offline-child'].includes(link.activity_id)).length).toBe(2)
  expect(state.links.filter(link => link.activity_id === 'offline-child')).toHaveLength(1)
  expect(state.activities.find(item => item.id === 'offline-child')?.estimate_minutes).toBe(75)
})

test('ENH-008 un conflitto di pianificazione identifica l’attività e richiede retry esplicito', async ({ page }) => {
  const state = await openBoard(page)
  state.activities.push({ ...activity, id: 'conflict-task', title: 'Task in conflitto', type: 'task', priority: 'high', estimate_points: null, estimate_minutes: 50, rank: 2048 })
  state.injectPlanningConflict = true
  await page.reload()
  await page.getByRole('button', { name: 'Espandi sezione' }).click()
  await page.getByLabel('Seleziona Task in conflitto').check()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Conferma selezione' }).click()
  await expect(page.getByRole('heading', { name: 'Conflitti da risolvere (1)' })).toBeVisible()
  await expect(page.locator('.conflict-card')).toContainText('conflict-task')
  expect(state.links.some(link => link.activity_id === 'conflict-task')).toBe(false)
  page.once('dialog', dialog => dialog.accept())
  await page.locator('.conflict-card').getByRole('button', { name: 'Mantieni locale' }).click()
  await expect.poll(() => state.links.filter(link => link.activity_id === 'conflict-task').length).toBe(1)
})

test('ENH-009 scheda offline accoda aggiunta/rimozione e protegge Subtask e In Progress', async ({ page, context }) => {
  const state = await openBoard(page)
  state.activities.push({ ...activity, id: 'offline-card', title: 'Task scheda offline', type: 'task', priority: 'high', estimate_points: null, estimate_minutes: 80, rank: 2048 })
  state.activities.push(Object.assign({ ...activity, id: 'unplanned-child', title: 'Figlio senza Story pianificata', type: 'subtask', parent_id: 'unplanned-parent',
    estimate_points: null, estimate_minutes: 50, rank: 3072 }, { subtask_rank: 1024 }))
  state.activities.push({ ...activity, id: 'unplanned-parent', title: 'Story non pianificata', estimate_points: 2, rank: 4096 })
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await expect(page.locator('.card').filter({ hasText: 'Task scheda offline' })).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await page.locator('.card').filter({ hasText: 'Story non pianificata' }).getByRole('button', { name: /Espandi/ }).click()
  await page.locator('.subtask-list .card').filter({ hasText: 'Figlio senza Story pianificata' }).locator('.card-open, .kanban-open').first().click()
  await page.getByRole('button', { name: 'Aggiungi allo Sprint' }).click()
  await expect(page.getByRole('alert')).toContainText('Aggiungi prima la User Story')
  await page.getByRole('button', { name: 'Chiudi', exact: true }).click()
  await page.locator('.card').filter({ hasText: 'Task scheda offline' }).locator('.card-open, .kanban-open').first().click()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Aggiungi allo Sprint' }).click()
  await expect(page.getByText('Attività presente nello Sprint attivo.')).toBeVisible()
  await expect(page.locator('.card').filter({hasText:'Task scheda offline'})).toHaveCount(0)
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Rimuovi dallo Sprint' }).click()
  await expect(page.getByText('Attività fuori dallo Sprint attivo.')).toBeVisible()
  await expect(page.locator('.card').filter({hasText:'Task scheda offline'})).toBeVisible()
  expect(state.links.some(link => link.activity_id === 'offline-card')).toBe(false)
  await context.setOffline(false)
  await expect(page.locator('.sync-indicator')).not.toContainText('in attesa')
  expect(state.links.some(link => link.activity_id === 'offline-card')).toBe(false)
  expect(state.activities.find(item => item.id === 'offline-card')).toMatchObject({ status: 'todo', estimate_minutes: 80 })
  expect(state.sessions).toHaveLength(0)
})

test('filtro e gerarchia Subtask restano utilizzabili su viewport Android', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const state = await openBoard(page, false)
  state.activities.push(Object.assign({ ...activity, id: 'child-a', title: 'Primo figlio', type: 'subtask', parent_id: 'a',
    priority: 'low', estimate_points: null, estimate_minutes: 30 }, { subtask_rank: 1024 }))
  state.activities.push(Object.assign({ ...activity, id: 'child-b', title: 'Secondo figlio', type: 'subtask', parent_id: 'a',
    priority: 'highest', estimate_points: null, estimate_minutes: 45 }, { subtask_rank: 2048 }))
  state.activities.push({ ...activity, id: 'task-independent', title: 'Task indipendente', type: 'task',
    priority: 'high', estimate_points: null, estimate_minutes: 60 })
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await expect(page.getByText('Primo figlio')).toHaveCount(0)
  await page.getByRole('button', { name: /Espandi Story pianificata/ }).click()
  await expect(page.locator('.subtask-list .card')).toHaveCount(2)
  await page.locator('.subtask-list').getByRole('button', { name: 'Sposta giù Primo figlio' }).click()
  await expect.poll(() => Number((state.activities.find(item => item.id === 'child-b') as typeof activity & { subtask_rank?: number })?.subtask_rank)).toBe(1024)
  await page.getByLabel('Filtro attività').selectOption('task')
  await expect(page.getByRole('heading', { name: 'Task indipendente' })).toBeVisible()
  await expect(page.getByText('Primo figlio')).toHaveCount(0)
  await page.getByLabel('Filtro attività').selectOption('story')
  await expect(page.getByText('Secondo figlio')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Task indipendente' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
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
  await page.getByLabel('Descrizione',{exact:true}).fill('Risultato misurabile')
  await page.getByLabel('Acceptance Criteria',{exact:false}).fill('- Risultato verificato')
  const points = page.getByLabel('Stima (SP)')
  await points.fill('5')
  await points.hover()
  for (let index = 0; index < 17; index++) await page.mouse.wheel(0, 100)
  await expect(points).toHaveValue('5')
  await page.getByRole('button', { name: 'Salva' }).click()
  await expect(page.getByRole('heading', { name: 'Story da 5 SP' })).toBeVisible()
  await expect.poll(() => state.savedPoints).toBe(5)
  await page.getByRole('button', { name: 'Sprint Backlog', exact: true }).click()
  const newStoryId = state.activities.find(item => item.title === 'Story da 5 SP')?.id
  await page.getByRole('button', { name: 'Espandi sezione' }).click()
  await page.getByLabel('Seleziona Story da 5 SP').check()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Conferma selezione' }).click()
  await expect(page.locator('.kanban-card').filter({ hasText: 'Story da 5 SP' })).toBeVisible()
  await page.locator('.sprint-utility > summary').filter({ hasText: 'Capacità e avanzamento' }).click()
  await expect(page.getByText('SP pianificati').locator('..')).toContainText('8')
  await expect.poll(() => state.links.some(link => link.activity_id === newStoryId)).toBe(true)
  expect(state.activities.find(item => item.id === newStoryId)?.estimate_points).toBe(5)
  await page.locator('.kanban-card').filter({ hasText: 'Story da 5 SP' }).locator('.card-open, .kanban-open').first().click()
  await expect(page.getByLabel('Stima (SP)')).toHaveValue('5')
  await page.getByRole('button', { name: 'Chiudi', exact: true }).click()
  await page.reload()
  await page.locator('.sprint-utility > summary').filter({ hasText: 'Capacità e avanzamento' }).click()
  await expect(page.getByText('SP pianificati').locator('..')).toContainText('8')
  await page.locator('.kanban-card').filter({ hasText: 'Story da 5 SP' }).locator('.card-open, .kanban-open').first().click()
  await expect(page.getByLabel('Stima (SP)')).toHaveValue('5')
})

test('creazione offline persiste alla riapertura e si sincronizza una volta', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const state = await openBoard(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Obiettivo settimanale' })).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.sync-indicator')).toContainText('Offline')
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await page.getByRole('button', { name: /Nuova attività/ }).click()
  await page.getByLabel('Titolo *').fill('Story salvata offline')
  await page.getByLabel('Stima (SP)').fill('5')
  await page.getByRole('button', { name: 'Salva' }).click()
  await expect(page.getByRole('heading', { name: 'Story salvata offline' })).toBeVisible()
  await expect(page.locator('.sync-indicator')).toContainText('1 in attesa')
  await page.evaluate(() => window.dispatchEvent(new Event('pwa-update-available')))
  await expect(page.getByRole('button', { name: 'Aggiorna ora' })).toBeEnabled()
  await page.getByRole('button', { name: 'Più tardi' }).click()
  await page.locator('.app-info summary').click()
  await expect(page.getByText('Versione 0.2.9')).toBeVisible()
  expect(state.activities.some(item => item.title === 'Story salvata offline')).toBe(false)
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await expect(page.getByRole('heading', { name: 'Story salvata offline' })).toBeVisible()
  await context.setOffline(false)
  await expect.poll(() => state.activities.filter(item => item.title === 'Story salvata offline').length).toBe(1)
  await expect(page.locator('.sync-indicator')).not.toContainText('in attesa')
  await page.reload()
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await expect(page.getByRole('heading', { name: 'Story salvata offline' })).toBeVisible()
  expect(state.activities.filter(item => item.title === 'Story salvata offline')).toHaveLength(1)
})

test('conflitto sullo stesso campo mostra tre valori e applica una scelta confermata', async ({ page }) => {
  const state = await openBoard(page)
  state.injectFieldConflict = true
  await page.getByRole('button', { name: 'Apri dettaglio Story pianificata', exact: true }).click()
  await page.getByLabel('Titolo *').fill('Titolo locale')
  await page.getByRole('button', { name: 'Salva' }).click()
  await expect(page.getByRole('heading', { name: 'Conflitti da risolvere (1)' })).toBeVisible()
  await expect(page.getByText('Originale: Story pianificata · Locale: Titolo locale · Remoto: Titolo remoto')).toBeVisible()
  await page.getByLabel('Risoluzione title').selectOption('custom')
  await page.getByLabel('Nuovo valore per title').fill('Titolo concordato')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Conferma i campi' }).click()
  await expect.poll(() => state.activities[0].title).toBe('Titolo concordato')
  await expect.poll(() => state.resolutions).toBe(1)
  await expect(page.getByRole('heading', { name: 'Conflitti da risolvere (1)' })).toHaveCount(0)
})

test('due timer offline richiedono attribuzione del tempo e scelta del WIP', async ({ page }) => {
  const state = await openBoard(page)
  state.injectTimeConflict = true
  await page.getByRole('button', { name: 'Apri dettaglio Story pianificata', exact: true }).click()
  await page.getByRole('dialog',{name:'Modifica attività'}).getByLabel('Stato').selectOption('in_progress')
  await page.getByRole('button', { name: 'Salva' }).click()
  await expect(page.getByRole('heading', { name: 'Conflitti da risolvere (1)' })).toBeVisible()
  await expect(page.getByLabel('Attribuzione tempo sovrapposto')).toBeVisible()
  await page.getByLabel('Attribuzione tempo sovrapposto').selectOption('remote')
  await page.getByLabel('Attività In Progress da mantenere').selectOption('a')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Conferma riconciliazione' }).click()
  await expect.poll(() => state.timeResolution?.p_operation_id).toBeTruthy()
  const resolution = state.timeResolution?.p_data as { choices: Array<{ allocation: string }>; keep_activity_id: string }
  expect(resolution.choices[0].allocation).toBe('remote')
  expect(resolution.keep_activity_id).toBe('a')
  await expect(page.getByRole('heading', { name: 'Conflitti da risolvere (1)' })).toHaveCount(0)
})

test('tre sovrapposizioni richiedono tre scelte prima della riconciliazione', async ({ page, context }) => {
  const state = await openBoard(page)
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Apri dettaglio Story pianificata', exact: true }).click()
  await page.getByRole('dialog',{name:'Modifica attività'}).getByLabel('Stato').selectOption('in_progress')
  await page.getByRole('button', { name: 'Salva' }).click()
  const now = Date.now()
  state.sessions.push(
    { id: 'remote-early', owner_id: userId, activity_id: 'remote-early-task', sprint_id: null,
      started_at: new Date(now - 2000).toISOString(), ended_at: new Date(now + 300).toISOString() },
    { id: 'remote-middle', owner_id: userId, activity_id: 'remote-middle-task', sprint_id: null,
      started_at: new Date(now + 400).toISOString(), ended_at: new Date(now + 600).toISOString() }
  )
  state.injectTimeConflict = true
  await page.waitForTimeout(1200)
  await context.setOffline(false)
  await expect(page.getByRole('heading', { name: 'Conflitti da risolvere (1)' })).toBeVisible()
  await expect(page.getByLabel('Attribuzione tempo sovrapposto 3')).toBeVisible()
  await page.getByLabel('Attribuzione tempo sovrapposto 1').selectOption('remote')
  await page.getByLabel('Attribuzione tempo sovrapposto 2').selectOption('local')
  await page.getByLabel('Attribuzione tempo sovrapposto 3').selectOption('remote')
  await page.getByLabel('Attività In Progress da mantenere').selectOption('a')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Conferma riconciliazione' }).click()
  await expect.poll(() => state.timeResolution?.p_operation_id).toBeTruthy()
  const resolution = state.timeResolution?.p_data as { choices: Array<{ remote_session_id: string; allocation: string }>; keep_activity_id: string }
  expect(resolution.choices.map(choice => choice.allocation)).toEqual(['remote', 'local', 'remote'])
  expect(new Set(resolution.choices.map(choice => choice.remote_session_id)).size).toBe(3)
  expect(resolution.keep_activity_id).toBe('a')
})

test('risposta persa dopo il commit ritenta con lo stesso ID senza duplicare', async ({ page }) => {
  const state = await openBoard(page)
  state.dropReplyAfterApply = true
  await page.getByRole('button', { name: 'Product Backlog' }).click()
  await page.getByRole('button', { name: /Nuova attività/ }).click()
  await page.getByLabel('Titolo *').fill('Story con risposta persa')
  await page.getByRole('button', { name: 'Salva' }).click()
  await expect(page.locator('.sync-indicator')).toContainText('1 in attesa')
  await expect.poll(() => state.activities.filter(item => item.title === 'Story con risposta persa').length).toBe(1)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.locator('.sync-indicator')).not.toContainText('in attesa')
  expect(state.activities.filter(item => item.title === 'Story con risposta persa')).toHaveLength(1)
  expect(state.receipts.size).toBe(1)
})

test('Planning offline conserva la bozza quando un altro dispositivo attiva uno Sprint', async ({ page, context }) => {
  const state = await openBoard(page, false)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button',{name:'Sprint Planning'}).click()
  await page.getByLabel('Ore intere').fill('8')
  await page.getByRole('button',{name:/3\. Goal/}).click()
  await page.getByLabel('Goal obbligatorio').fill('Sprint locale')
  await page.getByRole('button',{name:/4\. Selezione/}).click()
  await page.getByLabel('Seleziona Story pianificata').check()
  await page.getByRole('button',{name:/5\. Sostenibilità/}).click()
  await page.getByLabel('Capacità SP dichiarata da te').fill('5')
  await page.getByRole('button',{name:/6\. Conferma/}).click()
  page.once('dialog',dialog => dialog.accept())
  await page.getByRole('button',{name:'Conferma e attiva Sprint'}).click()
  await expect(page.getByRole('heading', { name: 'Sprint locale' })).toBeVisible()
  state.injectSprintConflict = true
  await context.setOffline(false)
  await expect(page.getByRole('heading', { name: 'Conflitti da risolvere (1)' })).toBeVisible()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Conserva bozza e rivedi Planning' }).click()
  await expect(page.getByRole('heading', { name: 'Sprint remoto' })).toBeVisible()
  expect(state.planningDrafts).toHaveLength(1)
  expect(state.sprints.filter(item => item.lifecycle_state === 'active')).toHaveLength(1)
})

test('Planning guidato Android: Goal, Ready, selezione, attivazione atomica e piano iniziale',async ({page}) => {
  await page.setViewportSize({width:390,height:844})
  const state=await openBoard(page,false)
  await page.getByRole('button',{name:'Sprint Planning'}).click()
  await expect(page.getByRole('region',{name:'Sprint Planning'})).toBeVisible()
  await page.getByLabel('Ore intere').fill('2')
  await page.getByLabel('Minuti').fill('5')
  await page.getByRole('button',{name:/3\. Goal/}).click()
  await page.getByLabel('Goal obbligatorio').fill('  ')
  await page.getByRole('button',{name:/6\. Conferma/}).click()
  await expect(page.getByRole('button',{name:'Conferma e attiva Sprint'})).toBeDisabled()
  await page.getByRole('button',{name:/3\. Goal/}).click()
  await page.getByLabel('Goal obbligatorio').fill('Consegnare il risultato')
  await page.getByRole('button',{name:/4\. Selezione/}).click()
  await page.getByLabel('Seleziona Story pianificata').check()
  await page.getByRole('button',{name:/5\. Sostenibilità/}).click()
  await page.getByLabel('Capacità SP dichiarata da te').fill('5')
  await expect(page.getByText(/Meno di tre Sprint Closed/)).toBeVisible()
  await page.getByRole('button',{name:/6\. Conferma/}).click()
  page.once('dialog',dialog => dialog.accept())
  await page.getByRole('button',{name:'Conferma e attiva Sprint'}).click()
  await expect(page.getByRole('heading',{name:'Consegnare il risultato'})).toBeVisible()
  await expect.poll(() => state.initialPlans.length).toBe(1)
  expect(state.initialPlans[0].snapshot.activities).toHaveLength(1)
  expect(state.sessions).toHaveLength(0)
  await page.waitForTimeout(500)
  expect(state.planningDrafts).toHaveLength(0)
})

test('Planning AI simulata propone senza applicare e il rifiuto lascia la bozza manuale',async ({page}) => {
  const state=await openBoard(page,false)
  await page.route('**/api/planning',route => route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({suggestions:[
    {kind:'goal',text:'Goal suggerito',reason:'Coerente con il backlog'},
    {kind:'activity',activity_id:'a',reason:'Priorità Highest'}]})}))
  await page.getByRole('button',{name:'Sprint Planning'}).click()
  await page.getByRole('button',{name:/5\. Sostenibilità/}).click()
  await page.getByRole('button',{name:'Chiedi proposte per il Planning'}).click()
  await expect(page.getByText('Goal: Goal suggerito')).toBeVisible()
  expect(state.sprints).toHaveLength(0)
  await page.getByRole('button',{name:'Rifiuta'}).first().click()
  await expect(page.getByText('Goal: Goal suggerito')).toHaveCount(0)
  expect(state.sprints).toHaveLength(0)
})

for(const offline of [false,true]) test(`Retrospective ${offline?'offline':'online'} blocca Planning e conserva solo le scelte confermate`,async({page,context})=>{
  const state=await openBoard(page)
  state.sprints[0].closed_at='2026-01-12T00:00:00Z';state.sprints[0].lifecycle_state='closed'
  state.reviews.push({sprint_id:'s',owner_id:userId,retro_required:true,finalized_at:'2026-01-12T00:00:00Z',
    content:{assessment:'achieved',rationale:'Risultato osservato',decisions:{},adaptations:[]},
    before_snapshot:{sprint:{...sprint},activities:[{...activity}],sessions:[]},strategy_snapshot:{},applied_adaptations:[],
    metrics:{capacity_minutes:480,capacity_sp:5,planned_sp:3,completed_sp:0,actual_seconds:0,total_count:1,completed_count:0,independent_task_estimate_minutes:0}})
  await page.reload()
  await expect(page.getByRole('button',{name:/Sprint Retrospective/})).toBeVisible()
  if(offline){await page.evaluate(()=>navigator.serviceWorker.ready);await expect(page.locator('.sync-indicator')).toContainText('Online');await context.setOffline(true);await page.reload()}
  await page.getByRole('button',{name:'Sprint Planning'}).click()
  await expect(page.getByText('Completa la Sprint Retrospective prima di attivare il prossimo Sprint.',{exact:false}).first()).toBeVisible()
  await page.getByRole('button',{name:'Apri Retrospective'}).click()
  const retro=page.getByRole('region',{name:'Sprint Retrospective'})
  await expect(retro).toBeVisible()
  for(let index=1;index<=3;index++){
    await retro.locator('.review-steps button').nth(index).click()
    if(index===1){
      const check=retro.getByRole('checkbox',{name:'Nessun elemento da segnalare'})
      await check.check()
      const layout=await check.evaluate(element=>{
        const checkbox=element.getBoundingClientRect(), label=element.parentElement!.getBoundingClientRect()
        return {offset:checkbox.left-label.left, height:checkbox.height, labelHeight:label.height, labelDisplay:getComputedStyle(element.parentElement!).display}
      })
      expect(layout.offset).toBeLessThan(2); expect(layout.height).toBeGreaterThanOrEqual(20); expect(layout.labelHeight).toBeGreaterThanOrEqual(44); expect(layout.labelDisplay).toBe('flex')
      await check.uncheck()
    }
    await retro.getByLabel('Risposta').fill(`Risposta ${index}`)
  }
  await retro.locator('.review-steps button').nth(5).click()
  if(offline)await retro.getByLabel('Perché non introduci un nuovo miglioramento?').fill('Nessuna azione utile ora')
  else{
    await retro.getByRole('button',{name:'Definisci un Task di miglioramento'}).click()
    await retro.getByLabel('Problema').fill('Interruzioni')
    await retro.getByLabel('Azione / titolo').fill('Proteggere blocchi di lavoro')
    await retro.getByLabel('Risultato atteso').fill('Più continuità')
    await retro.getByLabel('Criterio di verifica').fill('Due blocchi senza interruzioni')
  }
  await retro.locator('.review-steps button').nth(6).click()
  page.once('dialog',dialog=>dialog.accept())
  await retro.getByRole('button',{name:'Conferma e finalizza Retrospective'}).click()
  await expect(retro).toBeHidden() // Attend the local finalization before reloading the PWA.
  if(offline){await expect(page.locator('.sync-indicator')).toContainText('in attesa');expect(state.retrospectives).toHaveLength(0)
    await page.reload();await expect(page.locator('.sync-indicator')).toContainText('in attesa');await context.setOffline(false)}
  await expect.poll(()=>state.retrospectives.length).toBe(1)
  await page.waitForTimeout(500)
  expect(state.retroDrafts).toHaveLength(0)
  expect(state.activities.filter(item=>item.title==='Proteggere blocchi di lavoro')).toHaveLength(offline?0:1)
  expect(state.sprints[0].lifecycle_state).toBe('closed')
})

test('Assistente Retrospective propone senza scrivere e lascia il percorso manuale',async({page})=>{
  const state=await openBoard(page)
  state.sprints[0].closed_at='2026-01-12T00:00:00Z';state.sprints[0].lifecycle_state='closed'
  state.reviews.push({sprint_id:'s',owner_id:userId,retro_required:true,finalized_at:'2026-01-12T00:00:00Z',
    content:{assessment:'achieved',rationale:'Osservato',decisions:{},adaptations:[]},
    before_snapshot:{sprint:{...sprint},activities:[],sessions:[]},strategy_snapshot:{},applied_adaptations:[],
    metrics:{capacity_minutes:480,capacity_sp:5,planned_sp:0,completed_sp:0,actual_seconds:0,total_count:0,completed_count:0,independent_task_estimate_minutes:0}})
  let calls=0
  await page.route('**/api/retro',route=>{calls++;return route.fulfill({status:200,contentType:'application/json',
    body:JSON.stringify({questions:['Quale impedimento hai osservato?'],action:{problem:'Interruzioni',title:'Blocchi protetti',expected_result:'Continuità',criterion:'Due blocchi'}})})})
  await page.reload()
  await page.getByRole('button',{name:/Sprint Retrospective/}).click()
  const retro=page.getByRole('region',{name:'Sprint Retrospective'})
  await retro.locator('.review-steps button').nth(5).click()
  await retro.getByRole('button',{name:'Chiedi supporto AI facoltativo'}).click()
  await expect(retro.getByText('Blocchi protetti')).toBeVisible()
  expect(calls).toBe(1);expect(state.activities).toHaveLength(1)
  await retro.getByRole('button',{name:'Rifiuta'}).click()
  await expect(retro.getByText('Blocchi protetti')).toHaveCount(0)
  expect(state.activities).toHaveLength(1)
})

for (const offline of [false,true]) test(`Ripianificazione ${offline ? 'offline' : 'online'} conserva il piano iniziale e applica solo le rimozioni confermate`,async ({page,context}) => {
  const state=await openBoard(page)
  state.activities.push({...activity,id:'replan-task',title:'Task da rimuovere',type:'task',priority:'low',
    estimate_points:null,estimate_minutes:90,rank:2048})
  state.links.push({sprint_id:'s',activity_id:'replan-task',owner_id:userId,added_at:'',closed_snapshot:null})
  state.initialPlans.push({sprint_id:'s',owner_id:userId,snapshot:{goal:sprint.goal,capacity_minutes:480,capacity_sp:5,
    activities:[{...activity},{...state.activities[1]}]},activated_at:'2026-01-05T00:00:00Z'})
  await page.reload()
  await expect(page.getByRole('button',{name:'Apri dettaglio Task da rimuovere'})).toBeVisible()
  await expect(page.locator('.sync-indicator')).toContainText('Online')
  if (offline) {await page.evaluate(() => navigator.serviceWorker.ready);await context.setOffline(true);await page.reload()}
  await page.getByText('Rivaluta capacità residua e ripianifica').click()
  const panel=page.locator('.sprint-replan')
  await expect(panel).toContainText('Task da rimuovere')
  await panel.getByLabel('Ore residue').fill('1')
  await panel.getByLabel('Minuti residui').fill('15')
  await panel.getByRole('checkbox',{name:/Task da rimuovere/}).check()
  page.once('dialog',dialog => dialog.accept())
  await panel.getByRole('button',{name:'Conferma ripianificazione'}).click()
  await expect(page.getByRole('button',{name:'Apri dettaglio Task da rimuovere'})).toHaveCount(0)
  if (offline) {
    expect(state.replans).toHaveLength(0)
    await expect(page.locator('.sync-indicator')).toContainText('in attesa')
    await context.setOffline(false)
  }
  await expect.poll(() => state.replans.length).toBe(1)
  expect(state.links.some(link => link.activity_id==='replan-task')).toBe(false)
  expect(state.initialPlans[0].snapshot.activities).toHaveLength(2)
})

test('logout locale impedisce di riaprire i dati offline senza sessione', async ({ page, context }) => {
  await openBoard(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await page.getByRole('button', { name: 'Esci' }).click()
  await expect(page.getByRole('heading', { name: 'Accedi' })).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Accedi' })).toBeVisible()
  await expect(page.getByText('Per il primo accesso o una sessione scaduta serve la connessione.')).toBeVisible()
  await expect(page.getByText('Story pianificata')).toHaveCount(0)
})

test('Sprint Review desktop: bozza ripresa, Goal e residuo espliciti, storico prima degli adattamenti', async ({ page }) => {
  const state = await openBoard(page)
  await expect(page.getByRole('button',{name:'Chiudi Sprint'})).toHaveCount(0)
  await page.getByRole('button',{name:'Sprint Review'}).click()
  await expect(page.getByRole('heading',{name:'Valuta lo Sprint'})).toBeVisible()
  await page.getByRole('button',{name:'Esci e riprendi dopo'}).click()
  await page.getByRole('button',{name:/Sprint Review/}).click()
  await page.getByRole('button',{name:/2\. Goal/}).click()
  await page.getByLabel('Esito scelto da te').selectOption('partial')
  await page.getByLabel('Motivazione manuale').fill('Solo parte della Story completata')
  await page.getByRole('button',{name:/4\. Residuo/}).click()
  await page.getByRole('button',{name:'Mantieni'}).click()
  await page.getByRole('button',{name:/6\. Conferma/}).click()
  page.once('dialog',dialog => dialog.accept())
  await page.getByRole('button',{name:'Conferma Review e chiudi Sprint'}).click()
  await expect.poll(() => state.reviews.length).toBe(1)
  expect(state.sprints[0].lifecycle_state).toBe('closed')
  expect(state.reviewCandidates).toHaveLength(1)
  await page.getByRole('button',{name:'Product Backlog'}).click()
  await expect(page.getByText('Candidato Planning · Obiettivo settimanale')).toBeVisible()
  await page.getByRole('button',{name:'Storico'}).click()
  await expect(page.getByRole('heading',{name:'Sprint Review'})).toBeVisible()
  await expect(page.getByText('Solo parte della Story completata')).toBeVisible()
})

test('Sprint Review Android offline: chiusura solo locale fino alla conferma server', async ({ page, context }) => {
  await page.setViewportSize({width:393,height:852})
  const state = await openBoard(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button',{name:'Sprint Review'}).click()
  await page.getByRole('button',{name:/2\. Goal/}).click()
  await page.getByLabel('Esito scelto da te').selectOption('not_achieved')
  await page.getByLabel('Motivazione manuale').fill('Impedimento esterno')
  await page.getByRole('button',{name:/4\. Residuo/}).click()
  await page.getByRole('button',{name:'Mantieni'}).click()
  await expect(page.locator('.sync-indicator')).toContainText('in attesa')
  await page.evaluate(() => window.dispatchEvent(new Event('pwa-update-available')))
  await expect(page.getByRole('button',{name:'Aggiorna ora'})).toBeEnabled()
  await page.reload()
  await page.getByRole('button',{name:'Riprendi Sprint Review'}).click()
  await page.getByRole('button',{name:/2\. Goal/}).click()
  await expect(page.getByLabel('Esito scelto da te')).toHaveValue('not_achieved')
  await expect(page.getByLabel('Motivazione manuale')).toHaveValue('Impedimento esterno')
  await page.getByRole('button',{name:/6\. Conferma/}).click()
  page.once('dialog',dialog => dialog.accept())
  await page.getByRole('button',{name:'Conferma Review e chiudi Sprint'}).click()
  expect(state.reviews).toHaveLength(0)
  await expect(page.locator('.sync-indicator')).toContainText('in attesa')
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(() => state.reviews.length).toBe(1)
  await expect(page.locator('.sync-indicator')).not.toContainText('in attesa')
})

test('Sprint Review: conflitto remoto blocca la chiusura e richiede una nuova conferma', async ({ page, context }) => {
  const state = await openBoard(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button',{name:'Sprint Review'}).click()
  await page.getByRole('button',{name:/2\. Goal/}).click()
  await page.getByLabel('Esito scelto da te').selectOption('partial')
  await page.getByLabel('Motivazione manuale').fill('Dipendenza aperta')
  await page.getByRole('button',{name:/4\. Residuo/}).click()
  await page.getByRole('button',{name:'Mantieni'}).click()
  await page.getByRole('button',{name:/6\. Conferma/}).click()
  page.once('dialog',dialog => dialog.accept())
  await page.getByRole('button',{name:'Conferma Review e chiudi Sprint'}).click()
  state.injectReviewConflict = true
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByRole('heading',{name:'Conflitti da risolvere (1)'})).toBeVisible()
  expect(state.sprints[0].lifecycle_state).toBe('active')
  expect(state.reviews).toHaveLength(0)
  page.once('dialog',dialog => dialog.accept())
  await page.getByRole('button',{name:'Riapri Review con dati remoti'}).click()
  await expect(page.getByRole('button',{name:/Sprint Review/})).toBeVisible()
})

test('Sprint Review: AI simulata propone adattamenti singoli solo nella bozza', async ({ page }) => {
  const state = await openBoard(page)
  let calls = 0
  await page.route('**/api/review', route => {
    calls += 1
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      reflections:['Osservazione: lavoro ancora aperto.'],suggestions:[
        {kind:'create',type:'task',title:'Proposta scartata',description:'Chiarire il contesto'},
        {kind:'create',type:'task',title:'Azione da valutare',description:'Verificare il blocco'}
      ]})})
  })
  await page.getByRole('button',{name:'Sprint Review'}).click()
  await page.getByRole('button',{name:/5\. Adattamenti/}).click()
  await page.getByRole('button',{name:'Chiedi supporto AI'}).click()
  await expect(page.getByText('Osservazione: lavoro ancora aperto.')).toBeVisible()
  await page.locator('.review-item').filter({hasText:'Proposta scartata'}).getByRole('button',{name:'Rifiuta'}).click()
  page.once('dialog',dialog=>dialog.accept())
  await page.locator('.review-item').filter({hasText:'Azione da valutare'}).getByRole('button',{name:'Accetta nella bozza'}).click()
  expect(calls).toBe(1)
  expect(state.activities.some(item=>item.title==='Azione da valutare')).toBe(false)
  await expect(page.getByText(/create · Azione da valutare/)).toBeVisible()
})

test('Sprint Review: annullare archivio o abbandono non cambia Sprint e backlog', async ({ page }) => {
  const state = await openBoard(page)
  state.reviewSaveDelayMs = 1200
  await page.getByRole('button',{name:'Sprint Review'}).click()
  await page.getByRole('button',{name:/4\. Residuo/}).click()
  page.once('dialog',dialog=>dialog.dismiss())
  await page.getByRole('button',{name:'Archivia',exact:true}).click()
  await expect(page.getByText('Decisione: Da confermare')).toBeVisible()
  expect(state.activities[0].archived_at).toBeNull()
  page.once('dialog',dialog=>dialog.dismiss())
  await page.getByRole('button',{name:'Abbandona bozza'}).click()
  await expect(page.getByRole('heading',{name:'Valuta lo Sprint'})).toBeVisible()
  await page.getByRole('button',{name:/2\. Goal/}).click()
  const savesBefore = state.reviewSaveCalls
  await page.getByLabel('Motivazione manuale').fill('Da completare nella prossima sessione')
  await expect.poll(()=>state.reviewSaveCalls).toBeGreaterThan(savesBefore)
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Abbandona bozza'}).click()
  await expect(page.getByRole('button',{name:'Sprint Review'})).toBeVisible()
  await expect.poll(()=>state.reviewDrafts.length,{timeout:10000}).toBe(0)
  expect(state.sprints[0].lifecycle_state).toBe('active')
  expect(state.activities[0].archived_at).toBeNull()
})

test('Sprint Review: abbandono immediato non riaccoda un autosalvataggio ritardato', async ({ page }) => {
  const state = await openBoard(page)
  await page.getByRole('button',{name:'Sprint Review'}).click()
  await page.getByRole('button',{name:/2\. Goal/}).click()
  await page.getByLabel('Motivazione manuale').fill('Nota da abbandonare')
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Abbandona bozza'}).click()
  await expect(page.getByRole('button',{name:'Sprint Review'})).toBeVisible()
  await page.waitForTimeout(600)
  expect(state.reviewDrafts).toHaveLength(0)
  expect(state.activities[0].archived_at).toBeNull()
  expect(state.sprints[0].lifecycle_state).toBe('active')
})

test('ENH-13: tema scuro persiste, anche dopo ricarica offline',async({page,context})=>{
  await page.setViewportSize({width:390,height:844})
  await openBoard(page)
  const toggle=page.getByRole('button',{name:'Tema scuro'})
  await toggle.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
  await expect(page.locator('.kanban-card').first()).not.toHaveCSS('background-color','rgb(255, 255, 255)')
  await page.getByRole('button',{name:'Apri dettaglio Story pianificata'}).click()
  await expect(page.locator('.sheet')).toHaveCSS('background-color','rgb(28, 39, 56)')
  await page.getByRole('button',{name:'Chiudi',exact:true}).click()
  await page.evaluate(()=>navigator.serviceWorker.ready);await context.setOffline(true);await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
  await toggle.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme','light')
})

test('ENH-13: campi separati e creazione Subtask dalla Story anche offline',async({page,context})=>{
  const state=await openBoard(page)
  await page.getByRole('button',{name:'Apri dettaglio Story pianificata'}).click()
  const sheet=page.getByRole('dialog',{name:'Modifica attività'})
  await expect(sheet.getByRole('textbox',{name:'Descrizione',exact:true})).toHaveValue('Risultato chiaro')
  await expect(sheet.getByLabel('Acceptance Criteria')).toHaveValue('- Risultato verificato')
  await sheet.getByRole('textbox',{name:'Descrizione',exact:true}).fill('Descrizione in bozza')
  await sheet.getByRole('button',{name:'+ Aggiungi Subtask'}).click()
  let child=page.getByRole('dialog',{name:'Nuovo Subtask'})
  await child.getByLabel('Titolo *').fill('Da annullare')
  await child.getByRole('button',{name:'Annulla'}).click()
  await expect(sheet.getByRole('textbox',{name:'Descrizione',exact:true})).toHaveValue('Descrizione in bozza')
  expect(state.activities).toHaveLength(1)
  await page.evaluate(()=>navigator.serviceWorker.ready);await context.setOffline(true)
  await sheet.getByRole('button',{name:'+ Aggiungi Subtask'}).click()
  child=page.getByRole('dialog',{name:'Nuovo Subtask'})
  await child.getByLabel('Titolo *').fill('Subtask diretto')
  await child.getByLabel('Stima minuti').fill('50')
  await child.getByRole('button',{name:'Crea Subtask'}).click()
  await expect(sheet.getByRole('button',{name:'Apri dettaglio Subtask diretto'})).toBeVisible()
  await expect(sheet.getByRole('textbox',{name:'Descrizione',exact:true})).toHaveValue('Descrizione in bozza')
  await sheet.getByLabel('Acceptance Criteria').fill('- Verifica nuova')
  await sheet.getByRole('button',{name:'Salva',exact:true}).click()
  await expect(sheet).toHaveCount(0)
  const board=page.getByRole('region',{name:'Kanban dello Sprint'})
  const sidebar=page.getByRole('complementary',{name:'User Story dello Sprint'})
  await expect(board.locator('.kanban-column[data-status="todo"]').getByRole('button',{name:'Apri dettaglio Subtask diretto'})).toBeVisible()
  await expect(board.getByRole('button',{name:'Apri dettaglio Story pianificata'})).toHaveCount(0)
  await expect(sidebar.getByRole('button',{name:'Apri dettaglio Story pianificata'})).toBeVisible()
  expect(state.activities).toHaveLength(1)
  expect(state.links).toHaveLength(1)
  await page.reload()
  await expect(board.getByRole('button',{name:'Apri dettaglio Subtask diretto'})).toBeVisible()
  await context.setOffline(false)
  await expect.poll(()=>state.activities.length).toBe(2)
  const newChild=state.activities.find(a=>a.title==='Subtask diretto')
  expect(newChild).toMatchObject({parent_id:'a',type:'subtask',status:'todo',estimate_minutes:50})
  await expect.poll(()=>state.links.filter(link=>link.activity_id===newChild!.id).length).toBe(1)
  expect(state.links).toHaveLength(2)
  await expect.poll(()=>state.activities[0].description).toBe('Descrizione in bozza\n\nAcceptance Criteria:\n- Verifica nuova')
})

for (const withResidual of [false,true]) test(`ENH-13 Review prosegue in autonomia con ${withResidual?'residuo':'zero attività incomplete'}`,async({page})=>{
  const state=await openBoard(page)
  if(!withResidual) state.activities[0].status='done'
  else {
    state.activities.push({...activity,id:'b',title:'Seconda attività',type:'task',estimate_points:null,estimate_minutes:30})
    state.links.push({...links[0],activity_id:'b'})
  }
  await page.reload()
  await page.getByRole('button',{name:'Sprint Review'}).click()
  const review=page.getByRole('region',{name:'Sprint Review'})
  await review.getByRole('button',{name:/3\. Strategia/}).click()
  await review.getByRole('button',{name:'Continua'}).click()
  if(withResidual){
    await expect(review.getByText('Attività incomplete (0/2)')).toBeVisible()
    await review.getByRole('button',{name:'Mantieni'}).click()
    await expect(review.getByText('Seconda attività',{exact:true})).toBeVisible()
    await review.getByRole('button',{name:'Mantieni'}).click()
  }
  await expect(review.getByRole('heading',{name:'Adattamenti Product Backlog'})).toBeVisible()
  expect(state.reviews).toHaveLength(0)
  expect(state.sprints[0].lifecycle_state).toBe('active')
})

test('US15.8 Product Backlog esclusivo: membership, bozza e ordine tra schede visibili', async ({page,context}) => {
  const state=await openBoard(page)
  state.activities[0].rank=2048
  state.activities.push(
    {...activity,id:'first',title:'Task libero primo',type:'task',estimate_points:null,estimate_minutes:30,rank:1024},
    {...activity,id:'last',title:'Task libero ultimo',type:'task',estimate_points:null,estimate_minutes:45,rank:3072},
    {...activity,id:'planned-task',title:'Task nello Sprint',type:'task',estimate_points:null,estimate_minutes:20,rank:4096},
    {...activity,id:'draft-story',title:'Story in bozza',rank:5120},
    {...activity,id:'unplanned-subtask',title:'Subtask della Story nello Sprint',type:'subtask',parent_id:'a',estimate_points:null,estimate_minutes:20,rank:6144})
  state.sprints.push({...sprint,id:'draft',lifecycle_state:'draft',goal:'Bozza'})
  state.links.push({...links[0],activity_id:'planned-task'},{...links[0],sprint_id:'draft',activity_id:'draft-story'})
  await page.reload()
  await expect(page.getByRole('button',{name:'Apri dettaglio Task nello Sprint',exact:true})).toBeVisible()
  await expect(page.getByRole('region',{name:'Kanban dello Sprint'}).getByRole('button',{name:'Apri dettaglio Subtask della Story nello Sprint'})).toContainText('Da pianificare')
  await page.getByRole('button',{name:'Product Backlog'}).click()
  await expect(page.locator('.card')).toHaveCount(3)
  await expect(page.getByRole('button',{name:'Apri dettaglio Story in bozza'})).toBeVisible()
  await expect(page.getByRole('button',{name:'Apri dettaglio Story pianificata'})).toHaveCount(0)
  await expect(page.getByRole('button',{name:'Apri dettaglio Task nello Sprint'})).toHaveCount(0)
  await page.getByRole('button',{name:'Sposta giù Task libero primo'}).click()
  await expect.poll(()=>state.activities.find(a=>a.id==='first')?.rank).toBe(3072)
  expect(state.activities.find(a=>a.id==='a')?.rank).toBe(2048)
  await page.getByRole('button',{name:'Sprint Backlog',exact:true}).click()
  await page.getByRole('button',{name:'Apri dettaglio Story pianificata',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'Modifica attività'})).toContainText('Subtask della Story nello Sprint')
  await page.getByRole('button',{name:'Chiudi',exact:true}).click()
  await page.evaluate(()=>navigator.serviceWorker.ready)
  await context.setOffline(true)
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Rimuovi Task nello Sprint dallo Sprint'}).click()
  await page.getByRole('button',{name:'Product Backlog'}).click()
  await expect(page.getByRole('button',{name:'Apri dettaglio Task nello Sprint'})).toBeVisible()
  await page.reload()
  await page.getByRole('button',{name:'Product Backlog'}).click()
  await expect(page.getByRole('button',{name:'Apri dettaglio Task nello Sprint'})).toBeVisible()
  expect(state.links.some(l=>l.activity_id==='planned-task')).toBe(true)
  await context.setOffline(false)
  await expect.poll(()=>state.links.some(l=>l.activity_id==='planned-task')).toBe(false)
  expect(state.activities.some(a=>a.id==='planned-task'&&!a.archived_at)).toBe(true)
})

for (const mobile of [false, true]) test(`US15.9 Kanban prima degli strumenti e sezioni espandibili (${mobile ? 'Android' : 'desktop'})`, async ({ page }) => {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 })
  const state = await openBoard(page)
  const board = page.getByRole('region', { name: 'Kanban dello Sprint' })
  const tools = page.getByRole('region', { name: 'Strumenti dello Sprint' })
  const capacity = page.locator('.sprint-utility').filter({ has: page.locator('summary', { hasText: 'Capacità e avanzamento' }) })
  const daily = page.locator('.daily-focus')
  const picker = page.locator('.planning-content')
  await expect(board).toBeVisible()
  await expect(daily).toBeHidden()
  await expect(tools.getByRole('region', { name: 'Capacità e avanzamento', includeHidden: true })).toBeHidden()
  await expect(picker).toBeHidden()
  const boardPosition = await board.boundingBox()
  const toolsPosition = await tools.boundingBox()
  expect(boardPosition).not.toBeNull()
  expect(toolsPosition).not.toBeNull()
  expect(boardPosition!.y).toBeLessThan(mobile ? 500 : 450)
  expect(boardPosition!.y + boardPosition!.height).toBeLessThan(toolsPosition!.y)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(mobile ? 390 : 1440)
  await page.getByRole('button', { name: 'Apri Daily Focus' }).click()
  await daily.getByLabel('Tempo disponibile').fill('45 minuti')
  await page.locator('.sprint-utility > summary').filter({ hasText: 'Daily Focus' }).click()
  await expect(daily).toBeHidden()
  await page.getByRole('button', { name: 'Apri Daily Focus' }).click()
  await expect(daily.getByLabel('Tempo disponibile')).toHaveValue('45 minuti')
  await page.getByRole('button', { name: 'Strumenti Sprint', exact: true }).click()
  await capacity.locator('summary').click()
  await expect(capacity.getByRole('region', { name: 'Capacità e avanzamento' })).toBeVisible()
  await capacity.locator('summary').click()
  await page.getByRole('button', { name: 'Aggiungi attività', exact: true }).click()
  await expect(picker).toBeVisible()
  await page.getByRole('button', { name: 'Comprimi sezione' }).click()
  await expect(picker).toBeHidden()
  await page.getByRole('button', { name: 'Torna alla Kanban' }).click()
  await expect(board.locator('.kanban-card').first()).toBeInViewport()
  expect(state.transitionRequests).toHaveLength(0)
  expect(state.links).toHaveLength(1)
})

for (const mobile of [false, true]) test(`US15.10 scadenze nelle schede (${mobile ? 'Android offline' : 'desktop'})`, async ({ page, context }) => {
  await page.setViewportSize(mobile ? {width:390,height:844} : {width:1440,height:900})
  const state = await openBoard(page)
  Object.assign(state.activities[0], { due_date: '2027-01-20' })
  for (const [id, status, date] of [['task-progress','in_progress','2027-01-21'],['task-blocked','blocked','2027-01-22'],['task-done','done','2027-01-23'],['subtask','todo','2027-01-24'],['no-date','todo',null]] as const) {
    state.activities.push({...activity,id,title:id,type:id==='subtask'?'subtask':'task',parent_id:id==='subtask'?'a':null,status,estimate_points:null,estimate_minutes:30,due_date:date})
    state.links.push({...links[0],activity_id:id})
  }
  state.activities.push({...activity,id:'backlog-story',title:'Story libera',due_date:'2027-02-01'},
    {...activity,id:'backlog-task',title:'Task libero',type:'task',estimate_points:null,estimate_minutes:25,due_date:'2027-02-02'},
    {...activity,id:'backlog-child',title:'Figlio libero',type:'subtask',parent_id:'backlog-story',estimate_points:null,estimate_minutes:25,due_date:'2027-02-03'})
  await page.reload()
  const card = (title:string) => page.getByRole('button',{name:`Apri dettaglio ${title}`,exact:true})
  const board = page.getByRole('region',{name:'Kanban dello Sprint'})
  if (mobile) await page.getByRole('button',{name:/^User Story 1/}).click()
  await expect(page.getByRole('complementary',{name:'User Story dello Sprint'}).getByRole('button',{name:'Apri dettaglio Story pianificata',exact:true}).locator('time')).toHaveText('Scadenza 20/01/2027')
  await expect(board.getByRole('button',{name:'Apri dettaglio Story pianificata',exact:true})).toHaveCount(0)
  for (const [title,date] of [['task-progress','21/01/2027'],['task-blocked','22/01/2027'],['task-done','23/01/2027'],['subtask','24/01/2027']]) {
    await expect(board.getByRole('button',{name:`Apri dettaglio ${title}`,exact:true}).locator('time')).toHaveText(`Scadenza ${date}`)
  }
  await expect(card('no-date').locator('time')).toHaveCount(0)
  await page.getByRole('button',{name:'Product Backlog',exact:true}).click()
  await expect(card('Story libera').locator('time')).toHaveText('Scadenza 01/02/2027')
  await expect(card('Task libero').locator('time')).toHaveText('Scadenza 02/02/2027')
  await page.getByRole('button',{name:'Espandi Story libera'}).click()
  await expect(card('Figlio libero').locator('time')).toHaveText('Scadenza 03/02/2027')
  await page.getByRole('button',{name:'Sprint Backlog',exact:true}).click()
  if (mobile) await page.getByRole('button',{name:/^User Story 1/}).click()
  await page.getByRole('button',{name:'Aggiungi attività',exact:true}).click()
  await expect(page.locator('.planning-item').filter({has:page.getByRole('checkbox',{name:'Seleziona Task libero',exact:true})}).locator('time')).toHaveText('Scadenza 02/02/2027')
  if (mobile) {
    await page.evaluate(()=>navigator.serviceWorker.ready)
    await context.setOffline(true)
  }
  await card('Story pianificata').click()
  const dialog=page.getByRole('dialog',{name:'Modifica attività'})
  await dialog.getByLabel('Scadenza').fill('2027-02-28')
  await dialog.getByRole('button',{name:'Salva',exact:true}).click()
  await expect(card('Story pianificata').locator('time')).toHaveText('Scadenza 28/02/2027')
  if (mobile) {
    await page.reload()
    await page.getByRole('button',{name:/^User Story 1/}).click()
    await expect(card('Story pianificata').locator('time')).toHaveText('Scadenza 28/02/2027')
    await context.setOffline(false)
  }
  await expect.poll(()=>state.activities[0].due_date).toBe('2027-02-28')
  await card('Story pianificata').click()
  await dialog.getByLabel('Scadenza').fill('')
  await dialog.getByRole('button',{name:'Salva',exact:true}).click()
  await expect(card('Story pianificata').locator('time')).toHaveCount(0)
  await expect.poll(()=>state.activities[0].due_date).toBeNull()
})

test('US15.10 lo storico non sostituisce la scadenza congelata con quella corrente', async ({page}) => {
  const state=await openBoard(page)
  const frozen={...state.activities[0],due_date:'2027-01-05',status:'done'}
  state.activities[0].due_date='2027-04-20'
  Object.assign(state.sprints[0],{closed_at:'2027-01-12T12:00:00Z',lifecycle_state:'closed'})
  Object.assign(state.links[0],{closed_snapshot:frozen})
  state.reviews.push({sprint_id:'s',owner_id:userId,content:{assessment:'achieved',rationale:'',decisions:{},adaptations:[]},before_snapshot:{sprint:{...sprint},activities:[frozen]},strategy_snapshot:{rows:[]},metrics:{completed_count:1,total_count:1,completed_sp:3,planned_sp:3,actual_seconds:0},applied_adaptations:[],finalized_at:'2027-01-12T12:00:00Z'})
  await page.reload()
  await page.getByRole('button',{name:'Storico',exact:true}).click()
  const card=page.getByRole('button',{name:'Apri dettaglio Story pianificata',exact:true})
  await expect(card.locator('time')).toHaveText('Scadenza 05/01/2027')
  await page.getByRole('button',{name:'Product Backlog',exact:true}).click()
  await expect(card.locator('time')).toHaveText('Scadenza 20/04/2027')
})

test('US16.1–3 Story fuori Kanban: focus, avanzamento Subtask e chiusura solo manuale', async ({page}) => {
  await page.setViewportSize({width:1440,height:900})
  const state = await openBoard(page)
  state.activities.push(
    {...activity,id:'inc14-a1',title:'Subtask pronto',type:'subtask',parent_id:'a',estimate_points:null,estimate_minutes:30,status:'done'},
    {...activity,id:'inc14-a2',title:'Subtask residuo',type:'subtask',parent_id:'a',estimate_points:null,estimate_minutes:40},
    {...activity,id:'inc14-independent',title:'Task indipendente',type:'task',estimate_points:null,estimate_minutes:25},
    {...activity,id:'inc14-single',title:'Story senza Subtask'})
  for (const id of ['inc14-a1','inc14-a2','inc14-independent','inc14-single']) state.links.push({...links[0],activity_id:id})
  await page.reload()
  const board=page.getByRole('region',{name:'Kanban dello Sprint'})
  const sidebar=page.getByRole('complementary',{name:'User Story dello Sprint'})
  await expect(sidebar.getByRole('button',{name:'Apri dettaglio Story pianificata'})).toBeVisible()
  await expect(board.getByRole('button',{name:'Apri dettaglio Story pianificata'})).toHaveCount(0)
  await expect(board.getByRole('button',{name:'Apri dettaglio Story senza Subtask'})).toBeVisible()
  await expect(sidebar.getByText('1/2 Subtask Done nello Sprint')).toBeVisible()
  await sidebar.getByRole('button',{name:'Mostra Subtask di Story pianificata'}).click()
  await expect(board.getByRole('button',{name:'Apri dettaglio Task indipendente'})).toHaveCount(0)
  await board.getByRole('button',{name:'Cambia stato di Subtask residuo'}).click()
  await board.getByRole('group',{name:'Nuovo stato di Subtask residuo'}).getByRole('button',{name:'Done'}).click()
  await expect(sidebar.getByText('Da verificare · Acceptance Criteria')).toBeVisible()
  await expect.poll(()=>state.activities.find(a=>a.id==='inc14-a2')?.status).toBe('done')
  expect(state.activities[0].status).toBe('todo')
  expect(state.transitionRequests).toHaveLength(1)
  await sidebar.getByRole('button',{name:'Verifica Acceptance Criteria di Story pianificata'}).click()
  const dialog=page.getByRole('dialog',{name:'Modifica attività'})
  await expect(dialog.getByLabel('Stato')).toHaveValue('todo')
  await dialog.getByLabel('Stato').selectOption('done')
  await dialog.getByRole('button',{name:'Salva',exact:true}).click()
  await expect.poll(()=>state.activities[0].status).toBe('done')
  await expect(sidebar.getByText('Da verificare · Acceptance Criteria')).toHaveCount(0)
  await page.getByRole('button',{name:'Azzera filtri'}).click()
  await expect(board.getByRole('button',{name:'Apri dettaglio Task indipendente'})).toBeVisible()
  expect(state.links).toHaveLength(5)
})

test('US16.4–6 Program Board: KR multipli, focus, progresso reale e dati offline su viewport Android', async ({page,context}) => {
  await page.setViewportSize({width:390,height:844})
  const state=await openBoard(page)
  state.activities.push(
    {...activity,id:'inc14-child',title:'Subtask esecutivo',type:'subtask',parent_id:'a',estimate_points:null,estimate_minutes:30},
    {...activity,id:'inc14-unlinked',title:'Task non collegato',type:'task',estimate_points:null,estimate_minutes:30})
  for (const id of ['inc14-child','inc14-unlinked']) state.links.push({...links[0],activity_id:id})
  const today=new Date()
  const year=today.getUTCFullYear(), quarter=Math.floor(today.getUTCMonth()/3)+1
  const base={owner_id:userId,year,quarter,description:'',horizon:null,expected_result:null,metric:'Iscritti',unit:'persone',baseline:0,target:100,current_value:40,qualitative:null,direction:'increase',mode:'manual',auto_metric:null,due_date:null,weight:1,weighted:false,archived_at:null,created_at:'',updated_at:'',sync_version:1}
  state.strategicNodes.push(
    {...base,id:'inc14-objective',title:'Objective corrente',kind:'objective',parent_id:null},
    {...base,id:'inc14-kr-one',title:'KR crescita',kind:'kr',parent_id:'inc14-objective'},
    {...base,id:'inc14-kr-two',title:'KR qualità',kind:'kr',parent_id:'inc14-objective',current_value:null})
  for (const kr_id of ['inc14-kr-one','inc14-kr-two']) state.strategicLinks.push({id:kr_id+'-link',owner_id:userId,activity_id:'a',kr_id,linked_at:'',removed_at:null,sync_version:1})
  await page.reload()
  const sidebar=page.getByRole('complementary',{name:'User Story dello Sprint'})
  const storyToggle=sidebar.getByRole('button',{name:/^User Story 1/})
  await expect(storyToggle).toHaveAttribute('aria-expanded','false')
  await storyToggle.click()
  await sidebar.getByRole('button',{name:'Mostra Subtask di Story pianificata'}).click()
  await expect(storyToggle).toHaveAttribute('aria-expanded','false')
  await page.getByRole('button',{name:'Azzera filtri'}).click()
  await page.getByRole('button',{name:/^Program Board/}).click()
  const program=page.getByRole('region',{name:'Program Board dello Sprint'})
  const krOne=program.getByRole('article',{name:'Key Result KR crescita'})
  const krTwo=program.getByRole('article',{name:'Key Result KR qualità'})
  await expect(krOne.getByText('40%',{exact:true})).toBeVisible()
  await expect(krTwo.getByText('Non misurato',{exact:true})).toBeVisible()
  await expect(krOne.getByRole('button',{name:'Apri dettaglio Story pianificata'})).toHaveCount(1)
  await expect(krTwo.getByRole('button',{name:'Apri dettaglio Story pianificata'})).toHaveCount(1)
  await krOne.getByText('Subtask nello Sprint (1)',{exact:true}).click()
  await expect(krOne.getByRole('button',{name:'Apri dettaglio Subtask esecutivo'})).toBeVisible()
  await expect(program.getByRole('region',{name:'Attività senza KR del trimestre'})).toContainText('Task non collegato')
  await krOne.getByRole('button',{name:'Filtra Kanban per KR crescita'}).click()
  const board=page.getByRole('region',{name:'Kanban dello Sprint'})
  await expect(board.getByRole('button',{name:'Apri dettaglio Subtask esecutivo'})).toBeVisible()
  await expect(board.getByRole('button',{name:'Apri dettaglio Task non collegato'})).toHaveCount(0)
  await page.evaluate(()=>navigator.serviceWorker.ready)
  await context.setOffline(true)
  await board.getByRole('button',{name:'Cambia stato di Subtask esecutivo'}).click()
  await board.getByRole('group',{name:'Nuovo stato di Subtask esecutivo'}).getByRole('button',{name:'In Progress'}).click()
  await expect(board.getByRole('button',{name:'Apri dettaglio Subtask esecutivo'})).toBeVisible()
  await page.getByRole('button',{name:/^Program Board/}).click()
  await expect(program.getByText('Dati locali: il progresso può essere provvisorio fino alla sincronizzazione.')).toBeVisible()
  await expect(krOne.getByText('Lavoro In Progress')).toBeVisible()
  await expect(krOne.getByText('40%',{exact:true})).toBeVisible()
  expect(state.transitionRequests).toHaveLength(0)
  await context.setOffline(false)
  await expect.poll(()=>state.transitionRequests.length).toBe(1)
  await expect.poll(()=>state.activities.find(a=>a.id==='inc14-child')?.status).toBe('in_progress')
  expect(state.sessions.filter(session=>!session.ended_at)).toHaveLength(1)
  expect(state.strategicNodes.find(node=>node.id==='inc14-kr-one')?.current_value).toBe(40)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await krOne.getByRole('button',{name:'Apri dettaglio KR crescita'}).click()
  await expect(page.getByRole('dialog',{name:'Modifica Key Result'}).getByLabel('Titolo *')).toHaveValue('KR crescita')
})

test('Incremento 14: Subtask nuovo della Story nello Sprint entra in To Do, quello fuori Sprint resta nel Product Backlog',async({page})=>{
  const state=await openBoard(page)
  state.activities.push({...activity,id:'inc14-free-story',title:'Story fuori Sprint',rank:2048})
  await page.reload()
  await page.getByRole('button',{name:'Apri dettaglio Story pianificata',exact:true}).click()
  const story=page.getByRole('dialog',{name:'Modifica attività'})
  await story.getByRole('button',{name:'+ Aggiungi Subtask'}).click()
  const child=page.getByRole('dialog',{name:'Nuovo Subtask'})
  await expect(child.getByText(/aggiunto automaticamente allo Sprint Backlog/)).toBeVisible()
  await child.getByLabel('Titolo *').fill('Subtask senza stima nello Sprint')
  await child.getByRole('button',{name:'Crea Subtask'}).click()
  await expect(story.getByRole('button',{name:'Apri dettaglio Subtask senza stima nello Sprint'})).toBeVisible()
  await expect.poll(()=>state.activities.length).toBe(3)
  expect(state.links).toHaveLength(2)
  await story.getByRole('button',{name:'+ Aggiungi Subtask'}).click()
  await child.getByLabel('Titolo *').fill('Nuovo Subtask nello Sprint')
  await child.getByLabel('Stima minuti').fill('50')
  await child.getByRole('button',{name:'Crea Subtask'}).click()
  await expect(story.getByRole('button',{name:'Apri dettaglio Nuovo Subtask nello Sprint'})).toBeVisible()
  await story.getByRole('button',{name:'Apri dettaglio Nuovo Subtask nello Sprint'}).click()
  await expect(story.getByLabel('Titolo *')).toHaveValue('Nuovo Subtask nello Sprint')
  await story.getByRole('button',{name:'Torna alla Story'}).click()
  await expect(story.getByLabel('Titolo *')).toHaveValue('Story pianificata')
  await story.getByRole('button',{name:'Chiudi'}).click()
  const board=page.getByRole('region',{name:'Kanban dello Sprint'})
  const sidebar=page.getByRole('complementary',{name:'User Story dello Sprint'})
  await expect(board.locator('.kanban-column[data-status="todo"]').getByRole('button',{name:'Apri dettaglio Nuovo Subtask nello Sprint'})).toBeVisible()
  await expect(board.getByRole('button',{name:'Apri dettaglio Story pianificata'})).toHaveCount(0)
  await expect(sidebar.getByRole('button',{name:'Apri dettaglio Story pianificata'})).toBeVisible()
  const pendingCard=board.locator('.kanban-column[data-status="todo"]').getByRole('button',{name:'Apri dettaglio Subtask senza stima nello Sprint'})
  await expect(pendingCard).toContainText('Da rifinire')
  await expect.poll(()=>state.links.length).toBe(3)
  await sidebar.getByRole('button',{name:'Mostra Subtask di Story pianificata'}).click()
  await sidebar.getByRole('button',{name:/^User Story/}).click()
  await expect(pendingCard).toBeVisible()
  await expect(board.getByRole('button',{name:'Apri dettaglio Nuovo Subtask nello Sprint'})).toBeVisible()
  await page.getByRole('button',{name:'Product Backlog',exact:true}).click()
  await page.getByRole('button',{name:'Apri dettaglio Story fuori Sprint'}).click()
  await story.getByRole('button',{name:'+ Aggiungi Subtask'}).click()
  await expect(child.getByText(/nasce in To Do nel Product Backlog/)).toBeVisible()
  await child.getByLabel('Titolo *').fill('Nuovo Subtask non pianificato')
  await child.getByRole('button',{name:'Crea Subtask'}).click()
  await expect(story.getByRole('button',{name:'Apri dettaglio Nuovo Subtask non pianificato'})).toBeVisible()
  await story.getByRole('button',{name:'Apri dettaglio Nuovo Subtask non pianificato'}).click()
  await expect(story.getByLabel('Titolo *')).toHaveValue('Nuovo Subtask non pianificato')
  await story.getByRole('button',{name:'Torna alla Story'}).click()
  await story.getByRole('button',{name:'Chiudi'}).click()
  await expect.poll(()=>state.activities.length).toBe(5)
  expect(state.links).toHaveLength(3)
  await page.getByRole('button',{name:'Espandi Story fuori Sprint'}).click()
  await expect(page.getByRole('button',{name:'Apri dettaglio Nuovo Subtask non pianificato'})).toBeVisible()
  expect(state.transitionRequests).toHaveLength(0)
  expect(state.sessions).toHaveLength(0)
})
