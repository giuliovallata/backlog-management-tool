# Incremento 6 — Daily Focus e gestione operativa

## Sprint Goal
Consentire di identificare rapidamente la prossima attività da svolgere, sulla base delle priorità e del tempo disponibile, riducendo le operazioni manuali di gestione del backlog.

## Baseline e perimetro
Incrementi 1–5 rilasciati in produzione e approvati dal Product Owner; baseline applicativa 0.1.1. US07, ENH-001–004 e, a seguito della validazione in Preview, ENH-007–009 (Issue #14–16), BUG-008 (Issue #17) e BUG-009 (Issue #18) sono autorizzati per questo incremento. Partire dal branch increment-06 derivato da main. PR draft verso main; nessun merge, modifica di produzione o applicazione remota di migrazioni durante lo sviluppo. Preservare tutti i flussi esistenti, in particolare strategia/OKR, budget (Preview 1 USD/mese, produzione 4 USD/mese), RLS/allowlist, WIP globale 1, timer, storico, coda e conflitti offline. Non introdurre progetti/categorie, planning AI basato sulla capacità/velocity, review/carryover, retrospettiva, ricorrenze, notifiche nuove, analytics o nuovi servizi a pagamento.

## Development Backlog
US07.1 (Highest), US07.2–07.5 (High), ENH-001 (Highest), ENH-002–004 (High). TECH06.1–06.3 trasversali e necessari per la DoD. Dipendenze: vincoli atomici e offline per ENH-001, presentazione gerarchica e ordinamento per ENH-002/003, motore Daily Focus e integrazione con assistente, verifiche. Stime da definire dal team di sviluppo dopo analisi tecnica.

Estensione approvata dopo la validazione: BUG-008 e BUG-009 (Highest), ENH-007–009 (High). La stima resta obbligatoria per la pianificazione manuale di Sprint. L'inclusione confermata durante una transizione di stato segue ENH-001 e può includere attività senza stima; i due percorsi non vanno confusi.

### US07.1 — Daily Focus: selezionare una sola prossima attività
Come utente voglio dichiarare il tempo disponibile e ricevere una sola proposta eseguibile senza dover consultare il backlog.

- AC1 Accettare una durata positiva dichiarata dall'utente (es. 45 minuti, 1 ora); se manca o è ambigua, fare una domanda mirata. Nessuna capacità o durata inferita senza dati.
- AC2 Se esiste un'attività In Progress, proporre per prima la prosecuzione della stessa, anche se la stima residua supera lo slot; evidenziare eventuale incompatibilità o assenza di stima. Se è una Story senza Subtask, chiedere prima la durata indicativa della sua singola sessione secondo US07.2. Non creare sessioni duplicate né cambiare stato/timer alla sola consultazione. Per legacy fuori Sprint, applicare ENH-001.
- AC3 In assenza di attività In Progress, escludere attività Blocked, Done e archiviate; considerare attività To Do. Dare precedenza allo Sprint attivo: cercare prima candidati compatibili nello Sprint; solo se non ce ne sono cercare nel Product Backlog. Nessuna inclusione automatica senza conferma (ENH-001).
- AC4 Durata residua Task/Subtask: usare ore stimate meno tempo effettivo attribuibile, senza doppio conteggio; stima assente o esaurita senza completamento = residuo non noto, non zero. Chiedere una durata indicativa se necessaria e non inventare valori. User Story segue US07.2.
- AC5 Tra i candidati compatibili dello stesso perimetro, ordinare per priorità decrescente dichiarata dall'utente (Highest, High, Medium, Low, None), poi maggiore compatibilità temporale (durata residua più vicina allo slot senza superarlo), poi rank del Product Backlog; tie-break stabile. Subtask usano la priorità effettiva e posizione della Story padre, senza modificare i dati memorizzati. Per i figli della stessa Story utilizzare l'ordine interno approvato (ENH-003) per scegliere il primo compatibile; non presumere dipendenze obbligatorie non modellate.
- AC6 Se nessuna attività è compatibile nei due perimetri e ci sono attività eseguibili, proporre una sessione di lavoro parziale su una di priorità superiore, rispettando la precedenza dello Sprint; spiegare esplicitamente che non se ne prevede il completamento. Se non esistono candidati validi, messaggio chiaro, nessuna proposta inventata.
- AC7 Una sola proposta alla volta con titolo, tipo, stato, priorità, durata o indicazione di incertezza, origine (Sprint/Product Backlog) e motivazione sintetica. Nessun riordino, cambio di priorità, stima, scope o stato per effetto della sola proposta.

### US07.2 — Compatibilità temporale delle User Story
- AC1 User Story con Subtask: proporre il prossimo Subtask eseguibile e compatibile; non sommare la durata di padre e figli né proporre un padre già rappresentato da un figlio eseguibile. Se non ci sono figli eseguibili e la Story resta To Do, chiarire lo stato anziché assumere lavoro residuo.
- AC2 User Story senza Subtask: chiedere sempre all'utente una durata indicativa per la singola sessione, anche se esiste uno storico di Story completate. Non inferire ore dagli Story Point. La previsione basata sullo storico è rimandata a un incremento successivo da definire e approvare.
- AC3 Associare la durata dichiarata solo all'attività per cui è stata chiesta; una proposta alternativa senza residuo attendibile richiede una nuova dichiarazione specifica. Valutare poi la compatibilità con lo slot. Anche per Task/Subtask senza stima o con stima esaurita, non inventare un residuo.
- AC4 Le indicazioni temporali di sessione non diventano automaticamente nuove stime di backlog, non modificano gli Story Point, non alterano la capacità dello Sprint e non sono usate come tempo effettivo.

### US07.3 — Accesso testuale, vocale e manuale
- AC1 Daily Focus accessibile dalla Kanban Sprint/home con controllo semplice per inserire la durata; l'assistente esistente resta apribile su richiesta. Nessuna chiamata AI in background o all'apertura.
- AC2 Richieste naturali (es. "Ho 45 minuti, cosa posso fare?") testuali o vocali tramite flussi esistenti; trascrizione correggibile prima dell'invio. L'AI può riconoscere intento e durata dichiarata, non decide ranking né inventa dati.
- AC3 Motore di selezione deterministico condiviso con modalità manuale/offline; la risposta è in italiano, leggibile e motivata. Non inviare più contesto o fare chiamate extra per il calcolo della proposta. Restano autenticazione, budget, autorizzazioni e validazione server/domino.

### US07.4 — Avvio, rifiuto e alternativa
- AC1 Azioni esplicite: Inizia/Prosegui attività, Proponi alternativa, Annulla. Rifiutare non produce scritture, costi aggiuntivi per ranking o cambi di rank; escludere le proposte già rifiutate nella ricerca corrente (ripartire esplicitamente o dopo cambiamento del contesto), mostrare una sola alternativa.
- AC2 Prima dell'avvio ricontrollare esistenza, stato, stime/rank pertinenti, appartenenza Sprint e WIP; se obsoleta, chiedere nuova conferma/proposta. Non avviare timer o includere attività prima della conferma.
- AC3 Attività fuori Sprint: confermare inclusione e cambio di stato atomicamente secondo ENH-001. In assenza di Sprint attivo chiedere creazione/attivazione; non crearne uno automaticamente.
- AC4 Cambio di attività In Progress richiede conferma esplicita, mantenere WIP globale 1 e timer/sessioni esistenti. Proseguire la stessa attività non apre una seconda sessione. Annullare lascia tutti i dati invariati.

### US07.5 — Daily Focus offline
- AC1 Inserire manualmente il tempo e ottenere la stessa selezione deterministica su snapshot locale disponibile. Segnalare offline/dati potenzialmente non aggiornati o storico insufficiente; non invocare API AI.
- AC2 Avvio confermato passa attraverso la coda idempotente esistente, incluso ENH-001; timer locale e sincronizzazione successiva. Dati mancanti, conflitti, Sprint non più valido e WIP concorrente non producono scritture silenziose o duplicazioni.
- AC3 Testare convergenza alla riconnessione su due dispositivi, senza perdere operazioni pendenti o modifiche precedenti.

### ENH-001 — Inclusione nello Sprint delle attività che cambiano stato (Issue #6)
- AC1 Ogni effettivo cambio di stato di un'attività esistente (Story, Task, Subtask: To Do, In Progress, Blocked, Done) richiede appartenenza allo Sprint attivo. Creazione in To Do, salvataggi senza transizione e modifiche di altri campi non richiedono inclusione. Se già nello Sprint, transizione normale.
- AC2 Altrimenti proporre esplicitamente inclusione + transizione; conferma = operazione atomica e idempotente, annullamento = nessuna scrittura. Non duplicare associazioni; se l'attività è un Subtask, includere soltanto quel figlio, non la Story o i suoi SP. Mostrare impatto sulla capacità senza modificare stime/priorità.
- AC3 Nessuno Sprint attivo: richiedere creazione/attivazione prima della transizione; nessun timer avviato nel frattempo.
- AC4 WIP globale 1: se altra attività in corso, preservare conferma di cambio e transizione atomica, timer avviato/ripreso solo in In Progress; pausa/stop in uscita. Una conferma non può autorizzare implicitamente un cambio WIP diverso da quello mostrato.
- AC5 Impedire chiusura Sprint o rimozione dallo Sprint di un'attività In Progress fino a esplicito cambio di stato/interruzione timer. Preservare storico e sessioni. Nessun timer chiuso automaticamente dalla richiesta di rimozione o chiusura.
- AC6 Legacy In Progress fuori Sprint: indicare attività e situazione, richiedere regolarizzazione esplicita, conservare tempi/sessioni esistenti, nessuna modifica automatica o retroattiva. Consentire inclusione nello Sprint attivo con conferma (senza avviare una seconda sessione); se manca lo Sprint, richiedere creazione/attivazione. Se si propone un percorso alternativo eccezionale di pausa fuori Sprint, non implementarlo senza approvazione PO: deroga non ancora definita al vincolo AC1. Non bloccare l'accesso ai dati storici.
- AC7 Applicare vincoli server-side alle scritture da UI, Kanban, editor, assistente, Daily Focus e offline/sync: non soltanto controlli UI. Associazione, transizione, eventuale switch e sessioni in transazione; al conflitto rilevare versioni/Sprint/WIP obsoleti, richiedere decisione esplicita, audit e retry idempotente. Preservare la riconciliazione multi-sessione.

### ENH-002 — Filtro attività (Issue #9)
- AC1 Filtro Tutte / User Story / Task, desktop e Android, disponibile offline. Non offrire filtro Subtask separato.
- AC2 Tutte mostra Story espandibili con figli e Task indipendenti; User Story solo Story con figli; Task solo Task indipendenti. Stato vuoto e possibilità di tornare a Tutte.
- AC3 Agisce sulla vista, non modifica dati, priorità, rank, stime, link o stato. Ordinamento di primo livello secondo ENH-003.

### ENH-003 — Gerarchia e riordinamento figli (Issue #8)
- AC1 In Tutte/User Story mostrare Story espandibili, Subtask indentati, numero dei figli e stato individuale; nessuna riga Subtask autonoma nelle sezioni priorità.
- AC2 Ordinare per priorità e rank soltanto Story e Task indipendenti; spostare la Story sposta visivamente tutti i figli indipendentemente dalla priorità dei singoli Subtask, senza modificare i loro valori memorizzati.
- AC3 Consentire riordinamento manuale dei Subtask all'interno della singola Story, indipendente dalla priorità; ordine persistente e sincronizzato, deterministico all'upgrade (ordine relativo esistente o creazione/id, documentare criterio). UI utilizzabile al tocco e desktop; impossibile trascinare/spostare implicitamente tra Story diverse.
- AC4 Conservare struttura parent, dati, stime, tempi, link ereditati, proprietà, versioni e conflitti; non duplicare record/ore/SP. Il riordino è indipendente dai rank Story/Task. Modifiche concorrenti richiedono riconciliazione coerente, senza perdere modifiche.
- AC5 Daily Focus considera l'ordine interno dei figli secondo US07.1, senza rendere la sequenza un vincolo di dipendenza obbligatorio.

### ENH-004 — Attività collegate in evidenza nella scheda KR (Issue #7)
- AC1 Posizionare Attività collegate subito sotto il campo Objective padre nella scheda KR, prima dei campi di misurazione.
- AC2 Mantenere selezione, Collega/Rimuovi, link multipli, storico, restrizioni di archiviazione e calcolo automatico. Se il KR non è ancora salvato, indicare disponibilità dei link dopo salvataggio.
- AC3 Layout scorrevole, coerente desktop e Android; nessuna modifica alle regole strategiche e di sincronizzazione.

### ENH-007 — Stima Task/Subtask in ore e minuti (Issue #14)
- Editor con ore e minuti interi chiari, stima facoltativa alla creazione, positiva se presente, senza arrotondamento ai quarti d'ora. Casi 50, 80 e 75 minuti; rifiutare input non valido.
- Salvare, riaprire, modificare, sincronizzare e mostrare i minuti esatti nel Product Backlog, scheda, Sprint, Daily Focus e assistente. Conservare `estimate_minutes` e i dati esistenti senza migrazione per il solo formato.
- L'assistente accetta durate esplicite in minuti/ore e non inventa stime; la proposta resta modificabile e richiede conferma. Validazione coerente UI, API, server e offline. Story Point e capacità Sprint non cambiano.
- Pianificazione manuale richiede stima secondo US03.3; l'inclusione tramite cambio stato ENH-001 mantiene l'eccezione senza inventare stime. Test su desktop, Android, reload e offline.

### ENH-008 — Selezione avanzata per lo Sprint (Issue #15)
- Dopo la validazione Preview, l'intera sezione di selezione è espandibile e chiusa di default, con intestazione e controllo chiari. Ricerca e selezioni restano conservate durante compressione e riapertura, anche su Android.
- Sostituire il select di aggiunta con lista responsive ricercabile: titolo, tipo, priorità, stato, stima, relazione Story/Subtask, ordinamento ENH-002/003. Story espandibili con figli; Task indipendenti distinti.
- Mostrare descrizione e Acceptance Criteria presenti, senza duplicarli o inventarli. Selezione multipla esplicita, anche al tocco, con riepilogo di attività, SP, minuti dei Task indipendenti e impatto capacità senza doppio conteggio dei Subtask.
- Segnalare le stime mancanti e aprire la scheda. Escludere archiviati/già presenti e rispettare In Progress; Story e Subtask possono essere scelti nella stessa operazione, con Story pianificata prima del figlio. Nessuna aggiunta manuale senza stima.
- Conferma prima di accodare; segnalare superamento capacità. Annullamento senza scritture. Le aggiunte multiple possono usare la coda idempotente esistente in ordine: mostrare esiti locali per attività e conflitti remoti per ID, interrompere al primo errore locale, mantenere selezionati solo i non riusciti e non ripetere i successi al retry. Nessun esito parziale silenzioso. RLS e sincronizzazione invariati.

### ENH-009 — Appartenenza allo Sprint dalla scheda (Issue #16)
- Per attività salvata mostrare appartenenza allo Sprint attivo e azioni Aggiungi/Rimuovi, con stato chiaro senza Sprint attivo, per attività nuova o archiviata.
- Usare le regole della pianificazione manuale, inclusi stima, Story/Subtask, capacità, duplicati e conferme; mostrare il dato mancante. La sola appartenenza non cambia stato, priorità, stima, timer, link OKR o storico. Rimozione In Progress bloccata e Story con Subtask pianificati protetta.
- Conservare il percorso ENH-001 per il cambio stato fuori Sprint, senza stima obbligatoria e senza inclusione implicita della Story padre. Desktop, Android e offline usano coda idempotente, conflitti e feedback visibile.

### BUG-008 — Durate indicative nell'intera ricerca Daily Focus (Issue #17)
- Conservare più durate indicative per ID attività solo nella ricerca corrente; nessun valore trasferito ad altri candidati, nessuna modifica a stime, SP o capacità.
- Con due Story Highest senza Subtask dichiarate entrambe oltre lo slot di 50 minuti e un Task Sprint compatibile, proporre il Task dopo due domande, senza ripeterle. Rispettare precedenza, priorità e tie-break.
- Le alternative escludono solo candidati rifiutati, conservano le altre durate e chiedono dati nuovi solo per candidati ignoti. Se non c'è compatibilità, proporre lavoro parziale secondo perimetro/priorità; se non resta nulla, messaggio chiaro. Cambiamento dello slot, nuova ricerca o dati rilevanti cambiati azzerano durate e scarti.
- Motore condiviso online/offline/assistente, senza scritture o chiamate AI aggiuntive per ranking, conferma/WIP/timer/sync invariati. Regressione unitaria ed E2E online/offline.

### BUG-009 — Conferma cambio attività In Progress (Issue #18)
- Con due Task già nello Sprint attivo, la Kanban chiede una conferma leggibile con i nomi di entrambi e le conseguenze prima di accodare il cambio. Annullare non cambia stato, timer, associazioni o coda; confermare ferma la sessione precedente, riporta la precedente attività a To Do e avvia quella nuova atomicamente, con WIP globale 1.
- Usare la stessa conferma affidabile per editor, Daily Focus e assistente; conservare la conferma di inclusione quando la destinazione è fuori Sprint. Online e offline usano il percorso versionato e la coda idempotente. Una conferma legata a un WIP diverso da quello attuale viene rifiutata; nessun doppio conteggio del tempo.
- Verificare annullamento, switch, timer/storico, riconnessione e conflitto obsoleto con test unitari, SQL/RLS ed E2E. Ripetere in Preview su desktop e Android reali prima di approvare la PR.

### TECH06.1 — Persistenza, sicurezza e integrità
- Migrazioni additive versionate successive alla 00009, solo se necessarie, mai riscrivere migrazioni già applicate; upgrade su dati esistenti e database vuoto. RLS/allowlist, ownership, privilegi minimi e protezione RPC, transazioni, invarianti WIP/Sprint/sessioni, versioni, audit e idempotenza. Test diretti di accesso anon/authenticated, account non autorizzato, isolamento tra owner e concorrenza.
- Regole e calcoli validati dal codice, non dal modello AI. Nessun segreto o dato personale in fixture.

### TECH06.2 — Offline e compatibilità
- Estendere snapshot/coda IndexedDB senza cancellare dati o operazioni pendenti; mantenere upgrade compatibile, conflitti espliciti, ricevute/retry, storico e riconciliazioni multi-sessione. Rollback sicuro se operazione composta fallisce. Test aggiornamento PWA con coda pendente.
- Nessun servizio a pagamento nuovo; mantieni budget e rate di configurazione esistenti; nessuna chiamata reale automatica, nemmeno per suggerimenti alternativi. UI responsive italiana con stati e priorità concordati in inglese.

### TECH06.3 — Verifiche e rilascio
- Lint, typecheck, unit test, suite SQL/RLS/concorrenza, E2E Playwright desktop/mobile con provider simulati, build PWA e Pages Functions. Aggiornare README con migrazioni, configurazione, test eseguiti, backup/ripristino e decisioni.
- Coprire selezione Sprint prima del backlog, WIP attivo, Task/Subtask con stima residua (incluso residuo ignoto), Story con/senza figli e senza inferenza dallo storico, durata indicativa legata alla singola attività anche dopo alternativa online/offline, ordine e priorità, assenza/ambiguità tempo, rifiuto/alternativa, parziale, nessun candidato, conferma/annulla e proposta obsoleta. Transizioni in tutti gli stati e canali, inclusione solo figlio, rollback equivalente, legacy, tentativo chiusura/rimozione In Progress; filtri, riordino e concorrenza offline, sezione KR e regressioni OKR. Test costi, permessi, nessuna scrittura prima della conferma.
- Manuale Preview isolata: backup/ripristino, applicazione migrazioni autorizzata, desktop/Android reali, modalità testuale e vocale con piccola prova a costo autorizzato, offline e conflitti su due dispositivi, controllo budget, RLS hosted, aggiornamento PWA a coda pendente. Documentare cosa non è verificato. Solo dopo approvazione PO: backup/ripristino produzione, migrazioni, merge, deploy e smoke test.

## Default tecnici proposti e da validare
- Decisione del Product Owner: nell'Incremento 6 la durata indicativa di una Story senza Subtask viene sempre dichiarata dall'utente per quella singola attività e sessione. Una previsione storica, inclusi metodo e criteri di sufficienza, richiede una specifica e approvazione in un incremento successivo.
- L'ordine interno iniziale dei figli è deterministico e non usa la priorità; l'ordine storico resta preservato se disponibile. Le scelte di layout, tie-break stabile, gestione vuoto e conservazione della ricerca corrente possono seguire i componenti esistenti, senza aggiungere nuove funzioni.
- Se un default modifica un requisito o introduce eccezioni ai vincoli, chiedere al Product Owner prima di implementare. Non estendere il perimetro per risolvere ambiguità.

## Definition of Done
Tutti gli AC verificati; suite automatiche superate con risultati documentati; Preview con Supabase isolato, desktop e Android reali, offline e aggiornamento PWA; approvazione Product Owner; rilascio autorizzato e smoke test in produzione. L'implementazione e i test simulati da soli non equivalgono a Done.
