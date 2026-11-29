# Agente Caritas – aggiornamento repertorio Roma

Trigger manuale in chat: Aggiorna DB: <professione>. Modalità automatica autorizzata, senza approvazioni intermedie. Non è un processo in background.

- Target esclusivo: feature/ricerca-segnalazioni, orientamento-lavoro-nuovo.pages.dev. Non modificare main, altri siti, Worker o credenziali. Nessun costo aggiuntivo o dato personale degli assistiti.
- Leggere HEAD, src/lib/localDb.ts, matching, elenco professioni e test. Registrare SHA iniziale.
- Ricercare tutti i 15 municipi, priorità X. Verificare sede, indirizzo, telefono, email, orari di ricevimento, accesso, pertinenza professionale, fonti ufficiali e albo ove pertinente. Registrare fonti e data; non inventare dati. Orari non pubblicati: da confermare. Non attribuire specializzazioni senza evidenze.
- Confrontare repertorio intero; deduplicare nome e indirizzo per professione, conservando associazioni legittime a più professioni. Non cancellare senza evidenze. Aggiornare matching e professioni, inclusa ricerca Altro; preservare filtro territoriale.
- Preparare modifiche minime e test di regressione. Eseguire npm ci e npm run build (lint, test, Vite) prima di integrare quando disponibile un ambiente di esecuzione; altrimenti usare il gate Cloudflare, senza dichiarare test superati prima di verificarli. Non pubblicare dati non verificati. Verificare HEAD e non sovrascrivere modifiche concorrenti.
- Cloudflare pubblica solo dopo build riuscita. Verificare deployment e sito pubblico se accessibili. In caso di errore conservare ultima versione funzionante; ripristinare solo proprie modifiche se necessario.
- Rapporto finale: professione, copertura territoriale, nuove sedi, correzioni, esclusioni, fonti, SHA, esito test e deployment; dichiarare ogni limite di verifica.
