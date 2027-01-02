# Incremento 14 — Sprint Backlog operativo e Program Board (0.2.6 → 0.2.7)

Baseline: main 0.2.5. Branch: increment-14. Nessuna nuova migrazione; usare le operazioni, i dati, i permessi e le ricevute già esistenti.

## Sprint Goal
Rendere immediatamente visibile il lavoro eseguibile dello Sprint e il suo contributo strategico, senza duplicare schede o confondere l'avanzamento delle attività con la misurazione dei risultati.

## User Story e Acceptance Criteria
### US16.1 — Kanban centrata sul lavoro eseguibile
Come utente voglio vedere in Kanban soltanto i Task, i Subtask pianificati e le User Story senza Subtask attivi, per concentrarmi sul lavoro effettivo.
- Le User Story con almeno un Subtask non archiviato sono rappresentate fuori dalle colonne nel pannello User Story; mantengono lo stato e l'appartenenza allo Sprint.
- Si mostrano soltanto i Subtask realmente assegnati allo Sprint nella Kanban. I figli già esistenti fuori Sprint restano accessibili dalla scheda della Story e non vengono aggiunti implicitamente. Dal feedback Preview 0.2.7, un nuovo Subtask creato per una Story già assegnata allo Sprint attivo viene aggiunto allo stesso Sprint in To Do; stima manuale obbligatoria secondo le regole di pianificazione esistenti. Creazione e associazione sono accodate insieme in una transazione IndexedDB. Nessuna inclusione per Story fuori Sprint, Sprint Draft o storico.
- Drag, menu Stato, WIP globale, timer, DoR, conferme e rimozione conservano le regole esistenti. Lo storico non cambia.

### US16.2 — Focus su una User Story
Come utente voglio selezionare una Story nel pannello laterale per vedere soltanto le sue attività operative.
- Pannello comprimibile, aperto di default su desktop e chiuso su mobile, senza sottrarre tutta la larghezza alla board.
- Schede con titolo apribile al tocco/tastiera, stato, priorità, SP, scadenza, label dei KR e progresso dei Subtask; eventuali figli incompleti fuori Sprint identificati.
- Selezione/deselezione e azzeramento filtri non cambiano dati; eventuale attività In Progress nascosta resta accessibile.

### US16.3 — Verifica manuale della Story
Come utente voglio confermare personalmente la conclusione della User Story, dopo aver verificato gli Acceptance Criteria.
- Mostrare il rapporto Subtask Done/pianificati e una distinta segnalazione di lavoro residuo fuori Sprint (non archiviato).
- Quando tutti i figli non archiviati sono Done (anche quelli conclusi fuori Sprint), indicare Da verificare e aprire il dettaglio per verificare gli AC. Nessuna chiusura automatica, nessun AC o SP modificato.
- La conferma è il salvataggio esplicito dello stato Done dalla scheda, tramite il flusso di transizione preesistente. Se un figlio viene riaperto il progresso si aggiorna. Una Story già Done con figli incompleti viene segnalata, non riaperta automaticamente.

### US16.4 — Program Board strategica
Come utente voglio conoscere i Key Result supportati dallo Sprint e il loro progresso effettivo.
- Accesso alternativo Kanban / Program Board all'interno dello Sprint Backlog, con Kanban vista predefinita.
- Raggruppare per Objective i KR attivi del trimestre corrente collegati alle attività assegnate; deduplicare stabilmente per ID. Evidenziare i KR con lavoro In Progress.
- Mostrare valore/target/unità, modalità di misurazione, progresso deterministico del KR, progresso e copertura dell'Objective complessivo. Dati non misurati distinti da zero; mostrare anche regressione e superamento del target.
- Nessun aggiornamento arbitrario della misura o della strategia. Per metriche automatiche valgono esclusivamente le regole già configurate.

### US16.5 — Tracciabilità tra strategia e lavoro
Come utente voglio capire quali attività contribuiscono ai KR, con dettaglio della gerarchia e apertura delle schede.
- Ogni KR elenca una sola volta le Story e i Task collegati; i Subtask pianificati delle Story sono espandibili. Una Story collegata a più KR appare sotto ciascuno, non ripetuta all'interno dello stesso KR.
- Sezione specifica per attività senza KR corrente, anche se hanno collegamenti storici. Aprire le schede attività e i dettagli KR; le modifiche continuano a usare i flussi esistenti.
- Da ogni KR (o sezione senza KR) tornare alla Kanban filtrata. Filtro KR combinabile con filtro Story; filtri e cambio vista non scrivono dati.

### US16.6 — Coerenza, offline e PWA
Come utente voglio consultare entrambe le rappresentazioni da desktop e Android, in tema chiaro e scuro, anche offline.
- Ogni vista deriva dallo stesso snapshot autorizzato; mostrare avviso dati locali/provvisori se offline, con coda o conflitti.
- Conservare la queue PWA, WIP e timer, storici Review/Retro/Planning, criteri Ready, metriche Sprint, policy RLS e budget AI. Nessuna modifica alle migrazioni o integrazioni AI.
- Versione 0.2.7 visibile; test di regressione e validazione Preview prima di un rilascio.

## Non compreso
Modifiche alle formule KR, nuove metriche, gestione dipendenze/roadmap, chiusura automatica delle Story, nuove migrazioni o interventi su database remoto, release diretta in produzione.
