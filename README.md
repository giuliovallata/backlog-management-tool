# Backlog Management Tool

Incrementi 1 e 2 del backlog personale. Include accesso Supabase, Product Backlog, Sprint settimanali, Kanban e Time Tracking. L'interfaccia è in italiano. Le etichette di priorità e stato sono in inglese come richiesto.

## Requisiti

- Node.js 20.19+ o 22.12+ e npm
- Un progetto Supabase configurato sul piano gratuito, oppure una istanza locale Supabase
- Un account Supabase creato dall'amministratore
- Docker con PostgreSQL 16 per i test SQL locali (facoltativo per l'avvio dell'app)

Non occorrono servizi AI, Cloudflare o configurazione DNS per lo sviluppo locale. Non usare dati reali per le prove.

## Database e account

1. Crea un progetto Supabase o avvia Supabase localmente. Disabilita le nuove registrazioni pubbliche nelle impostazioni di Auth prima di usare l'app.
2. Esegui nell'ordine le migrazioni in `supabase/migrations/` tramite Supabase CLI (`supabase db push` per un progetto collegato) oppure nel SQL Editor del progetto. Le migrazioni `00000` e `00001` sono la baseline già applicata dell'Incremento 1. La migrazione `00002` crea gli Sprint con un indice che consente un solo Sprint attivo per account. La `00003` aggiunge associazioni, sessioni, archivio, operazioni atomiche per WIP e transizioni e snapshot finali. Le migrazioni precedenti non vanno riscritte né riapplicate a un progetto che le ha già registrate. **Non applicare le nuove migrazioni a produzione prima della revisione e della validazione in un ambiente isolato.**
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

Per `npm run test:e2e`, installa Chromium di Playwright con `npx playwright install chromium` se necessario, oppure imposta `CHROMIUM_PATH` al browser Chromium locale. I test Playwright simulano le risposte Supabase e verificano il layout desktop e mobile, oltre alla conservazione di 5 SP dopo scroll, pianificazione e ricaricamento; `test:db` verifica le vere funzioni PostgreSQL in isolamento.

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

- La home è la Kanban dello Sprint. Product Backlog e storico sono raggiungibili dalla navigazione. Non sono presenti AI né modifica offline dei dati. Il service worker conserva solo i file statici della PWA.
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
