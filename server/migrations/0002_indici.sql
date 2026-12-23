-- Il piano gratuito conta le righe lette: 5 milioni al giorno. Senza questi indici ogni richiesta
-- rileggeva tutti i comandi degli ultimi 90 giorni, e ogni rinnovo le autorizzazioni degli ultimi 180.
-- Solo indici: nessun dato viene cambiato o cancellato.
CREATE INDEX comandi_conclusi ON comandi (concluso) WHERE concluso IS NOT NULL;
CREATE INDEX comandi_impronta ON comandi (impronta);
CREATE INDEX token_scade ON token (scade);
CREATE INDEX token_famiglia ON token (famiglia);
