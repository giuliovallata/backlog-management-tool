# Incremento 5 — Strategic Management & OKR

## Sprint Goal
Consentire di definire la direzione strategica personale, tradurla in obiettivi annuali e OKR trimestrali misurabili e collegare il lavoro quotidiano al loro raggiungimento, mantenendo un unico Product Backlog e minimizzando le operazioni manuali grazie all'assistente AI.

## Baseline e perimetro
Incrementi 1–4 rilasciati e validati dal Product Owner il 20/12/2026. Partire da increment-05, derivato da main. Anticipare Strategic Management (US08) rispetto a Daily Focus (US07, da ripianificare). Non implementare Daily Focus automatico, planning AI basato sulla capacità/velocity, ricorrenze, review/carryover, retrospettiva, integrazioni esterne o nuovi progetti/categorie. Nessun nuovo servizio a pagamento. Non modificare produzione, preview hosted, DNS, WordPress, billing o migrazioni già applicate; PR draft verso main, nessun merge. AI e budget esistenti invariati (1 USD/mese preview, 4 produzione; nessuna chiamata reale automatica).

## Development Backlog
US08.1–US08.7, TECH05.1–TECH05.3: Highest. US08.8–US08.9: High. Dipendenze: fondazioni DB/offline, gerarchia e CRUD, collegamenti, misurazione, dashboard e storico, assistente. Test a ogni passo. Stime da definire dopo analisi tecnica.

### US08.1 — Visione
Come utente voglio definire la visione di lungo termine per dare una direzione al lavoro.
- AC1 Creare, consultare e modificare la visione personale; orizzonte temporale facoltativo.
- AC2 Consultare obiettivi annuali associati e raggiungerli dalla visione.
- AC3 Valutazione qualitativa, nessun avanzamento numerico derivato automaticamente.
- AC4 Modifica via assistente testuale/vocale con proposta e conferma.

### US08.2 — Obiettivi annuali
Come utente voglio tradurre la visione in risultati annuali.
- AC1 Creare, modificare, consultare e archiviare; titolo, descrizione, anno, risultato atteso, legame con visione.
- AC2 Consultare gli Objective trimestrali associati; navigare anche anni precedenti.
- AC3 Misurazione indipendente dagli OKR trimestrali: indicatore dedicato (metrica, unità, baseline, target e valore corrente se quantitativo) e valutazione qualitativa. Nessuna media degli Objective come misura del risultato annuale.
- AC4 Aggiornamenti manuali o via AI previa conferma; storico consultabile.

### US08.3 — Objective trimestrali
Come utente voglio scomporre gli obiettivi annuali in Objective trimestrali.
- AC1 Creare, modificare, consultare e archiviare; titolo, descrizione, anno, trimestre Q1–Q4, obiettivo annuale associato.
- AC2 Consultare trimestre corrente, precedenti e futuri; ogni Objective contiene più KR.
- AC3 Nessun trasferimento automatico degli incompleti al cambio trimestre; storico conservato.
- AC4 Progresso aggregato secondo US08.6; nessuna stima o priorità attività modificata.

### US08.4 — Key Results
Come utente voglio risultati verificabili, distinti dal completamento delle attività.
- AC1 Creare, modificare, consultare e archiviare; titolo, metrica, unità, baseline, target, valore corrente, scadenza, modalità di aggiornamento e Objective associato.
- AC2 Supportare metriche crescenti, decrescenti e binarie con validazione coerente; progresso calcolato dal codice. Non usare giudizi AI come valori reali.
- AC3 Modalità manuale (valore inserito dall'utente), conversazionale (proposta di nuovo valore e conferma), automatica (regola deterministica approvata una volta dall'utente). Storico di variazioni con data, valore e origine.
- AC4 Il completamento delle attività non aggiorna implicitamente un KR; è ammesso un contatore di attività completate soltanto se esplicitamente definito come metrica osservabile del KR e approvato. Le ore effettive possono alimentare un KR tramite Time Tracking delle attività associate.
- AC5 Nessuna fonte esterna in questo incremento; in assenza di evidenze non inventare valori. Mostrare chiaramente la provenienza e la modalità.
- AC6 Modificare la regola automatica o il target è un'azione esplicita, anche attraverso l'AI previa conferma. Nessuna scrittura manuale parallela su un valore derivato senza passaggio esplicito a modalità manuale; preservare lo storico.

### US08.5 — Collegamenti
Come utente voglio collegare le attività del Product Backlog ai risultati strategici.
- AC1 Relazione molti-a-molti: User Story e Task possono avere zero, uno o più KR, anche di Objective diversi. Ogni KR può avere più attività. Impedire duplicati della stessa relazione.
- AC2 Subtask ereditano i link della Story, non richiedono assegnazione separata; mostrare l'origine. Un'attività indipendente senza obiettivi rimane valida.
- AC3 Creare/rimuovere link manualmente o con proposta AI confermata; visualizzare la gerarchia strategica dalla scheda attività e le attività associate dalla scheda KR.
- AC4 Nessuna duplicazione di attività, Story Point, stime, sessioni o tempo. I link non cambiano priorità, rank, stato, WIP o appartenenza allo Sprint.
- AC5 Archiviazioni non cancellano relazioni e dati storici; non permettere nuovi link verso risultati archiviati.

### US08.6 — Progresso
Come utente voglio monitorare i risultati e distinguere outcome da output.
- AC1 Visualizzare progresso dei KR e dell'Objective; attività associate completate/incomplete separatamente, con conteggi distinti e senza duplicati.
- AC2 Per metriche numeriche, progresso grezzo = (corrente - baseline)/(target - baseline)*100; vale anche per target decrescente. Baseline e target distinti obbligatori; binario non raggiunto/raggiunto = 0/100. Valore non misurato esplicito, non inventato.
- AC3 Media semplice dei KR attivi per default; modalità ponderata opzionale con pesi positivi, normalizzati automaticamente (somma di progresso*peso / somma pesi). Usare progresso limitato a 0–100 per aggregazione; conservare valore reale ed evidenziare eventuale superamento o regressione. Nessun KR o valore mancante: mostrare dato non disponibile/copertura parziale, non presentare una media incompleta come definitiva.
- AC4 Evidenziare KR con scadenza superata e non raggiunti o senza aggiornamenti recenti. Niente richieste AI in background o notifiche nuove.
- AC5 Regole automatiche su dati interni, calcolate dal codice: ore effettive delle sessioni concluse e riconciliate, incluse sessioni dei subtask ereditati, senza contare due volte la stessa sessione; opzionalmente conteggio distinto delle attività Done se selezionato come metrica. Definire esplicitamente periodo e perimetro della regola, anteprima del risultato e conferma prima dell'attivazione. Nessuna conferma per ricalcoli successivi. Non utilizzare stime, timer in corso o sessioni in conflitto come risultati definitivi. Sincronizzare e ricalcolare dopo variazioni rilevanti, in modo idempotente; registrare variazioni effettive senza generare duplicati.
- AC6 Non aggregare sommando le ore dei KR sovrapposti; ogni KR ha la propria metrica, analytics globali deduplicati. Non alterare retroattivamente dati dei periodi archiviati.

### US08.7 — Assistente AI
Come utente voglio gestire obiettivi in linguaggio naturale senza compilare manualmente ogni campo.
- AC1 Dal pannello esistente posso consultare visione, annuali, OKR, collegamenti e progresso usando dati autorizzati e coerenti con il registro.
- AC2 Proporre creazione o modifica di ciascun livello, valori KR e collegamenti; domande una alla volta per dati mancanti, niente valori inventati. Mostrare dati e impatto prima della conferma; consentire modifica/annullamento.
- AC3 Nessuna scrittura autonoma, nessuna modifica automatica di priorità o stime; la UI utilizza il medesimo percorso validato e sincronizzato delle operazioni manuali. Trattare contesto e output AI come non affidabili.
- AC4 Verificare token, allowlist, ownership, schema e budget lato server prima delle chiamate; contesto minimo, nessun nuovo segreto/configurazione di costo. Nessuna chiamata AI offline o retry automatico a pagamento.
- AC5 Funzioni testuali e vocali esistenti preservate; voce push-to-talk, trascrizione correggibile, risposta scritta.

### US08.8 — Dashboard strategica
Come utente voglio una visione della strategia senza navigare numerose schede.
- AC1 Voce Obiettivi nella navigazione Sprint | Product Backlog | Obiettivi | Storico; Kanban Sprint resta home.
- AC2 Vista verticale gerarchica espandibile: visione, annuali, Objective, KR, attività correlate; filtri periodo e archiviati. Progresso, metrica e indicatori di attenzione leggibili anche su Android.
- AC3 Modifica in un'unica scheda sovrapposta scorrevole (laterale desktop, adattata mobile); assistente solo su richiesta disponibile anche qui.
- AC4 Caricamento, vuoto, offline, errore e conflitti espliciti; azioni frequenti semplici, niente duplicazione di dashboard o dati.

### US08.9 — Storico
Come utente voglio conservare i risultati strategici per valutare l'evoluzione nel tempo.
- AC1 Consultare obiettivi/OKR precedenti e archiviati, valori raggiunti, collegamenti, aggiornamenti con data e origine.
- AC2 Archiviazione non distruttiva, con conferma; impedire perdita silenziosa della gerarchia. Gli archiviati rimangono in sola lettura salvo esplicita riattivazione compatibile con i vincoli.
- AC3 Non modificare Sprint, sessioni, metriche o obiettivi storici senza un'azione esplicita.

### TECH05.1 — Persistenza, sicurezza e integrità
- Migrazioni additive versionate successive a 00008, senza riscrivere le precedenti; upgrade su dati esistenti e database vuoto. UUID, owner, FK/constraint di stessa ownership, univocità link, periodi validi, versioni e audit. RLS su tutte le tabelle personali; allowlist e privilegi minimi, proteggere RPC, test di accesso diretto anon/authenticated non autorizzato e di isolamento tra owner.
- Modello relazionale per visione, annuali, Objective, KR, link attività-KR, aggiornamenti e regole. Transazioni per operazioni composte e aggregazioni critiche; validazione server/domino e non AI. Nessun segreto o dato personale in fixture.

### TECH05.2 — Offline e sincronizzazione
- Estendere IndexedDB conservando le code e snapshot esistenti. Operazioni manuali di strategia, link, aggiornamenti, archiviazioni e consultazione disponibili offline; AI indisponibile offline. Calcoli offline su dati locali contrassegnati come provvisori se necessario.
- Coda idempotente, retry con ricevute, versioni e conflitti espliciti. Niente last-write-wins silenzioso per cambi incompatibili (valore KR, regola, link, archiviazione/gerarchia). Conservare entrambe le versioni e scelta esplicita come nei flussi esistenti; mantenere vincoli e audit alla riconciliazione.
- Non interferire con WIP globale, timer, storico Sprint, risoluzione sovrapposizioni e sicurezza. Aggiornamento PWA con coda pendente senza perdita o duplicazione.

### TECH05.3 — Verifiche e rilascio
- Lint, typecheck, unit test, suite SQL/RLS/concorrenza, Playwright desktop/mobile con mock API, build PWA e Pages Functions. Aggiornare README con migrazioni, configurazione, backup/ripristino, test e decisioni.
- Test di formule crescenti/decrescenti/binarie, baseline uguale a target rifiutata, pesi normalizzati, assenza dati, overachievement, conteggio ore senza duplicati (Story/Subtask e link multipli), ricalcolo dopo sincronizzazione, archivio, conferma AI, nessuna modifica autonoma, budget/regressioni, isolamento multi-owner.
- Manuale Preview: creare gerarchia completa, collegare due KR allo stesso item, esercitare aggiornamento manuale/AI/automatico e valore annuale indipendente, verificare pesi e storico, conflitti a due dispositivi, Android reale, PWA update con coda pendente, sicurezza e contabilizzazione. Solo dopo approvazione PO: backup/ripristino produzione, migrazioni, merge, deploy e smoke test. Nessun test remoto a pagamento senza autorizzazione.

## Default tecnici proposti da validare
Per evitare configurazioni manuali superflue: trimestre di calendario; una visione corrente; storico snapshot a cambio valore; indicatore dati non aggiornati dopo 14 giorni (configurabile in futuro); default periodo della regola automatica = trimestre dell'Objective; valore automatico in assenza di sessioni confermate = 0 solo con snapshot completo, altrimenti non disponibile. I KR numerici possono superare il target ma il contributo alla media è limitato a 100%. Pesatura applicata ai soli KR attivi. Se un default crea conflitti con la baseline o cambia il significato di un requisito, chiedere al Product Owner prima di implementarlo. Non estendere il perimetro per risolvere ambiguità.

## Definition of Done
Tutti gli AC verificati; suite automatiche superate con risultati documentati; Preview con Supabase isolato e desktop/Android reali; approvazione del Product Owner; rilascio autorizzato e smoke test in produzione. L'implementazione e i test simulati da soli non equivalgono a Done.
