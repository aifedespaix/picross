import {
  DIFFICULTIES,
  fromBits,
  rateDifficulty,
  starterBits,
  type Difficulty,
  type StarterPuzzle,
} from '@picross/shared';

/** Une grille du parcours (grille livrée avec l'application : jouable hors ligne). */
export interface Level {
  /** Identifiant stable (celui de la grille livrée) : la progression s'y rattache. */
  slug: string;
  names: { fr: string; en: string };
  bits: (0 | 1)[][];
  width: number;
  height: number;
  /** Nombre de cases pleines de la solution. */
  filled: number;
  difficulty: Difficulty;
  /** Score de difficulté continu (0–100) : c'est lui qui ordonne le parcours. */
  score: number;
}

/**
 * Une étape du chemin :
 * - `level` : une grille ;
 * - `fork` : le chemin se sépare, on en joue au moins une (les deux pour tout terminer) ;
 * - `boss` : la plus grosse grille du chapitre, qui le conclut.
 */
export type Step =
  { kind: 'level' | 'boss'; levels: [Level] } | { kind: 'fork'; levels: [Level, Level] };

export interface Chapter {
  index: number;
  /** Clé de traduction (`journey.chapters.<id>`). */
  id: string;
  steps: Step[];
  /** Difficulté de la première et de la dernière grille du groupe (le chapitre « monte »). */
  from: Difficulty;
  to: Difficulty;
}

export const CHAPTER_IDS = [
  'awakening',
  'whisper',
  'eyes',
  'pack',
  'hollow',
  'threshold',
  'ritual',
  'bite',
  'abyss',
  'demon',
] as const;

/** Une bifurcation toutes les trois étapes. */
const FORK_EVERY = 3;

function toLevel(puzzle: StarterPuzzle): Level {
  const bits = starterBits(puzzle.rows);
  const rating = rateDifficulty(fromBits(bits));
  return {
    slug: puzzle.slug,
    names: { fr: puzzle.fr, en: puzzle.en },
    bits,
    width: bits[0]?.length ?? 0,
    height: bits.length,
    filled: bits.flat().filter(Boolean).length,
    difficulty: rating.level,
    score: rating.score,
  };
}

/**
 * Découpe les grilles (triées de la plus facile à la plus difficile selon leur score de difficulté,
 * cf. `scoreDifficulty`, puis taille) en chapitres de même longueur. Dans chaque chapitre : des grilles, une bifurcation toutes les trois étapes, et la
 * plus grosse grille en boss final. Entièrement déterministe.
 */
export function buildJourney(
  puzzles: readonly StarterPuzzle[],
  chapterIds: readonly string[] = CHAPTER_IDS,
): Chapter[] {
  const levels = puzzles
    .map(toLevel)
    .sort(
      (a, b) =>
        a.score - b.score ||
        a.width * a.height - b.width * b.height ||
        a.filled - b.filled ||
        (a.slug < b.slug ? -1 : 1),
    );
  const per = Math.ceil(levels.length / chapterIds.length);
  const chapters: Chapter[] = [];
  chapterIds.forEach((id, index) => {
    const chunk = levels.slice(index * per, (index + 1) * per);
    if (chunk.length === 0) return;
    const from = chunk[0]!.difficulty;
    const boss = chunk.pop()!;
    const to = boss.difficulty;
    const steps: Step[] = [];
    while (chunk.length > 0) {
      const wantsFork = (steps.length + 1) % FORK_EVERY === 0 && chunk.length >= 2;
      if (wantsFork) steps.push({ kind: 'fork', levels: [chunk.shift()!, chunk.shift()!] });
      else steps.push({ kind: 'level', levels: [chunk.shift()!] });
    }
    steps.push({ kind: 'boss', levels: [boss] });
    chapters.push({ index, id, steps, from, to });
  });
  return chapters;
}

// --- Progression ---------------------------------------------------------------

export type Stars = 1 | 2 | 3;

export interface LevelResult {
  stars: Stars;
  /** Meilleur temps (ms). */
  time: number;
  /** Rang (à plat, dans la grille) du pixel rond tiré à la dernière victoire. */
  round?: number;
}

export type Progress = Record<string, LevelResult>;

/** 3 étoiles sans erreur, 2 avec une ou deux, 1 pour une grille résolue malgré tout. */
export function starsFor(mistakes: number): Stars {
  return mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;
}

/** Garde le meilleur de deux résultats (plus d'étoiles, puis meilleur temps). */
export function betterResult(a: LevelResult | undefined, b: LevelResult): LevelResult {
  if (!a) return b;
  return {
    stars: Math.max(a.stars, b.stars) as Stars,
    time: Math.min(a.time, b.time),
    // Le rond est la « signature » de la dernière victoire, pas du meilleur résultat.
    ...((b.round ?? a.round) !== undefined ? { round: (b.round ?? a.round)! } : {}),
  };
}

export const allSteps = (chapters: readonly Chapter[]): Step[] => chapters.flatMap((c) => c.steps);

/** Une étape est franchie quand au moins une de ses grilles est résolue. */
export const isCleared = (step: Step, progress: Progress): boolean =>
  step.levels.some((level) => progress[level.slug]);

/** Une bifurcation est « complète » quand ses deux branches sont résolues. */
export const isComplete = (step: Step, progress: Progress): boolean =>
  step.levels.every((level) => progress[level.slug]);

export type NodeStatus = 'locked' | 'open' | 'done';

export interface StepView {
  step: Step;
  chapter: number;
  /** Position dans le chemin entier (0 = première étape). */
  position: number;
  /** `locked` : étape précédente non franchie ; `open` : jouable ; `done` : franchie. */
  status: NodeStatus;
}

/** Vue à plat du chemin : chaque étape avec son état, d'après la progression. */
export function stepViews(chapters: readonly Chapter[], progress: Progress): StepView[] {
  const views: StepView[] = [];
  let reachable = true;
  for (const chapter of chapters) {
    for (const step of chapter.steps) {
      const done = isCleared(step, progress);
      views.push({
        step,
        chapter: chapter.index,
        position: views.length,
        status: done ? 'done' : reachable ? 'open' : 'locked',
      });
      if (!done) reachable = false;
    }
  }
  return views;
}

/** État d'une grille : jouable seulement si son étape l'est (ou si elle est déjà résolue). */
export function levelStatus(view: StepView, level: Level, progress: Progress): NodeStatus {
  if (progress[level.slug]) return 'done';
  return view.status === 'locked' ? 'locked' : 'open';
}

/** Étape en cours : la première non franchie (`undefined` quand tout le parcours est terminé). */
export function currentStep(views: readonly StepView[]): StepView | undefined {
  return views.find((view) => view.status === 'open');
}

/** Première grille à jouer dans une étape (les bifurcations proposent d'abord la branche non faite). */
export function firstToPlay(view: StepView, progress: Progress): Level {
  return view.step.levels.find((level) => !progress[level.slug]) ?? view.step.levels[0]!;
}

export function findStep(views: readonly StepView[], slug: string): StepView | undefined {
  return views.find((view) => view.step.levels.some((level) => level.slug === slug));
}

export interface Totals {
  stars: number;
  maxStars: number;
  done: number;
  total: number;
}

export function difficultyRank(level: Difficulty): number {
  return DIFFICULTIES.indexOf(level);
}

export function totals(chapters: readonly Chapter[], progress: Progress): Totals {
  const levels = allSteps(chapters).flatMap((step) => step.levels);
  return {
    stars: levels.reduce((sum, level) => sum + (progress[level.slug]?.stars ?? 0), 0),
    maxStars: levels.length * 3,
    done: levels.filter((level) => progress[level.slug]).length,
    total: levels.length,
  };
}

/** Chapitre terminé : son boss est franchi. */
export const chapterDone = (chapter: Chapter, progress: Progress): boolean =>
  isCleared(chapter.steps.at(-1)!, progress);

// --- Fin du parcours -------------------------------------------------------------

/**
 * Où en est le joueur, une fois la dernière étape franchie :
 * - `path` : le chemin n'est pas fini ;
 * - `branches` : le chemin est fini, mais il reste des branches de bifurcation jamais jouées ;
 * - `stars` : toutes les grilles sont résolues, mais certaines n'ont pas leurs trois étoiles ;
 * - `perfect` : tout est résolu, trois étoiles partout.
 */
export type Phase = 'path' | 'branches' | 'stars' | 'perfect';

export interface Completion {
  phase: Phase;
  /** Branches de bifurcation jamais jouées (le chemin se franchit sans elles). */
  skipped: Level[];
  /** Grilles résolues sans leurs trois étoiles. */
  improvable: Level[];
}

export function completion(chapters: readonly Chapter[], progress: Progress): Completion {
  const steps = allSteps(chapters);
  const levels = steps.flatMap((step) => step.levels);
  const skipped = steps
    .filter((step) => isCleared(step, progress))
    .flatMap((step) => step.levels.filter((level) => !progress[level.slug]));
  const improvable = levels.filter((level) => (progress[level.slug]?.stars ?? 3) < 3);
  const pathDone = steps.every((step) => isCleared(step, progress));
  const phase: Phase = !pathDone
    ? 'path'
    : skipped.length > 0
      ? 'branches'
      : improvable.length > 0
        ? 'stars'
        : 'perfect';
  return { phase, skipped, improvable };
}

/**
 * Prochaine grille à proposer : la suite du chemin, puis les branches laissées de côté, puis celles
 * dont il manque des étoiles (les moins réussies d'abord). `undefined` quand tout est parfait.
 */
export function nextTarget(
  views: readonly StepView[],
  chapters: readonly Chapter[],
  progress: Progress,
): Level | undefined {
  const step = currentStep(views);
  if (step) return firstToPlay(step, progress);
  const { skipped, improvable } = completion(chapters, progress);
  return (
    skipped[0] ??
    [...improvable].sort((a, b) => progress[a.slug]!.stars - progress[b.slug]!.stars)[0]
  );
}
