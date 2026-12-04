// Import d'un bon de travaux (BT) ou d'une demande de devis (PDF SOliHA /
// CAL-PACT) : extraction du texte avec pdf.js (Mozilla, gratuit), puis lecture
// des champs par position (colonnes gauche / droite, tableau des lignes).
// Chargé à la demande (import dynamique) : pdf.js ne pèse que sur l'import.
import * as pdfjsLib from 'pdfjs-dist/build/pdf';
import 'pdfjs-dist/build/pdf.worker.entry';
import { newIntervention } from './menuiserieService';

const PHONE_RE = /(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/;
const POSTAL_RE = /\b\d{5}\b\s+\S/;

// ------------------------------------------------------------ extraction texte
// Regroupe les morceaux de texte d'une page en lignes (même y à ±3 pt),
// triées de haut en bas, chaque ligne ayant ses morceaux triés de gauche à droite.
const groupLines = (items, tol = 3) => {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - it.y) <= tol) last.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    l.text = l.items.map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim();
  }
  return lines;
};

export const extractPdfPages = async (file) => {
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjsLib.getDocument({ data }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items = content.items
      .filter((it) => it.str && it.str.trim())
      .map((it) => ({ x: it.transform[4], y: it.transform[5], w: it.width || 0, s: it.str.trim() }));
    pages.push(groupLines(items));
  }
  return pages;
};

// ------------------------------------------------------------ helpers
const findItem = (lines, re) => {
  for (const line of lines) {
    for (const item of line.items) if (re.test(item.s)) return { line, item };
  }
  return null;
};
const itemsRight = (line, x, xMax = Infinity) =>
  line.items.filter((it) => it.x > x && it.x < xMax && it.s !== ':');
const joinItems = (items) => items.map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim();
const cleanPhone = (s) => (s || '').replace(/[^\d+]/g, '');
const toISODate = (d, m, y, fallbackYear) => {
  let yy = String(y);
  if (yy.length === 2) yy = `20${yy}`;
  if (yy.length !== 4) yy = fallbackYear || '';
  return yy ? `${yy}-${m}-${d}` : null;
};
const parseDateStr = (s, fallbackYear) => {
  const m = String(s || '').match(/(\d{2})[./-](\d{2})[./-](\d{2,4})/);
  return m ? toISODate(m[1], m[2], m[3], fallbackYear) : null;
};
const titleCase = (s) => String(s || '').toLowerCase()
  .replace(/(^|[\s'-])(\p{L})/gu, (m, sep, c) => sep + c.toUpperCase()).trim();

// « MlleDEBRIL ALEXANDRA » -> « Mlle DEBRIL ALEXANDRA »
const cleanName = (s) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  const m = t.match(/^(Mlle|Mme|Mr|M\.)\s*(?=\p{Lu})(.*)$/u);
  if (m) return `${m[1]} ${m[2].trim()}`;
  return t.replace(/^M\s+(?=\p{Lu})/u, 'M. ');
};

// « 28 R PAUL LAFARGUE » -> « 28 RUE PAUL LAFARGUE » (lisibilité + géocodage)
const STREET_ABBR = {
  R: 'RUE', AV: 'AVENUE', BD: 'BOULEVARD', BLD: 'BOULEVARD', PL: 'PLACE', CHE: 'CHEMIN',
  ALL: 'ALLEE', IMP: 'IMPASSE', RTE: 'ROUTE', SQ: 'SQUARE', RES: 'RESIDENCE', CRS: 'COURS',
  QU: 'QUAI', SENT: 'SENTIER', LOT: 'LOTISSEMENT', HAM: 'HAMEAU',
};
const expandStreet = (s) => String(s || '').replace(
  /^(\d+(?:\s?(?:bis|ter)|[a-z])?\s+)([A-Z]{1,4})(?=\s)/i,
  (m, num, abbr) => (STREET_ABBR[abbr.toUpperCase()] ? `${num}${STREET_ABBR[abbr.toUpperCase()]}` : m),
);

// Valeur à droite d'un libellé (même ligne), bornée par un éventuel libellé suivant
const valueAfterLabel = (lines, labelRe, stopRe = null) => {
  const f = findItem(lines, labelRe);
  if (!f) return null;
  const after = f.line.items.filter((it) => it.x > f.item.x);
  const stop = stopRe ? after.find((it) => stopRe.test(it.s)) : null;
  const vals = after.filter((it) => it.s !== ':' && (!stop || it.x < stop.x));
  return joinItems(vals) || null;
};

// Numéro de téléphone à droite d'un libellé (ou collé dedans), bornée par le libellé « tel » suivant
const phoneAfterLabel = (lines, labelRe) => {
  const f = findItem(lines, labelRe);
  if (!f) return null;
  const text = joinItems(f.line.items.filter((it) => it.x >= f.item.x)).replace(labelRe, ' ');
  const cut = text.split(/t[ée]l[ée]?p?h?o?n?e?\.?\s/i)[0];
  const m = cut.match(PHONE_RE);
  return m ? cleanPhone(m[0]) : null;
};

// ------------------------------------------------------------ parsing
export const parseBtDocument = (pages) => {
  const lines = pages.flat();
  const flat = lines.map((l) => l.text).join('\n');
  const upper = flat.toUpperCase();
  const warnings = [];

  const type = upper.includes('BON DE TRAVAUX') ? 'bon_travaux'
    : upper.includes('DEMANDE DE DEVIS') ? 'demande_devis'
      : null;
  if (!type) warnings.push("Type de document non reconnu (ni « Bon de travaux » ni « Demande de devis ») : vérifie la sous-section.");

  const number = (flat.match(/N[°º]\s*(\d{5,})/) || [])[1] || null;
  if (!number) warnings.push('Numéro du document introuvable.');

  const dateM = flat.match(/date\s+du\s*:?\s*(\d{2})[./-](\d{2})[./-](\d{4})/i);
  const date = dateM ? toISODate(dateM[1], dateM[2], dateM[3]) : null;
  if (!date) warnings.push('Date du document introuvable (date de réception à vérifier).');
  const docYear = date ? date.slice(0, 4) : String(new Date().getFullYear());

  // --- Locataire
  const client_name = cleanName(valueAfterLabel(lines, /^locataire\b/i, /lieu d['’]ex/i) || '');
  if (!client_name) warnings.push('Nom du locataire introuvable.');

  // --- Lieu d'exécution : valeur sur la ligne puis les lignes suivantes de la
  // même colonne, jusqu'au code postal (étage / résidence en complément)
  let address = '';
  let complement = '';
  let floor = '';
  const lieu = findItem(lines, /lieu d['’]ex[ée]cution/i);
  if (lieu) {
    const vals = itemsRight(lieu.line, lieu.item.x + lieu.item.w - 1);
    const vx = vals[0] ? vals[0].x : lieu.item.x + lieu.item.w + 10;
    const addrLines = [];
    if (vals.length) addrLines.push(joinItems(vals));
    for (const l of lines) {
      if (l.y >= lieu.line.y - 2) continue;
      if (lieu.line.y - l.y > 100) break;
      const col = l.items.filter((it) => it.x >= vx - 6 && it.x < vx + 260 && it.s !== ':');
      if (col.length === 0) continue;
      const t = joinItems(col);
      if (/^(t[ée]l|locataire|code\s|r[ée]f\.?\s|marché)/i.test(t)) break;
      addrLines.push(t);
      if (POSTAL_RE.test(t)) break;
    }
    const postal = addrLines.find((t) => POSTAL_RE.test(t)) || '';
    const floorLine = addrLines.find((t) => /[ée]tage/i.test(t) && !POSTAL_RE.test(t));
    if (floorLine) {
      const fm = floorLine.match(/(\d+)\s*°?\s*[ée]tage|[ée]tage\s*:?\s*(\d+)/i);
      const n = fm ? (fm[1] || fm[2]) : null;
      if (n && n !== '99') floor = `${n}${n === '0' ? '' : ''}${/^\d+$/.test(n) ? (n === '1' ? 'er' : 'e') : ''} étage`;
      else if (!n && /rdc|rez/i.test(floorLine)) floor = 'RDC';
    }
    const others = addrLines.filter((t) => t !== postal && t !== floorLine);
    const street = others[0] || '';
    complement = others.slice(1).join(', ');
    address = [expandStreet(street), postal].filter(Boolean).join(', ');
  }
  if (!address) warnings.push("Adresse (lieu d'exécution) introuvable.");

  // --- Téléphones du locataire : mobile / portable en premier
  const TEL = 't[ée]l[ée]?p?h?o?n?e?\\.?';
  const phones = [
    phoneAfterLabel(lines, new RegExp(`${TEL}\\s*(mobile|portable)`, 'i')),
    phoneAfterLabel(lines, new RegExp(`${TEL}\\s*domicile`, 'i')),
    phoneAfterLabel(lines, new RegExp(`${TEL}\\s*(autre|travail)`, 'i')),
  ].filter(Boolean).filter((p, i, arr) => arr.indexOf(p) === i);

  // --- Contact / chargé d'affaire + son téléphone
  let contact = null;
  let contactPhone = null;
  const ct = findItem(lines, /^contact\s*:?$/i);
  if (ct) {
    const after = ct.line.items.filter((it) => it.x > ct.item.x);
    const telLabel = after.find((it) => /t[ée]l[ée]phone/i.test(it.s));
    contact = joinItems(after.filter((it) => it.s !== ':' && (!telLabel || it.x < telLabel.x))) || null;
    if (telLabel) {
      const m = joinItems(after.filter((it) => it.x > telLabel.x)).match(PHONE_RE);
      contactPhone = m ? cleanPhone(m[0]) : null;
    }
  }
  const utilisateur = valueAfterLabel(lines, /^utilisateur\s*:?$/i, /^(fournisseur|march)/i);
  const organisme = valueAfterLabel(lines, /^organisme\s*:?$/i, /^(exercice|service)/i);
  const service = valueAfterLabel(lines, /^service\s*:?$/i, /^(utilisateur|\d{3}T|\d{5}\s)/i);
  if (!contact && utilisateur) contact = utilisateur;

  // --- Références
  const reference = (flat.match(/r[ée]f(?:[ée]rence)?\.?\s*(?:du\s+)?patrimoine\s*:?\s*(\d[\d ]{3,}\d)/i) || [])[1] || null;
  const codeLgt = (flat.match(/code\s+lgt\s*:?\s*(\d+)/i) || [])[1] || null;

  // --- Délai d'exécution
  let delai = null;
  const dm = flat.match(/d[ée]lai d['’]ex[ée]cution\s*:?\s*(\d+)?\s*(?:jour\(s\)|jours)?[\s\S]{0,80}?du\s+(\d{2}[./]\d{2}[./]\d{2,4})\s+au\s+(\d{2}[./]\d{2}[./]\d{2,4})/i);
  if (dm) {
    const from = parseDateStr(dm[2], docYear);
    const to = parseDateStr(dm[3], from ? from.slice(0, 4) : docYear);
    delai = { days: dm[1] ? Number(dm[1]) : null, from, to };
  }

  // --- Tableau des lignes (BT : Pièce / Réf. / Libellé / Quantité / Unité)
  const rows = [];
  const header = lines.find((l) => l.items.some((i) => /^libell/i.test(i.s)) && l.items.some((i) => /^quantit/i.test(i.s)));
  if (header) {
    const xOf = (re) => (header.items.find((i) => re.test(i.s)) || {}).x;
    const pieceX = xOf(/^pi[èe]ce/i) ?? 0;
    const refX = xOf(/^r[ée]f/i) ?? pieceX + 60;
    const libX = xOf(/^libell/i);
    const qtyX = xOf(/^quantit/i);
    const unitX = xOf(/^unit/i) ?? qtyX + 50;
    for (const l of lines) {
      if (l.y >= header.y - 2) continue;
      if (/signature|observation|en cas d['’]impossibilit|intervention effectu/i.test(l.text)) break;
      const inCol = (a, b) => joinItems(l.items.filter((it) => it.x >= a - 4 && it.x < b - 4 && it.s !== ':'));
      const libelle = inCol(libX, qtyX);
      if (!libelle) continue;
      rows.push({
        piece: inCol(pieceX, refX),
        ref: inCol(refX, libX),
        libelle,
        qty: inCol(qtyX, unitX),
        unit: joinItems(l.items.filter((it) => it.x >= unitX - 4)),
      });
    }
  }

  // --- Demande de devis : nature des travaux (quantité / pièce / article) + descriptif
  const natureRows = [];
  const natHeader = lines.find((l) => l.items.some((i) => /^quantit/i.test(i.s)) && l.items.some((i) => /^article/i.test(i.s)));
  if (natHeader) {
    const xOf = (re) => (natHeader.items.find((i) => re.test(i.s)) || {}).x;
    const qX = xOf(/^quantit/i) ?? 0;
    const pX = xOf(/^pi[èe]ce/i) ?? qX + 60;
    const aX = xOf(/^article/i) ?? pX + 50;
    for (const l of lines) {
      if (l.y >= natHeader.y - 2) continue;
      if (/^descriptif/i.test(l.text)) break;
      const inCol = (a, b) => joinItems(l.items.filter((it) => it.x >= a - 4 && it.x < b - 4));
      const article = joinItems(l.items.filter((it) => it.x >= aX - 4)).replace(/^article libre\s*:\s*/i, '');
      const piece = inCol(pX, aX);
      if (!article && !piece) continue;
      natureRows.push({ qty: inCol(qX, pX), piece, article });
    }
  }
  const descriptif = [];
  const desc = findItem(lines, /^descriptif\b/i);
  if (desc) {
    for (const l of lines) {
      if (l.y >= desc.line.y - 2) continue;
      if (l.y < 140) break;
      const left = l.items.filter((it) => it.x < 330);
      const t = joinItems(left);
      if (!t) continue;
      if (/^(pour|date|signature)\b/i.test(t)) break;
      descriptif.push(t);
    }
  }

  // --- Observations (BT)
  const observations = [];
  const obs = findItem(lines, /^observation/i);
  if (obs) {
    for (const l of lines) {
      if (l.y >= obs.line.y - 2) continue;
      if (/intervention effectu|heure d['’]arriv|signature/i.test(l.text)) break;
      if (l.text) observations.push(l.text);
    }
  }

  // --- Interventions du bon
  const prettyPiece = (p) => String(p || '').replace(/^Hall(?=d['’])/i, 'Hall ').trim();
  let interventions = [];
  if (type === 'demande_devis' || (natureRows.length && !rows.length)) {
    const piece = natureRows[0]?.piece ? ` — ${natureRows[0].piece}` : '';
    if (descriptif.length) interventions = [{ type: `Devis : ${descriptif[0].replace(/^devis\s*:?\s*/i, '')}${piece}` }];
    else if (natureRows.length) interventions = natureRows.map((r) => ({ type: `Devis : ${r.article || 'travaux'}${r.piece ? ` — ${r.piece}` : ''}` }));
    else interventions = [{ type: 'Demande de devis' }];
  } else {
    interventions = rows.map((r) => {
      const q = Number(String(r.qty).replace(',', '.'));
      return { type: `${r.libelle}${r.piece ? ` — ${prettyPiece(r.piece)}` : ''}${q > 1 ? ` (×${q})` : ''}` };
    });
    if (!interventions.length && descriptif.length) interventions = [{ type: descriptif[0] }];
    if (!interventions.length) {
      interventions = [{ type: 'Intervention (à préciser)' }];
      warnings.push('Aucune ligne de travaux trouvée dans le PDF : intitulé à compléter.');
    }
  }

  return {
    type, number, date, client_name, phones, address, complement, floor,
    contact, contactPhone, organisme, service, utilisateur, reference, codeLgt, delai,
    rows, natureRows, descriptif, observations, interventions, warnings,
  };
};

// ------------------------------------------------------------ bon pré-rempli
const normTokens = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).sort().join(' ');

// Chargé d'affaire : retrouve l'orthographe déjà connue (« Nordine Djadja »)
// à partir du contact du BT (« DJADJA NORDINE »), sinon met en forme.
const matchChargeAffaire = (name, options = []) => {
  if (!name) return '';
  const key = normTokens(name);
  const found = options.find((o) => normTokens(o) === key);
  return found || titleCase(name);
};

const fmtFr = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

export const buildOrderPrefill = (parsed, { id, chargeAffaireOptions = [], attachment = null } = {}) => {
  const desc = [];
  if (parsed.complement || parsed.floor) {
    desc.push(`Complément d'adresse : ${[parsed.complement, parsed.floor].filter(Boolean).join(' — ')}`);
  }
  if (parsed.type === 'demande_devis') {
    const org = [parsed.organisme, parsed.service && `service ${parsed.service}`, parsed.utilisateur && `utilisateur ${parsed.utilisateur}`].filter(Boolean).join(' — ');
    if (org) desc.push(`Demande de devis ${parsed.number ? `n° ${parsed.number} ` : ''}: ${org}`);
  } else if (parsed.contact || parsed.contactPhone) {
    desc.push(`Contact donneur d'ordre : ${[parsed.contact, parsed.contactPhone].filter(Boolean).join(' — ')}`);
  }
  if (parsed.delai) {
    const d = parsed.delai;
    const what = parsed.type === 'demande_devis' ? 'Délai de réponse' : "Délai d'exécution";
    desc.push(`${what} : ${d.days ? `${d.days} jour(s), ` : ''}du ${fmtFr(d.from)} au ${fmtFr(d.to)}`);
  }
  if (parsed.codeLgt) desc.push(`Code logement : ${parsed.codeLgt}`);
  if (parsed.descriptif.length) desc.push(`Descriptif : ${parsed.descriptif.join(' / ')}`);
  if (parsed.natureRows.length) {
    desc.push(`Nature des travaux : ${parsed.natureRows.map((r) => [r.qty, r.piece, r.article].filter(Boolean).join(' ')).join(' ; ')}`);
  }
  if (parsed.observations.length) desc.push(`Observations : ${parsed.observations.join(' / ')}`);

  return {
    id,
    category: parsed.type === 'bon_travaux' ? 'bon_travaux' : 'petites_interventions',
    client_name: parsed.client_name || '',
    client_phone: parsed.phones[0] || '',
    client_phone2: parsed.phones[1] || '',
    client_phone3: parsed.phones[2] || '',
    address: parsed.address || '',
    description: desc.join('\n'),
    received_date: parsed.date || new Date().toISOString().slice(0, 10),
    bt_number: parsed.number || '',
    reference: parsed.reference || '',
    charge_affaire: matchChargeAffaire(parsed.contact, chargeAffaireOptions),
    interventions: parsed.interventions.map((iv) => newIntervention(iv.type)),
    attachments: attachment ? [attachment] : [],
    scheduled_date: '',
    scheduled_time: null,
    is_urgent: false,
    field_status: 'auto',
    devis_valide: false,
    devis_valide_date: '',
    assigned_to: '',
  };
};

export const importBtPdf = async (file) => parseBtDocument(await extractPdfPages(file));
