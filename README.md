# Backlog Management Tool

Incrementi 1–3 del backlog personale. Include accesso Supabase, Product Backlog, Sprint settimanali, Kanban, Time Tracking e lavoro offline con sincronizzazione alla riapertura o al ritorno della rete. L'interfaccia è in italiano. Le etichette di priorità e stato sono in inglese come richiesto.

## Requisiti

- Node.js 20.19+ o 22.12+ e npm
- Un progetto Supabase configurato sul piano gratuito, oppure una istanza locale Supabase
- Un account Supabase creato dall'amministratore
- Docker con PostgreSQL 16 per i test SQL locali (facoltativo per l'avvio dell'app)

Non occorrono servizi AI, Cloudflare o configurazione DNS per lo sviluppo locale. Non usare dati reali per le prove.

## Database e account

1. Crea un progetto Supabase o avvia Supabase localmente. Disabilita le nuove registrazioni pubbliche nelle impostazioni di Auth prima di usare l'app.
2. Esegui nell'ordine le migrazioni in `supabase/migrations/` tramite Supabase CLI (`supabase db push` per un progetto collegato) oppure nel SQL Editor del progetto. Le migrazioni `00000` e `00001` sono la baseline dell'Incremento 1; `00002` e `00003` aggiungono Sprint, sessioni e snapshot. La `00004` aggiunge versioni, Sprint Draft, ricevute idempotenti, audit delle risoluzioni e la RPC di sincronizzazione. La `00005` aggiunge la riconciliazione atomica di qualsiasi numero di sessioni remote sovrapposte, mantenendo utilizzabili le operazioni precedenti. Le migrazioni precedenti restano immutate; non riapplicarle a un progetto che le ha già registrate. **Non applicare `00004` o `00005` a produzione prima della revisione e della validazione in un ambiente isolato.**
3. Crea o invita un utente da **Authentication → Users**. Copia il suo UUID, quindi esegui nel SQL Editor amministrativo `insert into public.authorized_users(user_id) values ('UUID_UTENTE');`. Inserisci solo gli account autorizzati. Non mettere UUID personali nei file versionati.
4. Copia `.env.example` in `.env.local` e imposta URL del progetto e chiave **publishable/anon** dalla console Supabase. Non usare mai la chiave service role nel browser.

`supabase/tests/activity_permissions.sql` verifica i permessi dell'Incremento 1 prima della migrazione `00003`. Dopo la `00003`, DELETE diretto su `activities` è revocato e la rimozione dall'interfaccia archivia l'attività. `npm run test:db` ricrea l'intero percorso in un PostgreSQL temporaneo, compreso l'upgrade con stati legacy, RLS, RPC e due transizioni concorrenti. `security_increment_02.sql` usa il ruolo `authenticated` e l'identità JWT simulata per controllare direttamente accessi di un utente fuori dalla allowlist, isolamento tra proprietari, permessi, indici univoci e rifiuto atomico di un cambio WIP obsoleto. Sono test locali equivalenti alle condizioni di autorizzazione delle chiamate API, senza interrogare Supabase remoto. Non usare gli script SQL sotto `supabase/tests/` su produzione. Per verificare le stime orarie, crea un Task con `1`, `0,25` e `1,75` ore, riapri la scheda e controlla i valori visualizzati. Il campo può restare vuoto.

La tabella allowlist non ha policy client. Un account autenticato fuori dalla allowlist non legge né scrive attività. Il client verifica l'autorizzazione e chiude la sessione se negata. La protezione effettiva dei dati è nelle policy RLS. Per verificare RLS direttamente, accedi con un secondo account non autorizzato e controlla che `select`, `insert`, `update` e `delete` su `activities` non espongano o alterino dati. Supabase applica il contesto dell'utente autenticato alle chiamate client.

## Avvio e verifica

```bash
npm ci
npm run dev
```

Apri l'indirizzo locale stampato da Vite. Per verificare la versione compilata, esegui `npm run build` e `npm run preview`. Per i controlli automatici:

```bash
npm run lint
npm run typecheck
npm run test
npm run test:db
npm run test:e2e
npm run build
```

Per `npm run test:e2e`, installa Chromium di Playwright con `npx playwright install chromium` se necessario, oppure imposta `CHROMIUM_PATH` al browser Chromium locale. Playwright usa la build PWA e risposte Supabase simulate: copre layout desktop/mobile, regressioni Inc1/Inc2, riapertura offline, coda, retry e conflitti. `test:db` verifica le funzioni PostgreSQL su un database temporaneo, compreso upgrade da dati Inc2 e transizioni concorrenti. Queste prove non equivalgono a una verifica su Supabase o Android reali.

Verifica locale dell'Incremento 3: lint e typecheck superati; 16 test unitari, suite SQL locale inclusi gli scenari BUG-003 con tre sessioni, 10 test Playwright superati; build PWA completata. Le prove su Preview, Supabase ospitato e dispositivi fisici sono ancora da eseguire.

Con un database configurato, accedi con l'account autorizzato. Crea una Story, un Task e un Subtask, modifica la stima e riordina le attività nel Product Backlog. Archiviare una Story richiede prima di archiviare i figli; una Story presente nello Sprint attivo va prima rimossa. Le attività archiviate non compaiono nel Product Backlog, ma restano nello storico degli Sprint.

## Verifica manuale dell'Incremento 2

1. Crea uno Sprint con inizio/fine, goal facoltativo, ore e SP dichiarati. La fine è inclusa e il valore predefinito è sette giorni. Verifica che un secondo Sprint attivo sia rifiutato. Modifica le due capacità durante lo Sprint.
2. Dal Product Backlog aggiungi una Story stimata, poi un Subtask stimato e un Task indipendente stimato. Il Subtask richiede la Story nello stesso Sprint. Controlla che il suo tempo stimato non aumenti le ore dei Task indipendenti né gli SP. Un'attività senza stima non si pianifica. Un'attività In Progress va fermata prima dell'aggiunta. Il superamento capacità mostra un avviso e può essere confermato.
3. Cambia stato dalla Kanban e dalla scheda attività. Avvia un'attività, poi prova ad avviarne un'altra da un secondo dispositivo. Annulla la prima conferma e verifica che nulla cambi; conferma la seconda e controlla che la precedente torni To Do, la sua sessione si chiuda e ne inizi una nuova. Il server serializza le transizioni e verifica che l'attività corrente non sia cambiata tra proposta e conferma.
4. Chiudi la PWA o spegni lo schermo mentre un'attività è In Progress. Riapri e verifica il tempo trascorso usando i timestamp persistenti. Prova To Do, Blocked e Done, poi la ripresa. Controlla durata e totale nelle sessioni, e il totale Story come tempo diretto più Subtask.
5. Chiudi lo Sprint. Le attività incomplete sono segnalate e non passano automaticamente al successivo. Se ci sono timer dello Sprint attivi, confermane l'arresto. Modifica o archivia poi un'attività e verifica che titoli, stati, associazioni e metriche finali nello storico restino quelli della chiusura. Crea infine un nuovo Sprint.
6. Ripeti i controlli desktop e Android reali. Verifica RLS con un account non autorizzato. Le prove locali automatiche non sostituiscono queste verifiche sul progetto Supabase configurato.

### Riprova di BUG-002 e TECH-004

In un ambiente di prova, crea una User Story con `5` SP e scorri la scheda mentre il campo della stima è attivo. Salva e verifica `5` SP nel Product Backlog. Aggiungila allo Sprint, controlla che gli SP pianificati siano la somma delle Story associate, poi riapri la scheda e ricarica l'app: la stima deve restare `5`. Modifica le ore disponibili dello Sprint e ricontrolla la stima. Ripeti con `5,5` SP e con un Task da `1,25` ore. Per la sicurezza, ripeti una chiamata diretta alle API con un account autenticato fuori dalla allowlist e una con un secondo account autorizzato, verificando che nessuno dei due possa leggere o modificare i dati del primo utente. Non applicare le prove SQL automatiche a Supabase remoto.

## Decisioni tecniche dell'incremento

- La home è la Kanban dello Sprint. Product Backlog e storico sono raggiungibili dalla navigazione. Non sono presenti funzioni AI. Il service worker conserva solo l'app shell statica; dati personali e coda sono in IndexedDB.
- L'ordine usa priorità `Highest → High → Medium → Low → None`, poi `rank` persistito. Le frecce spostano attività solo entro la stessa priorità. Un cambio di priorità aggiunge l'attività in fondo al nuovo livello. Questa interpretazione è proposta in `INCREMENT_01.md` e resta da validare dal proprietario.
- La rimozione dal Product Backlog archivia l'attività. Una Story con Subtask visibili richiede prima l'archiviazione esplicita dei figli. Le associazioni e le sessioni storiche restano referenziabili.
- Le stime sono in SP per le story e ore per task e subtask. Il database conserva le ore come minuti interi. Nessuna stima è obbligatoria nell'incremento 1.
- Le stime orarie accettano valori da 0,25 ore in passi di 0,25. Il campo usa la virgola italiana e accetta anche il punto in input. La conversione avviene al salvataggio tramite centesimi interi, senza calcoli floating-point sul testo digitato. Una stima storica non conforme viene conservata se l'utente modifica altri campi senza toccarla. Gli SP usano un campo separato con tastiera decimale: accetta interi o al massimo due decimali, virgola italiana o punto, e resta facoltativo. Anche gli SP vengono analizzati in centesimi interi; la riapertura di una stima già salvata non la riscrive se non viene modificata. Il precedente campo HTML `type=number` applicava `step=0.01` agli eventi di scroll mentre era attivo: 17 scatti cambiavano `5` in `4.83` prima del salvataggio. Il campo testuale con `inputmode=decimal` elimina questa mutazione involontaria.
- Lo stato passa attraverso una funzione PostgreSQL protetta anche quando la modifica parte dall'editor. `In Progress` apre una sessione, uscirne la chiude. WIP globale 1 è serializzato lato server e protetto da un indice univoco. I timestamp persistiti sono la fonte di verità; l'intervallo JavaScript aggiorna solo il display.
- Le righe In Progress precedenti alla migrazione mantengono lo stato e vengono marcate come legacy. Nessun tempo passato viene inventato. L'utente deve confermare se riportarle tutte a To Do oppure riprenderne una sola da quel momento. Fino alla regolarizzazione non partono nuovi timer.
- I Subtask si pianificano singolarmente dopo la loro Story. La Story non si rimuove dallo Sprint mentre un suo Subtask è pianificato. Le ore stimate dei Subtask non sono sottratte di nuovo dalla capacità; gli SP restano propri delle Story. Le sessioni di Subtask sono sommate al tempo diretto della Story una sola volta.
- Le sessioni avviate nello Sprint conservano l'ID dello Sprint. L'attività va fermata prima di entrare o uscire dallo Sprint, così il tempo prima dell'aggiunta non viene attribuito retroattivamente. La chiusura salva snapshot di attività e metriche finali, indipendenti dalle modifiche successive.
- Le date di Sprint sono inclusive. La capacità in ore è convertita in minuti, arrotondando al minuto più vicino; il tempo effettivo delle sessioni usa timestamp con precisione superiore. Nessuna conversione fissa lega SP e ore. Le altre modifiche online vengono aggiornate nell'interfaccia tramite lettura periodica, mentre la correttezza dei cambi di stato è garantita dalla transazione PostgreSQL.
- La registrazione pubblica si disabilita dalla configurazione Supabase. La allowlist per UUID aggiunge il controllo a livello database, indipendente dall'email e dal client.

## Limiti di verifica

I test automatici verificano UI, regole, PostgreSQL isolato e viewport Playwright. Persistenza e RLS sul progetto Supabase reale, concorrenza fra dispositivi fisici, timer con app chiusa e installazione Android reale richiedono prove manuali. Nessun servizio remoto viene attivato automaticamente.

## Incremento 3: dati locali e sincronizzazione

- Il primo accesso richiede rete, sessione Supabase, allowlist e una lettura completa riuscita. In seguito la PWA può riaprirsi offline sullo stesso browser con una sessione locale utilizzabile. Un logout esplicito blocca la vista locale e avvisa se ci sono operazioni in attesa. I dati persistono per permettere il recupero con lo stesso account; un altro account e un'altra origine Supabase non possono aprire quella coda. La revoca remota e una sessione scaduta si verificano solo alla riconnessione. Lo storage del browser non è cifrato contro chi ha accesso al dispositivo sbloccato e può essere cancellato o espulso dal sistema.
- IndexedDB usa il database `backlog-management-offline`, versione 1, con store `workspaces`. La chiave include origine dell'app, origine Supabase e UUID utente. Ogni documento contiene schema, snapshot confermato, vista locale, operazioni ordinate, istante dell'ultimo sync e flag di inizializzazione. Un'azione salva vista e operazione nella stessa transazione IndexedDB; un errore di scrittura impedisce di annunciare il salvataggio. Versioni di schema sconosciute vengono bloccate senza sovrascrittura. Per recuperare una coda pendente, riaprire la stessa origine con lo stesso account e la sessione rinnovata; non cancellare i dati del sito finché la coda non è vuota.
- Ogni operazione ha UUID stabile e precondizioni derivate dallo snapshot locale. Il client verifica di nuovo sessione e allowlist, legge il server, ricostruisce la vista con le operazioni pendenti e invia le operazioni in ordine. La RPC `apply_offline_operation` serializza per utente, controlla RLS/ownership, versioni e invarianti, e salva una ricevuta con fingerprint nella stessa transazione. Una risposta persa si può ritentare senza duplicare attività, sessioni o chiusure. Il sync riparte automaticamente mentre l'app è aperta o alla riapertura; la PWA chiusa non esegue sync in background.
- Le modifiche a campi distinti convergono automaticamente. Per lo stesso campo la UI mostra originale, locale e remoto e richiede una scelta locale/remota/personalizzata. Archiviazione, ordine, pianificazione e chiusura Sprint incompatibili restano in conflitto finché l'utente non conferma. Due Sprint attivi offline richiedono la scelta: il prescelto resta Active e l'altro diventa Draft, con attività pianificate conservate. Per qualsiasi numero di sessioni remote sovrapposte alla sessione locale, la UI chiede una scelta per ciascun tratto condiviso. La RPC `reconcile_offline_sessions` verifica nuovamente tutti gli originali, conserva automaticamente i tratti non sovrapposti, impedisce il doppio conteggio e registra originali e risoluzioni in un'unica transazione. Se entrambe le sessioni finali sono aperte, chiede quale attività mantenere In Progress. Le operazioni dipendenti restano in attesa mentre possono proseguire quelle indipendenti.
- `sync_receipts` e `sync_resolution_audit` sono leggibili solo dal proprietario autorizzato; il client non può scriverle direttamente. Nessuna chiave service role è usata nel browser. Le RPC Inc2 restano disponibili ma la nuova migrazione distingue gli Sprint Draft da quelli Active. La tabella `authorized_users` e le migrazioni precedenti non cambiano.

### Verifica manuale in Preview isolata

1. Su desktop e Android, apri la Preview con un progetto Supabase di test migrato fino a `00005`. Accedi online, verifica backlog, Sprint, Kanban e storico, poi disattiva la rete. Chiudi e riapri la PWA: contenuti sincronizzati e stato Offline devono restare visibili. Crea e modifica attività, riordina, pianifica uno Sprint, avvia/ferma un timer e verifica il tempo dopo chiusura app e schermo spento. Riattiva la rete e verifica coda vuota e dati identici su un secondo dispositivo.
2. Ripeti interrompendo la rete durante l'invio. Il retry non deve duplicare righe o tempo. Prova due dispositivi offline con modifiche indipendenti, lo stesso campo, archiviazione contro modifica, riordino della stessa priorità, almeno tre sessioni parzialmente e interamente sovrapposte, due Sprint attivi e chiusura concorrente. Controlla una scelta esplicita per ogni tratto condiviso, audit, WIP 1 e snapshot di Sprint chiusi.
3. Prova primo accesso offline, sessione scaduta, logout con coda pendente, account fuori allowlist, secondo proprietario autorizzato e isolamento tra origini Preview/produzione. Esegui chiamate API dirette solo sul progetto di test per verificare RLS, grant e RPC. La validazione del Product Owner su Preview, Supabase e dispositivi reali resta necessaria prima di merge o produzione.

### Backup, recovery e limiti

Prima di qualsiasi migrazione di produzione, verificare sul piano Supabase disponibile un backup esportabile del database e una prova di ripristino in un progetto separato. Salvare schema e dati delle tabelle `activities`, `sprints`, `sprint_activities`, `time_sessions`, `authorized_users`; annotare la versione delle migrazioni e predisporre un rollback tramite ripristino del backup. Le migrazioni `00004` e `00005` sono additive per i dati ma cambiano RPC e indice Sprint: non tentare un rollback parziale dello schema in produzione. Per errore di sync, lasciare la coda nel browser, ripristinare connettività/sessione dello stesso account e usare la risoluzione esplicita. Per errore storage o evizione del browser, i dati mai sincronizzati non sono recuperabili dal server.

I test su mock e PostgreSQL isolato non provano il comportamento su Android reale o Supabase ospitato. Non sono stati attivati servizi a pagamento.
