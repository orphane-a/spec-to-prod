-- Priorité facultative et rang manuel du backlog.
-- Le rang de départ reprend l'ordre affiché jusqu'ici : la dernière modification en haut.
ALTER TABLE tickets ADD COLUMN priorite TEXT CHECK (priorite IN ('haute', 'moyenne', 'basse'));
ALTER TABLE tickets ADD COLUMN rang INTEGER NOT NULL DEFAULT 0;

UPDATE tickets SET rang = (
  SELECT n FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY modifie_le DESC, id DESC) AS n FROM tickets) AS ordre WHERE ordre.id = tickets.id
);
