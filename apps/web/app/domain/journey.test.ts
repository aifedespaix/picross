import { STARTER_PUZZLES } from '@picross/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  allSteps,
  buildJourney,
  chapterDone,
  completion,
  currentStep,
  findStep,
  firstToPlay,
  levelStatus,
  nextTarget,
  starsFor,
  stepViews,
  totals,
  type Progress,
} from './journey';
import { clearProgress, loadProgress, recordResult } from './journeyProgress';

const chapters = buildJourney(STARTER_PUZZLES);
const result = { stars: 3 as const, time: 1000 };

describe('buildJourney', () => {
  it('utilise chaque grille livrée exactement une fois', () => {
    const slugs = allSteps(chapters).flatMap((s) => s.levels.map((l) => l.slug));
    expect(slugs).toHaveLength(STARTER_PUZZLES.length);
    expect(new Set(slugs).size).toBe(STARTER_PUZZLES.length);
  });

  it('est déterministe', () => {
    expect(buildJourney(STARTER_PUZZLES)).toEqual(chapters);
  });

  it('termine chaque chapitre par un boss, et seulement par lui', () => {
    for (const chapter of chapters) {
      expect(chapter.steps.at(-1)!.kind).toBe('boss');
      expect(chapter.steps.filter((s) => s.kind === 'boss')).toHaveLength(1);
    }
  });

  it('propose des bifurcations de deux grilles', () => {
    const forks = allSteps(chapters).filter((s) => s.kind === 'fork');
    expect(forks.length).toBeGreaterThan(5);
    expect(forks.every((s) => s.levels.length === 2)).toBe(true);
  });

  it('va du plus facile au plus difficile, d’après le score de difficulté', () => {
    const scores = allSteps(chapters).flatMap((step) => step.levels.map((l) => l.score));
    // Dans un chapitre, une bifurcation range ses deux grilles dans l'ordre de la liste triée.
    const sorted = [...scores].sort((a, b) => a - b);
    const maxes = chapters.map((c) =>
      Math.max(...c.steps.flatMap((s) => s.levels.map((l) => l.score))),
    );
    expect(maxes).toEqual([...maxes].sort((a, b) => a - b));
    expect(scores[0]).toBe(sorted[0]);
    expect(scores.at(-1)).toBe(sorted.at(-1));
  });

  it('propose dix chapitres de taille comparable, dont la difficulté monte', () => {
    expect(chapters).toHaveLength(10);
    const sizes = chapters.map((c) => allSteps([c]).reduce((n, s) => n + s.levels.length, 0));
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(chapters.length);
    expect(chapters[0]!.from).toBe('easy');
    expect(chapters.at(-1)!.to).not.toBe('easy');
  });
});

describe('progression', () => {
  const first = chapters[0]!.steps[0]!.levels[0]!;

  it('ne débloque que la première étape au départ', () => {
    const views = stepViews(chapters, {});
    expect(views[0]!.status).toBe('open');
    expect(views.slice(1).every((v) => v.status === 'locked')).toBe(true);
    expect(currentStep(views)).toBe(views[0]);
  });

  it('débloque l’étape suivante quand une grille est résolue', () => {
    const views = stepViews(chapters, { [first.slug]: result });
    expect(views[0]!.status).toBe('done');
    expect(views[1]!.status).toBe('open');
    expect(views[2]!.status).toBe('locked');
  });

  it('une bifurcation se franchit avec une seule branche, l’autre reste jouable', () => {
    const fork = chapters[0]!.steps.find((s) => s.kind === 'fork')!;
    const done: Progress = {};
    for (const step of chapters[0]!.steps) {
      if (step === fork) break;
      done[step.levels[0]!.slug] = result;
    }
    done[fork.levels[0].slug] = result;
    const views = stepViews(chapters, done);
    const view = findStep(views, fork.levels[1].slug)!;
    expect(view.status).toBe('done');
    expect(levelStatus(view, fork.levels[0], done)).toBe('done');
    expect(levelStatus(view, fork.levels[1], done)).toBe('open');
    expect(firstToPlay(view, done)).toBe(fork.levels[1]);
  });

  it('compte les étoiles et détecte la fin d’un chapitre', () => {
    const progress: Progress = {};
    for (const step of chapters[0]!.steps) progress[step.levels[0].slug] = result;
    expect(chapterDone(chapters[0]!, progress)).toBe(true);
    expect(chapterDone(chapters[1]!, progress)).toBe(false);
    const t = totals(chapters, progress);
    expect(t.stars).toBe(chapters[0]!.steps.length * 3);
    expect(t.maxStars).toBe(STARTER_PUZZLES.length * 3);
  });

  it('attribue les étoiles selon les erreurs', () => {
    expect([0, 1, 2, 3, 20].map(starsFor)).toEqual([3, 2, 2, 1, 1]);
  });
});

describe('fin du parcours', () => {
  const all = allSteps(chapters);
  /** Chemin franchi en jouant une seule branche des bifurcations. */
  const pathOnly = (stars: 1 | 2 | 3 = 3): Progress =>
    Object.fromEntries(all.map((s) => [s.levels[0].slug, { stars, time: 1 }]));

  it('chemin en cours : la suite du chemin est proposée', () => {
    const views = stepViews(chapters, {});
    expect(completion(chapters, {}).phase).toBe('path');
    expect(nextTarget(views, chapters, {})).toBe(all[0]!.levels[0]);
  });

  it('chemin franchi mais branches jamais jouées : on le dit, on les propose', () => {
    const progress = pathOnly();
    const status = completion(chapters, progress);
    const forks = all.filter((s) => s.kind === 'fork');
    expect(status.phase).toBe('branches');
    expect(status.skipped).toEqual(forks.map((s) => s.levels[1]));
    expect(nextTarget(stepViews(chapters, progress), chapters, progress)).toBe(status.skipped[0]);
  });

  it('toutes les grilles résolues mais des étoiles manquantes : on propose la moins réussie', () => {
    const progress: Progress = Object.fromEntries(
      all.flatMap((s) => s.levels).map((l) => [l.slug, { stars: 3 as const, time: 1 }]),
    );
    const [first, second] = [all[1]!.levels[0], all[2]!.levels[0]];
    progress[first.slug] = { stars: 2, time: 1 };
    progress[second.slug] = { stars: 1, time: 1 };
    const status = completion(chapters, progress);
    expect(status.phase).toBe('stars');
    expect(status.improvable).toEqual([first, second]);
    expect(nextTarget(stepViews(chapters, progress), chapters, progress)).toBe(second);
  });

  it('tout à trois étoiles : parcours parfait, plus rien à proposer', () => {
    const progress: Progress = Object.fromEntries(
      all.flatMap((s) => s.levels).map((l) => [l.slug, result]),
    );
    expect(completion(chapters, progress).phase).toBe('perfect');
    expect(nextTarget(stepViews(chapters, progress), chapters, progress)).toBeUndefined();
  });
});

describe('sauvegarde de la progression', () => {
  const memory = new Map<string, string>();
  beforeEach(() => {
    memory.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => memory.get(k) ?? null,
        setItem: (k: string, v: string) => void memory.set(k, v),
        removeItem: (k: string) => void memory.delete(k),
      },
    });
  });

  it('mémorise le pixel rond de la dernière victoire, et rejette un rang invalide', () => {
    recordResult('a', 3, 5000, 7);
    recordResult('a', 1, 9000);
    expect(loadProgress().a).toEqual({ stars: 3, time: 5000, round: 7 });
    recordResult('a', 2, 4000, 12);
    expect(loadProgress().a?.round).toBe(12);
    localStorage.setItem(
      'picross:journey',
      JSON.stringify({ b: { stars: 3, time: 1, round: -2 } }),
    );
    expect(loadProgress()).toEqual({});
  });

  it('garde le meilleur résultat', () => {
    recordResult('a', 2, 5000);
    recordResult('a', 1, 3000);
    expect(loadProgress().a).toEqual({ stars: 2, time: 3000 });
  });

  it('ignore des données corrompues et peut tout effacer', () => {
    memory.set('picross:journey', '{"a":{"stars":9,"time":1},"b":{"stars":2,"time":10}}');
    expect(Object.keys(loadProgress())).toEqual(['b']);
    memory.set('picross:journey', 'pas du json');
    expect(loadProgress()).toEqual({});
    recordResult('a', 3, 1);
    clearProgress();
    expect(loadProgress()).toEqual({});
  });
});
