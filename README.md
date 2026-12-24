# delegation-poker

**Delegation poker** en ligne, pour clarifier en équipe qui décide quoi, sans publicité : chacun choisit en secret un niveau de 1 à 7 depuis son téléphone, l'animateur révèle les cartes, l'équipe en discute et retient un niveau. Le **delegation board** garde le résultat.

**Site : https://agileroy.github.io/delegation-poker/**

| Niveau | Nom | Qui décide |
|---|---|---|
| 1 | Dire | Le manager décide et informe l'équipe. |
| 2 | Vendre | Le manager décide, puis explique son choix pour convaincre. |
| 3 | Consulter | Le manager demande l'avis de l'équipe, puis décide. |
| 4 | Convenir | Le manager et l'équipe décident ensemble. |
| 5 | Conseiller | Le manager donne son avis, l'équipe décide. |
| 6 | S'enquérir | L'équipe décide, puis explique son choix au manager. |
| 7 | Déléguer | L'équipe décide, sans avoir à en rendre compte. |

## Fonctionnement

- **Une salle par séance** : l'animateur la crée, avec un nom et des décisions facultatifs (une par ligne, 30 au plus), puis projette son écran : QR code, adresse et code de 4 lettres.
- **Participants** : pas de compte, seulement un prénom, car les votes extrêmes s'expliquent à voix haute. Une case permet de se déclarer manager de l'équipe.
- **Vote** : une carte de 1 à 7, modifiable jusqu'à la révélation. L'écran de l'animateur montre le nombre de votes et qui l'on attend, jamais les cartes.
- **Révélation** : les prénoms apparaissent sur l'échelle de 1 à 7, avec « Consensus », « Presque d'accord » (un niveau d'écart) ou « À discuter » et les personnes invitées à s'expliquer.
- **Niveau retenu** : c'est l'équipe qui choisit. La moyenne arrondie n'est qu'une présélection. On peut aussi revoter, rouvrir le vote pour un retardataire ou annuler un vote en cours.
- **Écart manager / équipe** : si une seule personne s'est déclarée manager et que son vote s'écarte d'au moins un niveau de la moyenne des autres, l'écart est signalé et gardé sur le board.
- **Board** : visible par tous, à copier en texte. L'animateur retrouve ses séances sur l'accueil et peut revoter une décision plus tard.
- **Durée** : une séance s'efface après 180 jours (30 pour les autres outils), pour pouvoir relire le board au trimestre suivant.
- **Mode démo** : avec `?demo` dans l'adresse, l'outil fonctionne sans Firebase, entre les onglets d'un même navigateur.

## Architecture

Site statique (HTML/CSS/JavaScript, sans build) publié sur GitHub Pages, ni CDN ni traceur. Architecture et composants repris du [vote de confiance](https://github.com/agileroy/vote-confiance). Seul service tiers : Firebase Realtime Database (connexion anonyme), projet `roti-vleroy`, partagé avec les outils frères.

- `site/js/delegation-core.js` : logique pure (niveaux, validations, lecture d'un tour, board, synthèse) ;
- `site/js/delegation-store.js` : actions sur la base ;
- `site/js/firebase-db.js` (seul module qui parle à Firebase), `site/js/memory-db.js` (même interface en mémoire, tests et démo), `site/js/firebase-config.js` ;
- `site/js/ui.js` : accueil, vue participant, vue animateur ; `site/js/balance.js` : dessin manager / équipe des cartes ; `site/js/theme.js`, `site/js/app.js` ;
- `site/vendor/qrcode-generator-1.4.4.js` : QR code (licence MIT).

### Règles de sécurité

Elles sont écrites, testées et publiées **depuis le dépôt `roti`** (`database.rules.json`, branche `delegation`, tests `tests/delegation-rules.test.mjs`). Ce dépôt en garde une copie dans `tests/database.rules.json`, à recopier après chaque modification.

```
delegation/expiry/{code}                            { createdAt, hostUid }   réservation du code, purge à 180 jours
delegation/rooms/{code}/meta                        { hostUid, createdAt, title, status: idle | open | revealed, round: "0".."99", decision }
delegation/rooms/{code}/decisions/{id}              { title, order, level?, round?, manager?, team? }
delegation/rooms/{code}/people/{uid}                { name, manager }
delegation/rooms/{code}/rounds/{tour}/votes/{uid}   1 à 7
delegation/rooms/{code}/participants/{uid}/connections/{id}   présence (une entrée par onglet)
```

Un participant inscrit n'écrit que son vote, dans le tour ouvert. Il ne lit les votes des autres qu'après la révélation ; l'animateur y a accès techniquement (pour les compter), mais son écran ne les montre pas. Toute personne qui a le code voit les prénoms et le board.

## Développement

```sh
npm test                                          # logique, parcours complets sous les règles
python3 -m http.server 8765 --directory site      # puis http://localhost:8765/?demo
```

Chaque push sur `main` lance les tests puis publie `site/` sur GitHub Pages ; un test en échec bloque la publication. Le comportement attendu est décrit dans `openspec/specs/` ([OpenSpec](https://github.com/Fission-AI/OpenSpec)).

## Crédits

Delegation Poker est une pratique de [Management 3.0](https://management30.com/practice/delegation-poker/) créée par Jurgen Appelo. Outil indépendant : les textes et les dessins des cartes sont une création originale, les cartes officielles ne sont pas reprises.
