// Balance manager / équipe, dessinée en SVG : deux cercles dont la taille suit la part de chacun dans la décision.
// Création de cet outil : les cartes officielles de Management 3.0 ne sont pas reprises.

const SVG = 'http://www.w3.org/2000/svg';

/** Rayons et positions pour un niveau de 1 (manager seul) à 7 (équipe seule). */
export function balanceShape(level) {
  const share = (level - 1) / 6;
  const lead = 5 + 13 * (1 - share);
  const team = 5 + 13 * share;
  const overlap = level === 4 ? 6 : 0; // au niveau 4, on décide ensemble : les cercles se recouvrent
  const width = 2 * (lead + team) - overlap;
  const left = (56 - width) / 2;
  return { lead: { cx: left + lead, r: lead }, team: { cx: left + width - team, r: team } };
}

export function balanceSvg(level) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 56 40');
  svg.setAttribute('class', 'balance');
  svg.setAttribute('aria-hidden', 'true');
  const shape = balanceShape(level);
  for (const side of ['lead', 'team']) {
    const circle = document.createElementNS(SVG, 'circle');
    circle.setAttribute('class', `balance-${side}`);
    circle.setAttribute('cx', shape[side].cx.toFixed(1));
    circle.setAttribute('cy', '20');
    circle.setAttribute('r', shape[side].r.toFixed(1));
    svg.append(circle);
  }
  return svg;
}
