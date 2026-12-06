/** Navigation au clavier sur la carte du parcours : de quelle grille à quelle grille on passe. */

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
export type Direction = 'up' | 'down' | 'left' | 'right';

const centre = (box: Box) => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 });

/**
 * La grille la plus proche dans une direction. La rangée (ou la colonne) la plus proche gagne ;
 * l'écart sur l'autre axe ne départage que des grilles à peu près aussi proches.
 */
export function pickNeighbor<T extends { box: Box }>(
  from: Box,
  candidates: T[],
  direction: Direction,
): T | null {
  const origin = centre(from);
  const horizontal = direction === 'left' || direction === 'right';
  const sign = direction === 'up' || direction === 'left' ? -1 : 1;
  let best: T | null = null;
  let bestScore = Infinity;
  for (const candidate of candidates) {
    const c = centre(candidate.box);
    const along = ((horizontal ? c.x - origin.x : c.y - origin.y) * sign) as number;
    const across = Math.abs(horizontal ? c.y - origin.y : c.x - origin.x);
    if (along < 4) continue; // même rangée / même colonne ou derrière : ce n'est pas dans cette direction
    const score = along + across * (horizontal ? 3 : 0.5);
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}
