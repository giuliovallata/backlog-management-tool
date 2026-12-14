# Incremento 1 — Fondamenta e Product Backlog
## Obiettivo
PWA minima personale con accesso protetto e backlog persistente. Implementare US01 e US02 soltanto.
## Acceptance Criteria
1. Desktop e viewport Android utilizzabili; manifest PWA e configurazione installabilità; verifica su Android reale a carico dell'utente prima di dichiarare installazione validata.
2. Utente non autenticato non accede ai dati; account autorizzato accede; logout funziona. RLS impedisce letture/scritture di altri account. Configurazione Supabase documentata; nessun segreto nel codice.
3. Creazione manuale provvisoria di User Story, Task e Subtask; titolo obbligatorio, descrizione, priorità, tipo e stato; stima facoltativa coerente con tipo; subtask associato a una story. Modifica e cancellazione con conferma; impedire cancellazione silenziosa di figli (proposta: bloccare fino a gestione esplicita).
4. Ordinamento Highest > High > Medium > Low > None; riordinamento esplicito entro livello, persistente; priorità modificabile solo dall'utente. Questa interpretazione dell'ordinamento è proposta da validare.
5. Lista backlog e scheda sovrapposta scorrevole, responsive. Home provvisoria backlog finché Kanban non è disponibile. Stato iniziale To Do; esecuzione e timer fuori scope, non simulare funzionalità non implementate.
6. Dopo modifica, chiusura e riapertura, dati e ordine persistono; verifica su database configurato, non soltanto mock.
7. WordPress e DNS invariati; nessuna API AI o servizio a pagamento attivato.
## Fuori scope
Sprint/Kanban, WIP operativo, timer, modifiche offline/sync, AI, Daily Focus, OKR, ricorrenze, Review/Retro, notifiche. Non eliminati dal backlog di sviluppo.
## Definition of Done
Codice e migrazioni versionati, README con setup locale e configurazione account/database, .env.example, test CRUD/ordine/validazione e accesso, lint/typecheck/test/build eseguiti. Verifica manuale creazione/modifica/riapertura e accesso protetto. Se mancano credenziali o dispositivo, indicare test non eseguiti e passaggi per completarli; non dichiarare DoD raggiunta.
