# Incremento 7 — User Experience (ENH-010, Issue #19)

## Sprint Goal e baseline
Rendere Sprint e Product Backlog più compatti, leggibili e immediati su desktop e Android. Baseline applicativa 0.1.3 con Incrementi 1–6; nuova versione 0.1.4. Branch `increment-07` e PR Draft verso `main`. Nessun merge, modifica alla produzione, migrazione remota o chiamata AI a pagamento durante lo sviluppo.

## Development Backlog e Acceptance Criteria

### US09.1 — Schede Kanban compatte
- Le quattro colonne mantengono titolo, tipo, priorità, stima e tempo/timer essenziali. Il contenuto della scheda apre il dettaglio al clic, tocco o tastiera. Il dropdown Stato e il pulsante Apri sono rimossi dalla Kanban.
- La rimozione dallo Sprint usa un'icona con nome accessibile, conferma e vincoli già esistenti. La scheda non replica la gestione delle sessioni: lo storico completo resta nel dettaglio.

### US09.2 — Drag & drop Kanban
- Mouse e touch spostano una scheda fra le colonne; su touch serve una pressione prolungata, mentre il tocco semplice apre il dettaglio. La destinazione riceve feedback visivo e il trascinamento supporta lo scorrimento della vista mobile verticale.
- Soltanto un drop su una colonna diversa invoca `changeStatus`, che usa la transizione condivisa e le conferme BUG-009. Conferma WIP, sessioni, atomicità, coda offline, conflitti, retry e vincoli server restano invariati. Drop nella stessa colonna, fuori Kanban o annullato non scrivono dati.
- Il pulsante accessibile **Cambia stato** nella scheda apre azioni da tastiera per le altre colonne, senza reintrodurre un dropdown. Anche il controllo Stato nel dettaglio resta disponibile. Entrambi usano la stessa transizione.

### US09.3 — Product Backlog compatto
- Il contenuto della card apre il dettaglio con clic, tocco o tastiera; i pulsanti Apri e Archivia non compaiono nella lista. Archivia è nel dettaglio, con la stessa conferma e i vincoli sui discendenti e sullo storico.
- La label To Do è nascosta solo nella lista; gli altri stati restano visibili. Filtri, gerarchia, espansione e riordinamento dei figli restano disponibili. I controlli figli agiscono sulla propria attività.

### US09.4 — Label strategiche
- Kanban e Product Backlog mostrano gli Objective trimestrali collegati tramite KR alle attività; più KR dello stesso Objective producono una sola label e Objective distinti restano distinti.
- I Subtask ereditano i collegamenti della Story secondo il dominio esistente. Nessuna label per attività senza link attivo. Il rendering usa lo snapshot locale e segue le modifiche dopo sincronizzazione, anche offline.

### TECH-008 — Qualità e regressioni
- Compatibilità con Incrementi 1–6 e BUG-009; nessuna modifica a schema Supabase, migrazioni, IndexedDB, RLS o budget AI. Se una migrazione divenisse necessaria, richiedere approvazione prima di introdurla.
- Lint, typecheck, unit test, suite SQL/RLS, E2E desktop/mobile con API simulate, build PWA e Pages Functions. Casi specifici: mouse/touch, tap vs drag, destinazioni non valide, conferma e annullamento WIP, tastiera, icona rimozione, gerarchia, label multiple/ereditate/assenti, offline/sync e aggiornamento PWA con coda pendente.

## Decisioni tecniche
- `@dnd-kit/core` gestisce sensori mouse e touch, collisione sulle colonne e auto-scroll. Il mouse richiede 6 px di movimento; il touch richiede 280 ms di pressione entro 8 px. Il drop chiama esclusivamente il flusso di transizione preesistente.
- Le label mostrano solo KR e Objective non archiviati con link non rimosso; ordinamento deterministico per anno, trimestre, titolo e ID. Questa è una scelta di presentazione dei collegamenti correnti, senza mutare dati strategici.
- La visualizzazione compatta mostra il totale tempo e il timer attivo; le singole sessioni restano consultabili nel dettaglio. Nessun campo o timestamp viene modificato dal rendering.

## Definition of Done e validazione
AC coperti da codice e test, suite completa superata e risultati documentati; verifica manuale in Preview isolata su desktop e Android reali, incluso scroll touch, WIP su due dispositivi, aggiornamento PWA e coda pendente. Approvazione Product Owner necessaria prima di considerare concluso l'incremento o distribuire in produzione. La checklist unica è nel README.

Verifica locale: lint e typecheck superati; 80 test unitari, suite SQL/RLS e concorrenza, 54 scenari E2E con API simulate, build PWA e Pages Functions superati. Non sono state introdotte migrazioni. La sostituzione reale del Service Worker e la prova su Android fisico richiedono la Preview.
