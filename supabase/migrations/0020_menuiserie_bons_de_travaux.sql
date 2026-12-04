-- =============================================================================
-- Module Menuiserie — sous-section « Bons de travaux »
-- =============================================================================
-- À exécuter dans le dashboard Supabase (projet ukvuujrjyfbheaeauggr) :
-- SQL Editor > New query > coller > Run. Idempotente.
--
-- Les sous-sections deviennent :
--   'petites_interventions' -> affichée « Demandes de devis » (valeur en base
--                              inchangée : les bons existants restent dedans)
--   'bon_travaux'           -> NOUVEAU : « Bons de travaux » (BT reçus,
--                              travaux à réaliser puis facturer)
--   'commande_portes'       -> « Chantiers neufs »
-- =============================================================================

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'menuiserie_category_check') then
    alter table public.menuiserie_orders drop constraint menuiserie_category_check;
  end if;
end $$;

alter table public.menuiserie_orders
  add constraint menuiserie_category_check
  check (category in ('petites_interventions', 'bon_travaux', 'commande_portes'));

-- Vérification :
--   select category, count(*) from public.menuiserie_orders group by category;
