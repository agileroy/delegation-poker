# vote

## Purpose

Voter en secret, révéler, discuter.

## Requirements

### Requirement: Secret

Les votes SHALL rester illisibles pour les participants jusqu'à la révélation, et l'écran de l'animateur SHALL n'en montrer que le nombre.

#### Scenario: Avant la révélation

- **WHEN** un participant lit les votes du tour ouvert
- **THEN** la base refuse la lecture

### Requirement: Révélation

L'outil SHALL montrer qui a choisi quel niveau et nommer les extrêmes dès deux niveaux d'écart.

#### Scenario: À discuter

- **WHEN** les votes sont 2, 5 et 6
- **THEN** les personnes à 2 et à 6 sont invitées à s'expliquer

### Requirement: Tours

L'animateur SHALL pouvoir revoter, rouvrir ou annuler ; un nouveau tour SHALL être refusé pendant un vote ouvert.

#### Scenario: Annulation

- **WHEN** l'animateur annule un vote ouvert
- **THEN** ses votes sont effacés et ne sont jamais montrés
