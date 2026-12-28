import { describe,expect,it } from 'vitest'
import { parseAssistantTurn } from './contracts'
import { answerQuery } from './consult'
import type { Snapshot } from '../offline/model'

const snapshot: Snapshot = { activities:[{ id:'00000000-0000-0000-0000-000000000001',owner_id:'owner',title:'Accesso utente',description:'',type:'story',parent_id:null,
  priority:'high',rank:1024,status:'in_progress',estimate_points:5,estimate_minutes:null,due_date:null,created_at:'',updated_at:'',archived_at:null,legacy_wip:false,sync_version:3 }],
  sprints:[],links:[],sessions:[] }
describe('contratti assistente', () => {
  it('propone una visione e consulta il registro strategico senza scritture', () => {
    const turn=parseAssistantTurn({kind:'proposal',operation:{kind:'strategy_create',fields:{kind:'vision',title:'Salute sostenibile',description:'Orizzonte personale'}}},
      snapshot,'Definisci la visione Salute sostenibile')
    expect(turn.kind).toBe('proposal')
    if (turn.kind==='proposal') expect(turn.proposal.action).toMatchObject({kind:'strategy',operation:'create',node:{title:'Salute sostenibile'}})
    const vision={...(turn.kind==='proposal' && turn.proposal.action.kind==='strategy' ? turn.proposal.action.node : null)}
    const withVision={...snapshot,strategy:{nodes:[vision as NonNullable<Snapshot['strategy']>['nodes'][number]],strategicLinks:[],strategicUpdates:[]}}
    expect(parseAssistantTurn({kind:'query',topic:'strategy',text:'Falso'},withVision,'Qual è la visione?')).toMatchObject({kind:'answer',text:expect.stringContaining('Salute sostenibile')})
  })
  it('rifiuta valori strategici non dichiarati e modifiche a campi fuori allowlist', () => {
    const created=parseAssistantTurn({kind:'proposal',operation:{kind:'strategy_create',fields:{kind:'vision',title:'Direzione'}}},snapshot,'Crea la visione Direzione')
    if (created.kind!=='proposal' || created.proposal.action.kind!=='strategy' || !created.proposal.action.node) throw new Error('Fixture')
    const visionId=created.proposal.action.node.id
    const withVision={...snapshot,strategy:{nodes:[created.proposal.action.node],strategicLinks:[],strategicUpdates:[]}}
    expect(() => parseAssistantTurn({kind:'proposal',operation:{kind:'strategy_create',fields:{kind:'annual',parent_id:visionId,title:'Anno',year:2028}}},
      withVision,'Crea obiettivo annuale')).toThrow('non dichiarato')
    expect(() => parseAssistantTurn({kind:'proposal',operation:{kind:'strategy_update',node_id:visionId,fields:{owner_id:'other'}}},
      withVision,'Modifica la visione')).toThrow('non valida')
  })
  it('eredita il periodo KR, accetta il peso default e chiede solo la direzione mancante', () => {
    const vision={id:'vision',owner_id:'owner',kind:'vision',parent_id:null,title:'Visione',description:'',year:null,quarter:null,
      horizon:null,expected_result:null,metric:null,unit:null,baseline:null,target:null,current_value:null,qualitative:null,
      direction:null,mode:null,auto_metric:null,due_date:null,weight:1,weighted:false,archived_at:null,created_at:'',updated_at:'',sync_version:1} as const
    const annual={...vision,id:'annual',kind:'annual' as const,parent_id:vision.id,title:'Anno',year:2028}
    const objective={...vision,id:'objective',kind:'objective' as const,parent_id:annual.id,title:'Aumentare la visibilità online',year:2028,quarter:2}
    const strategic={...snapshot,strategy:{nodes:[vision,annual,objective],strategicLinks:[],strategicUpdates:[]}} as Snapshot
    const fields={kind:'kr',parent_id:objective.id,title:'Pubblicare contenuti',metric:'Contenuti pubblicati',unit:'Contenuti',
      baseline:0,target:10,year:2028,quarter:2,weight:1,mode:'conversational',direction:'increase'}
    const original='Crea un Key Result nell’Objective Aumentare la visibilità online, chiamato Pubblicare contenuti, con metrica Contenuti pubblicati, unità Contenuti, baseline 0, target 10 e modalità conversazionale.'
    const missing=parseAssistantTurn({kind:'proposal',operation:{kind:'strategy_create',fields}},strategic,original)
    expect(missing).toEqual({kind:'question',text:'La metrica del Key Result deve crescere, diminuire o essere binaria?'})
    const declared=`${original}\nCrescente.`
    const turn=parseAssistantTurn({kind:'proposal',operation:{kind:'strategy_create',fields}},strategic,declared)
    expect(turn.kind).toBe('proposal')
    if (turn.kind==='proposal' && turn.proposal.action.kind==='strategy') expect(turn.proposal.action.node).toMatchObject({year:2028,quarter:2,weight:1,target:10})
    expect(() => parseAssistantTurn({kind:'proposal',operation:{kind:'strategy_create',fields:{...fields,quarter:3}}},strategic,declared)).toThrow('Periodo non coerente')
    expect(() => parseAssistantTurn({kind:'proposal',operation:{kind:'strategy_create',fields:{...fields,target:11}}},strategic,declared)).toThrow('non dichiarato')
    expect(() => parseAssistantTurn({kind:'proposal',operation:{kind:'strategy_create',fields:{...fields,baseline:10,target:0,direction:'decrease'}}},
      strategic,`${original}\nDecrescente`)).toThrow('non dichiarato')
    expect(() => parseAssistantTurn({kind:'proposal',operation:{kind:'strategy_create',fields:{...fields,weight:2}}},strategic,declared)).toThrow('non dichiarato')
  })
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
  it('accetta minuti e ore esplicitamente dichiarati senza inventare stime', () => {
    for (const [spoken, proposed, minutes] of [['50 minuti', '50', 50], ['1 ora e 20 minuti', '1 h 20 min', 80], ['1,25 ore', '1,25', 75]] as const) {
      const turn=parseAssistantTurn({ kind:'proposal',operation:{ kind:'create',root:{ type:'task',title:'Verifica',estimate:proposed },children:[] } },snapshot,
        `Crea un Task Verifica da ${spoken}`)
      expect(turn.kind).toBe('proposal')
      if (turn.kind==='proposal' && turn.proposal.action.kind==='create') expect(turn.proposal.action.root.estimate_minutes).toBe(minutes)
    }
    expect(() => parseAssistantTurn({ kind:'proposal',operation:{ kind:'create',root:{ type:'task',title:'Verifica',estimate:'50 min' },children:[] } },snapshot,
      'Crea un Task Verifica da 20 minuti')).toThrow('dichiarata')
    expect(() => parseAssistantTurn({ kind:'proposal',operation:{ kind:'create',root:{ type:'task',title:'Verifica',estimate:'1' },children:[] } },snapshot,
      'Crea un Task Verifica da 1 ora e 20 minuti')).toThrow('dichiarata')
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
