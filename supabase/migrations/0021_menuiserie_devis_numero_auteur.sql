-- =============================================================================
-- Module Menuiserie — numéro du devis et personne qui l'a tapé
-- =============================================================================
-- À exécuter dans le dashboard Supabase (projet ukvuujrjyfbheaeauggr) :
-- SQL Editor > New query > coller > Run. Idempotente.
--
--   devis_number : numéro du devis correspondant (saisi à la validation du
--                  devis d'un chantier neuf, ou dans la facturation)
--   devis_author : qui a tapé le devis (Marie-Alice / Christina), pour que
--                  les menuisiers sachent à qui demander
-- =============================================================================

alter table public.menuiserie_orders
  add column if not exists devis_number text,
  add column if not exists devis_author text;

-- Vérification :
--   select column_name from information_schema.columns
--    where table_name = 'menuiserie_orders' and column_name in ('devis_number', 'devis_author');
