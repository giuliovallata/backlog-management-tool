# Incremento 11 — Sprint Planning (US13, Issue #29)

## Sprint Goal e baseline
Consentire all'utente di pianificare uno Sprint sostenibile, coerente con gli obiettivi strategici, le priorità del Product Backlog e il tempo effettivamente disponibile, scegliendo e confermando il piano manualmente o con assistenza AI.

Requisiti 1–16 confermati dal Product Owner il 31/12/2026. Baseline 0.1.8: Incremento 10 approvato e rilasciato, PR #28 merge 895139fc31e9e7d7fe7b76fe9147c559a8db1469, migrazioni fino a 00014. Branch increment-11; candidata 0.1.9. Le regole tecniche di dettaglio qui esplicitate sono scelte attuative da rendere verificabili; segnalare eventuali incompatibilità con la baseline senza aggirare i vincoli.

## Development Backlog e Acceptance Criteria

### US13.1 — Accesso, periodo e sessione Planning (Highest)
Come utente voglio preparare il prossimo Sprint con un percorso guidato, interrompibile, senza attivarlo prima di essere pronto.
- AC1: pulsante Sprint Planning nella sezione Sprint, senza nuova voce di navigazione; schermata responsive desktop/Android, con passaggi capacità, strategia, Goal, selezione, sostenibilità e conferma.
- AC2: periodo di sette giorni di default nel fuso dell'utente, modificabile con date coerenti, senza sovrapposizioni incompatibili con i vincoli esistenti. Non chiudere automaticamente lo Sprint attivo; prima di una nuova attivazione richiedere la Review del precedente se ancora attivo.
- AC3: bozza persistente per utente, riprendibile dopo uscita, riavvio PWA e sincronizzazione su un altro dispositivo; annullamento/abbandono esplicito senza cambiare Sprint attivo, attività, timer, KR o backlog. Riutilizzare le semantiche Draft esistenti, preservare i Draft ereditati, senza cancellazioni implicite.
- AC4: il percorso manuale è disponibile offline; bozze, selezioni e scelte sono versionate, visibili come locali/pendenti e sincronizzabili. Nessuna attivazione remota prima della conferma finale.
- AC5: se attività, periodi, stime, Ready, strategia o Sprint attivo rilevanti cambiano durante la preparazione, aggiornare il riepilogo, segnalare le modifiche e richiedere nuova conferma. Nessuna sovrascrittura silenziosa.

### US13.2 — Capacità disponibile e obiettivo (Highest)
Come utente voglio dichiarare il tempo disponibile e definire l'intento da perseguire.
- AC1: dichiarazione manuale della capacità totale in ore e minuti interi, senza arrotondamento ai quarti d'ora; validare valori e mantenere compatibilità con capacità storiche e vincoli esistenti. Nessuna deduzione automatica da calendario o tempo tracciato.
- AC2: visualizzare i KR attivi del trimestre corrente, raggruppati per Objective, con progresso e attività contribuenti, rispettando le regole strategiche e di proprietà; nessuna modifica automatica dei KR.
- AC3: Sprint Goal non vuoto obbligatorio per ogni nuova attivazione (rifiutare whitespace), modificabile prima della conferma. AI può proporre testo, utente conferma. Non riscrivere o bloccare retroattivamente Sprint Active/Closed legacy privi di Goal; la Review continua a supportare Non definito.
- AC4: l'utente può modificare capacità e Goal nella bozza; aggiornare immediatamente i riepiloghi e richiedere conferma del piano aggiornato.

### US13.3 — Previsione della capacità SP (High)
Come utente voglio stimare quanti Story Point potrei pianificare sulla base di evidenze, mantenendo la decisione manuale.
- AC1: separare ore/minuti disponibili, minuti pianificati dei Task indipendenti e SP pianificabili delle sole Story. Sottrarre dall'orizzonte temporale la somma delle stime dei Task indipendenti selezionati; non sottrarre anche Subtask già compresi nella Story. Mostrare separatamente stime Subtask e loro eventuale assenza, senza sommarle agli SP. Nessuna conversione fissa SP/ora.
- AC2: previsione deterministica e consultiva, mai generata dall'AI: usare fino ai quattro Sprint Closed più recenti con snapshot/evidenze storiche affidabili e comparabili; minimo tre campioni validi. Per ogni campione usare SP effettivamente Done (nessun credito parziale) divisi per tempo effettivo attribuibile alle Story (incluse quelle incomplete e i loro Subtask, contando ogni sessione una volta). Escludere campioni con tempo Story assente/non verificabile o incoerente; lo zero SP con tempo valido conta come evidenza. Non ricostruire risultati da stime/attività correnti modificate. Se indisponibile l'attribuzione affidabile, non inventare valori.
- AC3: usare mediana dei tassi individuali, moltiplicata per max(0, capacità dichiarata meno Task indipendenti stimati); visualizzare campioni, periodo, criterio, suggerimento arrotondato per difetto in unità SP compatibili con le regole correnti. Un Task senza stima rende la previsione incompleta: segnalare e non presentarla come affidabile. Mostrare chiaramente natura indicativa, anche con mediana zero.
- AC4: capacità SP dichiarata/confermata manualmente, anche diversa dal suggerimento. In assenza di dati sufficienti o su rifiuto, consentire valore manuale senza blocco del percorso; la previsione e i valori effettivi non modificano le stime ufficiali delle singole attività. Offline usare solo dati storici disponibili localmente, altrimenti fallback manuale. Daily Focus non cambia la regola di durata indicativa dichiarata dall'utente.

### US13.4 — Selezione, priorità, Ready e carryover (Highest)
Come utente voglio selezionare consapevolmente il lavoro dello Sprint.
- AC1: mostrare attività non completate/non archiviate del proprietario, con schede compatte, ricerca, filtro Story/Task, priorità e rank esistenti, figli sotto la Story nell'ordine stabilito, KR label distinte, stato, stime, descrizione e AC espandibili. Selezione multipla, esclusione dei duplicati e anteprima.
- AC2: evidenziare i candidati carryover della Review con Sprint di provenienza; nessuna preselezione o inclusione automatica, nessuna modifica implicita di priorità. Rispettare la semantica di rimozione dell'indicatore già implementata.
- AC3: Story non Ready visibili con motivi e accesso al Refinement, ma non selezionabili per un nuovo inserimento; ricontrollare Ready server-side alla conferma sia online sia replay offline e API. Conservare le associazioni legacy già presenti anche se non Ready, con avviso.
- AC4: Task/Subtask esclusi dal vincolo DoR, ma la pianificazione manuale mantiene i vincoli di stima già esistenti. Se manca stima indicare che serve inserirla manualmente; non inventare stime. Conservare le eccezioni ENH-001 per cambio stato esplicito previste dalla baseline, senza permettere bypass della DoR. Rispettare gerarchia e semantica di appartenenza esistenti; non associare figli o genitori implicitamente oltre le regole già approvate.
- AC5: nessuna scrittura sul backlog, cambio stato né timer a fronte della sola selezione in bozza o annullamento.

### US13.5 — Assistente integrato e sostenibilità (High)
Come utente voglio ricevere suggerimenti e capire il carico prima di confermare.
- AC1: assistente conversazionale facoltativo integrato nella schermata, con contesto server-side autorizzato (Goal, capacità dichiarate, KR, priorità/rank, candidati, Ready e stime); proporre Goal e selezione motivata delle attività compatibili, mai attività non Ready o non autorizzate.
- AC2: suggerimenti in italiano, leggibili e modificabili, accettabili/rifiutabili singolarmente; nessuna scrittura autonoma, né modifica automatica di priorità, stime, Goal, KR o stati. Le proposte accettate restano in bozza fino alla conferma finale; mantenere budget/contabilizzazione/allowlist già esistenti e AI_ENABLED=false come default. Offline, API indisponibile, risposta invalida o budget esaurito: percorso manuale intatto.
- AC3: riepilogo in tempo reale con periodo, Goal, capacità disponibile, minuti stimati dei Task indipendenti, eventuali stime mancanti, capacità SP dichiarata, SP selezionati, stime Subtask separate, KR e candidati. Non convertire gli SP in ore di lavoro garantite.
- AC4: distinguere superamento della capacità temporale determinabile dai Task indipendenti e superamento del target SP; avviso chiaro con valori, possibilità di correggere o confermare esplicitamente l'eccedenza. Conferma riferita al piano esatto, invalidata da cambi successivi. Non indebolire vincoli di proprietà, Ready, dati validi, singolo Sprint attivo o WIP.
- AC5: annullare una proposta o il piano non crea scritture sulle attività.

### US13.6 — Conferma e attivazione atomica (Highest)
Come utente voglio attivare il piano che ho approvato, in modo affidabile.
- AC1: riepilogo finale e conferma esplicita, anche avvisi di eccedenza se applicabili; una sola transazione valida autorizzazione, Goal, date/capacità, Ready, attività e assenza di altro Sprint Active, salva piano iniziale e associazioni e attiva lo Sprint. Nessuna modifica involontaria a stato o timer; nessun avvio automatico della prima attività.
- AC2: nuove attivazioni richiedono le stesse regole lato server, anche vecchie RPC, API dirette, vecchi client e replay; impedire attivazione senza Goal o snapshot e associazione non Ready. Preservare eventuali vecchie bozze non scelte e il flusso di scelta tra Sprint concorrenti già approvato, senza perdere proposte: non attivare due Sprint né svuotare automaticamente il perdente.
- AC3: retry idempotente con ricevuta; due dispositivi, risposta persa, errore intermedio o concorrenza non generano doppie attivazioni/associazioni/snapshot o effetti parziali. In presenza di conflitto, conservare bozza e richiedere scelta e/o nuova conferma; operazioni indipendenti possono continuare.
- AC4: conferma offline chiaramente distinta dalla sincronizzazione remota; validare nuovamente tutti gli invarianti lato server; non dichiarare l'attivazione remota riuscita se in attesa o in conflitto.
- AC5: dopo successo mostrare Sprint, piano e Kanban esistenti; mantenere WIP globale 1, timer, cambio attività con conferma e altre regole pregresse.

### US13.7 — Imprevisti e ripianificazione (High)
Come utente voglio adattare il piano durante lo Sprint senza perdere memoria delle scelte iniziali.
- AC1: nello Sprint attivo consentire rivalutazione manuale della capacità residua (tempo disponibile da ora), distinta dalla capacità iniziale e dal tempo già tracciato; mostrare differenza, lavoro residuo e limiti del calcolo, senza dedurre il residuo in SP da percentuali o tempo.
- AC2: proporre rimozioni/modifiche dell'appartenenza coerenti con priorità, Goal, KR e capacità, deterministiche o assistite; utente può modificare, rifiutare o confermare esplicitamente ciascun adattamento. Nessuno spostamento automatico, nessuna archiviazione automatica: attività rimosse restano nel backlog con contenuti e storico. Non rimuovere attività in corso con sessione attiva aggirando il flusso di stop/cambio stato esistente.
- AC3: preservare le normali azioni manuali di inclusione/rimozione e cambio stato della baseline (DoR/WIP/timer sempre validi). Nuove associazioni Story richiedono Ready; niente override di sicurezza per imprevisti. Le modifiche confermate usano transazione/versioni/ricevute secondo la coda esistente; conflitti espliciti online/offline.
- AC4: registrare data, capacità precedente e nuova residua, modifiche confermate e provenienza per consultazione nella Review; nessuna riscrittura dello snapshot originario. Nessuna modifica automatica dello Sprint Goal o KR.

### US13.8 — Piano iniziale e storico nella Review (Highest)
Come utente voglio confrontare quanto pianificato con ciò che è stato effettivamente consegnato.
- AC1: al momento dell'attivazione congelare snapshot iniziale immutabile: Goal, periodo, capacità temporale e SP dichiarati, attività/gerarchia, stime, AC e link strategici osservati, eventuale previsione e fonte/avviso confermato; acquisire dal server dopo la validazione.
- AC2: nella Review distinguere chiaramente baseline iniziale, composizione finale, aggiunte/rimozioni, adattamenti di capacità, SP iniziali, SP finali pianificati e SP Done, capacità iniziale e tempo effettivo. Non alterare la semantica del conteggio SP Done o le metriche storiche dell'Incremento 10; snapshot di Review resta immutabile.
- AC3: Sprint precedenti senza snapshot mostrano “Piano iniziale non disponibile”, senza backfill inferito o alterazione dei dati storici. Conservare storico anche dopo modifiche/archivi del backlog; distinguere stime iniziali dalle stime residue.
- AC4: consultazione responsive, leggibile e accessibile, dati autorizzati per proprietario e calcoli deterministici.

### TECH-012 — Integrità, migrazioni e regressioni (Highest)
- Migrazione additiva 20260101000015_sprint_planning.sql (eventuali ulteriori migrazioni additive solo se motivate); non modificare 00001–00014. Conservare Sprint storici, Draft preesistenti, link, sessioni, metriche, audit, ricevute, OKR. RLS su ogni nuova tabella, permessi minimi, protezioni RPC e trigger, nessun accesso cross-owner; nessun segreto server nel client.
- Testare upgrade da 00014 su PostgreSQL isolato, backup/ripristino, migrazioni fresh/legacy, autorizzazioni anon/authenticated/secondo proprietario, bypass diretti e RPC legacy, concorrenza attivazione/Review/Ready, atomicità, idempotenza, replay offline e conflitti. Testare previsione con zero SP, dati insufficienti, tempo zero/non verificabile, indipendenti esclusi dal tempo Story, Subtask deduplicati, eccedenze e aggiornamenti durante bozza.
- Test unitari e E2E per tutti i flussi, desktop e viewport Android, accessibilità tastiera/touch, conferme, regressioni Daily Focus/Refinement/Review/Kanban/WIP/timer/OKR/AI/budget. PWA update con coda pendente; nessuna cancellazione IndexedDB. Nessun provider reale nei test.
- Versione visibile 0.1.9; README aggiornato con algoritmo e limiti, backup/upgrade/rollback, configurazione, test e checklist unica per Preview reale (Android, due dispositivi, RLS/PostgREST, PWA update reale, AI reale solo previa autorizzazione). Lint, typecheck, unit, SQL/RLS/RPC/concorrenza, E2E, build PWA e Pages Functions obbligatori.
- Dopo test superati pubblicare branch e PR Draft verso main; niente merge, migrazioni/attivazioni ambienti remoti, chiamate AI a pagamento o modifica produzione. Dichiarare risultati effettivi e limiti. Approvazione PO e rilascio sono passaggi separati.

## Fuori perimetro
Retrospective (Incremento 12), ricorrenze, notifiche, analytics generali, forecast della durata della singola Story in Daily Focus, modifiche ai budget e servizi, integrazioni calendario. Nessuna nuova conversione fissa SP/tempo.
