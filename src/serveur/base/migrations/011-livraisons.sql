-- Livraisons groupées (lot 1, tâche C) : plusieurs tickets en préprod, un paquet livré en prod.
-- Bascule projet par projet : livraisons_groupees vaut 0 partout, rien ne change tant qu'Anne ne l'active pas.

ALTER TABLE projets ADD COLUMN livraisons_groupees INTEGER NOT NULL DEFAULT 0 CHECK (livraisons_groupees IN (0, 1));
-- Une demande d'assemblage arrivée pendant un assemblage ou une mise en prod : une seule, rejouée ensuite.
ALTER TABLE projets ADD COLUMN assemblage_demande INTEGER NOT NULL DEFAULT 0 CHECK (assemblage_demande IN (0, 1));

-- Tickets reconstruits : la cause de blocage « conflit » (préprod en conflit avec la branche principale)
-- était refusée par l'ancienne contrainte, et trois colonnes de préprod s'ajoutent.
CREATE TABLE tickets_nouveau (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titre TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  projet_id INTEGER REFERENCES projets(id),
  colonne TEXT NOT NULL DEFAULT 'backlog'
    CHECK (colonne IN ('backlog', 'conception', 'dev', 'test', 'deploiement', 'done')),
  bloque_motif TEXT,
  bloque_cause TEXT CHECK (bloque_cause IN ('echec', 'quota', 'iterations', 'conflit')),
  bloque_le TEXT,
  reprise_estimee TEXT,
  run_en_cours TEXT CHECK (run_en_cours IN ('spec', 'design', 'dev', 'preprod', 'deploiement')),
  spec_markdown TEXT,
  spec_version INTEGER NOT NULL DEFAULT 0,
  design_markdown TEXT,
  url_maquette TEXT,
  design_version INTEGER NOT NULL DEFAULT 0,
  branche TEXT,
  iteration INTEGER NOT NULL DEFAULT 0,
  iteration_max INTEGER NOT NULL,
  controles_dev TEXT NOT NULL,
  etapes_deploiement TEXT NOT NULL,
  url_preprod TEXT,
  version_deployee TEXT,
  deploye_le TEXT,
  cree_le TEXT NOT NULL,
  modifie_le TEXT NOT NULL,
  nature TEXT NOT NULL DEFAULT 'fonctionnalite' CHECK (nature IN ('fonctionnalite', 'bug')),
  origine TEXT NOT NULL DEFAULT 'utilisatrice' CHECK (origine IN ('utilisatrice', 'agent')),
  trouve_sur INTEGER REFERENCES tickets(id) ON DELETE SET NULL,
  version_preprod TEXT,
  brouillon_qa TEXT NOT NULL DEFAULT '',
  priorite TEXT CHECK (priorite IN ('haute', 'moyenne', 'basse')),
  rang INTEGER NOT NULL DEFAULT 0,
  etat_preprod TEXT CHECK (etat_preprod IN ('attente', 'incluse', 'hors')),
  preprod_depuis TEXT,
  version_recette TEXT
);

INSERT INTO tickets_nouveau (id, titre, description, projet_id, colonne, bloque_motif, bloque_cause, bloque_le, reprise_estimee, run_en_cours, spec_markdown, spec_version, design_markdown, url_maquette, design_version, branche, iteration, iteration_max, controles_dev, etapes_deploiement, url_preprod, version_deployee, deploye_le, cree_le, modifie_le, nature, origine, trouve_sur, version_preprod, brouillon_qa, priorite, rang)
SELECT id, titre, description, projet_id, colonne, bloque_motif, bloque_cause, bloque_le, reprise_estimee, run_en_cours, spec_markdown, spec_version, design_markdown, url_maquette, design_version, branche, iteration, iteration_max, controles_dev, etapes_deploiement, url_preprod, version_deployee, deploye_le, cree_le, modifie_le, nature, origine, trouve_sur, version_preprod, brouillon_qa, priorite, rang FROM tickets;
-- Les numéros des tickets supprimés ne sont jamais réattribués.
UPDATE sqlite_sequence SET seq = (SELECT seq FROM sqlite_sequence WHERE name = 'tickets') WHERE name = 'tickets_nouveau';

DROP TABLE tickets;
ALTER TABLE tickets_nouveau RENAME TO tickets;

CREATE TABLE livraisons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  projet_id INTEGER NOT NULL REFERENCES projets(id),
  numero INTEGER,
  statut TEXT NOT NULL CHECK (statut IN ('assemblage', 'preprod', 'echec_assemblage', 'remplacee', 'prod', 'livree', 'echec_prod')),
  version TEXT,
  base TEXT,
  url_preprod TEXT,
  notes TEXT,
  motif_echec TEXT,
  etapes TEXT,
  cree_le TEXT NOT NULL,
  mis_a_jour_le TEXT NOT NULL,
  livree_le TEXT,
  UNIQUE (projet_id, numero)
);
CREATE INDEX livraisons_projet ON livraisons(projet_id, id);

-- Titre et nature recopiés : l'historique reste lisible même si le ticket est supprimé ensuite.
CREATE TABLE livraison_tickets (
  livraison_id INTEGER NOT NULL REFERENCES livraisons(id) ON DELETE CASCADE,
  ticket_id INTEGER NOT NULL,
  ordre INTEGER NOT NULL,
  titre TEXT NOT NULL,
  nature TEXT NOT NULL,
  branche TEXT NOT NULL,
  inclus INTEGER CHECK (inclus IN (0, 1)),
  motif TEXT,
  PRIMARY KEY (livraison_id, ticket_id)
);

-- Un run de préprod ou de prod d'un projet basculé appartient à une livraison, plus à un seul ticket.
CREATE TABLE runs_nouveau (
  id TEXT PRIMARY KEY,
  ticket_id INTEGER REFERENCES tickets(id) ON DELETE CASCADE,
  livraison_id INTEGER REFERENCES livraisons(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('spec', 'design', 'dev', 'preprod', 'deploiement')),
  statut TEXT NOT NULL CHECK (statut IN ('en_cours', 'termine', 'echoue', 'abandonne')),
  url_session TEXT,
  debut TEXT NOT NULL,
  derniere_nouvelle TEXT NOT NULL,
  fin TEXT,
  CHECK ((ticket_id IS NULL) <> (livraison_id IS NULL))
);

INSERT INTO runs_nouveau (id, ticket_id, livraison_id, type, statut, url_session, debut, derniere_nouvelle, fin)
SELECT id, ticket_id, NULL, type, statut, url_session, debut, derniere_nouvelle, fin FROM runs;

DROP TABLE runs;
ALTER TABLE runs_nouveau RENAME TO runs;
CREATE INDEX runs_ticket ON runs(ticket_id);
CREATE INDEX runs_livraison ON runs(livraison_id);
CREATE INDEX runs_en_cours ON runs(statut, derniere_nouvelle);
