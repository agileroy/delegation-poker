// Interface du delegation poker : accueil (créer, rejoindre, Mes séances), vue participant et vue animateur.
// Aucune règle métier ici : elles sont dans delegation-core.js, et les accès à la base dans delegation-store.js.

import {
  LEVELS, MAX_LEVEL, MAX_DECISIONS, STATUS, EXAMPLES, levelLabel, isValidLevel, normalizeCode, normalizeText, isValidCode,
  readRound, roundMessage, gapText, votesOf, decisionsOf, nextDecision, connectedCount, plural, joinNames, parseMine, addMine,
  removeMine, formatDate, summaryText, roundOf,
} from './delegation-core.js?v=__VERSION__';
import { balanceSvg } from './balance.js?v=__VERSION__';

const $ = (id) => document.getElementById(id);
const UNREACHABLE = 'Service temps réel injoignable : vérifiez votre réseau, le VPN de l\'entreprise le bloque.';
const NOT_FOUND = 'Aucune séance avec ce code.';

/* ---------------------------------------------------------------- Outils */

function readStored(key, fallback = null) {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function writeStored(key, value) {
  try { localStorage.setItem(key, value); } catch { /* stockage indisponible */ }
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) if (child !== null && child !== undefined) node.append(child);
  return node;
}

function loadScript(src) {
  return new Promise((resolve) => {
    if (window.qrcode) { resolve(); return; }
    const script = document.createElement('script');
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.append(script);
  });
}

function qrSvg(url) {
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true, alt: `QR code : ${url}` });
  } catch {
    return '';
  }
}

/** Copie dans le presse-papiers, avec repli par sélection d'un champ caché ; renvoie true si c'est copié. */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = el('textarea', { readonly: true, 'aria-hidden': 'true', class: 'visually-hidden' });
    field.value = text;
    document.body.append(field);
    field.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    field.remove();
    return ok;
  }
}

/** Boîte de confirmation ; renvoie true si l'utilisateur confirme. */
function confirmAction(title, message, okLabel) {
  const dialog = $('confirm-dialog');
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = message;
  $('confirm-ok').textContent = okLabel;
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
    dialog.returnValue = 'cancel';
    dialog.showModal();
  });
}

function bump(node, value) {
  if (node.textContent === String(value)) return;
  node.textContent = String(value);
  const counter = node.closest('.counter');
  counter?.classList.remove('bump');
  void counter?.offsetWidth; // relance l'animation
  counter?.classList.add('bump');
}

/* ---------------------------------------------------------------- Résultats et board (partagés) */

/** Cartes révélées, de 1 à 7, avec la lecture du tour. */
function renderResults(container, result) {
  const { title, hint } = roundMessage(result);
  const columns = LEVELS.map(({ value, name }) => {
    const voters = result.list.filter((v) => v.value === value);
    return el('li', { class: `result-col${voters.length ? ' has-votes' : ''}`, 'data-level': String(value) },
      el('div', { class: 'result-names' }, voters.map((v) => el('span', {
        class: `voter${v.manager ? ' is-manager' : ''}`, title: v.manager ? `${v.name} (manager)` : v.name, text: v.name,
      }))),
      el('span', { class: 'result-level' }, el('strong', { text: String(value) }), el('span', { text: name })));
  });
  const gap = gapText(result.manager, result.team);
  container.replaceChildren(
    el('div', { class: `verdict is-${result.kind}` }, el('p', { class: 'verdict-title', text: title }), hint ? el('p', { text: hint }) : null),
    el('ul', { class: 'result-cols' }, columns),
    ...(gap ? [el('p', { class: 'gap-note', text: gap })] : []),
  );
}

/** Une ligne du board : la décision et sa piste de 7 cases. `actions` : boutons de l'animateur. */
function boardRow(decision, { current, actions = [] }) {
  const { level, manager } = decision;
  const track = el('div', {
    class: 'track', role: 'img',
    'aria-label': level ? `Niveau ${levelLabel(level)}` : 'Niveau à décider',
  }, LEVELS.map(({ value }) => el('span', {
    class: `cell${value === level ? ' is-level' : ''}${value === manager && manager !== level ? ' is-manager' : ''}`,
    'data-level': String(value), text: String(value),
  })));
  const gap = gapText(manager, decision.team);
  return el('li', { class: `board-row${current ? ' is-current' : ''}` },
    el('div', { class: 'board-main' },
      el('span', { class: 'board-name', text: decision.title }),
      el('span', { class: 'board-level', text: level ? `${levelLabel(level)}. ${LEVELS[level - 1].text}` : current ? 'À l\'écran' : 'À décider' }),
      gap ? el('span', { class: 'board-gap', text: gap }) : null),
    track,
    actions.length ? el('div', { class: 'board-actions' }, actions) : null);
}

/* ---------------------------------------------------------------- Application */

export function showFatal(message) {
  $('loading').hidden = false;
  $('loading').textContent = message;
}

export async function startApp(store, { demo = false } = {}) {
  let offline = false;
  let everConnected = false;
  let teardown = null;

  $('demo-chip').hidden = !demo;
  $('brand-mark').append(balanceSvg(4));
  $('levels-list').append(...LEVELS.map(({ value, name, text }) => el('li', { 'data-level': String(value) },
    el('span', { class: 'level-num', text: String(value) }), balanceSvg(value),
    el('span', {}, el('strong', { text: name }), el('span', { class: 'muted', text: text })))));

  try {
    await Promise.race([
      store.start(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('délai dépassé')), 15000)),
    ]);
  } catch (error) {
    console.error('Connexion refusée :', error?.code ?? error);
    offline = true;
  }

  // En démo, tous les onglets partagent le localStorage : la liste est propre à chaque onglet (utilisateur).
  const MINE_KEY = demo ? `delegation.demo-mine.${store.uid}` : 'delegation.mine';
  const NAME_KEY = demo ? `delegation.demo-name.${store.uid}` : 'delegation.name';

  if (!offline) {
    store.onConnection((connected) => {
      everConnected ||= connected;
      $('banner').hidden = connected || !everConnected;
      $('banner').textContent = 'Connexion perdue, reconnexion…';
    });
  }

  /* ------------------------------------------------------------ Navigation */

  function urlFor(params = {}) {
    const parts = [];
    if (demo) parts.push('demo');
    for (const [key, value] of Object.entries(params)) parts.push(`${key}=${encodeURIComponent(value)}`);
    return `${location.pathname}${parts.length ? `?${parts.join('&')}` : ''}`;
  }

  function go(params) {
    history.pushState(null, '', urlFor(params));
    route();
  }

  function showScreen(id) {
    $('loading').hidden = true;
    for (const screen of document.querySelectorAll('.screen')) screen.hidden = screen.id !== id;
    window.scrollTo(0, 0);
  }

  function leave(message) {
    teardown?.();
    teardown = null;
    history.replaceState(null, '', urlFor());
    showHome(message);
  }

  let routing = 0;
  async function route() {
    teardown?.();
    teardown = null;
    routing += 1;
    const mine = routing;
    const params = new URLSearchParams(location.search);
    const hostCode = normalizeCode(params.get('animer'));
    const code = hostCode || normalizeCode(params.get('salle'));
    if (offline) { showHome(UNREACHABLE); return; }
    if (!code) { showHome(); return; }
    if (!isValidCode(code)) { leave(NOT_FOUND); return; }
    $('loading').hidden = false;
    $('loading').textContent = 'Connexion…';
    const meta = await store.getMeta(code).catch(() => undefined);
    if (mine !== routing) return; // navigation entre-temps
    if (meta === undefined) { showHome(UNREACHABLE); return; }
    if (!meta) { forget(code); leave(NOT_FOUND); return; }
    if (hostCode && meta.hostUid === store.uid) { showHost(code); return; }
    if (hostCode) history.replaceState(null, '', urlFor({ salle: code }));
    showPlay(code);
  }

  window.addEventListener('popstate', () => route());
  for (const id of ['brand-link', 'host-home']) {
    $(id).href = urlFor();
    $(id).addEventListener('click', (event) => { event.preventDefault(); go({}); });
  }

  /* ------------------------------------------------------------ Mes séances */

  const readMine = () => parseMine(readStored(MINE_KEY));
  const saveMine = (list) => writeStored(MINE_KEY, JSON.stringify(list));
  function forget(code) { saveMine(removeMine(readMine(), code)); }

  function renderMine() {
    const list = readMine();
    $('mine-panel').hidden = !list.length;
    $('mine-list').replaceChildren(...list.map((entry) => {
      const name = el('span', { class: 'mine-name', text: '…' });
      const info = el('span', { class: 'mine-meta', text: formatDate(entry.createdAt) });
      const open = el('a', { class: 'button button-ghost button-small', href: urlFor({ animer: entry.code }), text: 'Ouvrir' });
      open.addEventListener('click', (event) => { event.preventDefault(); go({ animer: entry.code }); });
      const remove = el('button', { type: 'button', class: 'button button-ghost button-small button-danger', text: 'Supprimer' });
      const item = el('li', { class: 'mine-item' },
        el('div', { class: 'mine-main' }, name, info), el('div', { class: 'mine-actions' }, open, remove));
      const drop = () => { forget(entry.code); item.remove(); $('mine-panel').hidden = !readMine().length; };
      let title = `Séance ${entry.code}`;
      remove.addEventListener('click', async () => {
        if (!(await confirmDelete(title))) return;
        if (await store.deleteRoom(entry.code)) drop();
        else info.textContent = 'Suppression impossible pour l\'instant.';
      });
      store.summary(entry.code).then((summary) => {
        if (summary === undefined) { name.textContent = title; return; }
        if (summary === null || !summary.isHost) { drop(); return; }
        title = summary.title || title;
        name.textContent = title;
        info.textContent = `${formatDate(summary.createdAt)} · ${summary.total ? `${summary.decided} / ${plural(summary.total, 'décision')}` : 'aucune décision'}`;
      });
      return item;
    }));
  }

  const confirmDelete = (title) => confirmAction('Supprimer cette séance ?', `« ${title} » et son board seront effacés pour tout le monde.`, 'Supprimer');

  /* ------------------------------------------------------------ Accueil */

  function showHome(message = '') {
    document.title = 'Delegation poker';
    showScreen('screen-home');
    $('home-error').hidden = !message;
    $('home-error').textContent = message;
    $('create-error').textContent = '';
    $('join-error').textContent = '';
    $('create-submit').disabled = offline;
    $('join-submit').disabled = offline;
    if (!offline) renderMine();
  }

  $('code-input').addEventListener('input', () => { $('code-input').value = normalizeCode($('code-input').value); });

  $('create-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (offline) return;
    $('create-submit').disabled = true;
    $('create-error').textContent = '';
    try {
      const { code, createdAt } = await store.createRoom($('title-input').value, {
        decisions: $('decisions-input').value, mine: readMine().map((entry) => entry.code),
      });
      saveMine(addMine(readMine(), code, createdAt));
      $('create-form').reset();
      go({ animer: code });
    } catch (error) {
      if (!error?.user) console.error(error);
      $('create-error').textContent = error?.user ? error.message : 'Création impossible : vérifiez votre connexion, puis réessayez.';
    } finally {
      $('create-submit').disabled = false;
    }
  });

  $('join-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (offline) return;
    const code = normalizeCode($('code-input').value);
    if (!isValidCode(code)) { $('join-error').textContent = 'Le code fait 4 lettres.'; return; }
    $('join-submit').disabled = true;
    $('join-error').textContent = '';
    const meta = await store.getMeta(code).catch(() => undefined);
    $('join-submit').disabled = false;
    if (!meta) { $('join-error').textContent = meta === null ? NOT_FOUND : UNREACHABLE; return; }
    $('code-input').value = '';
    go({ salle: code });
  });

  /* ------------------------------------------------------------ Vue participant */

  const cards = LEVELS.map(({ value, name, text }) => el('button', {
    type: 'button', class: 'level-card', role: 'radio', 'aria-checked': 'false', 'data-level': String(value),
    'aria-label': `${value}, ${name} : ${text}`, onclick: () => castVote(value),
  }, el('span', { class: 'level-num', text: String(value) }), balanceSvg(value),
  el('span', { class: 'level-text' }, el('strong', { text: name }), el('span', { text }))));
  $('cards').append(...cards);
  $('cards').addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    const at = cards.indexOf(document.activeElement);
    if (!step || at < 0) return;
    event.preventDefault();
    cards[(at + step + MAX_LEVEL) % MAX_LEVEL].focus(); // les flèches déplacent, Entrée ou Espace vote
  });

  const play = { code: null, round: 0, value: null, open: false };

  function paintCards() {
    cards.forEach((card, i) => {
      const selected = play.value === i + 1;
      card.classList.toggle('is-selected', selected);
      card.setAttribute('aria-checked', String(selected));
      card.tabIndex = (play.value ?? 1) === i + 1 ? 0 : -1;
      card.disabled = !play.open;
    });
  }

  function setStatus(text, kind = '') {
    $('vote-status').className = `hint${kind ? ` is-${kind}` : ''}`;
    $('vote-status').textContent = text;
  }

  async function castVote(value) {
    if (!play.open || !isValidLevel(value)) return;
    const { code, round, value: previous } = play;
    play.value = value;
    paintCards();
    setStatus('Enregistrement…');
    const ok = await store.vote(code, round, value);
    if (play.code !== code || play.round !== round) return;
    if (ok) { setStatus('Vote enregistré. Vous pouvez le changer jusqu\'à la révélation.', 'ok'); return; }
    play.value = previous;
    paintCards();
    setStatus('Vote refusé : les votes sont peut-être clos.', 'error');
  }

  $('name-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!play.code) return;
    $('name-submit').disabled = true;
    const error = await store.join(play.code, $('name-input').value, $('manager-input').checked);
    $('name-submit').disabled = false;
    $('name-error').textContent = error ?? '';
    if (error) return;
    writeStored(NAME_KEY, normalizeText($('name-input').value));
    play.editing = false;
    play.render?.();
  });
  $('name-edit').addEventListener('click', () => { play.editing = true; play.render?.(); $('name-input').focus(); });

  function showPlay(code) {
    showScreen('screen-play');
    Object.assign(play, { code, round: null, value: null, open: false, editing: false });
    $('play-code').textContent = code;
    $('name-error').textContent = '';
    $('name-input').value = readStored(NAME_KEY, '');
    $('manager-input').checked = false;
    setStatus('');
    store.openPresence(code);

    const state = { meta: null, decisions: null, people: undefined, votes: null };
    let filled = false;
    let stopMine = null;
    let stopVotes = null;
    let status = null;

    function render() {
      const { meta, decisions, people } = state;
      if (!meta || people === undefined) return;
      const me = people?.[store.uid];
      if (me && !filled) {
        filled = true;
        $('name-input').value = me.name;
        $('manager-input').checked = me.manager;
      }
      const joined = Boolean(me) && !play.editing;
      const list = decisionsOf(decisions);
      const current = list.find((d) => d.id === meta.decision);
      const onScreen = meta.status !== STATUS.idle && Boolean(current);
      const revealed = meta.status === STATUS.revealed;

      $('name-form').hidden = joined;
      $('name-submit').textContent = me ? 'Enregistrer' : 'Rejoindre';
      $('play-me').hidden = !joined;
      if (me) $('play-name').textContent = me.manager ? `${me.name} (manager)` : me.name;
      $('play-wait').hidden = !joined || onScreen;
      $('play-wait').textContent = list.length && list.every((d) => d.level !== null)
        ? 'Toutes les décisions ont un niveau. Le board est ci-dessous.'
        : 'L\'animateur va bientôt mettre une décision au vote…';
      $('vote-panel').hidden = !joined || !onScreen;
      if (onScreen) {
        $('vote-title').textContent = current.title;
        $('cards').hidden = revealed;
        $('vote-question').hidden = revealed;
        $('play-results').hidden = !revealed;
        if (revealed) renderResults($('play-results'), readRound(state.votes, people));
      }
      $('play-board').hidden = !list.length;
      $('play-board-list').replaceChildren(...list.map((d) => boardRow(d, { current: onScreen && d.id === meta.decision })));
    }
    play.render = render;

    const stops = [
      store.watchMeta(code, (meta) => {
        if (!meta) { if (play.code === code) leave('Cette séance a été supprimée par son animateur.'); return; }
        state.meta = meta;
        const round = roundOf(meta);
        $('play-title').textContent = meta.title || 'Qui décide quoi ?';
        document.title = `Delegation poker · ${meta.title || code}`;
        const changed = round !== play.round;
        if (changed) {
          play.round = round;
          play.value = null;
          setStatus('');
          stopMine?.();
          stopMine = round ? store.watchMyVote(code, round, (value) => {
            if (play.code !== code || play.round !== round) return;
            play.value = value;
            paintCards();
          }) : null;
        }
        play.open = meta.status === STATUS.open;
        // Votes des autres : lisibles seulement une fois révélés.
        if (changed || meta.status !== status) {
          status = meta.status;
          stopVotes?.();
          stopVotes = null;
          state.votes = null;
          setStatus('');
          if (status === STATUS.revealed) stopVotes = store.watchVotes(code, round, (votes) => { state.votes = votes; render(); });
        }
        paintCards();
        render();
      }),
      store.watchDecisions(code, (decisions) => { state.decisions = decisions; render(); }),
      store.watchPeople(code, (people) => { state.people = people; render(); }),
    ];

    teardown = () => {
      play.code = null;
      play.render = null;
      stops.forEach((stop) => stop?.());
      stopMine?.();
      stopVotes?.();
      store.closePresence();
    };
  }

  /* ------------------------------------------------------------ Vue animateur */

  const qrReady = loadScript('vendor/qrcode-generator-1.4.4.js?v=__VERSION__');
  const host = { code: null };

  let copyTimer;
  $('join-copy').addEventListener('click', async () => {
    const copied = await copyText(host.joinUrl);
    $('join-copy').classList.toggle('is-done', copied);
    $('copy-status').textContent = copied ? 'Lien copié' : `Copie impossible : ${host.joinUrl}`;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      $('join-copy').classList.remove('is-done');
      $('copy-status').textContent = '';
    }, 2500);
  });

  $('copy-summary').addEventListener('click', async () => {
    const copied = await copyText(summaryText(host.state.meta, host.state.decisions));
    $('copy-summary').textContent = copied ? 'Board copié' : 'Copie impossible ici';
    setTimeout(() => { $('copy-summary').textContent = 'Copier le board'; }, 2500);
  });

  /** Lance une action de l'animateur ; affiche `failure` si la base la refuse. */
  async function act(promise, failure = 'Action impossible pour l\'instant : réessayez.') {
    const ok = await promise;
    $('host-error').textContent = ok ? '' : failure;
    return ok;
  }

  $('reveal').addEventListener('click', () => act(store.reveal(host.code)));
  $('reopen').addEventListener('click', () => act(store.reopen(host.code)));
  $('cancel').addEventListener('click', () => act(store.cancelVote(host.code, roundOf(host.state.meta))));
  $('revote').addEventListener('click', () => act(store.startVote(host.code, host.state.meta.decision)));
  $('next').addEventListener('click', () => {
    const next = nextDecision(host.state.decisions, host.state.meta.status === STATUS.idle ? null : host.state.meta.decision);
    if (next) act(store.startVote(host.code, next.id));
  });
  $('agree').addEventListener('click', () => {
    const { meta, votes, people } = host.state;
    const result = readRound(votes, people);
    act(store.agree(host.code, meta.decision, {
      level: host.picked ?? result.suggested, round: meta.round, manager: result.manager, team: result.team,
    }));
  });

  $('add-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const error = await store.addDecision(host.code, $('add-input').value);
    $('add-error').textContent = error ?? '';
    if (!error) $('add-input').value = '';
    $('add-input').focus();
  });

  $('host-delete').addEventListener('click', async () => {
    const { code, state } = host;
    if (!(await confirmDelete(state.meta?.title || `Séance ${code}`))) return;
    host.deleting = true;
    if (await act(store.deleteRoom(code))) { forget(code); leave('Séance supprimée.'); }
    host.deleting = false;
  });

  $('examples').append(...EXAMPLES.map((title) => el('button', {
    type: 'button', class: 'example', text: `+ ${title}`, onclick: async () => { $('add-error').textContent = (await store.addDecision(host.code, title)) ?? ''; },
  })));

  const pickButtons = LEVELS.map(({ value, name }) => el('button', {
    type: 'button', class: 'pick', 'data-level': String(value), 'aria-label': levelLabel(value), title: name,
    onclick: () => { host.picked = value; host.render?.(); },
  }, el('strong', { text: String(value) }), el('span', { text: name })));
  $('picks').append(...pickButtons);

  function showHost(code) {
    showScreen('screen-host');
    const joinUrl = `${location.origin}${urlFor({ salle: code })}`;
    const state = { meta: null, decisions: null, people: null, participants: null, votes: null };
    Object.assign(host, { code, joinUrl, state, picked: null });
    $('join-code').textContent = code;
    $('join-url').textContent = joinUrl.replace(/^https?:\/\//, '');
    $('self-vote').href = joinUrl;
    $('host-error').textContent = '';
    $('add-error').textContent = '';
    $('add-input').value = '';
    $('qr').replaceChildren();
    qrReady.then(() => { if (host.code === code) $('qr').innerHTML = qrSvg(joinUrl); });

    let round = null;
    let stopVotes = null;

    function render() {
      const { meta, decisions, people, participants, votes } = state;
      if (!meta) return;
      const list = decisionsOf(decisions);
      const current = list.find((d) => d.id === meta.decision);
      const onScreen = meta.status !== STATUS.idle && Boolean(current);
      const open = onScreen && meta.status === STATUS.open;
      const revealed = onScreen && meta.status === STATUS.revealed;
      const next = nextDecision(decisions, onScreen ? meta.decision : null);
      const cast = votesOf(votes, people);

      // Décision à l'écran
      $('live-eyebrow').textContent = open ? 'Vote en cours' : revealed ? 'Votes révélés' : 'Séance';
      $('live-title').textContent = onScreen ? current.title
        : !list.length ? 'Quelles décisions clarifier ?'
          : next ? 'Prêts à voter ?' : 'Toutes les décisions ont un niveau';
      $('counters').hidden = !open;
      bump($('count-votes'), cast.length);
      $('count-votes-label').textContent = cast.length > 1 ? 'votes' : 'vote';
      const online = connectedCount(participants);
      bump($('count-online'), online);
      $('count-online-label').textContent = online > 1 ? 'connectés' : 'connecté';
      const waiting = Object.entries(people ?? {})
        .filter(([uid]) => participants?.[uid]?.connections && !cast.some((v) => v.uid === uid)).map(([, p]) => p);
      $('live-hint').textContent = open
        ? (waiting.length ? `On attend ${joinNames(waiting)}.` : cast.length ? 'Tout le monde a voté : révélez !' : 'En attente des participants…')
        : revealed ? ''
          : !list.length ? 'Ajoutez une première décision ci-dessous, ou partez d\'un exemple.'
            : next ? `${plural(online, 'participant connecté', 'participants connectés')}. Prochaine décision : « ${next.title} ».`
              : 'Copiez le board pour le garder avec l\'équipe, et refaites un vote quand le contexte change.';
      $('live-hint').hidden = revealed;

      // Résultats et niveau retenu
      $('host-results').hidden = !revealed;
      const agreed = revealed && current.round === meta.round;
      const result = revealed ? readRound(votes, people) : null;
      if (revealed) renderResults($('host-results'), result);
      const hasVotes = revealed && result.kind !== 'none';
      $('pick-box').hidden = !hasVotes;
      if (hasVotes) {
        const level = host.picked ?? (agreed ? current.level : result.suggested);
        for (const [i, button] of pickButtons.entries()) {
          button.classList.toggle('is-picked', i + 1 === level);
          button.setAttribute('aria-pressed', String(i + 1 === level));
        }
        const same = agreed && level === current.level;
        $('agree').textContent = same ? `Retenu : ${levelLabel(level)}` : `Retenir ${levelLabel(level)}`;
        $('agree').disabled = same;
      }

      $('reveal').hidden = !open;
      $('reveal').disabled = !cast.length;
      $('cancel').hidden = !open;
      $('revote').hidden = !revealed;
      $('reopen').hidden = !revealed;
      $('next').hidden = open || !next;
      $('next').textContent = onScreen ? 'Décision suivante' : 'Lancer le vote';
      $('next').className = `button button-large ${!revealed || agreed ? 'button-primary' : 'button-ghost'}`;

      // Board
      const decided = list.filter((d) => d.level !== null).length;
      $('board-count').textContent = list.length ? `${decided} / ${plural(list.length, 'décision')}` : '';
      $('copy-summary').hidden = !decided;
      $('board-list').replaceChildren(...list.map((d) => {
        const isCurrent = onScreen && d.id === meta.decision;
        const actions = isCurrent ? [] : [
          el('button', {
            type: 'button', class: 'button button-ghost button-small', disabled: open, text: d.level ? 'Revoter' : 'Voter',
            'aria-label': `${d.level ? 'Revoter' : 'Voter'} : ${d.title}`, onclick: () => act(store.startVote(code, d.id)),
          }),
          el('button', {
            type: 'button', class: 'icon-button', 'aria-label': `Retirer : ${d.title}`, title: 'Retirer', text: '×',
            onclick: async () => {
              if (d.level && !(await confirmAction('Retirer cette décision ?', `« ${d.title} » et son niveau seront effacés du board.`, 'Retirer'))) return;
              act(store.removeDecision(code, d.id));
            },
          }),
        ];
        return boardRow(d, { current: isCurrent, actions });
      }));
      $('examples-box').hidden = list.length > 0;
      $('add-form').hidden = list.length >= MAX_DECISIONS;
    }
    host.render = render;

    const stops = [
      store.watchMeta(code, (meta) => {
        if (!meta) {
          if (host.code === code && !host.deleting) { forget(code); leave('Cette séance a été supprimée.'); }
          return;
        }
        state.meta = meta;
        $('host-title').textContent = meta.title || 'Delegation poker';
        $('host-date').textContent = `Delegation poker · ${formatDate(meta.createdAt)}`;
        document.title = `Delegation poker · ${meta.title || code} (animateur)`;
        if (meta.round !== round) {
          round = meta.round;
          host.picked = null;
          stopVotes?.();
          state.votes = null;
          stopVotes = roundOf(meta) ? store.watchVotes(code, round, (votes) => { state.votes = votes; render(); }) : null;
        }
        render();
      }),
      store.watchDecisions(code, (decisions) => { state.decisions = decisions; render(); }),
      store.watchPeople(code, (people) => { state.people = people; render(); }),
      store.watchParticipants(code, (participants) => { state.participants = participants; render(); }),
    ];

    teardown = () => {
      host.code = null;
      host.render = null;
      stops.forEach((stop) => stop?.());
      stopVotes?.();
    };
  }

  route();
}
