// Parcours complets sur un serveur en mémoire soumis aux règles (copie de database.rules.json du dépôt roti,
// seul éditeur des règles du projet roti-vleroy), évaluées par le simulateur de tests/rules-sim.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createMemoryServer } from '../site/js/memory-db.js';
import { createDelegationStore, ROOT } from '../site/js/delegation-store.js';
import { decisionsOf, readRound, ROOM_TTL_MS } from '../site/js/delegation-core.js';
import { createRulesChecker } from './rules-sim.mjs';

const rulesText = await readFile(new URL('./database.rules.json', import.meta.url), 'utf8');
const checker = createRulesChecker(JSON.parse(rulesText));
const room = (code) => `${ROOT}/rooms/${code}`;
const rejects = (promise) => assert.rejects(promise, /PERMISSION_DENIED/);

function setup() {
  let clock = 1_800_000_000_000;
  const server = createMemoryServer({ now: () => clock, rules: checker });
  const make = (uid) => { const db = server.client(uid); return { db, store: createDelegationStore(db) }; };
  return { server, make, tick: (ms) => { clock += ms; } };
}

/** Séance avec deux décisions, un manager (alice) et deux équipiers. */
async function session() {
  const ctx = setup();
  const host = ctx.make('host');
  const { code } = await host.store.createRoom(' Équipe  Paiement ', { decisions: 'Congés\nBudget' });
  const [alice, bob, chloe] = ['alice', 'bob', 'chloe'].map(ctx.make);
  assert.equal(await alice.store.join(code, 'Alice', true), null);
  assert.equal(await bob.store.join(code, 'Bob'), null);
  assert.equal(await chloe.store.join(code, 'Chloé'), null);
  const [conges, budget] = decisionsOf(ctx.server.read(`${room(code)}/decisions`));
  return { ...ctx, host, code, alice, bob, chloe, conges, budget };
}

test('copie des règles : fichier partagé complet, avec la branche delegation', () => {
  const { rules } = JSON.parse(rulesText);
  assert.equal(rulesText, `${JSON.stringify(JSON.parse(rulesText), null, 2)}\n`);
  assert.ok(rules.delegation && rules.confiance && rules.roti && rules.meteo && rules.quizz);
});

test('création : séance en attente, décisions dans l\'ordre, saisies contrôlées', async () => {
  const { server, code, conges, budget, make } = await session();
  const { status, round, title } = server.read(`${room(code)}/meta`);
  assert.deepEqual([status, round, title], ['idle', '0', 'Équipe Paiement']);
  assert.deepEqual([conges.title, budget.title], ['Congés', 'Budget']);
  await assert.rejects(make('x').store.createRoom('x'.repeat(81)), /80/);
  await assert.rejects(make('x').store.createRoom('', { decisions: 'x'.repeat(101) }), /100/);
});

test('parcours : vote caché, révélation, niveau retenu, décision suivante', async () => {
  const { server, host, code, alice, bob, chloe, conges, budget } = await session();
  assert.equal(await bob.store.vote(code, 1, 5), false, 'pas de vote avant l\'ouverture');
  assert.ok(await host.store.startVote(code, conges.id));
  assert.ok(await alice.store.vote(code, 1, 3));
  assert.ok(await bob.store.vote(code, 1, 5));
  assert.ok(await bob.store.vote(code, 1, 6), 'modifiable');
  assert.ok(await chloe.store.vote(code, 1, 6));
  assert.equal(await chloe.store.vote(code, 1, 8), false);
  await rejects(bob.db.get(`${room(code)}/rounds/1/votes`));
  assert.equal(await host.store.startVote(code, budget.id), false, 'pas d\'autre vote pendant un vote ouvert');

  assert.ok(await host.store.reveal(code));
  assert.equal(await bob.store.vote(code, 1, 1), false, 'votes figés');
  const result = readRound(await bob.db.get(`${room(code)}/rounds/1/votes`), await bob.db.get(`${room(code)}/people`));
  assert.deepEqual([result.kind, result.manager, result.team, result.suggested], ['spread', 3, 6, 5]);
  assert.ok(await host.store.agree(code, conges.id, { level: 5, round: '1', manager: result.manager, team: result.team }));
  assert.deepEqual(server.read(`${room(code)}/decisions/${conges.id}`),
    { title: 'Congés', order: conges.order, level: 5, round: '1', manager: 3, team: 6 });

  assert.ok(await host.store.startVote(code, budget.id));
  assert.equal(server.read(`${room(code)}/meta/round`), '2');
  await rejects(bob.db.get(`${room(code)}/rounds/2/votes`));
  assert.equal((await host.store.summary(code)).decided, 1);
});

test('revoter, rouvrir, retenir sans vote de manager', async () => {
  const { server, host, code, bob, chloe, conges } = await session();
  await host.store.startVote(code, conges.id);
  await bob.store.vote(code, 1, 2);
  await host.store.reveal(code);
  assert.ok(await host.store.reopen(code));
  assert.ok(await chloe.store.vote(code, 1, 7), 'retardataire');
  await host.store.reveal(code);
  assert.ok(await host.store.startVote(code, conges.id), 'revote');
  assert.equal(server.read(`${room(code)}/rounds/2`), null, 'tour vierge');
  await bob.store.vote(code, 2, 4);
  await host.store.reveal(code);
  assert.ok(await host.store.agree(code, conges.id, { level: 4, round: '2', team: 4 }));
});

test('annuler un vote : votes effacés, jamais lisibles, puis nouveau vote possible', async () => {
  const { server, host, code, bob, conges, budget } = await session();
  await host.store.startVote(code, conges.id);
  await bob.store.vote(code, 1, 2);
  assert.ok(await host.store.cancelVote(code, 1));
  assert.equal(server.read(`${room(code)}/rounds/1`), null);
  assert.equal(server.read(`${room(code)}/meta/status`), 'idle');
  assert.ok(await host.store.startVote(code, budget.id));
  assert.equal(server.read(`${room(code)}/meta/round`), '2');
});

test('un participant ne pilote pas la séance et ne vote que pour lui, après s\'être inscrit', async () => {
  const { host, code, bob, conges, make } = await session();
  assert.equal(await bob.store.startVote(code, conges.id), false);
  assert.equal(await bob.store.addDecision(code, 'Pirate'), 'Ajout impossible pour l\'instant : réessayez.');
  assert.equal(await bob.store.removeDecision(code, conges.id), false);
  assert.equal(await bob.store.agree(code, conges.id, { level: 7, round: '1' }), false);
  assert.equal(await bob.store.deleteRoom(code), false);
  await host.store.startVote(code, conges.id);
  assert.equal(await bob.store.reveal(code), false);
  assert.equal(await bob.store.cancelVote(code, 1), false);
  await rejects(bob.db.set(`${room(code)}/rounds/1/votes/chloe`, 1));
  await rejects(bob.db.set(`${room(code)}/people/chloe`, { name: 'Pirate', manager: false }));
  assert.equal(await make('intrus').store.vote(code, 1, 4), false, 'non inscrit');
});

test('décisions : ajout, doublon, limite, retrait sauf celle à l\'écran', async () => {
  const { server, host, code, conges, budget } = await session();
  assert.equal(await host.store.addDecision(code, ' Outils '), null);
  assert.match(await host.store.addDecision(code, 'outils'), /déjà/);
  await host.store.startVote(code, conges.id);
  assert.equal(await host.store.removeDecision(code, conges.id), false);
  assert.ok(await host.store.removeDecision(code, budget.id));
  assert.deepEqual(decisionsOf(server.read(`${room(code)}/decisions`)).map((d) => d.title), ['Congés', 'Outils']);
  assert.equal(await host.store.startVote(code, budget.id), false, 'décision retirée');
  for (let i = 0; i < 28; i += 1) assert.equal(await host.store.addDecision(code, `D${i}`), null);
  assert.match(await host.store.addDecision(code, 'De trop'), /30/);
});

test('suppression par l\'animateur et purge à 180 jours', async () => {
  const { server, host, code, tick, make } = await session();
  tick(31 * 86400000);
  assert.equal(await make('x').store.deleteRoom(code), false, 'pas avant 180 jours');
  tick(ROOM_TTL_MS);
  await host.store.createRoom('Nouvelle', { mine: [code] });
  assert.equal(server.read(room(code)), null);
  assert.equal(await host.store.summary(code), null);
});
