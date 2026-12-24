// Actions du delegation poker sur la base partagée (Firebase en production, mémoire pour les tests et la démo).
// database.rules.json (branche delegation, publiée depuis le dépôt roti) applique les mêmes contraintes côté base.

import {
  MAX_DECISIONS, ROOM_TTL_MS, STATUS, decisionsOf, generateCode, generateId, isValidCode, isValidLevel, isValidRoundKey,
  nextRoundKey, normalizeText, parseDecisions, validateDecision, validateName, validateTitle,
} from './delegation-core.js?v=__VERSION__';

export const ROOT = 'delegation';
const roomPath = (code) => `${ROOT}/rooms/${code}`;
const done = (promise) => promise.then(() => true, () => false);

function cryptoRandom() {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}

export function createDelegationStore(db, { random = cryptoRandom } = {}) {
  let stopPresence = null;
  let presenceFor = null;

  const store = {
    get uid() { return db.uid; },
    start: () => db.start(),
    onConnection: (callback) => db.onConnection(callback),

    // ------------------------------------------------------------ Animateur

    /** Supprime, parmi les séances de cet appareil, celles de plus de 180 jours. */
    async sweepExpired(codes = []) {
      const limit = db.serverNow() - ROOM_TTL_MS;
      await Promise.all([...new Set(codes)].filter(isValidCode).map(async (code) => {
        const createdAt = await db.get(`${ROOT}/expiry/${code}/createdAt`).catch(() => null);
        if (typeof createdAt === 'number' && createdAt < limit) await store.deleteRoom(code);
      }));
    },

    /** Crée une séance, avec ses décisions (une par ligne) ; le navigateur appelant en devient l'animateur. */
    async createRoom(rawTitle = '', { decisions = '', mine = [] } = {}) {
      const lines = parseDecisions(decisions);
      const error = validateTitle(rawTitle) ?? lines.map(validateDecision).find(Boolean)
        ?? (lines.length > MAX_DECISIONS ? `${MAX_DECISIONS} décisions au plus par séance.` : null);
      if (error) throw Object.assign(new Error(error), { user: true });
      await store.sweepExpired(mine);
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const code = generateCode(random);
        if (!(await db.claim(`${ROOT}/expiry/${code}`, { createdAt: db.TIMESTAMP, hostUid: db.uid }))) continue;
        const createdAt = (await db.get(`${ROOT}/expiry/${code}/createdAt`)) ?? db.serverNow();
        await db.set(`${roomPath(code)}/meta`, {
          hostUid: db.uid, createdAt, title: normalizeText(rawTitle), status: STATUS.idle, round: '0',
        });
        if (lines.length) await store.writeDecisions(code, lines);
        return { code, createdAt };
      }
      throw new Error('Impossible de trouver un code de salle libre.');
    },

    writeDecisions(code, titles, after = 0) {
      const start = Math.max(db.serverNow(), after + 1); // toujours après la dernière décision
      return db.update(`${roomPath(code)}/decisions`,
        Object.fromEntries(titles.map((title, i) => [generateId(random), { title, order: start + i }])));
    },

    /** Ajoute une décision ; renvoie null ou un message d'erreur. */
    async addDecision(code, rawTitle) {
      const title = normalizeText(rawTitle);
      const error = validateDecision(title);
      if (error) return error;
      const list = decisionsOf(await db.get(`${roomPath(code)}/decisions`).catch(() => null));
      if (list.length >= MAX_DECISIONS) return `${MAX_DECISIONS} décisions au plus par séance.`;
      if (list.some((d) => d.title.toLowerCase() === title.toLowerCase())) return 'Cette décision est déjà dans la liste.';
      return (await done(store.writeDecisions(code, [title], list.at(-1)?.order))) ? null : 'Ajout impossible pour l\'instant : réessayez.';
    },

    /** Retire une décision, sauf celle qui est à l'écran. */
    async removeDecision(code, id) {
      const meta = await db.get(`${roomPath(code)}/meta`).catch(() => null);
      if (!meta || (meta.decision === id && meta.status !== STATUS.idle)) return false;
      return done(db.remove(`${roomPath(code)}/decisions/${id}`));
    },

    /** Met une décision au vote (ou la fait revoter) dans un tour vierge ; refusé tant qu'un vote est ouvert. */
    async startVote(code, id) {
      const meta = await db.get(`${roomPath(code)}/meta`).catch(() => null);
      const round = nextRoundKey(meta);
      if (!meta || !round || meta.status === STATUS.open) return false;
      return done(db.update(`${roomPath(code)}/meta`, { round, status: STATUS.open, decision: id }));
    },

    reveal: (code) => done(db.set(`${roomPath(code)}/meta/status`, STATUS.revealed)),
    /** Rouvre le tour en cours, pour un retardataire. */
    reopen: (code) => done(db.set(`${roomPath(code)}/meta/status`, STATUS.open)),

    /** Annule le vote ouvert : ses votes sont effacés, personne ne les verra. */
    async cancelVote(code, round) {
      return done(db.update(roomPath(code), { [`rounds/${round}/votes`]: null, 'meta/status': STATUS.idle }));
    },

    /** Inscrit le niveau retenu au board, avec le vote du manager et la moyenne de l'équipe de ce tour. */
    agree(code, id, { level, round, manager = null, team = null }) {
      if (!isValidLevel(level) || !isValidRoundKey(String(round))) return Promise.resolve(false);
      return done(db.update(`${roomPath(code)}/decisions/${id}`, { level, round: String(round), manager, team }));
    },

    deleteRoom(code) {
      return done(db.update(ROOT, { [`rooms/${code}`]: null, [`expiry/${code}`]: null }));
    },

    watchParticipants: (code, callback) => db.onValue(`${roomPath(code)}/participants`, callback),

    /** Résumé pour « Mes séances » : null si elle n'existe plus, undefined si la lecture est impossible. */
    async summary(code) {
      try {
        const meta = await db.get(`${roomPath(code)}/meta`);
        if (!meta) return null;
        const list = decisionsOf(await db.get(`${roomPath(code)}/decisions`));
        return {
          code, title: meta.title ?? '', createdAt: meta.createdAt, isHost: meta.hostUid === db.uid,
          total: list.length, decided: list.filter((d) => d.level !== null).length,
        };
      } catch { return undefined; }
    },

    // ------------------------------------------------------------ Tous

    getMeta: (code) => db.get(`${roomPath(code)}/meta`),
    watchMeta: (code, callback) => db.onValue(`${roomPath(code)}/meta`, callback),
    watchDecisions: (code, callback) => db.onValue(`${roomPath(code)}/decisions`, callback),
    watchPeople: (code, callback) => db.onValue(`${roomPath(code)}/people`, callback),
    /** Votes d'un tour : l'animateur à tout moment, les participants après la révélation. */
    watchVotes: (code, round, callback) => db.onValue(`${roomPath(code)}/rounds/${round}/votes`, callback),

    // ------------------------------------------------------------ Participant

    /** S'inscrit ou change de prénom ; renvoie null ou un message d'erreur. */
    async join(code, rawName, manager = false) {
      const error = validateName(rawName);
      if (error) return error;
      const ok = await done(db.set(`${roomPath(code)}/people/${db.uid}`, { name: normalizeText(rawName), manager: Boolean(manager) }));
      return ok ? null : 'Inscription impossible pour l\'instant : réessayez.';
    },

    watchMyVote(code, round, callback) {
      return db.onValue(`${roomPath(code)}/rounds/${round}/votes/${db.uid}`, (v) => callback(isValidLevel(v) ? v : null));
    },

    vote(code, round, value) {
      if (!isValidLevel(value) || !isValidRoundKey(String(round))) return Promise.resolve(false);
      return done(db.set(`${roomPath(code)}/rounds/${round}/votes/${db.uid}`, value));
    },

    openPresence(code) {
      if (presenceFor === code) return;
      stopPresence?.();
      presenceFor = code;
      stopPresence = db.presence(`${roomPath(code)}/participants/${db.uid}/connections`);
    },

    async closePresence() {
      const stop = stopPresence;
      stopPresence = null;
      presenceFor = null;
      await stop?.();
    },
  };
  return store;
}
