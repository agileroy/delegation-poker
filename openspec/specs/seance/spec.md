# seance

## Purpose

Créer, rejoindre et retrouver une séance de delegation poker.

## Requirements

### Requirement: Création

L'outil SHALL créer une séance avec un code de 4 lettres, un nom facultatif (80 caractères) et jusqu'à 30 décisions (100 caractères chacune).

#### Scenario: Décisions collées

- **WHEN** l'animateur saisit trois lignes dont un doublon
- **THEN** la séance contient deux décisions, dans l'ordre saisi

### Requirement: Participation

Un participant SHALL indiquer un prénom (20 caractères) avant de voter, et MAY se déclarer manager.

#### Scenario: Sans prénom

- **WHEN** un participant non inscrit tente de voter
- **THEN** la base refuse le vote

### Requirement: Durée

Une séance SHALL pouvoir être supprimée par son animateur à tout moment, et par la purge après 180 jours.

#### Scenario: Purge

- **WHEN** une séance a plus de 180 jours
- **THEN** elle est supprimée à la prochaine création depuis l'appareil de l'animateur
