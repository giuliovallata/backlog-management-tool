import { describe,expect,it } from 'vitest'
import { parseAssistantTurn } from './contracts'
import { answerQuery } from './consult'
import type { Snapshot } from '../offline/model'

const snapshot: Snapshot = { activities:[{ id:'00000000-0000-0000-0000-000000000001',owner_id:'owner',title:'Accesso utente',description:'',type:'story',parent_id:null,
  priority:'high',rank:1024,status:'in_progress',estimate_points:5,estimate_minutes:null,due_date:null,created_at:'',updated_at:'',archived_at:null,legacy_wip:false,sync_version:3 }],
  sprints:[],links:[],sessions:[] }
describe('contratti assistente', () => {
  it('prepara una Story e figli selezionabili senza inventare stime', () => {
    const turn=parseAssistantTurn({ kind:'proposal',operation:{ kind:'create',root:{ type:'story',title:'Accesso mobile',description:'Login',priority:'high',estimate:null,
      acceptance_criteria:['Dato un account valido, quando accedo, vedo il backlog'] },children:[{ type:'subtask',title:'Schermata login',description:'',estimate:null }] } },
    snapshot,'Crea una story High per accesso mobile con subtask schermata login')
    expect(turn.kind).toBe('proposal')
    if (turn.kind==='proposal' && turn.proposal.action.kind==='create') {
      expect(turn.proposal.action.root.estimate_points).toBeNull()
      expect(turn.proposal.action.root.priority).toBe('high')
      expect(turn.proposal.action.root.description).toContain('Criteri di accettazione:')
      expect(turn.proposal.action.children).toHaveLength(1)
    }
  })
  it('rifiuta stime e priorità inventate e azioni non consentite', () => {
    expect(() => parseAssistantTurn({ kind:'proposal',operation:{kind:'create',root:{type:'story',title:'Nuova',estimate:'5',priority:'highest'},children:[]} },snapshot,'Crea una story')).toThrow()
    expect(() => parseAssistantTurn({ kind:'proposal',operation:{kind:'archive',activity_id:snapshot.activities[0].id} },snapshot,'Archivia la story')).toThrow()
    expect(() => parseAssistantTurn({ kind:'proposal',operation:{kind:'status',activity_id:snapshot.activities[0].id,status:'done'} },snapshot,'Cosa sto facendo?')).toThrow()
  })
  it('calcola risposte da dati autorizzati, non dal testo del modello', () => {
    const turn=parseAssistantTurn({ kind:'query',topic:'current',text:'Sono In Progress su un lavoro inventato' },snapshot,'Cosa è in corso?')
    expect(turn).toEqual({ kind:'answer',text:'In Progress: Accesso utente.' })
    expect(answerQuery('priorities',snapshot)).toContain('Accesso utente — High')
  })
  it('riconosce priorità in italiano e rifiuta scadenze inventate o impossibili', () => {
    const operation={kind:'create',root:{type:'task',title:'Verifica',priority:'high',estimate:null},children:[]}
    const turn=parseAssistantTurn({kind:'proposal',operation},snapshot,'Crea un Task di priorità alta per la verifica')
    expect(turn.kind).toBe('proposal')
    if (turn.kind==='proposal' && turn.proposal.action.kind==='create') expect(turn.proposal.action.root.priority).toBe('high')
    expect(() => parseAssistantTurn({kind:'proposal',operation:{...operation,root:{...operation.root,due_date:'2026-02-31'}}},snapshot,
      'Crea Task con scadenza 2026-02-31')).toThrow('Scadenza non valida')
    expect(() => parseAssistantTurn({kind:'proposal',operation:{...operation,root:{...operation.root,due_date:'2026-05-01'}}},snapshot,
      'Crea Task senza scadenza')).toThrow('Scadenza non valida')
  })
  it('riconosce tutte le varianti esplicite di In Progress senza applicare lo stato',() => {
    for (const phrase of ['in progress','inprogress','in_progress','in-progress','in corso']) {
      const turn=parseAssistantTurn({kind:'proposal',operation:{kind:'status',activity_id:snapshot.activities[0].id,status:'in_progress'}},
        snapshot,`Sposta "Accesso utente" ${phrase}`)
      expect(turn.kind).toBe('proposal')
      if (turn.kind==='proposal') expect(turn.proposal.action).toMatchObject({kind:'status',status:'in_progress'})
    }
    const alias=parseAssistantTurn({kind:'proposal',operation:{kind:'status',activity_id:snapshot.activities[0].id,status:'in-progress'}},
      snapshot,'Sposta "Accesso utente" inprogress')
    if (alias.kind==='proposal') expect(alias.proposal.action).toMatchObject({kind:'status',status:'in_progress'})
  })
  it('riconosce varianti comuni degli altri stati e richiede una dichiarazione non ambigua',() => {
    const cases: Array<[string,'todo'|'blocked'|'done']>=[
      ['to do','todo'],['todo','todo'],['to-do','todo'],['to_do','todo'],['da fare','todo'],['da iniziare','todo'],
      ['blocked','blocked'],['bloccata','blocked'],['in blocco','blocked'],
      ['done','done'],['completed','done'],['finished','done'],['completata','done'],['terminata','done'],['finita','done']]
    for (const [phrase,status] of cases) {
      const turn=parseAssistantTurn({kind:'proposal',operation:{kind:'status',activity_id:snapshot.activities[0].id,status}},
        snapshot,`Sposta "Accesso utente" ${phrase}`)
      expect(turn.kind).toBe('proposal')
    }
    expect(() => parseAssistantTurn({kind:'proposal',operation:{kind:'status',activity_id:snapshot.activities[0].id,status:'in_progress'}},
      snapshot,'Sposta "Accesso utente"')).toThrow('Stato non dichiarato')
    expect(() => parseAssistantTurn({kind:'proposal',operation:{kind:'status',activity_id:snapshot.activities[0].id,status:'in_progress'}},
      snapshot,'Sposta "Accesso utente" inprogress o done')).toThrow('Stato ambiguo')
    expect(() => parseAssistantTurn({kind:'proposal',operation:{kind:'status',activity_id:snapshot.activities[0].id,status:'done'}},
      snapshot,'Sposta "Accesso utente" inprogress oppure done')).toThrow('Stato ambiguo')
    const fromTodo={...snapshot,activities:[{...snapshot.activities[0],status:'todo' as const}]}
    const transition=parseAssistantTurn({kind:'proposal',operation:{kind:'status',activity_id:snapshot.activities[0].id,status:'in_progress'}},
      fromTodo,'Sposta "Accesso utente" da To Do a In Progress')
    expect(transition.kind).toBe('proposal')
    const titleWithState={...snapshot,activities:[{...snapshot.activities[0],title:'In Progress'}]}
    expect(() => parseAssistantTurn({kind:'proposal',operation:{kind:'status',activity_id:snapshot.activities[0].id,status:'in_progress'}},
      titleWithState,'Sposta "In Progress"')).toThrow('Stato non dichiarato')
  })
})
