# Incremento 12 — Sprint Retrospective (US14, Issue #31)

## Sprint Goal e baseline
Trasformare le evidenze dello Sprint concluso in azioni concrete di miglioramento, verificandone l'efficacia negli Sprint successivi. Requisiti 1–16 approvati dal Product Owner.
Baseline 0.1.9, Incremento 11 rilasciato, PR #30 merge c342751efd2c6cd46c91964f08687455d51f3ca5, migrazioni fino a 00015. Branch increment-12, candidata 0.2.0. PR Draft verso main solo dopo verifiche; niente modifiche remote, merge o chiamate AI a pagamento.

## User Story e Acceptance Criteria

### US14.1 — Accesso, sequenza e bozza (Highest)
Come utente voglio riflettere sullo Sprint appena concluso prima di attivare il successivo.
- AC1: pulsante Sprint Retrospective nella sezione Sprint/Review conclusa, senza nuova voce di navigazione; accesso al più recente Sprint Closed con Review finalizzata, storico consultabile. Non avviare Retro di Sprint Active o Draft, non riaprire lo Sprint chiuso.
- AC2: sequenza Review → Retro → Planning; la Retro è obbligatoria prima della nuova attivazione dopo una Review finalizzata. Consentire preparazione di un Planning in bozza ma bloccare attivazione finché la Retro obbligatoria non è completata, con messaggio e collegamento alla Retro. Primo Sprint senza predecessore e Sprint storici non soggetti alla nuova regola non bloccano. Per compatibilità, il vincolo si applica alle Review finalizzate dall'installazione di 00016 in poi; se l'ultima Review preesistente è disponibile e non c'è uno Sprint Active, offrirne Retro facoltativa, senza fabbricare Retro legacy. Non invalidare Sprint già Active/Closed o bozze concorrenti.
- AC3: una sola bozza persistente per Sprint/owner, riprendibile dopo uscita, chiusura app, riavvio e sincronizzazione; abbandono esplicito senza effetti operativi. Permettere correzione di ogni risposta/azione prima della conferma finale.
- AC4: flusso responsive desktop/Android, avanzamento chiaro, offline manuale disponibile. Salvataggi versione/idempotenza; conflitti espliciti, nessuna perdita silenziosa e nessuna falsa conferma remota. Se Review, stato dell'azione precedente o dati pertinenti cambiano, mostrare differenze e richiedere nuova conferma.

### US14.2 — Ispezione quantitativa (Highest)
Come utente voglio riflettere partendo dalle evidenze dello Sprint, non da supposizioni.
- AC1: mostrare periodo, Goal ed esito, capacità iniziale e residua dichiarata se disponibile, tempo effettivo, SP pianificati iniziali/finali e completati, attività Done/non Done, adattamenti/impedimenti osservabili dalla Review e ripianificazioni. Usare snapshot immutabili delle Review e Planning, non ricostruire risultati da attività correnti.
- AC2: separare SP, minuti Task, minuti Story/Subtask senza doppio conteggio, nessun credito parziale SP, nessuna conversione fissa e nessuna attribuzione causale inventata. Dati mancanti, Sprint vuoti o legacy senza piano: mostrarli come tali.
- AC3: mostrare imprevisti registrati (ripianificazioni e variazioni osservabili) e consentire annotazioni qualitative manuali su imprevisti non registrati; non dedurre motivi da metriche. Conservare evidenze e fonti nello storico della Retro; nessuna modifica a metriche, Goal, KR o sessioni.

### US14.3 — Riflessione qualitativa guidata (Highest)
Come utente voglio analizzare il modo in cui ho lavorato, con un dialogo semplice.
- AC1: tre domande una alla volta, nell'ordine: “Che cosa ha funzionato bene?”, “Che cosa non ha funzionato?”, “Che cosa voglio migliorare nel prossimo Sprint?”. Risposte manuali editabili, salvataggio in bozza, navigazione indietro/avanti, riepilogo. Richiedere risposta esplicita per ognuna, consentendo dichiarare “Nessun elemento da segnalare” senza testo inventato.
- AC2: AI facoltativa integrata, online e senza bloccare il percorso manuale. Può porre domande di approfondimento e proporre un'azione concreta, leggibile e modificabile, senza attribuire emozioni, motivazioni o risultati non dichiarati. Utente sceglie, modifica o rifiuta; nessuna scrittura autonoma, né stima, priorità, stato o esito efficacia impostato dal modello.
- AC3: autorizzazione lato server, contesto solo del proprietario, allowlist, budget e contabilizzazione esistenti, AI_ENABLED=false default; nessuna chiamata offline e fallback manuale per errori, quota o risposte invalide. Test con API simulate.

### US14.4 — Verifica dell'azione precedente (Highest)
Come utente voglio capire se il miglioramento proposto nella Retro precedente abbia funzionato.
- AC1: mostrare l'azione di miglioramento ancora da verificare, problema, azione, risultato atteso, criterio, Sprint d'origine, stato Task ed evidenze disponibili. Se nessuna azione precedente, indicarlo; non bloccare.
- AC2: valutazione manuale esplicita Efficace, Parzialmente efficace, Inefficace, Non ancora valutabile con motivazione/evidenza manuale. Done del Task non implica efficacia; AI non decide. Conservare ogni verifica storica anche se il Task cambia in seguito.
- AC3: se efficace, proporre chiusura del ciclo di miglioramento previa conferma; altrimenti scegliere mantenere l'azione e verificarla dopo, oppure concludere/sostituire esplicitamente con un nuovo miglioramento. Se non ancora valutabile mantenere aperta o dichiarare esplicitamente sostituzione motivata. Una sola azione di miglioramento corrente per owner; non creare automaticamente una seconda. Il Task precedente mantiene ID/storico e stato salvo esplicita azione attraverso flussi già autorizzati, nessun automatismo Done/archivio. Una sostituzione termina il ruolo di miglioramento corrente del precedente senza cancellarlo.
- AC4: distinguere risultato della valutazione, stato del Task e fine del ciclo. Verifica e scelta registrate in bozza e applicate soltanto con finalizzazione atomica.

### US14.5 — Definizione del miglioramento (Highest)
Come utente voglio trasformare la riflessione in un unico Task concreto e verificabile.
- AC1: scheda leggibile con problema, azione/titolo, risultato atteso e criterio di verifica non vuoti (rifiutare whitespace), modificabili manualmente; AI può proporre, non salvare. Stima in minuti e priorità manuali secondo regole correnti, stima facoltativa in creazione e necessaria per il Planning. Nessuna stima/assegnazione arbitraria.
- AC2: se una precedente azione resta corrente, riutilizzarla; altrimenti consentire nuova azione o scelta esplicita motivata di non introdurre un miglioramento quando non emerge un'azione utile. Non forzare Task fittizi. Una Retro può finalizzarsi senza nuovo Task solo con scelta esplicita, mantenendo eventuale azione corrente.
- AC3: la conferma individuale rimane bozza; nuovo Task indipendente creato una sola volta nel Product Backlog, To Do, al completamento della Retro. Evidenziare con label “Miglioramento Retro” e origine nello Sprint, renderlo candidato nel prossimo Planning con dettagli e filtro/indicatore chiaro, senza preselezione o inclusione automatica. Se già pianificato, non duplicare associazione; storico consultabile. Conservare regole DoR, WIP, timer, stime e ordinamento.
- AC4: annullamento/rifiuto non modifica Task, KR, Sprint, priorità, timer o associazioni. Se si modifica un Task corrente usare i normali controlli di versione e proprietà; non riscrivere gli snapshot originari.

### US14.6 — Finalizzazione e protezione del nuovo Sprint (Highest)
Come utente voglio concludere la Retro e poter attivare il nuovo Sprint in modo affidabile.
- AC1: riepilogo delle evidenze, risposte, verifica precedente, decisione e azione; conferma esplicita finale. Salvataggio atomico di snapshot, valutazione e azione/Task, eliminazione o chiusura bozza, ricevuta idempotente. Se un'operazione fallisce nessuna scrittura parziale.
- AC2: server valida Review finalizzata, proprietà/allowlist, versione bozza, risposta esplicita a tutte le domande, verifica se esiste precedente, unicità attiva e criterio di verifica. RLS a permessi minimi, protezione contro scritture dirette e RPC legacy. No bypass dell'obbligo Retro attraverso planning_activate, API, offline replay, vecchi client o attivazione concorrente; non allentare guardie Review/Planning/Ready.
- AC3: finalizzazione offline è locale/pendente, non conclamata remota; il replay della successiva attivazione non può superare Retro non sincronizzata/respinta. Rilevare conflitti tra due dispositivi, doppia finalizzazione, attivazione concorrente, risposta persa, azione modificata/archiviata; preservare bozza e richiedere conferma nuova, nessun Task duplicato. Operazioni indipendenti possono continuare secondo coda esistente.
- AC4: dopo conferma remota, accesso al Planning senza automatico avvio dello Sprint. Non cambiare Goal, KR, Review o dati storici.

### US14.7 — Storico e continuità del ciclo (High)
Come utente voglio poter consultare gli apprendimenti e i risultati del miglioramento.
- AC1: nello storico Sprint mostrare Retro, metriche/evidenze congelate, tre risposte, eventuali imprevisti, verifica dell'azione precedente e azione confermata con origine e criterio. Mostrare anche evoluzione delle valutazioni successive senza riscrivere le Retro precedenti.
- AC2: Sprint legacy senza Retro: “Retrospective non disponibile”, senza dati fittizi o alterazione dei risultati precedenti. Reopen/edit della Retro finalizzata non previsto; lo Sprint seguente registra nuove evidenze.
- AC3: uso desktop/mobile accessibile, dettagli espandibili in stile schede esistenti, nessun JSON tecnico; rispetto proprietà e privacy.

### TECH-013 — Migrazione, sicurezza e regressioni (Highest)
- Migrazione additiva 20260101000016_sprint_retrospective.sql; non modificare 00001–00015. RLS ogni nuova tabella, permessi minimi, RPC protette e guardie contro bypass, vincolo DB di una sola azione corrente per owner, idempotenza e versioni. Conservare dati/bozze legacy, Review, Planning, storico, timer, audit, ricevute, OKR e code IndexedDB. Nessuna modifica remota in sviluppo.
- Test isolati fresh/upgrade 00015, backup/ripristino, SQL/RLS/RPC (anon, fuori allowlist, due owner, vecchi client), concorrenza finalizzazioni/attivazioni, rollback, idempotenza, offline, conflitti, lifecycle azione precedente. Non consentire bypass per Sprint senza Goal o Story non Ready; Review e Planning invariati.
- Unit/E2E per tutta la checklist, regressioni Dashboard strategica, Kanban, WIP/timer, ciclo Review→Retro→Planning, Daily Focus, Refinement, AI e budget. Test PWA update con coda pendente; Android viewport, accessibilità tastiera/touch. Nessun provider AI reale nei test.
- Versione 0.2.0, README con configurazione, decisioni, upgrade/backup/ripristino, checklist unica per Preview: Android reale, due dispositivi, RLS/PostgREST, PWA update reale, AI reale solo previa autorizzazione. Lint, typecheck, unit, SQL/RLS/RPC/concorrenza, E2E e build PWA/Pages Functions obbligatori.
- Dopo verifiche superate, pubblicare commit e PR Draft verso main, riportando risultati effettivi e limiti. Nessun merge, modifica ambienti remoti, migrazioni remote o chiamata AI a pagamento. Validazione Preview e release PO separate.

## Fuori perimetro
Ricorrenze, notifiche, analytics generali, forecast durata singola Story, integrazioni calendario, nuove spese o servizi. Non alterare metriche storiche o budget.
