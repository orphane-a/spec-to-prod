-- Recette : chaque scénario a un résultat (à tester, réussi, échoué) et une observation, à la place de la case « fait ».
-- Un scénario fait devient réussi, les autres restent à tester.
CREATE TABLE scenarios_nouveau (
  ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  ordre INTEGER NOT NULL,
  objectif TEXT NOT NULL,
  etapes TEXT NOT NULL,
  resultat_attendu TEXT NOT NULL,
  resultat TEXT NOT NULL DEFAULT 'a_tester' CHECK (resultat IN ('a_tester', 'reussi', 'echoue')),
  observation TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (ticket_id, ordre)
);

INSERT INTO scenarios_nouveau (ticket_id, ordre, objectif, etapes, resultat_attendu, resultat, observation)
SELECT ticket_id, ordre, objectif, etapes, resultat_attendu, CASE WHEN fait = 1 THEN 'reussi' ELSE 'a_tester' END, ''
FROM scenarios;

DROP TABLE scenarios;
ALTER TABLE scenarios_nouveau RENAME TO scenarios;

-- Version publiée en préprod, jusqu'ici écrite seulement dans le journal. Inconnue pour les tickets déjà en test.
ALTER TABLE tickets ADD COLUMN version_preprod TEXT;
-- Note libre de la recette en cours, gardée tant que la décision n'est pas prise.
ALTER TABLE tickets ADD COLUMN brouillon_qa TEXT NOT NULL DEFAULT '';

-- Trace de chaque recette : jamais modifiée, supprimée seulement avec son ticket.
CREATE TABLE notes_qa (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  version TEXT,
  note TEXT NOT NULL,
  scenarios TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('renvoi_dev', 'mise_en_prod'))
);
CREATE INDEX notes_qa_ticket ON notes_qa(ticket_id, id);
