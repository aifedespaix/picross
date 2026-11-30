import { clampPos } from './geometry';
import type { Grid, Pos } from './grid';
import type { Tool } from './stroke';

/**
 * Visée au doigt : corrige les touchers imprécis sans que le joueur le remarque.
 * Les positions sont « fractionnaires », en cases (2.5 = milieu de la troisième case).
 */
export interface FracPos {
  row: number;
  col: number;
}

/** Ligne et/ou colonne choisies en touchant leurs indices : elles attirent le prochain toucher. */
export interface Magnet {
  row: number | null;
  col: number | null;
}

/** Bande (en fraction de case) près d'un bord où l'on hésite entre deux cases. */
export const EDGE_MARGIN = 0.3;
/** Portée de l'aimant : la ligne choisie et ses voisines immédiates. */
export const MAGNET_REACH = 1.5;
/** Distance (en cases) à parcourir avant de choisir entre ligne et colonne. */
export const AXIS_THRESHOLD = { touch: 0.6, mouse: 0.35 } as const;

function overwrites(state: Grid[number][number] | undefined, tool: Tool): boolean {
  return state !== undefined && state !== 'blank' && state !== tool;
}

/**
 * Case visée au début d'un trait.
 * 1. Aimant : une ligne / colonne choisie capte le toucher s'il tombe à côté.
 * 2. Au doigt, près d'un bord : si la case touchée porte l'autre marque (remplir une case barrée,
 *    barrer une case remplie, ce qui est presque toujours involontaire) et qu'une voisine toute proche
 *    est vide, c'est la voisine qui était visée. Re-toucher une case avec son propre outil (pour
 *    l'effacer) n'est jamais détourné.
 */
export function aimCell(
  at: FracPos,
  cells: Grid,
  tool: Tool,
  { magnet, touch }: { magnet?: Magnet | null; touch: boolean },
): Pos {
  const height = cells.length;
  const width = cells[0]?.length ?? 0;
  const base = clampPos({ row: Math.floor(at.row), col: Math.floor(at.col) }, width, height);
  const snappedRow = magnet?.row != null && Math.abs(at.row - (magnet.row + 0.5)) <= MAGNET_REACH;
  const snappedCol = magnet?.col != null && Math.abs(at.col - (magnet.col + 0.5)) <= MAGNET_REACH;
  if (snappedRow) base.row = magnet!.row!;
  if (snappedCol) base.col = magnet!.col!;
  if (!touch || !overwrites(cells[base.row]?.[base.col], tool)) return base;

  // Voisine(s) dans la marge, sur les axes que l'aimant n'a pas fixés.
  const near = (value: number, index: number, size: number) => {
    const offset = value - index;
    if (offset < EDGE_MARGIN && index > 0) return -1;
    if (offset > 1 - EDGE_MARGIN && index < size - 1) return 1;
    return 0;
  };
  const dRow = snappedRow ? 0 : near(at.row, base.row, height);
  const dCol = snappedCol ? 0 : near(at.col, base.col, width);
  const candidates: Pos[] = [];
  if (dRow) candidates.push({ row: base.row + dRow, col: base.col });
  if (dCol) candidates.push({ row: base.row, col: base.col + dCol });
  if (dRow && dCol) candidates.push({ row: base.row + dRow, col: base.col + dCol });
  const free = candidates.filter((pos) => cells[pos.row]?.[pos.col] === 'blank');
  if (!free.length) return base;
  // La plus proche du doigt.
  const dist = (pos: Pos) => Math.hypot(at.row - (pos.row + 0.5), at.col - (pos.col + 0.5));
  return free.reduce((best, pos) => (dist(pos) < dist(best) ? pos : best));
}

/**
 * Axe d'un trait : on attend que le doigt se soit franchement éloigné, puis on garde la direction
 * dominante. Un pouce qui glisse vers la droite en remontant un peu reste ainsi sur sa ligne,
 * et un toucher qui tremble ne déborde pas sur la case voisine.
 */
export function strokeAxis(start: FracPos, now: FracPos, threshold: number): 'row' | 'col' | null {
  const dRow = now.row - start.row;
  const dCol = now.col - start.col;
  if (Math.max(Math.abs(dRow), Math.abs(dCol)) < threshold) return null;
  return Math.abs(dCol) >= Math.abs(dRow) ? 'row' : 'col';
}

/** Case courante d'un trait, ramenée sur son axe (le doigt peut dériver, le trait reste droit). */
export function projectOnAxis(
  origin: Pos,
  now: FracPos,
  axis: 'row' | 'col' | null,
  width: number,
  height: number,
): Pos {
  if (axis === null) return origin;
  return clampPos(
    axis === 'row'
      ? { row: origin.row, col: Math.floor(now.col) }
      : { row: Math.floor(now.row), col: origin.col },
    width,
    height,
  );
}
