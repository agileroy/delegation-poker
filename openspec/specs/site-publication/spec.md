# site-publication

## Purpose

Publier un site statique autonome.

## Requirements

### Requirement: Ressources

Le site SHALL ne charger aucune ressource externe, hors Firebase.

#### Scenario: Contrôle

- **WHEN** npm test est lancé
- **THEN** une ressource externe fait échouer les tests

### Requirement: Publication

Chaque push sur main SHALL publier site/ après des tests réussis.

#### Scenario: Échec

- **WHEN** un test échoue
- **THEN** le site n'est pas publié

### Requirement: Démo

Avec ?demo, l'outil SHALL fonctionner sans Firebase entre les onglets d'un navigateur.

#### Scenario: Démo

- **WHEN** deux onglets ouvrent la même séance avec ?demo
- **THEN** ils partagent la séance
