# Incremento 8 — User Experience strategica (ENH-011 e ENH-012, Issue #21 e #23)

## Sprint Goal e baseline
Rendere immediato il collegamento tra attività operative e obiettivi strategici, uniformando Backlog, Sprint e Obiettivi. Baseline 0.1.4 su `main`; prima candidata 0.1.5, nuova versione candidata 0.1.6 su `increment-08`, PR Draft #22 verso `main`. Nessun merge, deployment, migrazione remota o chiamata AI a pagamento durante lo sviluppo.

## Development Backlog e Acceptance Criteria

### US10.1 — Collegamento diretto ai Key Result
- La scheda di un'attività salvata mostra un selettore dei soli KR non archiviati del trimestre corrente, con il nome dell'Objective padre. I KR collegati non sono selezionabili di nuovo. Più KR possono essere selezionati e confermati insieme; annullare la selezione o la conferma non accoda operazioni.
- I collegamenti attivi e rimossi, anche di trimestri precedenti, restano consultabili con date e stato. La rimozione richiede conferma e conserva lo storico. Attività e KR archiviati restano in sola lettura secondo le regole esistenti.
- I Subtask mostrano i link ereditati dalla Story in sola lettura; i link diretti ai Subtask restano vietati. Il calcolo automatico usa gli eventi dopo il collegamento e le regole temporali già approvate. Tipo, priorità, stato, stime, timer e capacità non cambiano.

### US10.2 — Schede strategiche
- Visione, obiettivi annuali, Objective e KR aprono il dettaglio dal contenuto della scheda con clic, tocco e tastiera. Il pulsante Apri separato scompare.
- Il controllo di espansione resta indipendente dal dettaglio. Gerarchia, progresso, copertura, indicatori, avvisi e archivio restano visibili e funzionanti. Layout coerente con le schede dell'Incremento 7 su desktop e Android.

### US10.3 — Selezione avanzata delle attività collegate
- Nel dettaglio KR la selezione usa schede ricercabili con titolo, tipo, priorità, stato, stima e parentela Story/Subtask. Descrizione e Acceptance Criteria presenti sono espandibili. I Subtask sono visibili sotto la Story e mostrano l'ereditarietà, senza checkbox di link diretto.
- Story e Task non archiviati possono essere selezionati insieme. Il riepilogo consente conferma o annullamento senza scritture implicite; le attività già collegate sono indicate e disabilitate. I link precedenti e rimossi restano leggibili.
- Le aggiunte multiple usano la coda idempotente esistente in ordine. Un errore interrompe il resto, segnala quante operazioni sono già accodate e conserva la selezione non completata. Conflitti remoti, proprietà e RLS restano gestiti dal flusso esistente.

### TECH-009 — Qualità e regressioni
- Compatibilità con Incrementi 1–7, desktop, Android e offline. Test di filtro trimestrale, gerarchia, link multipli, annullamento, storico, ereditarietà, calcolo automatico, sincronizzazione e conflitti.
- Lint, typecheck, unit test, suite SQL/RLS e concorrenza, E2E con API simulate, build PWA e Pages Functions. Nessuna nuova migrazione database o modifica IndexedDB necessaria. Se emergesse una necessità di migrazione, richiedere approvazione prima di introdurla.

### ENH-012 — Selettore KR essenziale e label dei Key Result
- Nella scheda Story/Task il selettore mostra soltanto i KR non archiviati, non ancora collegati e del trimestre corrente, con il solo nome dell'Objective come contesto sintetico. Nessuna gerarchia di attività o elenco delle attività collegate compare nel selettore. Link esistenti, storico e rimozione sono consultabili in una sezione separata. Selezione multipla, conferma e annullamento restano invariati. Il selettore avanzato delle attività nella scheda KR resta invariato.
- Le anteprime nel Product Backlog e nella Kanban mostrano una label per ogni KR collegato attivo, anche quando due KR appartengono allo stesso Objective o hanno lo stesso titolo. La deduplica avviene solo per ID KR. Subtask ereditano le stesse label della Story. Link rimossi o KR/Objective archiviati non producono label; i dati storici e il progresso automatico non cambiano.
- Verificare desktop e Android, link multipli, annullamento, rimozione, offline e riconnessione. Nessuna modifica a WIP, timer, RLS, schema o calcoli strategici.

## Decisioni tecniche
- Il trimestre corrente è calcolato in UTC, come i periodi strategici esistenti. Il riferimento al quadrimestre nella Issue #21 è stato risolto dalla specifica approvata del Product Owner: resta il trimestre, senza cambiamento del modello.
- Il selettore dei nuovi link è limitato al trimestre corrente. Lo storico mostra anche link rimossi, KR archiviati o di periodi passati; un link attivo precedente può essere rimosso se le regole esistenti lo consentono.
- Ogni collegamento confermato è una operazione della coda esistente; il riepilogo segnala esplicitamente eventuali aggiunte parziali. Nessun nuovo endpoint, privilegio o percorso di scrittura viene introdotto.
- ENH-012 modifica solo la presentazione: il selettore mostra i nuovi KR disponibili, mentre i link già attivi o storici restano nel dettaglio espandibile. Le label mostrano il titolo del KR, con anno e trimestre nel tooltip; ordinamento deterministico per periodo, Objective padre, titolo e ID KR.

## Definition of Done e validazione
Gli AC sono coperti da codice e test, con risultati riportati nel README. Verifica manuale in Preview isolata su desktop e Android reali, incluso offline, sincronizzazione, conflitto su due dispositivi, aggiornamento PWA con coda pendente e approvazione del Product Owner. La checklist unica è nel README. Nessuna modifica alla produzione è autorizzata da questa PR.

Verifica locale della 0.1.6: lint e typecheck superati; 81 test unitari, suite SQL/RLS e concorrenza, 58 scenari E2E con API simulate, build PWA e Pages Functions superati. I test ENH-012 coprono KR multipli dello stesso Objective, deduplica per ID, selettore essenziale, storico, ereditarietà, Android e sincronizzazione offline. Nessuna migrazione introdotta.
