# Backlog Management Tool

Incremento 1 del backlog personale. Include accesso Supabase, attività manuali e PWA responsive. L'interfaccia è in italiano. Le etichette di priorità e stato sono in inglese come richiesto.

## Requisiti

- Node.js 20.19+ o 22.12+ e npm
- Un progetto Supabase configurato sul piano gratuito, oppure una istanza locale Supabase
- Un account Supabase creato dall'amministratore

Non occorrono servizi AI, Cloudflare o configurazione DNS per lo sviluppo locale. Non usare dati reali per le prove.

## Database e account

1. Crea un progetto Supabase o avvia Supabase localmente. Disabilita le nuove registrazioni pubbliche nelle impostazioni di Auth prima di usare l'app.
2. Esegui nell'ordine le migrazioni in `supabase/migrations/` tramite Supabase CLI (`supabase db push` per un progetto collegato) oppure incollando il contenuto nel SQL Editor del progetto. La prima migrazione crea `activities`, la allowlist `authorized_users`, i vincoli, le policy RLS e la funzione di riordinamento. La seconda concede al ruolo `authenticated` SELECT, INSERT, UPDATE e DELETE su `activities` e revoca TRUNCATE, REFERENCES e TRIGGER. È idempotente e non modifica RLS né i permessi di `authorized_users`. Nei progetti dove i permessi sono già stati corretti manualmente, applicala comunque per allineare lo storico delle migrazioni.
3. Crea o invita un utente da **Authentication → Users**. Copia il suo UUID, quindi esegui nel SQL Editor amministrativo `insert into public.authorized_users(user_id) values ('UUID_UTENTE');`. Inserisci solo gli account autorizzati. Non mettere UUID personali nei file versionati.
4. Copia `.env.example` in `.env.local` e imposta URL del progetto e chiave **publishable/anon** dalla console Supabase. Non usare mai la chiave service role nel browser.

Dopo aver applicato entrambe le migrazioni, un amministratore può eseguire `supabase/tests/activity_permissions.sql` nel SQL Editor per verificare i permessi di `authenticated` e che RLS sia ancora attiva. Il test non crea dati. Per verificare la correzione della stima, crea un Task con `1`, `0,25` e `1,75` ore, riapri la scheda e controlla i valori visualizzati. Il campo può restare vuoto. Una Story continua a usare SP.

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
npm run build
```

Con un database configurato, accedi con l'account autorizzato. Crea una story, un task e un subtask collegato alla story. Modifica titolo, priorità, stato e stima, riordina due attività della stessa priorità con le frecce e ricarica la pagina per confermare la persistenza. Prova a eliminare una story con figli e verifica che sia bloccata. Verifica la conferma prima di eliminare un'attività senza figli, quindi esci e controlla che il backlog non sia visibile. Ripeti il controllo dei dati dopo una nuova autenticazione. Verifica layout desktop e viewport Android. L'installazione su Android reale richiede una prova separata su dispositivo e un'origine HTTPS.

## Decisioni tecniche dell'incremento

- La home provvisoria è la lista backlog. Non sono presenti Sprint, Kanban, timer, AI né modifica offline dei dati. Il service worker conserva solo i file statici della PWA.
- L'ordine usa priorità `Highest → High → Medium → Low → None`, poi `rank` persistito. Le frecce spostano attività solo entro la stessa priorità. Un cambio di priorità aggiunge l'attività in fondo al nuovo livello. Questa interpretazione è proposta in `INCREMENT_01.md` e resta da validare dal proprietario.
- La cancellazione di una story con subtask viene bloccata dal client e dalla foreign key. L'utente deve eliminare esplicitamente i figli prima della story.
- Le stime sono in SP per le story e ore per task e subtask. Il database conserva le ore come minuti interi. Nessuna stima è obbligatoria nell'incremento 1.
- Le stime orarie accettano valori da 0,25 ore in passi di 0,25. Il campo usa la virgola italiana e accetta anche il punto in input. La conversione avviene al salvataggio tramite centesimi interi, senza calcoli floating-point sul testo digitato. Una stima storica non conforme viene conservata se l'utente modifica altri campi senza toccarla. La stima in SP usa ancora il suo campo numerico separato.
- Lo stato è un campo manuale. Impostare `In Progress` non avvia timer o vincoli WIP in questo incremento.
- La registrazione pubblica si disabilita dalla configurazione Supabase. La allowlist per UUID aggiunge il controllo a livello database, indipendente dall'email e dal client.

## Limiti di verifica

I test automatici verificano regole di validazione, ordinamento e flussi UI con adapter simulato. La persistenza e RLS reali richiedono un progetto Supabase configurato e account di prova. Il test di installazione su Android reale spetta al proprietario del dispositivo. Nessun servizio remoto viene attivato automaticamente.
