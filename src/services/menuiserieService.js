// Constantes et helpers du module Menuiserie.

// Types d'intervention
export const MENUISERIE_TYPES = {
  reparation_vr: 'Réparation volet roulant',
  prise_cote: 'Prise de cote',
  remplacement: 'Remplacement menuiserie',
  autre: 'Autre',
};

// Statuts d'un bon
export const MENUISERIE_STATUS = {
  todo: 'À faire',
  in_progress: 'En cours',
  completed: 'Terminé',
};

// Couleurs (classes Tailwind) associées à chaque statut, pour les badges
export const MENUISERIE_STATUS_STYLES = {
  todo: 'bg-gray-100 text-gray-800',
  in_progress: 'bg-blue-100 text-blue-800',
  completed: 'bg-green-100 text-green-800',
};

// Types d'ouvrant proposés lors de la prise de cote
export const OUVRANT_TYPES = [
  'Fenêtre',
  'Porte-fenêtre',
  'Porte',
  'Coulissant',
  'Volet roulant',
  'Volet battant',
  'Baie vitrée',
  'Autre',
];

export const MENUISERIE_PHOTO_CATEGORIES = {
  avant: 'Avant',
  apres: 'Après',
  autre: 'Autre',
};

// Sous-sections du module Menuiserie (onglets admin + menuisier).
// NB : la valeur technique `commande_portes` est conservée en base (contrainte
// CHECK de la migration 0009) ; seul le libellé affiché a changé.
export const MENUISERIE_CATEGORIES = {
  petites_interventions: 'Demandes de devis',
  bon_travaux: 'Bons de travaux',
  commande_portes: 'Chantiers neufs',
};

export const orderCategory = (order) =>
  MENUISERIE_CATEGORIES[order?.category] ? order.category : 'petites_interventions';

export const categoryLabel = (category) =>
  MENUISERIE_CATEGORIES[category] || MENUISERIE_CATEGORIES.petites_interventions;

// Onglets affichés côté admin ET côté menuisier (même découpage partout) :
//   - Demandes de devis     : on va voir, on chiffre, le donneur d'ordre fait
//                             valider par le locataire (valeur technique
//                             historique : petites_interventions)
//   - Bons de travaux       : BT reçus -> travaux à réaliser puis facturer
//   - Chantiers neufs       : chantiers en ATTENTE de validation du devis
//   - Devis validés         : chantiers neufs dont le devis est validé -> production
//   - Terminés              : tous les bons dont les interventions sont finies
//   - Terminé et Facturé    : bons clos déjà facturés
// (valeurs techniques inchangées : `commande_portes`, `portes_validees`)
export const MENUISERIE_TABS = [
  ['petites_interventions', 'Demandes de devis'],
  ['bon_travaux', 'Bons de travaux'],
  ['commande_portes', 'Chantiers neufs'],
  ['portes_validees', 'Devis validés'],
  ['termines', 'Terminés'],
  ['termines_factures', 'Terminé et Facturé'],
];

export const orderMatchesTab = (order, tab) => {
  // Un bon annulé est « clos » comme un bon terminé : il quitte sa
  // sous-section et se retrouve dans l'onglet « Terminés ». Une fois
  // facturé, un bon clos passe dans « Terminé et Facturé ».
  const done = computeOrderStatus(orderInterventions(order)) === 'completed'
    || !!order.cancelled;
  const factured = order?.billing_status === 'facture';
  if (tab === 'termines_factures') return done && factured;
  if (tab === 'termines') return done && !factured;
  if (done) return false;
  if (tab === 'portes_validees') {
    return orderCategory(order) === 'commande_portes' && !!order.devis_valide;
  }
  if (tab === 'commande_portes') {
    return orderCategory(order) === 'commande_portes' && !order.devis_valide;
  }
  return orderCategory(order) === tab;
};

// --- Statut « terrain » : faut-il encore se rendre sur place ? ---------------
// Pilote la carte des menuisiers, « Autour de moi », les bons à proximité et
// la liste « À planifier ». Règle automatique, forçable via field_status.
export const FIELD_STATUS = {
  auto: 'Automatique',
  a_faire: 'À faire — toujours sur la carte',
  en_attente: 'En attente — masqué de la carte',
};
// Tags de facturation posés à la main qui veulent dire « dossier au bureau »
const WAITING_BILLING = ['devis_fait', 'en_cours_facturation', 'facture'];
// Quelqu'un est déjà passé : cotes, photos, intervention commencée ou faite
export const orderVisited = (order) => orderInterventions(order).some((iv) =>
  (iv.status && iv.status !== 'todo')
  || (iv.measurements || []).length > 0
  || (iv.photos || []).length > 0
  || !!iv.intervention_date
  || !!iv.completed_date);
export const fieldReason = (order) => {
  if (!order) return 'termine';
  if (order.cancelled) return 'annule';
  if (computeOrderStatus(orderInterventions(order)) === 'completed') return 'termine';
  if (order.field_status === 'en_attente') return 'manuel_attente';
  if (order.field_status === 'a_faire') return 'a_faire';
  // Les chantiers neufs (cotes, devis, pose) se planifient à part, jamais
  // « à la suite » d'une tournée : ils ne sont proposés automatiquement nulle
  // part. Forçable avec le réglage Terrain « À faire ».
  if (orderCategory(order) === 'commande_portes') {
    return order.devis_valide ? 'production' : 'attente_devis';
  }
  if (WAITING_BILLING.includes(order.billing_status)) return 'facturation';
  return 'a_faire';
};
export const FIELD_REASON_LABELS = {
  annule: 'Annulé',
  termine: 'Terminé',
  manuel_attente: 'En attente (réglé à la main)',
  facturation: 'Devis fait / facturation en cours',
  attente_devis: 'Chantier neuf — devis en attente de validation',
  a_faire: 'À faire',
  production: 'Chantier neuf — devis validé, pose à planifier',
};
export const fieldReasonLabel = (order) => FIELD_REASON_LABELS[fieldReason(order)] || '';
// Proposé automatiquement (carte, « autour de moi », « à la suite », bons
// proches) : uniquement les petites interventions encore à faire, ou un bon
// forcé « À faire ».
export const needsFieldVisit = (order) => fieldReason(order) === 'a_faire';
// Ouvert mais pas proposé (chantier neuf, devis, facturation, réglé à la main)
export const isWaiting = (order) =>
  ['manuel_attente', 'facturation', 'attente_devis', 'production'].includes(fieldReason(order));
// Peut être posé dans le planning (liste « À planifier ») : tout bon ouvert,
// chantiers neufs compris, sauf ceux au bureau (facturation) ou mis en
// attente à la main.
export const isPlanningCandidate = (order) =>
  !['annule', 'termine', 'manuel_attente', 'facturation'].includes(fieldReason(order));

// Qui a tapé le devis (ordre des boutons) : les menuisiers savent à qui demander.
export const DEVIS_AUTHORS = ['Marie-Alice', 'Christina'];
// « Devis validé le 08/12/2026 · n° 2026-118 · tapé par Marie-Alice »
export const devisBadgeText = (order, { prefix = 'Devis validé', withDate = true } = {}) => [
  `${prefix}${withDate && order?.devis_valide_date ? ` le ${new Date(order.devis_valide_date).toLocaleDateString('fr-FR')}` : ''}`,
  order?.devis_number ? `n° ${order.devis_number}` : null,
  order?.devis_author ? `tapé par ${order.devis_author}` : null,
].filter(Boolean).join(' · ');

// Statuts de facturation d'un bon — parcours de la secrétaire :
// devis à faire -> devis fait -> à facturer -> en cours de facturation -> facturé
export const BILLING_STATUS = {
  devis_a_faire: 'Devis à faire',
  devis_fait: 'Devis fait',
  a_facturer: 'À facturer',
  en_cours_facturation: 'En cours de facturation',
  facture: 'Facturé',
};

export const BILLING_STATUS_STYLES = {
  devis_a_faire: 'bg-sky-100 text-sky-800',
  devis_fait: 'bg-purple-100 text-purple-800',
  a_facturer: 'bg-amber-100 text-amber-800',
  en_cours_facturation: 'bg-orange-100 text-orange-800',
  facture: 'bg-emerald-100 text-emerald-800',
};

export const billingLabel = (status) => {
  // Anciennes valeurs (avant migration 0008) : on les mappe pour l'affichage.
  if (status === 'devis_envoye') return BILLING_STATUS.devis_fait;
  return BILLING_STATUS[status] || BILLING_STATUS.devis_a_faire;
};

// Un bon n'est facturable que lorsque TOUTES ses interventions sont terminées.
export const isOrderBillable = (order) =>
  computeOrderStatus(orderInterventions(order)) === 'completed';

// Statut de facturation « effectif » pour l'affichage :
//   - bon non terminé et rien renseigné par la secrétaire -> null (le parcours
//     devis/facture ne démarre que quand le bon est terminé)
//   - sinon le statut stocké (les statuts saisis volontairement restent
//     affichés même si le bon repasse en cours)
export const effectiveBillingStatus = (order) => {
  let s = order?.billing_status || 'devis_a_faire';
  if (s === 'devis_envoye') s = 'devis_fait'; // ancienne valeur (avant 0008)
  // Un bon annulé n'a rien à facturer (sauf s'il a déjà été facturé).
  if (order?.cancelled) return s === 'facture' ? s : null;
  // Un bon non terminé ne peut être ni « devis à faire » ni « à facturer »
  // (« à facturer » couvre aussi l'ancien défaut d'une base non migrée).
  if ((s === 'devis_a_faire' || s === 'a_facturer') && !isOrderBillable(order)) return null;
  return s;
};

// Style du badge « relances » selon leur nombre : 1 = jaune, 2 = orange, 3+ = rouge.
export const relanceBadgeStyle = (count) => {
  if (count >= 3) return 'bg-red-100 text-red-800';
  if (count === 2) return 'bg-orange-100 text-orange-800';
  if (count === 1) return 'bg-yellow-100 text-yellow-800';
  return '';
};

// Bordure gauche de la ligne dans la liste admin, même code couleur.
export const relanceBorderStyle = (count) => {
  if (count >= 3) return 'border-l-4 border-red-500';
  if (count === 2) return 'border-l-4 border-orange-400';
  if (count === 1) return 'border-l-4 border-yellow-400';
  return '';
};

export const orderRelances = (order) => (Array.isArray(order?.relances) ? order.relances : []);

// Date de référence pour classer un bon « terminé et facturé » par mois :
// la date de facturation si renseignée, sinon la dernière date de
// réalisation des interventions, sinon la date d'annulation ou de réception.
export const orderFactureDate = (order) => {
  if (order?.billed_date) return order.billed_date;
  const completed = orderInterventions(order)
    .map((iv) => iv.completed_date)
    .filter(Boolean)
    .sort();
  if (completed.length > 0) return completed[completed.length - 1];
  return order?.cancelled_date || orderReceivedDate(order) || '';
};

// Mois ('YYYY-MM') correspondant, pour le groupement d'affichage.
export const orderFactureMonth = (order) => (orderFactureDate(order) || '').slice(0, 7);

// Date de la relance la plus récente d'un bon ('' si aucune).
export const lastRelanceDate = (order) =>
  orderRelances(order).reduce((max, r) => ((r.date || '') > max ? r.date : max), '');

// Date de réception d'un bon, avec repli sur la date de création pour les
// bons antérieurs à l'ajout du champ.
export const orderReceivedDate = (order) =>
  order?.received_date || (order?.created_at || '').slice(0, 10) || '';

// Tri UNIQUE des bons, utilisé à l'identique côté admin et côté menuisier :
//   1. les chantiers urgents tout en haut
//   2. puis les bons relancés (les plus relancés d'abord, puis relance la plus récente)
//   3. puis par date de réception croissante (le plus ancien reçu en premier)
//   4. à égalité, les bons créés le plus récemment d'abord
export const compareOrders = (a, b) => {
  if (!!a.is_urgent !== !!b.is_urgent) return a.is_urgent ? -1 : 1;
  const ra = orderRelances(a).length;
  const rb = orderRelances(b).length;
  if (ra !== rb) return rb - ra;
  if (ra > 0) {
    const cmp = lastRelanceDate(b).localeCompare(lastRelanceDate(a));
    if (cmp !== 0) return cmp;
  }
  const da = orderReceivedDate(a) || '9999-12-31';
  const db = orderReceivedDate(b) || '9999-12-31';
  if (da !== db) return da.localeCompare(db);
  return (b.created_at || '').localeCompare(a.created_at || '');
};

export const newRelance = () => ({
  id: typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : (
    'rl-' + Math.random().toString(36).slice(2) + Date.now().toString(36)
  ),
  date: new Date().toISOString().slice(0, 10),
  note: '',
  created_at: new Date().toISOString(),
});

// Total HT d'un bon = somme des prix des interventions qui en ont un.
export const orderTotalHt = (order) =>
  orderInterventions(order).reduce((sum, iv) => {
    const p = Number(iv.price_ht);
    return sum + (Number.isFinite(p) ? p : 0);
  }, 0);

export const fmtEuro = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  return v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
};

// Libellé lisible d'un type d'intervention.
// Le type d'un bon provient des tâches du corps d'état « Menuiserie » : c'est
// donc déjà un libellé lisible, qu'on affiche tel quel. On garde la table
// MENUISERIE_TYPES en repli pour d'éventuelles anciennes valeurs (clés).
export const typeLabel = (type) => {
  if (!type) return MENUISERIE_TYPES.autre;
  return MENUISERIE_TYPES[type] || type;
};

// --- Contact client & itinéraire ---------------------------------------------
// Numéro nettoyé pour un lien tel:/sms: (espaces, points, tirets retirés ;
// « 06… » -> « +336… »). Retourne null si rien d'exploitable.
export const normalizePhone = (phone) => {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (!digits) return null;
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('00')) return '+' + digits.slice(2);
  if (digits.length === 10 && digits.startsWith('0')) return '+33' + digits.slice(1);
  return digits;
};
export const telHref = (phone) => {
  const n = normalizePhone(phone);
  return n ? `tel:${n}` : null;
};
export const smsHref = (phone) => {
  const n = normalizePhone(phone);
  return n ? `sms:${n}` : null;
};

// Plusieurs numéros par bon : client_phone (+ anciens bons où plusieurs
// numéros ont été tapés à la suite), client_phone2, client_phone3.
const PHONE_RE = /(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/g;
export const extractPhones = (text) => (String(text || '').match(PHONE_RE) || []).map((s) => s.trim());
// [{ raw, href: 'tel:…', sms: 'sms:…' }] dédoublonnés, dans l'ordre
export const orderPhones = (order) => {
  const found = [];
  const push = (raw) => {
    const n = normalizePhone(raw);
    if (!n || found.some((p) => p.href === `tel:${n}`)) return;
    found.push({ raw: String(raw).trim(), href: `tel:${n}`, sms: `sms:${n}` });
  };
  const first = String(order?.client_phone || '').trim();
  const multi = extractPhones(first);
  if (multi.length > 1) multi.forEach(push);
  else if (first) push(first);
  [order?.client_phone2, order?.client_phone3].forEach((p) => { if (p && String(p).trim()) push(p); });
  return found;
};

export const isIOS = () =>
  typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);

// Liens d'itinéraire sans API : Google Maps (ouvre l'app sur Android/iOS,
// le site sur PC) et Apple Plans (iOS). Destination = coordonnées GPS si le
// bon est localisé, sinon l'adresse en texte.
export const directionsUrls = (order) => {
  const hasCoords = Number.isFinite(order?.latitude) && Number.isFinite(order?.longitude);
  const dest = hasCoords
    ? `${order.latitude},${order.longitude}`
    : encodeURIComponent(order?.address || '');
  if (!dest) return null;
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`,
    apple: hasCoords
      ? `https://maps.apple.com/?daddr=${dest}&dirflg=d`
      : `https://maps.apple.com/?daddr=${dest}`,
  };
};

// Trie les types d'intervention par ordre alphabétique français (insensible
// à la casse et aux accents). Utilisé pour tous les menus déroulants : une
// nouvelle intervention ajoutée à la volée se reclasse automatiquement.
export const sortInterventionOptions = (options = []) =>
  [...options].sort((a, b) => String(a).localeCompare(String(b), 'fr', { sensitivity: 'base' }));

// Détecte le corps d'état « Menuiserie » parmi une liste de corps d'état.
// L'app n'en a qu'un seul ; on le repère par son nom (insensible à la casse).
export const findMenuiserieTrade = (trades = []) =>
  trades.find((t) => (t.name || '').toLowerCase().includes('menuis')) || null;

// Libellé lisible d'un statut (avec repli)
export const statusLabel = (status) => MENUISERIE_STATUS[status] || MENUISERIE_STATUS.todo;

// Forme par défaut d'une intervention à l'intérieur d'un bon.
// Utilise un UUID client-side pour identifier l'intervention dans le tableau.
export const newIntervention = (type = '', createdBy = null) => ({
  id: typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : (
    'iv-' + Math.random().toString(36).slice(2) + Date.now().toString(36)
  ),
  type,
  status: 'todo',
  measurements: [],
  photos: [],
  notes: '',
  completed_date: null,
  created_at: new Date().toISOString(),
  created_by: createdBy,
});

// Statut agrégé d'un bon depuis ses interventions :
//   - aucune intervention -> 'todo'
//   - toutes terminées    -> 'completed'
//   - toutes à faire      -> 'todo'
//   - mélange             -> 'in_progress'
export const computeOrderStatus = (interventions = []) => {
  if (!interventions || interventions.length === 0) return 'todo';
  const statuses = interventions.map((i) => i.status || 'todo');
  if (statuses.every((s) => s === 'completed')) return 'completed';
  if (statuses.every((s) => s === 'todo')) return 'todo';
  return 'in_progress';
};

// Liste des interventions d'un bon, en gérant le repli vers le mode legacy
// (un bon créé AVANT ce refactor n'a pas d'`interventions` array mais a un
// champ `type` au niveau bon : on en fabrique une seule intervention virtuelle).
export const orderInterventions = (order) => {
  if (!order) return [];
  if (Array.isArray(order.interventions) && order.interventions.length > 0) {
    return order.interventions;
  }
  if (order.type) {
    return [{
      id: order.id + '-legacy',
      type: order.type,
      status: order.status || 'todo',
      measurements: order.measurements || [],
      photos: order.photos || [],
      notes: order.notes || '',
      completed_date: order.completed_date || null,
      created_at: order.created_at,
      created_by: null,
      _legacy: true,
    }];
  }
  return [];
};
