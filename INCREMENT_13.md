# Incremento 13 — Usabilità quotidiana

## Sprint Goal
Ridurre gli attriti nell'uso quotidiano di Backlog, Sprint, Review e Retrospective, mantenendo la coerenza delle schede, le regole Scrum esistenti e la disponibilità offline.

Baseline Incremento 12, 0.2.0, main 2fdb74e85d6e7143e6e4473bb675c9bb2aae336f. Candidata 0.2.1. Questa specifica sostituisce il precedente incremento 13 annullato: soltanto le sei richieste successive all'uso di 0.2.0.

## User Story e Acceptance Criteria
### US15.1 — Tema scuro
Come utente voglio scegliere la modalità scura per lavorare con una UI leggibile.
- AC1: scelta reversibile chiaro/scuro, accessibile prima e dopo login; preferenza persistente per dispositivo, anche offline e dopo riapertura. Default chiaro.
- AC2: contrasto e coerenza di schede, form, Kanban, Obiettivi, dialoghi, assistente ed eventi Scrum su desktop e Android.

### US15.2 — Acceptance Criteria distinti
Come utente voglio descrizione e Acceptance Criteria in due campi della Story.
- AC1: campi distinti in creazione/modifica, anche durante Review; Refinement conserva i campi esistenti. Le anteprime mostrano solo la descrizione.
- AC2: apertura e salvataggio di Story legacy preservano i criteri. Il formato persistito resta compatibile con RPC, AI, sync, snapshot e DoR; nessuna migrazione o perdita di testo al salvataggio non modificato. Task e Subtask conservano la sola descrizione.

### US15.3 — Key Result durante lo Sprint
Come utente voglio collegare un risultato strategico dal dettaglio dell'attività, anche mentre è nello Sprint.
- AC1: selezione multipla dei soli KR disponibili del trimestre corrente, anche dalla Kanban; label per ogni KR già collegato, storico e rimozione esplicita.
- AC2: usare le operazioni esistenti e la coda offline. Subtask ereditano i link della Story. Non alterare Sprint, WIP o timer.

### US15.4 — Review: avanzamento automatico
Come utente voglio evitare passaggi vuoti o ripetitivi nella Review.
- AC1: saltare le attività incomplete quando nessuna è presente; altrimenti passare alla prossima decisione non confermata, quindi agli adattamenti quando tutte sono confermate.
- AC2: conservare navigazione e possibilità di rivedere le decisioni, salvataggio bozza e conferma finale esplicita; nessuna chiusura automatica dello Sprint.

### US15.5 — Retro: allineamento della scelta
Come utente voglio vedere la scelta Nessun elemento da segnalare accanto alla propria checkbox.
- AC1: checkbox e testo in una riga, area tappabile, senza centratura o eccessiva separazione; comportamento della risposta invariato.

### US15.6 — Subtask dalla Story
Come utente voglio creare Subtask direttamente dalla scheda della Story senza tornare al backlog.
- AC1: azione contestuale su Story salvate non archiviate, parent preimpostato e non modificabile; titolo, descrizione, priorità, stima in ore/minuti e scadenza secondo regole correnti. Annullamento senza scritture.
- AC2: dopo salvataggio ritorno alla Story con elenco aggiornato e modifiche non salvate della Story preservate; Subtask To Do, ereditarietà KR, ordinamento e sincronizzazione esistenti. Nessuna inclusione automatica nello Sprint: si applicano le regole ordinarie di membership e transizione.

## Definition of Done
Lint, typecheck, unit, SQL/RLS/RPC/concorrenza, E2E con API simulate, build PWA e Pages Functions. Aggiornare README e checklist. Nessuna nuova migrazione; nessuna chiamata AI a pagamento o modifica remota del database. Pubblicazione su increment-13 e PR Draft solo dopo verifiche; merge e produzione richiedono approvazione separata. Verifiche manuali Preview su desktop, Android reale, update PWA con coda pendente e due dispositivi.

## US15.7 — Selettore Key Result sempre disponibile (feedback Preview, 0.2.2)
Come utente voglio selezionare i KR di riferimento dalla scheda Task/User Story in qualsiasi momento, anche prima del primo salvataggio.
- AC1: campo Key Results immediatamente dopo il tipo, selettore multiplo espandibile dei soli KR attivi del trimestre corrente; link già esistenti preselezionati, label visibili, rimozione deselezionando. Storico dei trimestri non modificato dalla selezione.
- AC2: selezione facoltativa durante la creazione, confermata dal Salva dell'attività; prima del salvataggio annullamento senza effetti. Per attività esistenti, conferma dedicata o Salva della scheda applicano la selezione. Funziona in ogni stato operativo dal Backlog e dalla Kanban, anche offline, senza modifica a WIP, timer, Sprint. Subtask ereditano i link; attività archiviate rimangono in sola lettura per i link.
- AC3: creazione e operazioni KR salvate in un'unica transazione IndexedDB. Il server usa le RPC esistenti nell'ordine della coda, con ricevute e conflitti (non una transazione remota unica). Nessuna nuova migrazione.
