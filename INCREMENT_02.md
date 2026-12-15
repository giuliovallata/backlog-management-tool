# Incremento 2 — Sprint Management & Time Tracking

## Sprint Goal
Rendere possibile la pianificazione e la gestione del lavoro settimanale attraverso uno Sprint Backlog e una Kanban Board, favorendo il focus su una sola attività alla volta e registrando automaticamente il tempo effettivamente dedicato al lavoro.

## Development Backlog e acceptance criteria
Ordine di implementazione: US03.1–US03.6, US04.1–US04.3, US03.7–US03.8. TECH02.1 e TECH02.2 trasversali. US03.1–US03.6 e US04.1 Highest; US04.2–US04.3 e US03.7–US03.8 High; TECH Highest. Stime da formulare dopo analisi del codice.

### US03.1 — Creazione e configurazione Sprint
Come utente voglio creare uno Sprint per organizzare il lavoro in un intervallo temporale.
- Creazione, date inizio/fine configurabili, durata predefinita 7 giorni, goal facoltativo.
- Un solo Sprint attivo contemporaneamente; persistenza Supabase.

### US03.2 — Capacità
Come utente voglio dichiarare la capacità per pianificare lavoro sostenibile.
- Ore disponibili e capacità SP dichiarate manualmente e modificabili durante lo Sprint.
- Visualizzazione separata; nessuna conversione fissa ore/SP.

### US03.3 — Sprint Backlog
Come utente voglio selezionare attività dal Product Backlog.
- Aggiunta/rimozione di Story e Task senza cancellare dal Product Backlog; stima obbligatoria per pianificare.
- Priorità conservata; appartenenza indipendente dallo stato.
- Aggiunta durante Sprint attivo; superamento capacità consentito con avviso.
- Definire e documentare la gestione dei Subtask associati alle Story senza doppio conteggio; segnalare ambiguità prima di implementare.

### US03.4 — Kanban
Come utente voglio visualizzare lo stato del lavoro.
- Quattro colonne To Do, In Progress, Blocked, Done; solo attività dello Sprint; ordine per priorità e rank.
- Dettaglio attività e navigazione Sprint/Product Backlog.
- Desktop colonne affiancate, Android sezioni verticali responsive.

### US03.5 — Transizioni
Come utente voglio aggiornare lo stato del lavoro.
- Transizioni tra quattro stati, riapertura Done, aggiornamento UI e persistenza.
- Tutti i percorsi di modifica stato, incluso editor esistente, rispettano WIP e timer.

### US03.6 — WIP globale 1
Come utente voglio lavorare su una sola attività alla volta.
- Vincolo globale anche lato database, indipendente dallo Sprint.
- Avvio seconda attività richiede conferma esplicita; annullamento senza modifiche.
- Conferma: precedente torna To Do, sessione sospesa, nuova attività In Progress e nuova sessione avviata atomicamente.
- Gestire concorrenza online fra dispositivi; nessuna sovrapposizione.

### US04.1 — Time Tracking
Come utente voglio registrare automaticamente il tempo.
- Entrata In Progress da To Do/Blocked/Done: avvio nuova sessione; uscita verso To Do/Blocked/Done: chiusura sessione, mantenendo lo storico.
- Ripresa accumula tempo precedente; nessun timer aggiuntivo se già In Progress.
- Timestamp persistenti, non intervalli JS come fonte di verità; tempo continua con app chiusa o schermo spento.
- Transizioni e sessioni coerenti atomicamente.

### US04.2 — Storico sessioni
Come utente voglio consultare le sessioni di lavoro.
- Inizio, fine, durata, totale, sessioni precedenti; nessuna sovrapposizione; persistenza fra dispositivi.

### US04.3 — Aggregazione Story
Come utente voglio conoscere il tempo complessivo della Story.
- Tempo diretto + tempo Subtask, senza doppio conteggio; stima SP invariata.

### US03.7 — Monitoraggio capacità
Come utente voglio confrontare capacità e lavoro svolto.
- Ore dichiarate, ore effettive, capacità temporale residua, ore stimate Task indipendenti, SP pianificabili/pianificati/completati, attività completate/totali.
- Aggiornamento automatico; non sottrarre due volte ore Subtask; nessuna conversione fissa SP/ore.

### US03.8 — Chiusura e storico
Come utente voglio chiudere e consultare Sprint conclusi.
- Chiusura manuale; segnalare incomplete; nessun carryover automatico.
- Arresto timer attivi relativi allo Sprint previa conferma, mantenendo coerenza con stato.
- Conservare associazioni, sessioni e metriche finali consultabili anche dopo modifiche future alle attività; nuovo Sprint possibile.
- Review/Retro guidate rinviate.

## TECH02.1 — Architettura e integrità
Estendere activities con sprints, sprint_activities (associazione separata per storico), time_sessions. Migrazioni nuove e versionate; non riscrivere quelle già applicate. RLS su ogni tabella personale, grant minimi, allowlist invariata, integrità referenziale, transazioni atomiche, compatibilità dati produzione. Verificare account non autorizzato e formalizzare storico migrazioni senza modificare servizi remoti. Analizzare eventuali attività In Progress preesistenti e gestione cancellazioni/storico; non inventare sessioni retroattive né perdere dati. Segnalare decisioni non definite. Validazione in ambiente isolato prima di migrare produzione; nessuna modifica remota senza autorizzazione.

## TECH02.2 — Definition of Done
AC soddisfatti; unit/integration test; WIP su due dispositivi online; timer ad app chiusa; regressione Incremento 1; validazione desktop/Android; lint, typecheck, test e build; documentazione aggiornata; approvazione utente; merge e deployment produzione solo dopo validazione. Distinguere verifiche effettive da quelle manuali ancora necessarie.

## Fuori perimetro
Offline/sync, AI vocale/testuale, planning automatizzato, Daily Focus, OKR, ricorrenze, Review/Retro guidate, previsione capacità storica, correzione manuale sessioni. Recupero password sicuro da completare prima del rilascio MVP.

## Consegna
Implementare su increment-02 o branch derivato da esso, non su main. PR verso main includendo specifiche; non effettuare merge. Riportare commit, test, migrazioni, istruzioni di validazione, ambiguità e limiti. Nessun servizio a pagamento o modifica remota.
