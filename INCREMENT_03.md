# Incremento 3 — Offline & Sync

## Sprint Goal
Consentire di gestire il Product Backlog, lo Sprint e il Time Tracking anche senza connessione, conservando il lavoro sul dispositivo e sincronizzandolo automaticamente al ritorno online, senza perdere dati e rendendo espliciti i conflitti che richiedono una decisione dell'utente.

## Baseline e ordine di sviluppo
Partire da main con Incrementi 1 e 2 validati e rilasciati. Conservare tutte le regole e i flussi già approvati in INCREMENT_01.md e INCREMENT_02.md. US05.1–US05.7: Highest; US05.8: High; TECH03.1 e TECH03.2: Highest e trasversali. Ordine indicativo: TECH03.1 (fondazioni e sicurezza), US05.1–US05.2, US05.3–US05.5, US05.6–US05.8, TECH03.2 (verifiche per tutta l'implementazione). Nessuna nuova stima imposta: far emergere complessità e dipendenze in analisi tecnica.

## Development Backlog e acceptance criteria

### US05.1 — Accesso offline
Come utente voglio poter riaprire la PWA anche quando non ho Internet.
- Prima autenticazione e inizializzazione dati richiedono connessione e verifica della allowlist. Dopo un accesso online autorizzato e la prima sincronizzazione riuscita, la PWA installata o già caricata è utilizzabile offline con l'identità locale precedentemente autenticata e una sessione valida.
- La riapertura offline non interpreta un semplice errore di rete come account non autorizzato e non esegue logout o cancella le modifiche locali.
- Senza dati inizializzati o sessione locale utilizzabile, mostra una spiegazione e richiede il ritorno online; non espone dati di altri account. Alla riconnessione verifica di nuovo sessione e autorizzazione prima di inviare o leggere dati dal server.
- Un logout esplicito rende inaccessibili i dati locali; eventuali operazioni non sincronizzate sono segnalate prima del logout e non eliminate silenziosamente. Un accesso con un account differente non può accedere né sincronizzare dati o coda dell'altro.
- Documentare i limiti dell'autenticazione offline, della revoca remota non rilevabile senza rete e della durata della sessione: nessun aggiramento di Auth/RLS. Se necessario, richiedere nuova autenticazione con lo stesso account conservando il lavoro in sospeso.

### US05.2 — Consultazione offline
Come utente voglio consultare il mio lavoro anche senza connessione.
- Dopo una sincronizzazione riuscita, Product Backlog, Sprint corrente, Kanban, dettagli, sessioni e storico Sprint già sincronizzati sono consultabili offline.
- UI e dati locali sopravvivono a ricaricamento, chiusura app e riapertura sullo stesso dispositivo, salvo cancellazione/evizione dello storage da parte del browser o del sistema.
- I dati mai sincronizzati non sono presentati come disponibili; distinguere uno storico non disponibile da uno vuoto. La UI non spaccia dati locali per dati remoti aggiornati.

### US05.3 — Gestione Product Backlog offline
Come utente voglio creare, modificare e organizzare attività senza attendere la connessione.
- Creazione e modifica di Story, Task e Subtask, priorità, rank, descrizione, stime e campi esistenti; rimozione secondo la semantica di archiviazione già approvata nell'Incremento 2.
- Stesse regole di validazione, gerarchia, stime e riordinamento dell'app online; nessuna eliminazione fisica o perdita dello storico.
- Il risultato è subito visibile in locale; modifica e operazione da sincronizzare vengono persistite atomicamente. Una chiusura e riapertura offline non perdono la coda.
- Un'attività creata offline e le modifiche successive, compresi eventuali Subtask e associazioni Sprint, mantengono identità e relazioni alla sincronizzazione, senza duplicazioni.

### US05.4 — Sprint e Kanban offline
Come utente voglio pianificare e gestire il mio Sprint anche senza rete.
- Creazione/configurazione di uno Sprint, date e capacità dichiarate, aggiunta/rimozione di attività stimate e transizioni della Kanban funzionano sui dati locali. Si applicano vincoli già esistenti (un solo Sprint attivo, gerarchia Subtask, stime, avviso capacità, WIP 1).
- Il cambio di attività in corso richiede la stessa conferma esplicita dell'Incremento 2; precedente a To Do/sessione sospesa e nuova In Progress/sessione aperta in modo atomico anche in locale.
- Metriche locali coerenti, ore e SP separati, nessuna conversione fissa o doppio conteggio.
- Chiusura Sprint offline con conferme e snapshot coerente con i dati locali, senza carryover automatico. Se modifiche remote rendono la chiusura incompatibile, la sincronizzazione la sospende per verifica esplicita; non sovrascrive lo storico remoto.
- Tutte le operazioni sopravvivono alla riapertura e le dipendenze tra operazioni sono rispettate al ritorno online.

### US05.5 — Timer offline
Come utente voglio registrare il tempo senza Internet e senza dover lasciare aperta l'app.
- Le stesse transizioni dell'Incremento 2 avviano, sospendono e terminano sessioni locali; usano timestamp persistiti, non contatori JavaScript come fonte di verità.
- Timer avviato online continua offline e viceversa. Chiusura app, refresh e schermo spento non azzerano il tempo.
- Le sessioni vengono sincronizzate con gli orari effettivamente registrati, non sostituiti dall'orario di sincronizzazione. Ripetere la sincronizzazione non duplica sessioni né tempo.
- Regole di aggregazione Story/Subtask e appartenenza allo Sprint invariate; nessuna sessione retroattiva inventata.
- Timestamp incoerenti (anche dovuti a variazioni dell'orologio) e sovrapposizioni fra dispositivi non vengono accettati automaticamente; preservare evidenza locale e richiedere verifica.

### US05.6 — Sincronizzazione automatica
Come utente voglio che il lavoro effettuato offline si sincronizzi senza azioni manuali quando ritorna la connessione.
- Quando l'app è aperta o viene riaperta con connessione effettiva, effettua automaticamente la riconciliazione con Supabase; non richiede un pulsante di sync per il caso normale.
- Le modifiche locali vengono inviate e le modifiche remote vengono acquisite, conservando e riproponendo le operazioni ancora in attesa; uno snapshot remoto non sovrascrive indiscriminatamente il lavoro locale.
- Coda persistente, ordinamento delle dipendenze e identificatori stabili delle operazioni; retry idempotente anche se il server ha completato la transazione ma la risposta è andata persa. Nessun doppio inserimento, riordino ripetuto, sessione duplicata o chiusura duplicata.
- Un'interruzione di rete o errore temporaneo lascia le operazioni in attesa e consente ripresa automatica. Distinguere errori temporanei, auth, violazioni di vincoli e conflitti.
- Modifiche indipendenti e compatibili convergono automaticamente. Per operazioni in conflitto, trattenere quelle dipendenti e continuare, ove sicuro, le indipendenti.
- Al termine senza conflitti né errori, i dispositivi convergono con Supabase; la coda si svuota solo dopo conferma persistente dell'esito. Nessuna promessa di sincronizzazione a PWA chiusa: riprendere alla riapertura.

### US05.7 — Gestione esplicita dei conflitti
Come utente voglio decidere quale modifica conservare quando due dispositivi hanno prodotto risultati incompatibili.
- Versioni di record/aggregati o precondizioni equivalenti rilevano aggiornamenti concorrenti sul server in transazioni atomiche; nessun last-write-wins implicito. Considerare anche operazioni online preesistenti, riordinamento della stessa priorità, gerarchia, Sprint e sessioni, non solo il timestamp di una singola riga.
- Modifiche a entità indipendenti che non violano vincoli incrociati si sincronizzano automaticamente. Modifiche concorrenti alla stessa attività, archiviazione vs modifica, riordini incompatibili: mostrare i valori/operazioni locali e remoti e chiedere una scelta esplicita prima di applicare la risoluzione.
- Due avvii di attività diverse offline: ciascun dispositivo garantisce WIP locale 1 ma non può sapere lo stato dell'altro. Al ritorno online, il server conserva il vincolo globale 1 e non ammette due sessioni aperte; mostrare il conflitto e far scegliere quale attività tenere In Progress, con controllo delle eventuali sessioni sovrapposte. Le sessioni in conflitto restano consultabili come evidenza non ancora confermata; non sommare automaticamente minuti sovrapposti, non inventare pause o durate.
- Sovrapposizioni di sessioni: mostrare gli intervalli registrati e chiedere all'utente di validare la riconciliazione del tempo prima di registrare il risultato non sovrapposto. Non introdurre un editor generico di sessioni fuori da questo flusso. Se la semantica della scelta non risulta univoca, sottoporla al Product Owner prima della relativa implementazione.
- Due Sprint creati offline oppure chiusura Sprint concorrente con modifiche: mostrare le alternative, mantenere il vincolo server di uno Sprint attivo e l'integrità degli snapshot; chiedere una decisione esplicita.
- Le risoluzioni sono applicate atomicamente dopo nuova verifica della versione; se nel frattempo lo stato remoto è cambiato, mostrare il conflitto aggiornato. Conservare le modifiche e l'evidenza fino alla risoluzione confermata; rinviare la decisione non equivale a scartarla.
- Dopo risoluzione, tutti i dispositivi e Supabase convergono; nessuna modifica persa silenziosamente, nessun bypass di WIP, storia o RLS.

### US05.8 — Stato sincronizzazione
Come utente voglio capire a colpo d'occhio se il mio lavoro è salvato e se richiede attenzione.
- Indicatore discreto e comprensibile in italiano: Online/sincronizzato, Offline, modifiche in attesa, sincronizzazione in corso, conflitto o errore con azione indicata; mostrare il numero di operazioni in attesa e l'ultimo sync riuscito quando utile.
- Offline non è un errore; normalmente nessun intervento manuale. Un conflitto resta visibile fino alla risoluzione senza interrompere le funzioni non coinvolte.
- Distinguere il successo del salvataggio locale dalla conferma remota. Non dichiarare sincronizzato se esistono operazioni non confermate.
- Layout e flusso coerenti su desktop e Android, senza introdurre nuove schermate o notifiche superflue.

## TECH03.1 — Architettura, integrità e sicurezza
- Conservare stack React/TypeScript/Vite/Tailwind, Supabase PostgreSQL/Auth, PWA e Cloudflare Pages. IndexedDB per dati locali e coda operazioni; separare UI, dominio, persistenza locale e adapter remote/sync. Service worker aggiorna e serve l'app shell offline, senza usare una cache HTTP condivisa per dati privati o token.
- Supabase fonte autorevole dei dati confermati; stati locali provvisori. Definire e documentare schema IndexedDB versionato, aggiornamento/migrazione dei dati locali, isolati per identità e progetto/ambiente, con logout sicuro. Gestire errori di scrittura/storage indisponibile senza dichiarare successo; spiegare i limiti della persistenza browser.
- Identificatori UUID stabili e log/ricevute o meccanismo equivalente per idempotenza server, versioni/precondizioni valide anche per scritture online, controllo atomico delle invarianti e delle dipendenze. Non fare upsert indiscriminato né fidarsi di dati client per autorizzazione, ownership, WIP, snapshot o validazione.
- Eventuali nuove migrazioni additive e versionate, senza modificare quelle già applicate (00000–00003). Testare upgrade da Inc2 con dati e storico esistenti. RLS su ogni nuova tabella personale, grant minimi, allowlist invariata, RPC autorizzate e validazione atomica. Nessun service-role nel client; niente credenziali reali o dati personali nel repository.
- Gestire errori di auth e permessi in modo sicuro, preservando la coda non confermata senza esporla ad account diversi. Nessuna promessa di protezione da accesso fisico al dispositivo sbloccato o da cancellazione dello storage.
- Mantenere il comportamento di sessioni legacy, l'archiviazione, le capacità e gli snapshot Inc2. Affrontare eventuali ambiguità bloccanti prima di modificare la semantica.
- Documentare protocollo sync, tipi di conflitto, procedure di recovery e rollback, istruzioni test/preview, limiti offline, costi e privacy. Nessun nuovo servizio a pagamento. Applicare migrazioni esclusivamente in ambiente locale/isolato autorizzato, non in produzione.

## TECH03.2 — Definition of Done e validazione
- Acceptance Criteria di US05.1–US05.8 dimostrati con test automatici e scenari di accettazione, non soltanto dichiarati.
- Test unitari dominio, persistenza, coda/retry, riconciliazione e metriche; test database/RLS, upgrade legacy, isolamento e vincoli transazionali, concurrency e idempotenza lato server; test E2E desktop/mobile per offline, reload, riconnessione e conflitti. Regressione Inc1/Inc2 (inclusi stime, WIP e timer, storico).
- Verificare su desktop e Android reali: login online, passaggio offline/modifica, chiusura e riapertura offline, timer con app chiusa, ripresa rete/sync, riapertura e lettura da altro dispositivo, interruzione durante sync e retry.
- Verificare su due dispositivi reali (stesso account e Supabase di test): operazioni indipendenti, stessa attività modificata, archiviazione vs modifica, riordino concorrente, due avvii e sovrapposizione sessioni, due Sprint attivi e chiusura concorrente. Controllare risoluzione e convergenza, nessun doppio conteggio o perdita silenziosa.
- Verificare primo accesso offline non consentito, sessione scaduta/revoca al ritorno online, logout, nessuna esposizione tra account e tra preview/produzione. Prove dirette API con account non autorizzato e secondo proprietario in ambiente isolato. Non lanciare test distruttivi o dati sintetici in produzione.
- Eseguire lint, typecheck, test, test:db, test:e2e, build; aggiornare README con risultati, passi manuali riproducibili, migrazioni e limiti. Distinguere verifiche su mock, PostgreSQL isolato e su Supabase/dispositivi reali.
- La Definition of Done include la validazione del Product Owner in Preview con Supabase di test; merge e produzione solo in seguito, previa approvazione esplicita. Prima delle nuove migrazioni di produzione, definire e verificare una procedura di backup e ripristino compatibile con il piano disponibile.

## Fuori perimetro
AI testuale/vocale, planning AI, Daily Focus, OKR, ricorrenze, Review/Retro guidate, previsione storica della capacità, correzione manuale generica delle sessioni, nuove funzionalità di account/password recovery (debito già rilevato da completare prima del rilascio MVP), servizi a pagamento.

## Consegna a Codex
Implementare sul branch increment-03 derivato da main. Non modificare main direttamente e non effettuare merge. Aprire PR verso main con riepilogo, commit, test effettivi, nuove migrazioni, procedure di validazione e limiti/decisioni. Nessun cambiamento a Supabase o Cloudflare di produzione, WordPress o DNS; non attivare servizi remoti a pagamento. Segnalare ambiguità e blocchi al Product Owner prima di introdurre comportamenti di business non approvati.
