import { computeClues, gridHeight, gridWidth, type Solution } from './grid.ts';

/** Connaissance d'une case pendant la résolution : inconnue, pleine ou vide. */
type Known = 0 | 1 | 2;
const UNKNOWN: Known = 0;
const FILLED: Known = 1;
const EMPTY: Known = 2;

/**
 * Raisonne sur UNE ligne : parmi tous les placements des blocs compatibles avec ce qu'on sait déjà,
 * quelles cases sont forcément pleines / forcément vides ? Renvoie `null` en cas de contradiction.
 */
export function solveLine(line: readonly Known[], clues: readonly number[]): Known[] | null {
  const n = line.length;
  const canFill = new Array<boolean>(n).fill(false);
  const canEmpty = new Array<boolean>(n).fill(false);
  const placement = new Array<boolean>(n).fill(false);
  let found = false;

  const suffixLength = new Array<number>(clues.length + 1).fill(0);
  for (let k = clues.length - 1; k >= 0; k--)
    suffixLength[k] = suffixLength[k + 1]! + clues[k]! + 1;

  const record = () => {
    found = true;
    for (let i = 0; i < n; i++) {
      if (placement[i]) canFill[i] = true;
      else canEmpty[i] = true;
    }
  };

  const place = (k: number, from: number) => {
    if (k === clues.length) {
      for (let i = from; i < n; i++) if (line[i] === FILLED) return; // case pleine non expliquée
      for (let i = from; i < n; i++) placement[i] = false;
      record();
      return;
    }
    const len = clues[k]!;
    for (let start = from; start + suffixLength[k]! - 1 <= n; start++) {
      // Cases laissées vides avant le bloc : aucune ne doit être connue comme pleine.
      let ok = true;
      for (let i = from; i < start; i++) if (line[i] === FILLED) ok = false;
      if (!ok) break; // plus on décale, plus on laisse de cases pleines derrière : inutile de continuer
      for (let i = start; i < start + len; i++) if (line[i] === EMPTY) ok = false;
      if (start + len < n && line[start + len] === FILLED) ok = false;
      if (!ok) continue;
      for (let i = from; i < start; i++) placement[i] = false;
      for (let i = start; i < start + len; i++) placement[i] = true;
      if (start + len < n) placement[start + len] = false;
      place(k + 1, Math.min(n, start + len + 1));
    }
  };

  place(0, 0);
  if (!found) return null;
  return line.map((cell, i): Known => {
    if (cell !== UNKNOWN) return cell;
    if (canFill[i] && !canEmpty[i]) return FILLED;
    if (canEmpty[i] && !canFill[i]) return EMPTY;
    return UNKNOWN;
  });
}

export interface SolveResult {
  /** `true` si la grille se résout uniquement par raisonnement ligne par ligne (aucune devinette). */
  solved: boolean;
  /** Nombre de passes complètes (lignes + colonnes) nécessaires. */
  rounds: number;
  /** Cases encore inconnues si la résolution bloque. */
  unknown: number;
}

export function solveByLogic(solution: Solution): SolveResult {
  const height = gridHeight(solution);
  const width = gridWidth(solution);
  const clues = computeClues(solution);
  const grid: Known[][] = Array.from({ length: height }, () =>
    new Array<Known>(width).fill(UNKNOWN),
  );

  let rounds = 0;
  for (let changed = true; changed;) {
    changed = false;
    rounds++;
    for (let row = 0; row < height; row++) {
      const next = solveLine(grid[row]!, clues.rows[row]!);
      if (!next) return { solved: false, rounds, unknown: -1 };
      next.forEach((cell, col) => {
        if (cell !== grid[row]![col]) {
          grid[row]![col] = cell;
          changed = true;
        }
      });
    }
    for (let col = 0; col < width; col++) {
      const column = grid.map((r) => r[col]!);
      const next = solveLine(column, clues.cols[col]!);
      if (!next) return { solved: false, rounds, unknown: -1 };
      next.forEach((cell, row) => {
        if (cell !== grid[row]![col]) {
          grid[row]![col] = cell;
          changed = true;
        }
      });
    }
  }
  const unknown = grid.flat().filter((cell) => cell === UNKNOWN).length;
  return { solved: unknown === 0, rounds, unknown };
}

export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard', 'expert'];

export interface Rating {
  level: Difficulty;
  /** `false` : la grille oblige à tenter des hypothèses (réservée aux experts). */
  logical: boolean;
  rounds: number;
  /** Score continu de 0 (trivial) à 100 (redoutable) : sert à classer finement les grilles. */
  score: number;
}

/** Une ligne dont le placement est imposé d'avance : lignes vides, ou blocs + espaces = longueur. */
function isTrivialLine(clues: readonly number[], length: number): boolean {
  if (clues.length === 0) return true;
  return clues.reduce((sum, c) => sum + c, 0) + clues.length - 1 === length;
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/** Seuils de score (inclus) entre facile / moyen / difficile / expert. */
export const DIFFICULTY_THRESHOLDS = [24, 34, 46] as const;

/**
 * Score de difficulté d'une grille, de 0 à 100. Il mesure ce que le joueur doit réellement faire,
 * pas seulement la taille :
 * - la taille (surface) ;
 * - la « profondeur » : à quelle passe du raisonnement chaque case se révèle (une case connue dès
 *   la première passe ne demande aucune réflexion croisée) ;
 * - la part de cases déduites dès la première passe : une grille pleine de lignes droites ou de
 *   lignes imposées (blocs + espaces = longueur) est donc facile, même si elle est grande ;
 * - la part de lignes sans aucune liberté, qui se remplissent d'un coup d'œil ;
 * - la liberté moyenne des lignes (marge à répartir) et le morcellement en petits blocs ;
 * - l'impossibilité de conclure par pur raisonnement (il faut alors tenter des hypothèses).
 */
export function scoreDifficulty(solution: Solution): {
  score: number;
  logical: boolean;
  rounds: number;
} {
  const height = gridHeight(solution);
  const width = gridWidth(solution);
  const cells = width * height;
  const clues = computeClues(solution);
  const lines = [
    ...clues.rows.map((c) => ({ c, length: width })),
    ...clues.cols.map((c) => ({ c, length: height })),
  ];
  if (cells === 0) return { score: 0, logical: true, rounds: 0 };

  // Passe par passe : à quelle passe chaque case est-elle connue ?
  const grid: Known[][] = Array.from({ length: height }, () =>
    new Array<Known>(width).fill(UNKNOWN),
  );
  const solvedAt = Array.from({ length: height }, () => new Array<number>(width).fill(0));
  let rounds = 0;
  let broken = false;
  for (let changed = true; changed && !broken;) {
    changed = false;
    rounds++;
    const apply = (next: Known[] | null, at: (i: number) => [number, number]) => {
      if (!next) {
        broken = true;
        return;
      }
      next.forEach((cell, i) => {
        const [r, c] = at(i);
        if (cell !== grid[r]![c]) {
          grid[r]![c] = cell;
          solvedAt[r]![c] = rounds;
          changed = true;
        }
      });
    };
    for (let r = 0; r < height && !broken; r++)
      apply(solveLine(grid[r]!, clues.rows[r]!), (i) => [r, i]);
    for (let c = 0; c < width && !broken; c++)
      apply(
        solveLine(
          grid.map((row) => row[c]!),
          clues.cols[c]!,
        ),
        (i) => [i, c],
      );
  }
  const unknown = grid.flat().filter((cell) => cell === UNKNOWN).length;
  const logical = !broken && unknown === 0;

  const solvedCells = solvedAt.flat().filter((at) => at > 0);
  const firstPass = solvedCells.filter((at) => at === 1).length / cells;
  const depth =
    solvedCells.length === 0
      ? 1
      : clamp01((solvedCells.reduce((sum, at) => sum + at, 0) / solvedCells.length - 1) / 5);
  const trivial = lines.filter((l) => isTrivialLine(l.c, l.length)).length / lines.length;
  const freedom =
    lines.reduce((sum, l) => {
      const used = l.c.reduce((a, b) => a + b, 0) + Math.max(0, l.c.length - 1);
      return sum + (l.length - used) / l.length;
    }, 0) / lines.length;
  const blocks = lines.reduce((sum, l) => sum + l.c.length, 0) / lines.length;
  const size = clamp01((cells - 9) / (225 - 9));

  let score =
    100 *
    (0.3 * size +
      0.22 * depth +
      0.18 * (1 - firstPass) +
      0.1 * (1 - trivial) +
      0.1 * clamp01(freedom * 1.6) +
      0.1 * clamp01((blocks - 1) / 3));
  if (!logical) score += 25 + 15 * clamp01(unknown / cells);
  return { score: Math.round(Math.min(100, score) * 10) / 10, logical, rounds };
}

/** Niveau (facile…expert) correspondant à un score. */
export function difficultyOfScore(score: number): Difficulty {
  const index = DIFFICULTY_THRESHOLDS.filter((limit) => score > limit).length;
  return DIFFICULTIES[index]!;
}

/** Difficulté d'une grille : score continu (cf. `scoreDifficulty`) ramené à quatre niveaux. */
export function rateDifficulty(solution: Solution): Rating {
  const { score, logical, rounds } = scoreDifficulty(solution);
  return { level: difficultyOfScore(score), logical, rounds, score };
}
