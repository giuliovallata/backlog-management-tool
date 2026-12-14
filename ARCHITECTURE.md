# Architettura
## Stack approvato
React, TypeScript, Vite, Tailwind CSS; Supabase PostgreSQL e Auth; Cloudflare Pages; IndexedDB; API OpenAI; Vitest e Playwright. GitHub privato. Versioni compatibili da scegliere e bloccare nel lockfile. Costi e limiti dei servizi da verificare prima del deployment.
## Decisioni tecniche proposte
SPA PWA con manifest e service worker; separare UI, dominio, persistenza e adapter remoti. Supabase come fonte persistente; RLS su ogni tabella personale, accesso limitato all'account autorizzato, niente signup pubblico in produzione. Chiave pubblica Supabase lato client, mai service-role. API AI futura tramite funzione server-side autenticata (ad esempio Cloudflare Pages Functions), segreto solo server-side; validazione schema e autorizzazione delle azioni. Budget mensile applicativo con contabilizzazione e blocco prudenziale, oltre a credito senza autoricarica; non assumere che gli alert del provider siano limiti rigidi.
## Modello iniziale proposto
activities: id UUID, owner_id, title, description, type (story/task/subtask), parent_id nullable, priority (highest/high/medium/low/none), rank, status, estimate_points nullable, estimate_minutes nullable, due_date nullable, created_at, updated_at. Vincoli: subtask con parent story dello stesso utente, stime coerenti col tipo, titolo non vuoto, ordine deterministico. Nessun dato reale nei seed. Sprint, sessioni timer, OKR e ricorrenze introdotti tramite migrazioni successive.
## Offline e timer (incrementi futuri)
IndexedDB con coda operazioni idempotenti e versioni record; conflitti espliciti. Timer basato su timestamp, non su intervalli JS. WIP atomico lato server online; impossibile garantire WIP globale tra dispositivi contemporaneamente disconnessi senza restrizioni: definire strategia prima dell'incremento 3. Nessuna sovrapposizione accettata silenziosamente.
## Deployment
WordPress Aruba non toccato. Sottodominio e hosting separati da configurare dopo validazione locale. Nessun servizio esterno attivato automaticamente.
