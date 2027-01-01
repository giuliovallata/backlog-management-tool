# Product Backlog di sviluppo
Ordine di implementazione approvato a livello generale; dettaglio incrementi futuri da validare prima dello sviluppo.

| ID | User Story | Incremento |
|---|---|---|
| US01 | Accedere alla PWA personale in sicurezza | 1 |
| US02 | Creare, modificare, eliminare e ordinare attività | 1 |
| US03 | Pianificare Sprint e gestire Kanban | 2 |
| US04 | Registrare automaticamente il tempo | 2 |
| US05 | Lavorare offline e sincronizzare | 3 |
| US06 | Creare e modificare attività con AI testuale/vocale previa conferma | 4 |
| US07 | Ricevere una prossima attività compatibile con il tempo (Daily Focus online e offline) | 6 |
| US08 | Gestire visione, obiettivi annuali, OKR trimestrali e collegamenti strategici | 5 |
| ENH-001 | Includere nello Sprint attivo le attività esistenti che cambiano stato (Issue #6) | 6 |
| ENH-002 | Filtrare il Product Backlog per User Story/Task (Issue #9) | 6 |
| ENH-003 | Visualizzare e riordinare i Subtask sotto la rispettiva User Story (Issue #8) | 6 |
| ENH-004 | Evidenziare le attività collegate nella scheda KR (Issue #7) | 6 |
| ENH-007 | Stimare Task e Subtask al minuto con ore e minuti (Issue #14) | 6 |
| ENH-008 | Selezionare più attività da una lista strutturata per lo Sprint (Issue #15) | 6 |
| ENH-009 | Gestire l'appartenenza allo Sprint dalla scheda attività (Issue #16) | 6 |
| BUG-008 | Conservare le durate indicative per attività nell'intera ricerca Daily Focus (Issue #17) | 6 |
| BUG-009 | Confermare sempre il cambio dell'attività In Progress (Issue #18) | 6 |
| ENH-010 / US09 | Rendere compatte le schede Sprint e Product Backlog, trascinare la Kanban e mostrare gli Objective collegati (Issue #19) | 7 |
| ENH-011 / US10 | Collegare KR dalla scheda attività, aprire le schede Obiettivi e selezionare più attività nella scheda KR (Issue #21) | 8 |
| ENH-012 | Semplificare il selettore KR nella scheda attività e mostrare una label per ogni KR nelle anteprime (Issue #23) | 8 |
| US11 | Refinement manuale e assistito, Definition of Ready vincolante, riepilogo sessione e offline (Issue #24) | 9 |
| BUG-010 | Validazione whitespace e marcatori nella Definition of Ready (Issue #26) | 9 |
| US12 | Sprint Review obbligatoria, contributo strategico, adattamenti e carryover candidato (Issue #27) | 10 |
| US13 | Sprint Planning manuale/assistito, previsione SP, ripianificazione e piano iniziale immutabile (Issue #29) | 11 |
| US14 | Sprint Retrospective obbligatoria e azione di miglioramento verificabile (Issue #31) | 12 |

## Requisiti trasversali e successivi
- Backlog unico: Highest, High, Medium, Low, None; ordinamento esplicito anche a parità di priorità. User Story in SP, Task e Subtask in ore e minuti interi senza arrotondamento ai quarti d'ora; stima facoltativa all'inserimento, necessaria per pianificare manualmente. La transizione di stato ENH-001 può includere attività senza stima previa conferma, senza inventarne una; da Incremento 9 questa eccezione non vale per nuovi inserimenti di User Story, soggetti alla Definition of Ready. Acceptance Criteria verificabili, collegamenti opzionali agli OKR, Subtask associati alla User Story.
- Sprint settimanale configurabile; capacità in ore dichiarata ogni volta. Inizialmente l'utente determina SP pianificabili; poi previsione basata su ore effettive e SP completati, senza conversione fissa. Sottrarre ore dei task indipendenti; evitare doppio conteggio dei subtask. Proposta AI approvata dall'utente. Gestione imprevisti con rivalutazione capacità e proposta di rimozioni previa conferma.
- Stati To Do, In Progress, Blocked, Done; appartenenza allo Sprint distinta dallo stato. Da Incremento 6 ogni effettivo cambio di stato di un'attività esistente richiede Sprint attivo e appartenenza, con inclusione e cambio atomici previa conferma per attività fuori Sprint; nessuna inclusione per semplice creazione o modifica senza cambio di stato. WIP globale 1. In Progress avvia/riprende timer; uscita sospende/ferma; sessioni accumulate. Cambio attività richiede conferma visibile con attività corrente/destinazione e transizione atomica, anche quando entrambe sono già nello Sprint; una conferma obsoleta non autorizza lo switch. Aggregazione tempo subtask senza duplicazioni; correzione manuale da validare.
- Offline: operazioni manuali e timer locali, sincronizzazione al ritorno online; AI indisponibile offline. Conflitti rilevati, nessuna perdita silenziosa; WIP tra dispositivi offline richiede strategia esplicita.
- AI: acquisizione guidata, proposta User Story/AC/subtask/collegamenti, refinement continuo solo se rilevante (duplicati, obsolescenza, dimensione, dipendenze, criteri mancanti). Nessuna modifica autonoma. Daily Focus (dettaglio INCREMENT_06.md): attività corrente se presente, altrimenti una sola proposta eseguibile con precedenza Sprint, compatibilità temporale, priorità utente, migliore fit e rank; alternativa al rifiuto senza riordinare. Selezione deterministica anche offline con tempo dichiarato manualmente; AI testuale/vocale online. Per una Story senza Subtask l'utente dichiara sempre la durata indicativa della singola sessione, associata soltanto a quella attività; le durate dichiarate restano disponibili per tutta la ricerca e una nuova attività ignota richiede una propria durata, senza loop. La previsione storica delle Story è rinviata a un incremento successivo da approvare. Stime ufficiali, Story Point e capacità Sprint immutati; conferma esplicita per l'avvio e per l'inclusione nello Sprint.
- Incremento 9: Definition of Ready richiede descrizione non vuota, almeno un AC non vuoto e SP valido; non richiede Subtask. Blocco per ogni nuovo inserimento di Story non Ready, anche AI, Daily Focus, cambio stato, offline e API; Story già associate restano nello Sprint con avviso. Task/Subtask esclusi dal nuovo vincolo. Refinement nel Product Backlog, stime esclusivamente manuali, AI solo proposte individuali in bozza, salvataggio esplicito, riepilogo senza storico (INCREMENT_09.md).
## Requisiti strategici e successivi (dettaglio Incremento 5 in INCREMENT_05.md)
- Visione lungo termine > obiettivi annuali > Objective trimestrali > Key Results > attività collegate facoltativamente. KR con metrica, baseline, target, valore corrente; aggiornamento manuale o automatico da evidenze misurabili, non dal semplice completamento delle attività.
- Ricorrenze configurabili; proposte in planning, mai inserite automaticamente nello Sprint; possibilità di saltare/posticipare.
- Incremento 10 — Review obbligatoria per chiudere ogni Sprint Active: riepilogo deterministico, KR osservati, valutazione manuale del Goal con motivazione o Non definito, attività incomplete una alla volta (mantieni/rifinisci/archivia), stessa Story con AC/SP residui manuali, adattamenti confermati in bozza, candidati prossimo Planning senza inserimento automatico. Salvataggio/ripresa della bozza, finalizzazione atomica con snapshot pre-adattamenti, storico immutabile, AI facoltativa senza stime, offline e gestione conflitti (INCREMENT_10.md). Chiusura diretta non consentita; preservare Sprint storici, WIP/timer e DoR.
- Incremento 11 — Planning guidato con bozza offline, periodo 7 giorni modificabile, capacità ore/minuti dichiarata, Goal obbligatorio per nuove attivazioni, KR trimestrali, candidati carryover informativi, selezione di Story Ready e Task/Subtask secondo vincoli esistenti, riepilogo ed eccedenza confermabile. Previsione consultiva deterministica SP basata su storico affidabile (almeno 3 degli ultimi 4 campioni validi, mediana SP Done/tempo Story; riserva Task indipendenti, niente doppio conteggio, fallback manuale); non modifica stime. AI facoltativa, proposte e conferme in bozza. Attivazione atomica e snapshot iniziale, adattamenti confermati della capacità residua e confronto nella Review. Dettagli INCREMENT_11.md. La previsione della durata delle singole Story in Daily Focus resta fuori perimetro.
- Incremento 12 — Retrospective obbligatoria dopo Review e prima di nuova attivazione; compatibilità legacy, bozza manuale/offline, analisi deterministica di capacità, ore effettive, SP e imprevisti; tre domande qualitative una alla volta, AI facoltativa. Una sola azione di miglioramento corrente per owner, Task con problema, azione, risultato atteso, criterio verifica, candidato prossimo Planning senza inserimento automatico; valutazione manuale successiva efficace/parziale/inefficace/non valutabile, mantenimento o sostituzione esplicita, storico immutabile, finalizzazione atomica. Dettagli INCREMENT_12.md.
- Notifiche solo per eventi importanti; dashboard analisi e storico. Backup/esportazione da dettagliare.

## Stato e pianificazione
Incrementi 1–11 rilasciati e approvati: baseline 0.1.9 su main, merge PR #30 commit c342751, migrazioni fino a 00015, Issue #29 chiusa. Incremento 12 autorizzato (Issue #31), specifica INCREMENT_12.md, branch increment-12, candidata 0.2.0. Ricorrenze, notifiche, analytics e previsione storica della durata delle singole Story restano futuri.

## US15 — Consultazione delle schede

[Incremento 13](INCREMENT_13.md) · US15.1–7 in verifica. Restano da rifinire le seguenti proposte.

### US15.8 — Ritrovare un’attività senza perdere la gerarchia (High)

Come utente voglio cercare per testo e combinare i filtri, per ritrovare anche un Subtask di cui non ricordo la Story.

- **AC1** — La ricerca trova titolo e descrizione. Cercando “Preparare le domande” compare la Story espansa con il figlio evidenziato. I filtri per tipo restano Tutte, User Story e Task.
- **AC2** — Stato, Sprint attivo, scadenza e KR si possono combinare. Il conteggio indica le corrispondenze. Un comando azzera i filtri e ripristina ordine e gruppi. La ricerca funziona anche sui dati offline.

### US15.9 — Riconoscere scadenze e appartenenza allo Sprint (High)

Come utente voglio capire quali attività richiedono attenzione e quali sono già pianificate, direttamente dall’anteprima.

- **AC1** — Backlog e Kanban distinguono “Scade oggi”, “Scade domani” e “Scaduta da N giorni” con la data locale accessibile. Le attività Done non generano allarmi di ritardo.
- **AC2** — Il Backlog indica l’appartenenza allo Sprint attivo. Nella Kanban la colonna continua a indicare lo stato. I comandi di riordino inutilizzabili non sottraggono spazio al titolo e il riordino da tastiera rimane disponibile.

### US15.10 — Collegare i dati dalla scheda senza riaprirla (Medium)

Come utente voglio completare una nuova attività e consultarne i KR dalla stessa scheda, per evitare di ripercorrere il Backlog.

- **AC1** — “Salva e continua” crea una sola attività e mantiene il dettaglio aperto, rendendo disponibili le azioni Sprint e KR. Restano validi Definition of Ready, conferme e selezione dei soli KR collegabili nel trimestre corrente.
- **AC2** — I KR attivi precedono lo storico separato. Aprire un KR mostra Objective, valore, target e progresso. Tornando all’attività ritrovo la posizione e le modifiche. Aprire un collegamento non lo rimuove.

### US15.11 — Distinguere le modifiche locali e risolvere i conflitti (High)

Come utente voglio sapere quale scheda attende sincronizzazione e scegliere quale modifica conservare usando termini comprensibili.

- **AC1** — Le schede interessate mostrano “In attesa” o “Conflitto”. Dopo la sincronizzazione l’indicazione scompare. Il riepilogo globale resta disponibile.
- **AC2** — Per un conflitto sullo stesso campo leggo titolo dell’attività, nome del campo, originale, valore di questo dispositivo e valore sincronizzato. I riferimenti sono leggibili e i dati tecnici non sostituiscono le spiegazioni. Uscendo senza conferma il conflitto resta aperto. Un nuovo tentativo non duplica l’operazione.

### US15.12 — Passare tra Planning, Review e Retrospective senza confondere le bozze (Medium)

Come utente voglio riconoscere il percorso attivo e riprendere la bozza giusta senza rischiare di abbandonarne un’altra.

- **AC1** — Aprendo la Review durante un Planning in bozza resta visibile un solo percorso con il nome dello Sprint e i comandi relativi. Rientrando nel Planning ritrovo dati e passaggio precedente. Restano i vincoli di attivazione dopo la Retrospective.
- **AC2** — Nel Planning “Apri scheda” e “Rifinisci” portano alle rispettive viste. Le Story non Ready mostrano i requisiti mancanti. La selezione aggiorna i totali di SP e tempo separatamente e non espone il rank tecnico.

### US15.13 — Distinguere lo stato alla chiusura da quello attuale (High)

Come utente voglio leggere le attività dello Sprint concluso nel loro contesto storico, per sapere cosa avevo effettivamente consegnato.

- **AC1** — La scheda storica si apre in sola lettura, con Sprint e data di chiusura. Non presenta istruzioni di trascinamento o modifica. I dati non salvati alla chiusura sono indicati come non disponibili.
- **AC2** — Dopo la modifica di una Story riportata nel Backlog, lo storico continua a mostrare i dati conservati alla chiusura. “Apri attività attuale” è un’azione separata e compare solo se la scheda è ancora accessibile.
