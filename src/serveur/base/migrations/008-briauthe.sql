-- Ajoute le projet Briauthé (galerie immersive 3D) au kanban Spec to prod.
-- Dépôt orphane-a/briauthe, branche main.
INSERT INTO projets (nom, depot, url_preprod, url_prod, branche_principale) VALUES
  ('Briauthé', 'orphane-a/briauthe', 'https://preprod.briauthé.fr', 'https://briauthé.fr', 'main');
