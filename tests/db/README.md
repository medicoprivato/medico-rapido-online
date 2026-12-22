Collaudo locale del database B2B (dati fittizi, nessun dato reale).

Esecuzione su PostgreSQL 16 locale:
1. createdb t && psql -d t -f tests/db/00-supabase-stub.sql
2. applicare in ordine supabase/migrations/*.sql (pg_cron/pg_net disponibili solo su Supabase: saltare 202612190004 in locale)
3. psql -d t -f tests/db/10-seed-fittizio.sql && psql -d t -At -f tests/db/20-isolamento.sql

Esito atteso: A vede 1 richiesta; richiesta con parola di pericolo bloccata (Emergency); B non vede le richieste di A (lista vuota, dettaglio Unauthorized, tabella non accessibile); utente anonimo respinto; D1 prende in carico (t), D2 respinto (f) e senza accesso al dettaglio; notifiche in coda senza dati clinici; eventi di accesso registrati.

Videovisita (30-videovisita.sql): prima dell'avvio nessun link; D1 assegnato avvia; D2 respinto; farmacia A vede il link; farmacia B e anonimo respinti.

Rafforzamento (40-hardening.sql, migrazione 202612210001): richiesta senza consenso o con consenso falso respinta (Consent required); vecchia funzione b2b_gateway rimossa (non esiste più, quindi nessuna chiusura senza PDF); azienda con meno di 10 dipendenti respinta (companies_min_10_employees); nell'area azienda le consultazioni del mese da 1 a 4 appaiono come "<5", da 5 in su con il numero.

Consulti oltre la quota (50-over-quota.sql, migrazione 202612210002): per le aziende la richiesta oltre la quota mensile viene accettata e segnata over_quota (da fatturare il mese successivo a 30/45 €); le farmacie mantengono il limite rigido. Il pannello amministrativo mostra per azienda: dipendenti coperti, consulti del mese e consulti oltre quota (solo numeri).

Iscritti (migrazione 202612220001): anche il numero di dipendenti iscritti da 1 a 4 appare come "<5" nell area azienda.
