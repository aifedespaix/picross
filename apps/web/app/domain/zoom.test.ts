import { describe, expect, it } from 'vitest';
import {
  clampView,
  edgeScroll,
  EDGE_MAX_SPEED,
  EDGE_ZONE,
  IDENTITY,
  MAX_SCALE,
  panBy,
  clueOverlay,
  zoomAt,
  type Layout,
} from './zoom';

// Plateau 200×200 au repos, centré dans un cadre 300×400.
const layout: Layout = {
  board: { left: 50, top: 100, width: 200, height: 200 },
  frame: { width: 300, height: 400 },
};

describe('zoom', () => {
  it('à l’échelle 1, le plateau reste en place', () => {
    expect(clampView({ scale: 1, x: 40, y: -30 }, layout)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it('plafonne l’échelle', () => {
    expect(zoomAt(IDENTITY, 100, { x: 150, y: 200 }, layout).scale).toBe(MAX_SCALE);
    expect(zoomAt(IDENTITY, 0.01, { x: 150, y: 200 }, layout).scale).toBe(1);
  });

  it('garde fixe le point sous les doigts', () => {
    const view = zoomAt(IDENTITY, 2, { x: 150, y: 200 }, layout); // centre du plateau
    // Le centre du plateau (150, 200) reste à (150, 200) : il vaut left + 100*2 = 150.
    expect(layout.board.left + view.x + 100 * view.scale).toBeCloseTo(150);
    expect(layout.board.top + view.y + 100 * view.scale).toBeCloseTo(200);
  });

  it('ne laisse pas le plateau sortir du cadre', () => {
    const zoomed = zoomAt(IDENTITY, 4, { x: 150, y: 200 }, layout); // 800×800 dans 300×400
    const far = panBy(zoomed, 10_000, 10_000, layout);
    expect(layout.board.left + far.x).toBeLessThanOrEqual(0);
    expect(layout.board.top + far.y).toBeLessThanOrEqual(0);
    const other = panBy(zoomed, -10_000, -10_000, layout);
    expect(layout.board.left + other.x + 800).toBeGreaterThanOrEqual(300);
    expect(layout.board.top + other.y + 800).toBeGreaterThanOrEqual(400);
  });
});

describe('clueOverlay', () => {
  const frameLayout = {
    board: { left: 10, top: 20, width: 300, height: 300 },
    frame: { width: 320, height: 340 },
  };
  const grid = { x: 60, y: 60, cell: 16 };
  const slots = { rows: [[1, 2, 3]], cols: [[1, 2, 3]] };
  it('rien sans zoom', () => {
    expect(clueOverlay(IDENTITY, frameLayout, grid, slots)).toBeNull();
  });
  it('affiche une bande seulement quand celle du plateau est rognée', () => {
    const near = clueOverlay({ scale: 2, x: -10, y: -20 }, frameLayout, grid, slots)!;
    expect(near.rows).toBeNull();
    expect(near.cols).toBeNull();
    const far = clueOverlay({ scale: 2, x: -200, y: -20 }, frameLayout, grid, slots)!;
    expect(far.cell).toBe(32);
    expect(far.gridX).toBe(10 - 200 + 120);
    expect(far.rows).not.toBeNull();
    expect(far.cols).toBeNull();
  });
});

describe('edgeScroll', () => {
  const frame = { width: 300, height: 400 };
  it('au milieu du cadre, rien ne défile', () => {
    expect(edgeScroll({ x: 150, y: 200 }, frame)).toEqual({ x: 0, y: 0 });
  });
  it('au bord gauche la vue file vers la droite, au bord bas vers le haut', () => {
    expect(edgeScroll({ x: 0, y: 200 }, frame)).toEqual({ x: EDGE_MAX_SPEED, y: 0 });
    expect(edgeScroll({ x: 150, y: 400 }, frame)).toEqual({ x: 0, y: -EDGE_MAX_SPEED });
  });
  it('plus on approche du bord, plus ça va vite ; au-delà du bord, plafonné', () => {
    const slow = edgeScroll({ x: EDGE_ZONE * 0.75, y: 200 }, frame).x;
    const fast = edgeScroll({ x: EDGE_ZONE * 0.25, y: 200 }, frame).x;
    expect(fast).toBeGreaterThan(slow);
    expect(slow).toBeGreaterThan(0);
    expect(edgeScroll({ x: -500, y: 200 }, frame).x).toBe(EDGE_MAX_SPEED);
  });
  it('dans un coin, les deux axes défilent', () => {
    expect(edgeScroll({ x: 300, y: 0 }, frame)).toEqual({ x: -EDGE_MAX_SPEED, y: EDGE_MAX_SPEED });
  });
});
