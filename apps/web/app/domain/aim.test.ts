import { describe, expect, it } from 'vitest';
import { aimCell, projectOnAxis, strokeAxis } from './aim';
import type { Grid } from './grid';

const grid = (rows: string[]): Grid =>
  rows.map((row) => [...row].map((c) => (c === '#' ? 'filled' : c === 'x' ? 'crossed' : 'blank')));

describe('aimCell', () => {
  it('garde la case touchée en temps normal', () => {
    expect(aimCell({ row: 0.5, col: 1.5 }, grid(['...']), 'filled', { touch: true })).toEqual({
      row: 0,
      col: 1,
    });
  });

  it('au doigt, près du bord d’une case barrée, vise la voisine vide', () => {
    const cells = grid(['.x.']);
    expect(aimCell({ row: 0.5, col: 1.9 }, cells, 'filled', { touch: true })).toEqual({
      row: 0,
      col: 2,
    });
    // À la souris, pas de correction.
    expect(aimCell({ row: 0.5, col: 1.9 }, cells, 'filled', { touch: false })).toEqual({
      row: 0,
      col: 1,
    });
    // Au centre de la case : c'est bien elle.
    expect(aimCell({ row: 0.5, col: 1.5 }, cells, 'filled', { touch: true })).toEqual({
      row: 0,
      col: 1,
    });
  });

  it('ne détourne jamais un effacement (même outil que la case)', () => {
    expect(aimCell({ row: 0.5, col: 1.9 }, grid(['.#.']), 'filled', { touch: true })).toEqual({
      row: 0,
      col: 1,
    });
  });

  it('l’aimant attire un toucher voisin sur la ligne et la colonne choisies', () => {
    const cells = grid(['....', '....', '....', '....']);
    const magnet = { row: 1, col: 2 };
    expect(aimCell({ row: 2.3, col: 1.8 }, cells, 'filled', { magnet, touch: true })).toEqual({
      row: 1,
      col: 2,
    });
    // Trop loin : pas d'attraction.
    expect(aimCell({ row: 3.5, col: 0.2 }, cells, 'filled', { magnet, touch: true })).toEqual({
      row: 3,
      col: 0,
    });
  });
});

describe('strokeAxis / projectOnAxis', () => {
  it('attend un vrai déplacement, puis garde la direction dominante', () => {
    const start = { row: 2.5, col: 1.5 };
    expect(strokeAxis(start, { row: 2.1, col: 1.8 }, 0.6)).toBeNull();
    // Le pouce part à droite en remontant un peu : ça reste une ligne.
    expect(strokeAxis(start, { row: 1.9, col: 2.4 }, 0.6)).toBe('row');
    expect(strokeAxis(start, { row: 3.6, col: 1.9 }, 0.6)).toBe('col');
  });

  it('ramène la case courante sur l’axe du trait', () => {
    const origin = { row: 2, col: 1 };
    expect(projectOnAxis(origin, { row: 1.2, col: 4.5 }, 'row', 6, 6)).toEqual({ row: 2, col: 4 });
    expect(projectOnAxis(origin, { row: 1.2, col: 4.5 }, null, 6, 6)).toEqual(origin);
  });
});
