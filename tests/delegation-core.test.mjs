import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVELS, levelLabel, isValidLevel, isValidRoundKey, roundOf, nextRoundKey, generateCode, isValidCode, normalizeCode, generateId,
  validateDecision, validateName, validateTitle, parseDecisions, readRound, roundMessage, gapText, decisionsOf, nextDecision,
  summaryText, parseMine, addMine, removeMine, connectedCount,
} from '../site/js/delegation-core.js';

const people = {
  a: { name: 'Alice', manager: true }, b: { name: 'Bob', manager: false },
  c: { name: 'Chloé', manager: false }, d: { name: 'David', manager: false },
};

test('sept niveaux, du manager à l\'équipe', () => {
  assert.deepEqual(LEVELS.map((l) => l.name), ['Dire', 'Vendre', 'Consulter', 'Convenir', 'Conseiller', 'S\'enquérir', 'Déléguer']);
  assert.deepEqual(LEVELS.map((l) => l.value), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(levelLabel(4), '4 · Convenir');
  assert.equal(levelLabel(8), '');
  assert.ok(isValidLevel(1) && isValidLevel(7));
  for (const bad of [0, 8, 2.5, '3', null]) assert.ok(!isValidLevel(bad));
});

test('tours : « 0 » avant le premier vote, 99 au plus', () => {
  assert.ok(isValidRoundKey('1') && isValidRoundKey('99'));
  for (const bad of ['0', '100', '01', 1]) assert.ok(!isValidRoundKey(bad));
  assert.equal(roundOf({ round: '0' }), 0);
  assert.equal(nextRoundKey({ round: '0' }), '1');
  assert.equal(nextRoundKey({ round: '99' }), null);
});

test('lecture d\'un tour : extrêmes, moyenne proposée, manager et équipe', () => {
  const r = readRound({ a: 2, b: 5, c: 6, d: 6 }, people);
  assert.equal(r.kind, 'spread');
  assert.deepEqual([r.min, r.max, r.suggested, r.manager, r.team], [2, 6, 5, 2, 5.7]);
  assert.equal(roundMessage(r).hint, 'Alice (2), puis Chloé et David (6) expliquent leur choix. Ensuite, on revote.');
  assert.equal(gapText(r.manager, r.team), 'Manager 2, équipe 5,7 : l\'équipe se voit plus autonome que ne le voit le manager.');
});

test('consensus, presque d\'accord, vote unique, aucun vote', () => {
  assert.equal(roundMessage(readRound({ a: 4, b: 4 }, people)).title, 'Consensus : 4 · Convenir');
  assert.equal(readRound({ a: 4, b: 5 }, people).kind, 'close');
  assert.equal(roundMessage(readRound({ b: 3 }, people)).title, 'Un seul vote : 3 · Consulter');
  assert.equal(readRound(null, people).kind, 'none');
  assert.equal(readRound({ b: 9 }, people).kind, 'none');
});

test('écart manager / équipe : rien sans manager, avec deux managers ou sous un niveau', () => {
  assert.equal(readRound({ b: 2, c: 5 }, people).manager, null);
  assert.equal(readRound({ a: 2, b: 5 }, { a: { name: 'A', manager: true }, b: { name: 'B', manager: true } }).manager, null);
  assert.equal(gapText(null, 5), '');
  assert.equal(gapText(5, 5.5), '');
  assert.match(gapText(6, 3), /prêt à déléguer plus/);
});

test('saisies : décisions une par ligne sans doublon, longueurs', () => {
  assert.deepEqual(parseDecisions(' Congés \n\ncongés\r\nChoix   techniques'), ['Congés', 'Choix techniques']);
  assert.equal(validateDecision('x'.repeat(100)), null);
  assert.match(validateDecision('x'.repeat(101)), /100/);
  assert.match(validateDecision(' '), /Écrivez/);
  assert.match(validateName(''), /prénom/);
  assert.match(validateName('x'.repeat(21)), /20/);
  assert.match(validateTitle('x'.repeat(81)), /80/);
});

test('board : ordre, prochaine décision, synthèse', () => {
  const decisions = {
    bbb: { title: 'Budget', order: 2 }, aaa: { title: 'Congés', order: 1, level: 6, manager: 4, team: 6.5 }, ccc: { title: 'Outils', order: 3 },
  };
  assert.deepEqual(decisionsOf(decisions).map((d) => d.title), ['Congés', 'Budget', 'Outils']);
  assert.equal(nextDecision(decisions).id, 'bbb');
  assert.equal(nextDecision(decisions, 'bbb').id, 'ccc');
  assert.equal(nextDecision({ aaa: decisions.aaa }), null);
  const text = summaryText({ title: 'Équipe Paiement' }, decisions);
  assert.match(text, /^Delegation board · Équipe Paiement\n\n- Congés : 6 · S'enquérir\./);
  assert.match(text, /Manager 4, équipe 6,5/);
  assert.match(text, /Reste à décider :\n- Budget\n- Outils$/);
});

test('codes, identifiants, Mes séances, présence', () => {
  assert.equal(normalizeCode(' ab cd '), 'ABCD');
  for (let i = 0; i < 50; i += 1) { assert.ok(isValidCode(generateCode())); assert.match(generateId(), /^[a-z0-9]{8}$/); }
  const list = addMine(addMine([], 'ABCD', 1), 'EFGH', 2);
  assert.deepEqual(list.map((e) => e.code), ['EFGH', 'ABCD']);
  assert.deepEqual(removeMine(list, 'EFGH'), [{ code: 'ABCD', createdAt: 1 }]);
  assert.deepEqual(parseMine('pas du json'), []);
  assert.equal(connectedCount({ a: { connections: { x: true } }, b: {} }), 1);
});
