# Incremento 10 — Sprint Review (US12, Issue #27)

## Sprint Goal e baseline
Consentire all'utente di valutare i risultati dello Sprint rispetto allo Sprint Goal e agli obiettivi strategici, identificando e confermando gli adattamenti del Product Backlog necessari per il lavoro futuro.

Baseline 0.1.7 su main, Incremento 9 approvato (PR #25, merge 1b288e4, migrazioni fino a 00013). Branch increment-10, candidata 0.1.8. PR Draft verso main solo dopo i test locali. Nessun merge, modifica agli ambienti remoti o chiamata AI a pagamento durante lo sviluppo.

## Development Backlog e Acceptance Criteria

### US12.1 — Accesso e sessione di Review (Highest)
Come utente voglio iniziare, interrompere e riprendere la Review dello Sprint attivo senza perdere il lavoro.
- AC1: pulsante Sprint Review nella pagina dello Sprint Active; nessuna nuova voce nella navigazione principale. Non avviare Review di Sprint Draft o Closed.
- AC2: flusso responsive desktop/Android, con riepilogo, Goal, contributo strategico, attività incomplete una alla volta, adattamenti e conferma finale.
- AC3: una sola bozza persistente per Sprint/owner; salvataggio dei progressi e ripresa anche dopo chiusura app, riapertura e sincronizzazione su altro dispositivo. La bozza non chiude lo Sprint e non modifica il backlog.
- AC4: mostrare avanzamento e permettere revisione delle decisioni; annullamento/abbandono esplicito senza applicare gli adattamenti. Conservare bozza se si esce per riprendere in seguito.
- AC5: se Goal, composizione Sprint, stati, stime o dati rilevanti cambiano mentre la Review è aperta, aggiornare i dati e richiedere nuova conferma delle decisioni interessate. Non chiudere con snapshot o decisioni obsoleti.

### US12.2 — Ispezione dei risultati (Highest)
Come utente voglio capire che cosa ho consegnato e confrontarlo con la capacità.
- AC1: mostrare Sprint Goal, periodo, capacità temporale dichiarata e tempo effettivo attribuito allo Sprint, capacità SP dichiarata, SP pianificati e SP completati, attività Done/non Done, con schede e dettagli leggibili.
- AC2: separare Story, Task e Subtask, evitare doppio conteggio di SP e tempo dei figli; applicare le regole metriche esistenti, nessuna conversione SP/ore. Gli SP di una Story non Done non vengono conteggiati come completati, anche se una parte del lavoro è conclusa.
- AC3: mostrare anche le attività individualmente aggiunte durante lo Sprint; non inventare una baseline di planning iniziale se non disponibile. Etichettare correttamente le metriche come riferite alla composizione finale/corrente.
- AC4: supportare Sprint vuoti o Goal assente senza divisioni per zero, metriche fittizie o blocchi impropri.
- AC5: risultati deterministici dal codice/database, non dedotti dall'AI; riferimento al momento della Review, congelati alla chiusura.

### US12.3 — Valutazione manuale dello Sprint Goal (Highest)
Come utente voglio esprimere il risultato rispetto all'intento dello Sprint.
- AC1: Goal presente: scelta esplicita Raggiunto, Parzialmente raggiunto, Non raggiunto, con motivazione manuale non vuota.
- AC2: Goal assente: valore Non definito, motivazione facoltativa; non inventare Goal o valutazione.
- AC3: la valutazione non è dedotta dal numero di attività completate; AI non la imposta. Modificabile fino alla conferma finale.
- AC4: valutazione e motivazione conservate nello storico, anche se Goal/attività vengono modificati in seguito.

### US12.4 — Contributo strategico (High)
Come utente voglio ispezionare il contributo delle attività dello Sprint ai Key Result.
- AC1: mostrare i KR collegati alle attività dello Sprint (inclusa ereditarietà dei Subtask), raggruppati per Objective e senza duplicati per ID KR, con titolo/periodo, attività contribuenti e progresso effettivamente disponibile.
- AC2: rispettare le regole strategiche e di accesso esistenti; mostrare valori non disponibili come tali. Non attribuire l'avanzamento del KR allo Sprint senza evidenza.
- AC3: nessuna modifica automatica di valore/target/regole KR per effetto della Review; preservare i ricalcoli normali già esistenti. Distinguere il valore osservato durante la Review dai valori futuri.
- AC4: conservare nello storico il riepilogo strategico osservato prima degli adattamenti, senza riscrivere il passato.

### US12.5 — Attività incomplete e adattamento residuo (Highest)
Come utente voglio decidere quale lavoro residuo mantenere e come prepararlo per il futuro.
- AC1: esaminare una alla volta tutte le attività non Done associate allo Sprint, incluse To Do, Blocked e Subtask individualmente associati; mostrare gerarchia e stato per non perdere il contesto. Ogni attività richiede una decisione esplicita, anche Mantieni.
- AC2: azioni Mantieni (nessuna modifica dei contenuti), Rifinisci (modifica titolo/descrizione/AC, stima manuale, Subtask secondo regole esistenti), Archivia (conferma e conseguenze esplicite; archiviazione non distruttiva). Non archiviare involontariamente figli, attività Done o altre attività; rispettare le regole e vincoli esistenti. Non creare duplicati.
- AC3: per Story parzialmente completata, mantenere lo stesso ID Story e link strategici; permettere aggiornamento manuale degli AC e SP del lavoro residuo; mantenere i Subtask completati e tutte le sessioni storiche. Nessuna stima automatica, nessun credito SP frazionario retroattivo, nessuna cancellazione dello storico. Le modifiche agli AC non cancellano il contenuto originale dallo snapshot dello Sprint.
- AC4: se un'attività è In Progress, richiedere esplicito cambio di stato/stop timer attraverso il flusso esistente prima della finalizzazione; nessuno stop o cambio di stato automatico. Eventuali stati Blocked restano invariati se non modificati esplicitamente tramite flusso esistente.
- AC5: decisioni confermate individualmente nella bozza, riepilogabili e modificabili prima del commit finale. Se l'utente rifiuta/annulla una proposta non accodare scritture di attività.

### US12.6 — Adattamenti Product Backlog e candidati carryover (Highest)
Come utente voglio trasformare le evidenze della Review in azioni future senza pianificare automaticamente il prossimo Sprint.
- AC1: dalla Review creare nuove Story/Task, modificare o archiviare attività autorizzate, con editor e validazioni esistenti, anteprima leggibile e conferma per ciascuna azione. Non cambiare autonomamente priorità, stime, KR, stato o gerarchia.
- AC2: gli adattamenti confermati restano in bozza fino a conclusione della Review; nuove attività entrano nel Product Backlog in To Do, senza associazione allo Sprint. Non creare o attivare il prossimo Sprint.
- AC3: le attività residue mantenute/rifinite restano nel backlog con label di candidata al prossimo Planning e riferimento allo Sprint di provenienza; nessuna duplicazione, nessuna variazione automatica di priorità. Non candidare Done/archiviate; non aggiungerle automaticamente.
- AC4: candidato visibile finché non viene pianificato in uno Sprint successivo, completato, archiviato o superato dalla Review successiva; preservare sempre la decisione storica. La label non sostituisce la Definition of Ready e non è un vincolo ulteriore.
- AC5: un eventuale reinserimento futuro richiede tutte le regole già approvate, inclusa DoR per Story, stime e conferme. Pianificazione assistita rinviata a Incremento 11.

### US12.7 — Assistente AI nella Review (High)
Come utente voglio chiedere supporto per analizzare quanto emerso e formulare adattamenti, senza delegare le decisioni.
- AC1: assistente facoltativo integrato in Review, online, richiamato esplicitamente; contesto autorizzato di Goal, risultati, KR, attività e decisioni pertinenti. Continuità del flusso manuale se AI disabilitata, offline, errore o budget esaurito.
- AC2: propone domande, riflessioni e adattamenti (creazione/modifica/archivio), in italiano leggibile, sulla base dei dati effettivi; distingue osservazioni da inferenze. Nessuna assegnazione o suggerimento di SP o stime orarie, esiti Goal o cambi automatici di valore KR.
- AC3: proposta strutturata validata dal server; accettazione/rifiuto/editing singoli, applicazione solo alla bozza, commit finale esplicito. Non eseguire azioni autonome.
- AC4: autenticazione, RLS, allowlist, privacy, budget e contabilizzazione esistenti; nessuna chiamata in background, segreti solo server-side.

### US12.8 — Chiusura obbligatoria e storico immutabile (Highest)
Come utente voglio concludere lo Sprint solo dopo Review completa e poter consultare in futuro i risultati e le decisioni.
- AC1: nuovi Sprint chiusi dopo l'upgrade richiedono Review completa, valutazione Goal, decisioni su tutte le incomplete e conferma finale. Sostituire il comando di chiusura diretta con l'accesso alla Review; nessun bypass via API/RPC, vecchi client, replay offline o risoluzioni conflitti.
- AC2: nella conferma finale mostrare snapshot dei risultati e relativi adattamenti, candidati e archiviate; consentire annullamento senza modifiche operative.
- AC3: finalizzazione atomica lato server: validare owner, Sprint Active, versioni, decisioni, assenza WIP dello Sprint, dati correnti; conservare snapshot prima di cambiare il backlog, includendo stati, titolo/descrizione/AC, stime, gerarchia, sessioni/metriche e KR pertinenti. Applicare gli adattamenti confermati e chiudere lo Sprint nella stessa transazione; nessun adattamento parziale o chiusura senza Review. In caso di conflitto, preservare la bozza e richiedere nuova conferma.
- AC4: storico Sprint consultabile con snapshot e riepilogo Review, Goal/esito/motivazione, decisioni per attività e adattamenti effettivamente applicati, candidati e dati strategici osservati. Rimane immutabile dopo modifiche future, riordino, rimozione o archiviazione.
- AC5: Sprint storici conclusi prima di questo incremento conservati e leggibili; indicare Review non disponibile, senza fabbricare valutazioni. L'eventuale Sprint già Active al momento dell'upgrade richiede Review per la futura chiusura. Non riaprire Sprint chiusi.
- AC6: la Review non altera sessioni precedenti, WIP, dati strategici o metriche storiche. Non crea Sprint successivo; consente creazione manuale come oggi dopo chiusura.

### US12.9 — Offline, sincronizzazione e conflitti (Highest)
Come utente voglio condurre la Review in ogni situazione di connettività.
- AC1: ispezione su dati locali disponibili, bozza persistente e tutte le decisioni manuali offline. Indicare dati locali/non aggiornati, AI indisponibile offline.
- AC2: finalizzazione offline tramite coda esistente: rappresentare la chiusura come locale/in attesa fino alla conferma server; conservare bozza e operazioni pendenti anche dopo aggiornamento PWA. Nessuna falsa conferma remota.
- AC3: idempotenza delle bozza/finalizzazione/adattamenti, senza duplicare Story, Subtask, candidati o storico al retry. Se una chiusura è in conflitto, bloccare operazioni dipendenti, mantenere indipendenti quelle compatibili, mostrare motivi e permettere risoluzione esplicita.
- AC4: concorrenza due dispositivi, bozza aggiornata, nuovi link/stati/Goal/tempo/AC, chiusura concorrente o richiesta vecchia senza Review: server ricontrolla snapshot e versioni, rifiuta atomicamente dati obsoleti, non crea ricevuta di successo né scrive parzialmente. Una sola Review finale per Sprint.
- AC5: nessuna alterazione del comportamento offline/rilevamento conflitti precedente, timer e WIP globale 1.

### TECH-011 — Sicurezza, integrità e Definition of Done (Highest)
- Migrazioni additive versionate successive a 00013, senza riscrivere precedenti. RLS su ogni nuova tabella/record, ownership, privilegi minimi e protezione RPC, accessi anon/non allowlist e tentativi di bypass diretti. Mantenere snapshot legacy.
- Test unitari per metriche, assenza Goal, scelta obbligatoria, decisioni residue, candidati e AI senza stime. Test SQL/RLS/RPC/upgrade da 00013, concorrenza su bozza e chiusura, atomicità, idempotenza, legacy, storico prima/dopo adattamenti, WIP/timer e guasti intermedi. Verificare chiusura da vecchio client, API e replay.
- E2E desktop e mobile (API simulate): interrompi/riprendi bozza, Goal, Story parziale, annulla/archivia/mantieni, blocco chiusura, assenza carryover, AI, offline, conflitto e PWA pendente. Conservare regressioni Incrementi 1–9.
- Eseguire lint, typecheck, unit, SQL/RLS/RPC, concorrenza, E2E completa, build PWA e Pages Functions. Aggiornare README con migrazioni, verifica backup/ripristino isolato e checklist unica Preview (desktop, Android reale, due dispositivi, RLS reale, PWA update, AI soltanto con autorizzazione separata). Non dichiarare verifiche non svolte. Per verifica locale adottare stack Supabase alleggerito o PostgreSQL isolato, senza connessione ai DB remoti.
- DoD: AC e verifiche automatiche superati, Preview isolata approvata dal Product Owner, successivo rilascio autorizzato e smoke test produzione.

## Fuori perimetro
Sprint Planning assistito, Retrospective, previsione storica di capacità/sforzo, ricorrenze, notifiche, analytics avanzata, modifiche automatiche degli OKR. Nessun merge, migrazione remota, modifica Cloudflare/Supabase/WordPress/DNS/billing o chiamata AI a pagamento durante lo sviluppo.

## Decisioni di dettaglio
Per conservare il risultato dello Sprint prima delle modifiche, gli adattamenti individualmente confermati sono custoditi come bozza e applicati atomicamente con la chiusura; il riepilogo storico precede gli aggiornamenti di residuo e archivio. Il candidato carryover è una label informativa riferita al prossimo Planning, non una nuova associazione né un nuovo tipo di attività. Non introdurre conversioni ore/SP, subtask fittizi, crediti SP parziali o nuove regole di business fuori perimetro. Segnalare ambiguità bloccanti prima di implementarle.
