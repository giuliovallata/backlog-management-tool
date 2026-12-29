# Incremento 9 — Product Backlog Refinement (US11, Issue #24)

## Sprint Goal e baseline
Preparare User Story di qualità, sufficientemente definite per essere pianificate nello Sprint, attraverso un processo di Refinement strutturato, autonomo e supportato dall'intelligenza artificiale.
Baseline 0.1.6 su main, Inc. 8 approvato. Branch increment-09, candidata 0.1.7. PR Draft verso main; nessun merge, intervento sugli ambienti remoti o chiamata AI a pagamento durante lo sviluppo.

## Development Backlog e Acceptance Criteria
### US11.1 — Accesso al Refinement (Highest)
Come utente voglio uno spazio dedicato nel Product Backlog per preparare le attività future.
- AC1: pulsante Refinement nel Product Backlog, non voce separata nella navigazione principale.
- AC2: accessibile sempre, senza vincoli di calendario; pensato per il momento settimanale.
- AC3: responsive, desktop/Android, mouse/touch/tastiera.
- AC4: uscire non perde le modifiche già salvate.
- AC5: se la bozza contiene modifiche non salvate, conferma prima di uscire o cambiare Story.

### US11.2 — Identificare le Story da rifinire (Highest)
Come utente voglio identificare le Story prioritarie da preparare.
- AC1: tutte le User Story non completate, non archiviate.
- AC2: ordine di priorità e rank del Product Backlog.
- AC3: filtri Tutte, Ready, Da rifinire.
- AC4: schede compatte con titolo, priorità, label KR collegate e stato di preparazione.
- AC5: anche le Story Ready sono rifinibili.

### US11.3 — Refinement manuale (Highest)
Come utente voglio dettagliare una Story da un'unica schermata.
- AC1: modificare titolo e descrizione.
- AC2: aggiungere, modificare, rimuovere Acceptance Criteria.
- AC3: stima Story Point esclusivamente manuale, regole di validazione attuali.
- AC4: creare, modificare e riordinare Subtask.
- AC5: stime Subtask esclusivamente manuali in ore e minuti.
- AC6: presenza e stima dei Subtask facoltative.
- AC7: salvataggio esplicito per Story, comprese le modifiche ai Subtask; nessuna scrittura prima della conferma. Se si verifica un errore, rendere esplicito lo stato delle modifiche, conservare quelle non applicate, non perdere dati né dichiarare un successo inesistente. Usare le regole esistenti di proprietà, archivio, WIP e versioni.

### US11.4 — Refinement assistito dall'AI (High)
Come utente voglio migliorare la Story con l'AI mantenendo il controllo.
- AC1: assistente accessibile direttamente dalla schermata.
- AC2: contesto autorizzato della Story selezionata: descrizione, AC, Subtask, KR/obiettivi collegati.
- AC3: suggerire descrizione e segnalare ambiguità/informazioni mancanti.
- AC4: suggerire AC e Subtask.
- AC5: proposte modificabili, accettabili e rifiutabili singolarmente.
- AC6: nessuna proposta o assegnazione di Story Point né di stime temporali durante il Refinement; validare anche server-side le proposte strutturate, non affidarsi solo al prompt.
- AC7: accettare una proposta modifica esclusivamente la bozza; scrittura solo al salvataggio esplicito. Rifiuto/annullamento non scrivono. Nessuna modifica autonoma a priorità, stato, KR o Sprint.
- AC8: autenticazione, RLS, budget applicativo, conferme e provider esistenti; indisponibilità AI offline.

### US11.5 — Definition of Ready (Highest)
Come utente voglio conoscere la preparazione e le informazioni mancanti.
- AC1: Ready calcolato deterministicamente quando sono tutti presenti descrizione non vuota, almeno un AC non vuoto e SP valido secondo le regole esistenti; altrimenti Da rifinire.
- AC2: tutti e tre i criteri obbligatori; Subtask e stime orarie non richiesti.
- AC3: mostrare i singoli criteri mancanti.
- AC4: indicatore visibile anche nel Product Backlog.
- AC5: al venir meno di un requisito obbligatorio lo stato torna Da rifinire, senza attributo Ready editabile indipendentemente.
- AC6: Task e Subtask esclusi dal vincolo.

### US11.6 — Vincolo di pianificazione (Highest)
Come utente voglio impedire ogni nuovo inserimento nello Sprint di una User Story non Ready.
- AC1: ogni nuovo inserimento, da selezione singola/multipla, scheda attività, AI, Daily Focus, cambio di stato con inclusione atomica, sincronizzazione offline, RPC/API e percorsi di risoluzione conflitti: è consentito solo per Story Ready. Nessun bypass o eccezione per mancanza di stima. Rimozione e reinserimento sono un nuovo inserimento.
- AC2: indicare chiaramente i criteri mancanti; non far apparire l'operazione come riuscita.
- AC3: non scrivere associazioni, stati o sessioni di tempo né alterare attività corrente/WIP se il nuovo inserimento è rifiutato. Preservare conferma cambio WIP e controllo versione.
- AC4: controllo autorevole e atomico lato PostgreSQL su tutti i percorsi di scrittura autorizzati, oltre alla UI e alla logica locale. Nessuna modifica distruttiva delle migrazioni pregresse.
- AC5: ricontrollare sul server al replay/risoluzione, gestire in modo esplicito eventuale perdita di Ready fra dispositivi; una bozza non salvata non rende la Story pianificabile. Nessuna perdita della coda né retry infinito.
- AC6: associazioni già esistenti e storico restano intatti, anche se la Story diventa/non è Ready; mostrare avviso. Transizioni delle attività già nello Sprint continuano secondo le regole esistenti.
- AC7: Task/Subtask esclusi, anche con Story padre non Ready; conservare i vincoli di stima e pianificazione già in vigore per questi tipi.

### US11.7 — Riepilogo sessione (High)
Come utente voglio conoscere il risultato del Refinement.
- AC1: numero di Story distinte rifinite e salvate nella sessione corrente.
- AC2: numero di Story distinte passate da Da rifinire a Ready nella sessione, che risultano Ready al termine.
- AC3: numero di Story non completate/non archiviate ancora non Ready nel Product Backlog.
- AC4: non contare due volte la stessa Story, né salvataggi non riusciti.
- AC5: nessuno storico dedicato delle sessioni, nessuna nuova raccolta di dati per tale finalità.

### US11.8 — Refinement offline (Highest)
Come utente voglio rifinire anche senza connessione.
- AC1: funzioni manuali disponibili offline dopo la normale inizializzazione dati/cache.
- AC2: calcolo Ready su dati locali aggiornati.
- AC3: AI indisponibile offline, con messaggio leggibile.
- AC4: operazioni salvate conservate nella coda IndexedDB e sincronizzate alla riconnessione, idempotenti e senza duplicati.
- AC5: rilevare e gestire conflitti secondo il flusso esistente.
- AC6: aggiornamento PWA preserva coda e dati salvati.

### TECH-010 — Qualità e regressioni (Highest)
- Rispettare componenti e UI italiana esistenti, priorità/stati, link KR, gerarchia e ordinamento, stime, WIP globale 1, timer, Daily Focus e sicurezza.
- Una migrazione SQL additiva e versionata può essere necessaria per rendere vincolante la DoR lato server: non alterare migrazioni pregresse, testare upgrade da baseline con Story non Ready già associate; nessuna applicazione a Supabase remoto prima della validazione.
- Test SQL/RLS: accessi autorizzati/non autorizzati, ownership, tentativi diretti di aggiramento, concorrenza modifica Story/inclusione, replay, conflitti, atomicità transizione/WIP/timer e conservazione storico. Test unitari DoR e filtri/calcoli; E2E UI, conferma/rifiuto AI con API simulate, salvataggio, tutti i percorsi di pianificazione, offline, conflitti e mobile.
- Lint, typecheck, unit, SQL/RLS/concorrenza, suite E2E completa, build PWA e Pages Functions. Non dichiarare verifiche non svolte. README con setup, eventuale migrazione, prova locale upgrade/ripristino, checklist unica Preview (desktop e Android reali, due dispositivi, aggiornamento PWA con coda pendente, provider AI solo dopo autorizzazione, RLS reale).
- Definition of Done: criteri implementati e verificati, Preview isolata approvata dal PO, successivo rilascio autorizzato e smoke test produzione.

## Fuori perimetro
Review/carryover, Planning assistito, Retrospective, previsione storica, promemoria, storico delle sessioni di Refinement e altre funzionalità future. Nessun servizio a pagamento attivato o chiamata AI reale durante lo sviluppo. Non modificare main direttamente e non effettuare merge.

## Decisioni tecniche di implementazione
- Gli Acceptance Criteria restano nel campo `activities.description`, dopo l'intestazione esistente `Acceptance Criteria:` o `Criteri di accettazione:`; il Refinement li presenta come righe singole. Non si aggiunge una colonna, e le Story della baseline rimangono leggibili.
- Il controllo Ready è calcolato da descrizione, AC e SP in TypeScript e PostgreSQL. Una nuova migrazione `00012` aggiunge un trigger di inserimento su `sprint_activities`; il lock della riga attività serializza modifica del Refinement e inserimento. Nessun link preesistente viene modificato.
- Il salvataggio Story/Subtask usa la coda idempotente e il controllo versione già esistenti. Le operazioni locali sono sequenziali e l'interfaccia espone l'esito parziale se una fallisce; non introduce una nuova transazione multiattività che altererebbe il protocollo offline.
- La Pages Function AI riusa autenticazione, allowlist e budget testuale. Il parser server accetta soltanto descrizione, criteri, Subtask e avvisi, senza campi o testo di stima. Le proposte non scrivono dati finché l'utente non salva la bozza.
- BUG-010 (Issue #26): la migrazione additiva `00013` sostituisce solo il predicato Ready della `00012`. TypeScript e PostgreSQL normalizzano lo stesso insieme di whitespace e rimuovono i marcatori di elenco ripetuti prima di valutare descrizione e AC; il trigger, i grant e i collegamenti storici restano intatti. La prova locale copre l'upgrade `00011`→`00012`→`00013` e una copia già aggiornata con `00012`.
