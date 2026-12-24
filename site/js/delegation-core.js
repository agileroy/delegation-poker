// Logique pure du delegation poker : niveaux, code de salle, validations, lecture des votes, board et synthèse.
// Ni DOM ni base : testée avec Node.js, utilisée par delegation-store.js et ui.js.

/** Les 7 niveaux, du manager qui décide seul à l'équipe qui décide seule. */
export const LEVELS = Object.freeze([
  { value: 1, name: 'Dire', text: 'Le manager décide et informe l\'équipe.' },
  { value: 2, name: 'Vendre', text: 'Le manager décide, puis explique son choix pour convaincre.' },
  { value: 3, name: 'Consulter', text: 'Le manager demande l\'avis de l\'équipe, puis décide.' },
  { value: 4, name: 'Convenir', text: 'Le manager et l\'équipe décident ensemble.' },
  { value: 5, name: 'Conseiller', text: 'Le manager donne son avis, l\'équipe décide.' },
  { value: 6, name: 'S\'enquérir', text: 'L\'équipe décide, puis explique son choix au manager.' },
  { value: 7, name: 'Déléguer', text: 'L\'équipe décide, sans avoir à en rendre compte.' },
].map(Object.freeze));
export const MIN_LEVEL = 1;
export const MAX_LEVEL = 7;

/** Exemples proposés quand la liste est vide. */
export const EXAMPLES = Object.freeze([
  'Dates de congés', 'Recruter un nouveau membre', 'Choix techniques', 'Priorités du sprint',
  'Télétravail', 'Budget formation', 'Achat d\'outils', 'Horaires des réunions',
]);

export const MAX_ROUNDS = 99;
export const MAX_DECISIONS = 30;
export const TITLE_MAX = 80;
export const DECISION_MAX = 100;
export const NAME_MAX = 20;
export const CODE_LENGTH = 4;
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';
export const ID_LENGTH = 8;
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
/** Un board se relit après quelques mois : 180 jours, contre 30 pour les autres outils. */
export const ROOM_TTL_MS = 180 * 24 * 60 * 60 * 1000;
export const MINE_MAX = 50;
export const STATUS = Object.freeze({ idle: 'idle', open: 'open', revealed: 'revealed' });

/* ---------- Niveaux ---------- */

export function isValidLevel(value) {
  return Number.isInteger(value) && value >= MIN_LEVEL && value <= MAX_LEVEL;
}

/** « 4 · Convenir », chaîne vide si le niveau n'existe pas. */
export function levelLabel(value) {
  return isValidLevel(value) ? `${value} · ${LEVELS[value - 1].name}` : '';
}

/* ---------- Tours : numéro global de la séance, rangé en chaîne (« 0 » avant le premier vote) ---------- */

export function isValidRoundKey(key) {
  return typeof key === 'string' && /^[1-9][0-9]?$/.test(key);
}

export function roundOf(meta) {
  return isValidRoundKey(meta?.round) ? Number(meta.round) : 0;
}

export function nextRoundKey(meta) {
  const next = roundOf(meta) + 1;
  return next <= MAX_ROUNDS ? String(next) : null;
}

/* ---------- Code de salle et identifiants ---------- */

export function normalizeCode(code) {
  return String(code ?? '').replace(/\s+/g, '').toUpperCase();
}

export function isValidCode(code) {
  return new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`).test(code);
}

function pick(alphabet, length, random) {
  let out = '';
  for (let i = 0; i < length; i += 1) out += alphabet[Math.floor(random() * alphabet.length)];
  return out;
}

export const generateCode = (random = Math.random) => pick(CODE_ALPHABET, CODE_LENGTH, random);
export const generateId = (random = Math.random) => pick(ID_ALPHABET, ID_LENGTH, random);

/* ---------- Textes saisis ---------- */

export function normalizeText(text) {
  return String(text ?? '').trim().replace(/\s+/g, ' ');
}

export function validateTitle(title) {
  return normalizeText(title).length > TITLE_MAX ? `Le nom fait ${TITLE_MAX} caractères au plus.` : null;
}

export function validateDecision(title) {
  const { length } = normalizeText(title);
  if (!length) return 'Écrivez la décision.';
  return length > DECISION_MAX ? `Une décision fait ${DECISION_MAX} caractères au plus.` : null;
}

export function validateName(name) {
  const { length } = normalizeText(name);
  if (!length) return 'Indiquez votre prénom.';
  return length > NAME_MAX ? `Le prénom fait ${NAME_MAX} caractères au plus.` : null;
}

/** Une décision par ligne : lignes vides et doublons (sans tenir compte des majuscules) ignorés. */
export function parseDecisions(text) {
  const seen = new Set();
  return String(text ?? '').split(/\r?\n/).map(normalizeText).filter((line) => {
    const key = line.toLowerCase();
    if (!line || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/* ---------- Votes d'un tour ---------- */

const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const round1 = (value) => (value === null ? null : Math.round(value * 10) / 10);

/** Votes valides, avec prénom et rôle, du niveau le plus bas au plus haut. */
export function votesOf(votes, people) {
  return Object.entries(votes ?? {})
    .filter(([, value]) => isValidLevel(value))
    .map(([uid, value]) => ({ uid, value, name: people?.[uid]?.name ?? 'Anonyme', manager: people?.[uid]?.manager === true }))
    .sort((a, b) => a.value - b.value || a.name.localeCompare(b.name, 'fr'));
}

/**
 * Lecture d'un tour : { kind, list, min, max, low, high, suggested, manager, team }.
 * `kind` : none (aucun vote), consensus (tous pareils), close (un niveau d'écart), spread (à discuter).
 * `low` / `high` : personnes aux extrêmes. `suggested` : moyenne arrondie, simple point de départ.
 * `manager` : vote du manager (null si aucun ou plusieurs) ; `team` : moyenne des autres, à une décimale.
 */
export function readRound(votes, people) {
  const list = votesOf(votes, people);
  if (!list.length) {
    return { kind: 'none', list, min: null, max: null, low: [], high: [], suggested: null, manager: null, team: null };
  }
  const min = list[0].value;
  const max = list.at(-1).value;
  const managers = list.filter((v) => v.manager);
  return {
    kind: min === max ? 'consensus' : max - min === 1 ? 'close' : 'spread',
    list,
    min,
    max,
    low: list.filter((v) => v.value === min),
    high: list.filter((v) => v.value === max),
    suggested: Math.round(mean(list.map((v) => v.value))),
    manager: managers.length === 1 ? managers[0].value : null,
    team: round1(mean(list.filter((v) => !v.manager).map((v) => v.value))),
  };
}

export function joinNames(list) {
  const names = list.map((v) => v.name);
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`;
}

/** Titre et consigne affichés après la révélation. */
export function roundMessage(result) {
  if (result.kind === 'none') return { title: 'Aucun vote', hint: '' };
  if (result.list.length === 1) return { title: `Un seul vote : ${levelLabel(result.min)}`, hint: '' };
  if (result.kind === 'consensus') return { title: `Consensus : ${levelLabel(result.min)}`, hint: 'Tout le monde a choisi le même niveau.' };
  if (result.kind === 'close') return { title: 'Presque d\'accord', hint: `Un niveau d'écart : ${levelLabel(result.min)} ou ${levelLabel(result.max)}.` };
  return {
    title: 'À discuter',
    hint: `${joinNames(result.low)} (${result.min}), puis ${joinNames(result.high)} (${result.max}) expliquent leur choix. Ensuite, on revote.`,
  };
}

export function formatNumber(value) {
  return value === null || value === undefined ? '–' : String(value).replace('.', ',');
}

/** Écart entre le vote du manager et la moyenne de l'équipe, chaîne vide s'il est inférieur à un niveau. */
export function gapText(manager, team) {
  if (!isValidLevel(manager) || typeof team !== 'number' || Math.abs(manager - team) < 1) return '';
  const side = manager < team ? 'l\'équipe se voit plus autonome que ne le voit le manager' : 'le manager est prêt à déléguer plus que l\'équipe ne le demande';
  return `Manager ${manager}, équipe ${formatNumber(team)} : ${side}.`;
}

/* ---------- Décisions et board ---------- */

/** Décisions triées par ordre d'ajout : [{ id, title, order, level, … }]. */
export function decisionsOf(decisions) {
  return Object.entries(decisions ?? {})
    .filter(([, d]) => typeof d?.title === 'string')
    .map(([id, d]) => ({ ...d, id, level: isValidLevel(d.level) ? d.level : null }))
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
}

/** Prochaine décision sans niveau retenu, hors `exceptId` ; null s'il n'en reste pas. */
export function nextDecision(decisions, exceptId = null) {
  return decisionsOf(decisions).find((d) => d.level === null && d.id !== exceptId) ?? null;
}

export function connectedCount(participants) {
  return Object.values(participants ?? {})
    .filter((p) => p?.connections && Object.keys(p.connections).length > 0).length;
}

export function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count > 1 ? pluralForm : singular}`;
}

export function formatDate(ms) {
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms));
}

/** Board à coller dans un compte rendu ou un wiki. */
export function summaryText(meta, decisions) {
  const list = decisionsOf(decisions);
  const done = list.filter((d) => d.level !== null);
  const todo = list.filter((d) => d.level === null);
  const when = Number.isFinite(meta?.createdAt) ? ` · ${formatDate(meta.createdAt)}` : '';
  const lines = [`Delegation board · ${meta?.title || 'sans nom'}${when}`];
  if (done.length) lines.push('');
  for (const d of done) {
    lines.push(`- ${d.title} : ${levelLabel(d.level)}. ${LEVELS[d.level - 1].text}`);
    const gap = gapText(d.manager, d.team);
    if (gap) lines.push(`  ${gap}`);
  }
  if (todo.length) lines.push('', 'Reste à décider :', ...todo.map((d) => `- ${d.title}`));
  return lines.join('\n');
}

/* ---------- Mes séances (mémorisées dans le navigateur) ---------- */

export function parseMine(raw) {
  let list;
  try { list = JSON.parse(raw ?? '[]'); } catch { list = []; }
  if (!Array.isArray(list)) list = [];
  const seen = new Set();
  return list
    .filter((e) => e && isValidCode(e.code) && typeof e.createdAt === 'number')
    .sort((a, b) => b.createdAt - a.createdAt)
    .filter((e) => (seen.has(e.code) ? false : seen.add(e.code)))
    .slice(0, MINE_MAX)
    .map(({ code, createdAt }) => ({ code, createdAt }));
}

export function addMine(list, code, createdAt) {
  return parseMine(JSON.stringify([{ code, createdAt }, ...list.filter((e) => e.code !== code)]));
}

export function removeMine(list, code) {
  return list.filter((e) => e.code !== code);
}
