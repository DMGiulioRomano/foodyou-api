-- Senza questi indici ogni richiesta rileggeva tutti i comandi degli ultimi 90 giorni, e il piano
-- gratuito conta le righe lette: 5 milioni al giorno.
CREATE INDEX comandi_conclusi ON comandi (concluso) WHERE concluso IS NOT NULL;
CREATE INDEX comandi_impronta ON comandi (impronta);
