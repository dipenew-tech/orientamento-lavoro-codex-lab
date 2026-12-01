# Orientamento Lavoro Roma Capitale

Applicazione web completa per l'accoglienza, l'orientamento professionale e la generazione di lettere di orientamento e contatti territoriali (CPI, COL, CPIA, Agenzie per il lavoro, Cooperative sociali) per Roma Capitale e Municipio X (Ostia Lido, Acilia, Fiumicino).

## Caratteristiche Principali

- **Generazione Lettere di Orientamento Multilingue**:
  - Supporto per tutte le nazionalità (incluso Egitto, Tunisia, Marocco, Senegal, Ucraina, Perù, ecc.).
  - Traduzione automatica in Arabo, Francese, Inglese, Spagnolo, Polacco, Ucraino e altre lingue.
  - Generazione di lettere personalizzate con contatti territoriali mirati.
- **Database Territoriale Verificato al 100%**:
  - Centri per l'Impiego (CPI) ufficiali della Regione Lazio (Ostia, Testaccio, Cinecittà, Tiburtino, Primavalle, Aurelio).
  - Centri di Orientamento al Lavoro (COL) di Roma Capitale.
  - Scuole d'Italiano per stranieri e CPIA (incluso CPIA 7 Ostia, CPIA 1, CPIA 2, CPIA 3, CPIA 4, Comunità di Sant'Egidio, Caritas Roma).
  - Cooperative Sociali e Agenzie per il Lavoro con indirizzi e recapiti verificati per Roma e Municipio X / Ostia Lido.
- **Strumenti di Verifica e Ricerca**:
  - Motore di ricerca rapido nel database per uffici, cooperative, scuole, indirizzi e numeri di telefono.
  - Verifica della vicinanza e del Municipio.
- **Esportazione & Condivisione**:
  - Esportazione in formato DOCX (Word).
  - Esportazione e anteprima di stampa/PDF.
  - Invio e-mail tramite SMTP (Gmail o server dedicato).
  - Dashboard statistiche con PIN di sicurezza.
  - Esportazione dell'intero progetto in archivio ZIP.

## Requisiti

- Node.js >= 22.0.0 (richiesto dall'SDK OpenAI; verificato su Node 24)
- npm >= 9.0.0

## Installazione e Avvio Rapido

1. Estrarre il contenuto dello zip.
2. Installare le dipendenze:
```bash
npm install
```
3. Avviare l'applicazione in modalità sviluppo:
```bash
npm run dev
```
4. Aprire il browser su [http://localhost:3000](http://localhost:3000).

## Build per Produzione

Per compilare l'applicazione per la produzione:
```bash
npm run build
npm start
```

## Variabili di Ambiente (.env)

Copia `.env.example` in `.env` e configura i seguenti valori opzionali:
- `GEMINI_API_KEY`: Per abilitare la generazione avanzata con Gemini AI (in assenza della chiave, è attivo il motore fallback locale con database territoriale completo).
- `SMTP_USER` / `GMAIL_USER`: Indirizzo email mittente per notifiche e statistiche.
- `SMTP_PASS` / `GMAIL_APP_PASSWORD`: Password per le app di Google a 16 caratteri per l'invio delle e-mail.

### Nuova professione

Il box **Posizioni aperte su Indeed** è disponibile prima e dopo la generazione della lettera, con professione e zona già impostate. Per le nuove professioni la lettera include solo i riferimenti alle agenzie pertinenti e ai loro canali ufficiali. Gli annunci delle agenzie servono a documentare la pertinenza e non vengono inseriti nella lettera.

Seleziona **Nuova professione**, inserisci il ruolo e premi **Aggiorna repertorio e genera lettera**. La voce viene aggiunta all'elenco condiviso e la lettera si apre con i riferimenti disponibili. La ricerca usa gli annunci pubblici nelle pagine di Roma di Randstad e Manpower. Dà priorità alle corrispondenze con la zona nel titolo e usa Roma come perimetro più ampio. Copre gli annunci presenti nelle pagine consultate e segnala quando una fonte è indisponibile. I link ufficiali sono inclusi nella lettera Word. La ricerca non richiede API a pagamento o credenziali e l'invio di email dell'app è disattivato.

La funzione richiede il server Node.js dell'app. Con Node.js 22.13 o successivo, esegui `npm run build` e `NODE_ENV=production npm start`. Per conservare l'elenco ai riavvii, usa una directory scrivibile e persistente per il database SQLite. Il file predefinito è `.data/professions.sqlite` e il percorso si può impostare tramite `PROFESSION_DIRECTORY_PATH`. Una pubblicazione solo statica non può aggiornare il repertorio condiviso.

### Cloudflare Pages con D1

Per il progetto di test usa il piano Workers Free. Crea un database D1 dedicato e inizializzalo dalla sua console eseguendo [cloudflare/schema.sql](cloudflare/schema.sql). In **Settings → Bindings**, aggiungi un binding D1 con nome `PROFESSION_DB` e seleziona il database. Impostalo per l'ambiente che vuoi collaudare, Preview oppure Production.

Esegui `npm run build:pages` e carica il contenuto di `dist-pages` dalla dashboard, oppure usa Wrangler. Il pacchetto contiene `_worker.js` già compilato. Le lettere sono generate senza servizi AI, l'invio email è disattivato e le statistiche rimangono nel browser. Esegui `node --import tsx --test cloudflare/*.test.ts server/*.test.ts src/lib/*.test.ts` per il collaudo locale.

Se una pagina ufficiale è indisponibile da Pages, l'app può usare l'indice pubblicato sul branch `caritas-offers`. Il workflow GitHub lo rileva ogni quattro ore una volta presente sul branch predefinito. Il Worker accetta solo URL riconosciuti delle agenzie e un indice di al massimo 12 ore. Se tutte le fonti falliscono, il workflow lascia scadere l'indice precedente senza aggiornarne la data. Il sito dell'agenzia rimane il riferimento per la disponibilità effettiva dell'annuncio.
