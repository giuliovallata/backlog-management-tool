# Incremento 13 — La scheda come punto di riferimento dell’attività

Versione 0.2.1 · US15.1–US15.7 · In attesa di validazione in Preview

## Sprint Goal

Dal Backlog o dalla Kanban voglio capire a colpo d’occhio cosa sto facendo, cosa è bloccato e quanto tempo ho dedicato alla Story. Aprendo la scheda voglio poter consultare i dati collegati e tornare al punto di partenza senza perdere modifiche.

## User Story


### US15.1 — Vedere l’avanzamento senza espandere la Story (Highest)

Come utente voglio individuare il Subtask in corso e gli impedimenti dalla Story chiusa, per decidere da dove ripartire.

- **AC1** — Con tre figli non archiviati, uno Done, uno In Progress e uno Blocked, la Story chiusa nel Backlog e nello Sprint mostra “1 di 3 completati”, “1 bloccato” e il titolo del figlio in corso.
- **AC2** — Espandendo la Story trovo i figli nello stesso ordine manuale. Un figlio esterno allo Sprint è riconoscibile e la sola consultazione non lo aggiunge allo Sprint.
- **AC3** — Se non ci sono figli non compare alcun contatore. Un cambio di stato aggiorna il riepilogo anche offline, senza cambiare automaticamente stato, Ready o SP della Story.

### US15.2 — Consultare la scheda e proteggere le modifiche (Highest)

Come utente voglio leggere i dettagli senza iniziare a scrivere e poter uscire da una modifica senza perdere il lavoro.

- **AC1** — Tocco, clic o Invio sulla scheda aprono lo stesso pannello con titolo, stato, stima e dettagli leggibili. Per un’attività esistente il focus iniziale non entra in un campo di testo. L’azione Modifica è esplicita.
- **AC2** — Con dati modificati, X, Esc, clic esterno e Annulla offrono “Salva”, “Scarta modifiche” e “Continua a modificare”. Senza cambiamenti l’uscita è immediata e il focus torna alla scheda.
- **AC3** — Se il salvataggio fallisce, il testo resta disponibile. Offline si distingue una modifica salvata sul dispositivo da una sincronizzata. Cambiare l’appartenenza allo Sprint o i KR non scarta silenziosamente la bozza.

### US15.3 — Passare da Story a Subtask e tornare indietro (High)

Come utente voglio consultare le attività correlate nella stessa scheda, per non doverle cercare in altre pagine.

- **AC1** — La Story mostra i figli come schede compatte con stato, stima in tempo, tempo registrato e appartenenza allo Sprint. Il Subtask mostra il titolo selezionabile della Story.
- **AC2** — Aprendo un figlio e tornando indietro ritrovo la Story, la posizione di lettura e l’espansione precedente. Chiudendo il pannello ritrovo filtri e posizione della lista.
- **AC3** — La navigazione rispetta la protezione delle modifiche di US15.2. Non crea associazioni né avvia timer. Il dettaglio non duplica le attività archiviate o non disponibili.

### US15.4 — Capire come si compone il tempo registrato (High)

Come utente voglio distinguere il tempo registrato direttamente sulla Story da quello dei figli, per interpretare correttamente il totale.

- **AC1** — Con 0 minuti diretti, 25 su “Preparare le domande” e 22 su “Preparare la grafica”, il dettaglio mostra 47 minuti totali e permette di risalire alle due sessioni. Lo zero è descritto come “Nessuna sessione diretta sulla Story”.
- **AC2** — Il timer aperto è riconoscibile e concorre una sola volta al totale. La scheda indica se si sta leggendo il tempo dello Sprint o quello complessivo dell’attività.
- **AC3** — Le stime manuali restano separate dal consuntivo. Gli SP non sono convertiti in minuti e il tempo trascorso non viene presentato come previsione del lavoro residuo.

### US15.5 — Leggere i KR senza perdere il contesto dei figli (High)

Come utente voglio riconoscere tutti i risultati a cui contribuisco, anche quando espando una Story con molti figli.

- **AC1** — Ogni KR distinto per ID resta identificabile con il proprio nome, anche se due KR condividono l’Objective. Nessuna etichetta è sostituita da un semplice “+N”.
- **AC2** — Nel gruppo espanso, i KR comuni sono visibili una volta in un’intestazione condivisa, con l’indicazione “Ereditati dalla Story” sui figli. Se l’intestazione non è visibile insieme al figlio, il Subtask mostra i nomi completi. Nelle schede autonome restano sempre tutte le etichette.
- **AC3** — L’aggiunta o rimozione di un KR aggiorna Story e figli anche dopo sincronizzazione. A 360 px le etichette vanno a capo senza sovrapporsi ai comandi.

### US15.6 — Riprendere il lavoro dalla Kanban su telefono (Highest)

Come utente Android voglio raggiungere subito il lavoro attivo, senza scorrere tutte le metriche e la colonna To Do.

- **AC1** — Con 20 attività To Do e un timer attivo, a 360 × 800 px il titolo dell’attività in corso e il timer sono raggiungibili dalla prima schermata. Un tocco apre la scheda corretta. Senza timer non compare una fascia vuota.
- **AC2** — Le metriche complete restano espandibili. Ogni colonna è raggiungibile direttamente tramite nome e conteggio. Sul desktop è conservata la vista a colonne.
- **AC3** — Cambia stato e Rimuovi dallo Sprint hanno aree distinte di almeno 44 × 44 px su touch e nomi accessibili. Restano disponibili il trascinamento e l’alternativa da tastiera. L’annullamento del cambio WIP conserva il timer originale.

## Correzione indipendente

### US15.7 — Vedere l’effetto delle scelte prima di ripianificare (Highest)

Come utente voglio confrontare il piano attuale e quello proposto prima della conferma, per capire se le stime dei Task indipendenti superano il tempo dichiarato.

- **AC1** — Prima di indicare il tempo disponibile non compare alcun avviso di sforamento. Un valore esplicito di zero è distinto da un valore ancora assente.
- **AC2** — Con 90 minuti disponibili, 75 minuti già pianificati e un Task selezionato da 45 minuti, il riepilogo indica “Piano attuale 1 h 15 min”, “Dopo le modifiche 2 h” e “Stime oltre la disponibilità di 30 min”. Deselezionare il Task ripristina il valore iniziale. Rimuovere il Task da 75 minuti lasciando l’aggiunta porta il totale a 45 minuti.
- **AC3** — Il confronto riguarda le stime originali dei Task indipendenti incompleti. SP, Subtask e tempo consuntivato restano separati. Le azioni non consentite hanno motivazione visibile accanto alla scheda e non figurano tra i suggerimenti immediatamente applicabili. Nessuna scrittura prima della conferma.
