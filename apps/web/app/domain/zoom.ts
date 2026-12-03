/** Zoom et déplacement du plateau (pincement tactile, Ctrl + molette). Calculs purs, sans DOM. */
export const MIN_SCALE = 1;
export const MAX_SCALE = 4;

export interface View {
  scale: number;
  /** Décalage du plateau (en pixels) par rapport à sa position au repos. */
  x: number;
  y: number;
}

/** Rectangles en pixels, relatifs au cadre : le plateau au repos (sans zoom) et le cadre visible. */
export interface Layout {
  board: { left: number; top: number; width: number; height: number };
  frame: { width: number; height: number };
}

export const IDENTITY: View = { scale: 1, x: 0, y: 0 };

/** Garde le plateau dans le cadre : jamais de bord qui s'éloigne, jamais de vide inutile. */
export function clampView(view: View, layout: Layout): View {
  const scale = Math.min(Math.max(view.scale, MIN_SCALE), MAX_SCALE);
  const axis = (offset: number, natural: number, origin: number, frame: number) => {
    const scaled = natural * scale;
    // Plus petit que le cadre : le plateau reste centré (l'origine du zoom est son coin haut-gauche).
    if (scaled <= frame) return (frame - scaled) / 2 - origin;
    const lo = Math.min(0, frame - scaled);
    const hi = Math.max(0, frame - scaled);
    return Math.min(Math.max(origin + offset, lo), hi) - origin;
  };
  const { board, frame } = layout;
  return {
    scale,
    x: axis(view.x, board.width, board.left, frame.width),
    y: axis(view.y, board.height, board.top, frame.height),
  };
}

/** Zoome de `factor` en gardant fixe le point `center` (relatif au cadre). */
export function zoomAt(
  view: View,
  factor: number,
  center: { x: number; y: number },
  layout: Layout,
): View {
  const scale = Math.min(Math.max(view.scale * factor, MIN_SCALE), MAX_SCALE);
  const ratio = scale / view.scale;
  const left = layout.board.left + view.x;
  const top = layout.board.top + view.y;
  return clampView(
    {
      scale,
      x: center.x - (center.x - left) * ratio - layout.board.left,
      y: center.y - (center.y - top) * ratio - layout.board.top,
    },
    layout,
  );
}

export function panBy(view: View, dx: number, dy: number, layout: Layout): View {
  return clampView({ ...view, x: view.x + dx, y: view.y + dy }, layout);
}

/** Bande (px), au bord du cadre, où un tracé fait défiler la vue. */
export const EDGE_ZONE = 48;
/** Vitesse maximale du défilement au bord (px par image affichée). */
export const EDGE_MAX_SPEED = 12;

/**
 * Défilement voulu quand on trace tout près du bord du cadre : plus on s'en approche, plus la vue
 * défile vite, dans le sens qui révèle ce qu'il y a derrière. Nul hors des bandes de bord.
 * `point` est relatif au cadre ; le résultat est à passer à `panBy` à chaque image.
 */
export function edgeScroll(
  point: { x: number; y: number },
  frame: { width: number; height: number },
  zone = EDGE_ZONE,
  max = EDGE_MAX_SPEED,
): { x: number; y: number } {
  const axis = (value: number, length: number) => {
    const depth = Math.min(zone, length / 2); // cadre minuscule : les deux bandes ne se chevauchent pas
    if (depth <= 0) return 0;
    if (value < depth) return max * Math.min(1, (depth - value) / depth);
    if (value > length - depth) return -max * Math.min(1, (value - (length - depth)) / depth);
    return 0;
  };
  return { x: axis(point.x, frame.width) + 0, y: axis(point.y, frame.height) + 0 };
}

/** Bandes d'indices affichées par-dessus le plateau zoomé (à taille lisible, collées au bord). */
export interface ClueOverlay {
  /** Taille d'une case à l'écran (px) et position de la grille dans le cadre. */
  cell: number;
  gridX: number;
  gridY: number;
  /** Taille des chiffres. */
  font: number;
  /** Bande des lignes (à gauche), si celle du plateau est rognée. */
  rows: { left: number; width: number } | null;
  /** Bande des colonnes (en haut), si celle du plateau est rognée. */
  cols: { top: number; height: number } | null;
}

/**
 * En zoom, les indices du plateau grossissent et sortent du cadre. On affiche alors des bandes
 * de taille fixe, alignées sur les lignes / colonnes visibles, comme les en-têtes figés d'un tableur.
 * `grid` : position (x, y) et taille d'une case de la grille dans le plateau, avant zoom.
 */
export function clueOverlay(
  view: View,
  layout: Layout,
  grid: { x: number; y: number; cell: number },
  clues: { rows: number[][]; cols: number[][] },
): ClueOverlay | null {
  if (view.scale <= 1.001) return null;
  const s = view.scale;
  const cell = grid.cell * s;
  const gridX = layout.board.left + view.x + grid.x * s;
  const gridY = layout.board.top + view.y + grid.y * s;
  const font = Math.min(Math.max(cell * 0.4, 10), 14);
  // Largeur réelle de la plus longue ligne d'indices (un chiffre ≈ 0,62 em, espace 0,35 em).
  const ems = (line: number[]) => {
    const values = line.length ? line : [0];
    return values.join('').length * 0.62 + (values.length - 1) * 0.35;
  };
  const width = Math.max(...clues.rows.map(ems), 1) * font + 10;
  const height =
    Math.max(...clues.cols.map((line) => Math.max(line.length, 1)), 1) * font * 1.15 + 6;
  // La bande va du bord du cadre jusqu'à la grille : elle masque aussi l'indice d'origine rogné.
  return {
    cell,
    gridX,
    gridY,
    font,
    rows: gridX - grid.x * s < 0 ? { left: 0, width: Math.max(width, gridX) } : null,
    cols: gridY - grid.y * s < 0 ? { top: 0, height: Math.max(height, gridY) } : null,
  };
}
