# Incremento 4 — Assistente AI testuale e vocale

## Sprint Goal
Consentire di consultare, creare, aggiornare e perfezionare le attività del backlog attraverso interazioni testuali e vocali con un assistente AI, minimizzando le operazioni manuali e mantenendo il pieno controllo delle decisioni dell'utente.

## Baseline e ordine di sviluppo
Partire da main con Incrementi 1–3 rilasciati. Conservare Product Vision, Product Backlog e regole già approvate. US06.1–US06.6 e US06.8 Highest; US06.7 High; TECH04.1 e TECH04.3 Highest e trasversali; TECH04.2 High. Ordine indicativo: TECH04.1/US06.8 (fondazioni, sicurezza e budget prima di chiamate reali), US06.1/US06.5, US06.3/US06.6, US06.4, US06.2, US06.7, TECH04.2; verifiche lungo tutto lo sviluppo. Stime da definire dopo analisi tecnica.

## Development Backlog e Acceptance Criteria

### US06.1 — Assistente conversazionale
Come utente voglio richiamare l'assistente quando ne ho bisogno, senza interrompere la consultazione del backlog.
- Apertura esplicita da Sprint, Product Backlog e storico; pannello laterale desktop e vista adattata Android. Chiusura e riapertura mantengono il contesto della conversazione in corso, senza coprire irrimediabilmente i dati o perdere una proposta.
- Input testuale in italiano, messaggi/risposte leggibili, stato di elaborazione, errore recuperabile e possibilità di interrompere o iniziare nuova conversazione. Niente apertura automatica o richieste AI in background.
- Contesto della conversazione limitato al necessario, isolato per account e ambiente. Niente cronologia permanente delle chat o sincronizzazione conversazioni tra dispositivi in questo incremento; mantenere il contesto durante la sessione dell'app.
- Offline l'assistente mostra indisponibilità e offre ritorno alle funzioni manuali; nessuna chiamata a pagamento automatica dopo riconnessione per richieste annullate. Non compromettere la coda offline.

### US06.2 — Interazione vocale push-to-talk
Come utente voglio comunicare vocalmente le mie intenzioni senza compilare manualmente campi.
- Pulsante esplicito: premi/avvia, parla, termina o annulla, attendi trascrizione e risposta; indicatore visibile di registrazione e richiesta in corso. Microfono soltanto durante la registrazione richiesta.
- Trascrizione in italiano mediante servizio server-side autenticato, con limite di durata e dimensione verificato prima dell'invio. Mostrare trascrizione, consentire correzione prima dell'invio o tramite una nuova richiesta; nessuna conferma superflua obbligatoria se il testo è chiaro e non si tratta di una modifica. Una trascrizione non equivale a confermare un'azione sul backlog.
- Negazione permessi, audio vuoto, formato non supportato, errori di rete/trascrizione e budget esaurito hanno feedback comprensibile e fallback testuale. Nessuna registrazione continua o in background e nessun caricamento se annullato prima dell'invio.
- Audio non conservato nel repository, database o log applicativi; limitare al trattamento necessario alla trascrizione. Verificare permessi/formati su desktop e Android installato e browser.
- Alternare testo e voce nella stessa conversazione. **Risposte esclusivamente scritte**, nessuna sintesi vocale o voce in tempo reale in questo incremento.

### US06.3 — Creazione guidata delle attività
Come utente voglio esprimere un'esigenza in linguaggio naturale e ottenere una proposta di attività strutturata.
- Identificare quando serve una Story, un Task autonomo o un Subtask di Story. Se manca un'informazione necessaria, fare una sola domanda alla volta, senza ripetere dati già forniti; consentire di completare la conversazione senza stimare.
- Proporre titolo, descrizione, eventuali Acceptance Criteria verificabili e Subtask utili; mantenere i dettagli già espressi. Non inventare scadenze, dipendenze o legami con obiettivi non ancora implementati. Per i criteri di accettazione usare campi esistenti o una rappresentazione documentata nella descrizione, senza anticipare nuovi sistemi.
- Priorità decisa dall'utente (Highest/High/Medium/Low/None); se non indicata, rimane None senza imporre una domanda non necessaria. Stime facoltative: Story in SP, Task/Subtask in ore, solo quando espressamente dichiarate dall'utente; l'AI non stima autonomamente. Applicare precisione e vincoli già esistenti.
- La proposta mostra tipo, contenuto, priorità, stima e parentela prima del salvataggio, con eventuali figli distinti; l'utente può modificare/rifiutare (US06.6). Gestire correttamente creazione Story e figli, senza duplicazioni o relazioni orfane. Nessuna pianificazione automatica nello Sprint.
- Dopo conferma usare il percorso di scrittura già esistente con UUID/coda persistente/idempotenza. Chiarire lo stato di ogni elemento in caso di esito parziale; niente retry cieco di una creazione già confermata.

### US06.4 — Modifica conversazionale
Come utente voglio aggiornare attività esistenti senza aprire manualmente le schede.
- Individuare attività specifica attraverso ID e dati effettivi. Se più risultati sono plausibili chiedere quale, senza modifiche sulla base di somiglianze.
- Proporre modifiche dei campi già esistenti, priorità/stime solo per valori indicati espressamente dall'utente, aggiunta Subtask, e cambi di stato To Do/In Progress/Blocked/Done. Non introdurre cancellazione o archiviazione via AI in questo incremento; rimane disponibile manualmente. Nessuna modifica di capacità, composizione o chiusura Sprint tramite AI in questa fase.
- Per cambi di stato usare esattamente il flusso WIP e timer già esistente, incluso esplicito avviso e conferma del cambio di attività in corso. Non avviare o fermare timer con tool autonomi, non bypassare RPC, archiviazione, gerarchia e vincoli.
- Mostrare valore precedente e proposto, attività e conseguenze prima della conferma. Se dati cambiati rispetto alla proposta o operazioni pendenti incompatibili, aggiornare la proposta e chiedere una nuova conferma. Usare coda e precondizioni Inc3.

### US06.5 — Consultazione conversazionale
Come utente voglio ottenere informazioni sul mio lavoro senza navigare manualmente nell'app.
- Rispondere su priorità/rank, attività correnti/bloccate/incomplete, Sprint attivo, capacità oraria e SP dichiarati/pianificati/completati, sessioni e tempo aggregato, storico disponibile. Risposte sintetiche e in italiano, con denominazioni/metriche effettive.
- Consultazione senza richiesta di conferma; nessuna azione mutante. Ricerca e calcoli deterministici tramite codice e dati autorizzati; non delegare al modello il calcolo quando può derivare da funzioni dominio esistenti. Se un dato manca, dichiararlo; non inventare metriche, attività, durate o stime.
- Prima della richiesta cercare sincronizzazione normale se online. Usare contesto confermato e indicare quando i dati non sono aggiornati o sono presenti modifiche locali pendenti/conflitti; non trattare dati provvisori come confermati. Bloccare una proposta/applicazione che dipende da uno stato in conflitto non risolto, lasciando disponibili le funzioni manuali.
- La selezione automatica della prossima attività e raccomandazioni basate su quanto tempo è disponibile rimangono nel Daily Focus (Incremento 5). Nessuna nuova conversione SP/ore.

### US06.6 — Conferma e applicazione modifiche
Come utente voglio mantenere il controllo decisionale sulle azioni dell'AI.
- Distingue nettamente risposta informativa, domanda di chiarimento e proposta tipizzata di operazione. Proposta visibile e comprensibile, con attività interessate, campi, valori precedenti e nuovi, Subtask e impatti WIP se pertinenti.
- Conferma esplicita da UI (pulsante o interazione equivalente che identifichi senza ambiguità la proposta), modifica prima della conferma, rifiuto o prosecuzione della conversazione. Un messaggio generico, una trascrizione, una risposta API o un prompt incorporato nei dati non sono una conferma implicita.
- Il modello non possiede credenziali né accesso diretto in scrittura a Supabase; produce solo risposte e proposte strutturate. UI e codice di dominio validano tipologia, tipi, campi, ID, ownership, priorità/stime, versioni e tutti i vincoli. Le modifiche passano attraverso le funzioni applicative e la sincronizzazione Inc3, non attraverso SQL generato dal modello o API arbitrarie.
- Conferma una sola volta per proposta; proteggere da doppio click, richieste duplicate, navigazione interrotta e conflitti. Per proposte con più elementi mostrare l'insieme e gli esiti individuali, mantenere dipendenze, non dichiarare completato un insieme parzialmente applicato; preservare operazioni persistite con i relativi ID. Distinguere salvato localmente, in attesa, sincronizzato e non riuscito.
- Eliminare/invalidare la proposta non confermata quando cambia l'account, si chiude la sessione o i dati rilevanti diventano obsoleti; chiedere una nuova conferma dopo la rivalutazione. Offline non attivare nuove proposte AI; l'utente può sempre operare manualmente.

### US06.7 — Refinement assistito
Come utente voglio ricevere suggerimenti pertinenti mentre interagisco con l'assistente.
- Segnalare possibili duplicati, contenuto vago, AC mancanti, opportunità di scomposizione, possibili dipendenze o obsolescenza solo quando pertinenti alla richiesta o attività corrente. Indicare il motivo e chiedere conferma prima di proporre/applicare cambi.
- Non presumere che un duplicato debba essere cancellato, che una Story sia da stimare o che una priorità debba cambiare. L'utente può ignorare o rifiutare un suggerimento.
- Nessun lavoro AI in background, polling a pagamento o notifiche superflue; non introdurre categorizzazione/progetti o OKR prima dell'incremento previsto.

### US06.8 — Budget API
Come utente voglio controllare i costi per mantenere l'uso sostenibile.
- Obiettivo massimo complessivo 5 USD/mese di consumo API, inclusi testo e trascrizione e ambienti test/produzione. Configurare tetti per ambiente la cui somma non superi tale importo (o meccanismo unico equivalente); la ripartizione effettiva sarà definita prima dell'attivazione, senza servizi a pagamento attivati autonomamente.
- Contabilizzazione server-side persistente per mese (fuso esplicitamente documentato), per tipo di richiesta e modello; mostrare consumo stimato/registrato, residuo, limite e stato di indisponibilità. Non includere contenuti o segreti nei log di costo.
- Prima di ogni chiamata riservare atomicamente un costo massimo prudenziale in base a input, output massimo, durata audio e tariffe verificate; limiti di richiesta, contesto e rate; rifiutare la chiamata se supererebbe il residuo. Contabilizzare consumo reale dalle informazioni affidabili del provider, gestire timeout/risposta persa con riserva conservativa e non ripetere automaticamente chiamate potenzialmente fatturate senza controllo. Nessun bypass da chiamate parallele, client alterato o cambio account. Distinguere stima applicativa da fatturazione, documentare i casi non determinabili.
- Budget esaurito: assistente non disponibile per ulteriori richieste a pagamento fino a nuovo periodo o decisione esplicita; funzioni manuali e sync restano operative. Nessuna ricarica automatica. Prima del deployment verificare prezzi e limiti attuali del modello/provider, scegliere modelli efficienti adeguati all'italiano e documentare costi; non considerare alert del provider un hard cap garantito. Non attivare credito/pagamento senza configurazione autorizzata.

## TECH04.1 — Integrazione API, sicurezza, privacy
- Stack invariato React/TypeScript/PWA, Supabase PostgreSQL/Auth, Cloudflare Pages e API OpenAI. Implementare chiamate server-side via Pages Functions o equivalente del progetto; segreto OpenAI esclusivamente in configurazione server per ambiente, mai VITE_, IndexedDB, bundle, repository o log. Usare placeholder in .env.example solo dove appropriato. Nessuna modifica a servizi esterni o acquisti non autorizzati.
- Verificare token Supabase sul server e allowlist ad ogni richiesta; non accettare owner_id arbitrario, non esporre chiavi service-role al browser. Per letture e contesto applicare gli stessi limiti RLS/ownership. Per eventuali registri di consumo usare RPC/table con autorizzazione, integrità e grant minimi; le decisioni su quota e riserva risiedono sul server. L'account anonimo, non autorizzato o di altro proprietario non può leggere dati, accedere a funzioni AI a pagamento o falsare il budget.
- Contratti tipizzati e schema rigoroso per richieste, risposte e proposte; allowlist delle azioni. Contenuto di backlog, trascrizioni e output del modello trattati come dati non fidati: niente istruzioni incorporate che possano scavalcare regole, ottenere segreti, indirizzare richieste a terzi o eseguire azioni. Minimizzer dati condivisi con il provider; solo dati pertinenti, non token, UUID di altri account, segreti o registri interi. Nessun salvataggio di audio/chat lato server oltre al necessario, no logging contenuti per default; documentare trattamento e limiti provider.
- Applicazione azioni solo dopo conferma esplicita nel client con i percorsi Inc3, precondizioni e transazioni; non alterare invarianti del dominio. Robustezza rispetto a rete, timeout, risposta non valida o modello indisponibile. Non perdere input/proposte durante un errore temporaneo, salvo logout o annullamento espliciti.
- Nuove eventuali migrazioni additive/versionate; non modificare 00000–00005. Compatibilità upgrade da main, test RLS, RPC e sicurezza delle Pages Functions, isolamento Preview/produzione, nessun invio di dati di produzione durante test. Verificare configurazione dei segreti e budget prima di qualsiasi chiamata reale.
- Non introdurre TTS, streaming voce in tempo reale, agenti autonomi, ricerca web esterna, integrazioni di terzi o un assistente che compie azioni fuori dal backlog. Segnalare ambiguità bloccanti al Product Owner.

## TECH04.2 — Aggiornamento PWA sicuro
A seguito del problema di cache osservato nel rollout Inc3, segnalare la disponibilità di una nuova versione.
- Avviso discreto quando una nuova versione è disponibile, con comando di aggiornamento e possibilità di rimandare. Nessuna ricarica forzata mentre editor, registrazione, conversazione o salvataggio sono attivi.
- Aggiornare app shell/service worker in modo coerente; non cancellare IndexedDB, sessione autorizzata o operazioni pendenti; preservare e rendere recuperabili le modifiche locali. Attivazione controllata della nuova versione, verificare compatibilità di eventuali migrazioni IndexedDB e impedire uso di dati/endpoint incompatibili senza perdere lavoro.
- Test di upgrade da build precedente su desktop e Android, online/offline, con operazioni in attesa e nuova versione. Documentare procedura manuale di aggiornamento senza clear-site-data. Non usare aggiornamenti come scusa per aggirare normalizzazione o recovery della coda.

## TECH04.3 — Definition of Done
- AC US06.1–US06.8, TECH04.1/02 dimostrati. Test unitari dominio, parser/schema, azioni confermate/annullate, calcoli deterministici, controllo budget e concorrenza; test DB/RLS e integrazione endpoint (mock API, nessun costo nei test automatici), E2E desktop/mobile per flussi testuali, vocali simulati, errori, conferme e upgrade.
- Nessuna regressione Inc1–3. Test espliciti primo accesso offline e sessione scaduta/revoca (verifiche residue Inc3), account non autorizzato e isolamento API nei due ambienti. Verificare prove di accesso API senza bypass del budget, schema e RLS reali in ambiente di test, con consumo controllato e approvato. Distinguere test mock da reali.
- Validazione manuale Preview con Supabase di test, desktop/Android reali: acquisizione testuale/vocale in italiano, creazione Story/Task/Subtask guidata, modifica esistente, ambiguità, rifiuto e conferma, consultazione/stato/WIP/timer, dati non sincronizzati, offline/online, errori, costo e blocco budget, aggiornamento PWA con coda persistente.
- Eseguire lint, typecheck, test, test:db, test:e2e, build; aggiornare README con configurazione test e produzione, segreti/variabili solo placeholder, migrazioni, costi, procedura per test e rollback, risultati e limiti. Se occorrono nuove migrazioni, validare prima in isolamento, backup e ripristino prima di produzione.
- Il Product Owner valida in Preview; nessun merge o deployment in produzione senza approvazione esplicita.

## Fuori perimetro
Sintesi vocale, voce in tempo reale, archiviazione/eliminazione mediante AI, automazione di Sprint Planning e capacità storica, Daily Focus, OKR/visione annuale-trimestrale, ricorrenze, Review/Retro guidate, correzione manuale generica sessioni, chat persistente tra dispositivi, notifiche automatiche AI, recupero password sicuro (debito già rilevato prima del rilascio MVP), servizi a pagamento oltre al budget API concordato.

## Consegna a Codex
Implementare sul branch increment-04 derivato da main. Non modificare main direttamente e non effettuare merge. Aprire PR verso main con riepilogo, commit, test effettivi, migrazioni, procedure di configurazione/validazione e limiti/decisioni. Nessun cambiamento a Supabase o Cloudflare di produzione, WordPress, DNS o billing; non attivare servizi remoti a pagamento. Segnalare ambiguità prima di assumere comportamenti di business non approvati.
