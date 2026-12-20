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
| US07 | Ricevere una prossima attività compatibile con il tempo | Successivo, da ripianificare |
| US08 | Gestire visione, obiettivi annuali, OKR trimestrali e collegamenti strategici | 5 |

## Requisiti trasversali e successivi
- Backlog unico: Highest, High, Medium, Low, None; ordinamento esplicito anche a parità di priorità. User Story in SP, Task e Subtask in ore; stima facoltativa all'inserimento, necessaria per pianificare. Acceptance Criteria verificabili, collegamenti opzionali agli OKR, Subtask associati alla User Story.
- Sprint settimanale configurabile; capacità in ore dichiarata ogni volta. Inizialmente l'utente determina SP pianificabili; poi previsione basata su ore effettive e SP completati, senza conversione fissa. Sottrarre ore dei task indipendenti; evitare doppio conteggio dei subtask. Proposta AI approvata dall'utente. Gestione imprevisti con rivalutazione capacità e proposta di rimozioni previa conferma.
- Stati To Do, In Progress, Blocked, Done; appartenenza allo Sprint distinta dallo stato. WIP globale 1. In Progress avvia/riprende timer; uscita sospende/ferma; sessioni accumulate. Cambio attività richiede conferma e transizione atomica. Aggregazione tempo subtask senza duplicazioni; correzione manuale da validare.
- Offline: operazioni manuali e timer locali, sincronizzazione al ritorno online; AI indisponibile offline. Conflitti rilevati, nessuna perdita silenziosa; WIP tra dispositivi offline richiede strategia esplicita.
- AI: acquisizione guidata, proposta User Story/AC/subtask/collegamenti, refinement continuo solo se rilevante (duplicati, obsolescenza, dimensione, dipendenze, criteri mancanti). Nessuna modifica autonoma. Daily Focus: attività corrente se presente, altrimenti una proposta eseguibile per priorità e tempo; rifiuto propone alternativa senza riordinare.
## Requisiti strategici e successivi (dettaglio Incremento 5 in INCREMENT_05.md)
- Visione lungo termine > obiettivi annuali > Objective trimestrali > Key Results > attività collegate facoltativamente. KR con metrica, baseline, target, valore corrente; aggiornamento manuale o automatico da evidenze misurabili, non dal semplice completamento delle attività.
- Ricorrenze configurabili; proposte in planning, mai inserite automaticamente nello Sprint; possibilità di saltare/posticipare.
- Review: riepilogo, attività incomplete una alla volta, scopo raggiunto totalmente/parzialmente/per niente; carryover solo del residuo approvato, nessun trascinamento automatico.
- Retro: capacità, ore effettive, SP pianificati/completati, imprevisti; tre domande qualitative una alla volta. Un solo task di miglioramento attivo, con problema, azione, risultato atteso, criterio verifica; approvazione e verifica successiva, nuova azione se inefficace.
- Notifiche solo per eventi importanti; dashboard analisi e storico. Backup/esportazione da dettagliare.
