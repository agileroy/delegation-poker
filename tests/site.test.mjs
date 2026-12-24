// Page publiée : aucune ressource externe (ni police, ni CDN, ni traceur), seul Firebase est chargé par firebase-db.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { balanceShape } from '../site/js/balance.js';

const site = new URL('../site/', import.meta.url);
const read = (path) => readFileSync(new URL(path, site), 'utf8');

test('aucune ressource externe dans le HTML et le CSS', () => {
  const html = read('index.html');
  const loaded = [...html.matchAll(/<(?:script|link|img|source|iframe)\b[^>]*(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(loaded, []);
  assert.ok(!/url\(\s*['"]?https?:|@import/.test(read('app.css')));
});

test('seul firebase-db.js parle à un service tiers (Firebase)', () => {
  for (const file of readdirSync(new URL('js/', site))) {
    const hosts = [...read(`js/${file}`).matchAll(/https:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]);
    const allowed = file === 'firebase-db.js' ? ['www.gstatic.com']
      : file === 'firebase-config.js' ? ['roti-vleroy-default-rtdb.europe-west1.firebasedatabase.app'] : [];
    for (const host of hosts) assert.ok(allowed.includes(host), `${file} : ${host}`);
  }
});

test('chaque élément demandé par ui.js existe dans la page', () => {
  const html = read('index.html');
  for (const [, id] of read('js/ui.js').matchAll(/\$\('([a-z-]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), id);
});

test('balance : la part du manager diminue du niveau 1 au niveau 7, le dessin tient dans son cadre', () => {
  for (let level = 1; level <= 7; level += 1) {
    const { lead, team } = balanceShape(level);
    if (level > 1) assert.ok(lead.r < balanceShape(level - 1).lead.r && team.r > balanceShape(level - 1).team.r);
    assert.ok(lead.cx - lead.r >= 0 && team.cx + team.r <= 56);
  }
});
