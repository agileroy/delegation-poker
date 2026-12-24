# board

## Purpose

Garder le niveau convenu pour chaque décision.

## Requirements

### Requirement: Niveau retenu

L'animateur SHALL inscrire le niveau choisi par l'équipe, présélectionné à la moyenne arrondie.

#### Scenario: Autre choix

- **WHEN** la moyenne propose 5 et l'équipe choisit 4
- **THEN** le board affiche 4

### Requirement: Écart

L'outil SHALL signaler un écart d'au moins un niveau entre l'unique manager et la moyenne des autres.

#### Scenario: Écart

- **WHEN** le manager vote 3 et l'équipe 6 en moyenne
- **THEN** l'écart est affiché et gardé sur le board

### Requirement: Copie

L'animateur SHALL pouvoir copier le board en texte, décisions restantes comprises.

#### Scenario: Copie

- **WHEN** l'animateur clique sur « Copier le board »
- **THEN** le presse-papiers contient chaque décision et son niveau
