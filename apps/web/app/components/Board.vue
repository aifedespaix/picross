<script setup lang="ts">
import { useEventListener } from '@vueuse/core';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  AXIS_THRESHOLD,
  aimCell,
  projectOnAxis,
  strokeAxis,
  type FracPos,
  type Magnet,
} from '@/domain/aim';
import { clampPos } from '@/domain/geometry';
import { isActivatable, isTyping, moveFromKey } from '@/domain/keys';
import { clueStatus, getColumn, type CellState, type Grid, type Pos } from '@/domain/grid';
import type { Tool } from '@/domain/stroke';
import {
  IDENTITY,
  MAX_SCALE,
  MIN_SCALE,
  edgeScroll,
  panBy,
  clueOverlay,
  zoomAt,
  type Layout,
  type View,
} from '@/domain/zoom';
import { vibrate } from '@/utils/haptics';
import ClueLine from './ClueLine.vue';
import Icon from './Icon.vue';

const props = withDefaults(
  defineProps<{
    cells: Grid;
    rowClues: number[][];
    colClues: number[][];
    tool: Tool;
    /** `false` : affichage seul (grille résolue, aperçu…). */
    interactive: boolean;
    /** Autorise l'outil croix (désactivé dans l'éditeur). */
    allowCross: boolean;
    /** Grise les indices satisfaits (mode jeu uniquement). */
    showProgress: boolean;
    /** Ligne ou colonne mise en avant par un indice. */
    highlight?: { axis: 'row' | 'col'; index: number } | null;
    /** Vibration à l'entrée du mode déplacement (réglage « vibrations »). Par défaut : oui. */
    haptics?: boolean;
    /** Case pleine qui devient ronde (grille résolue) : le pixel « signature ». */
    round?: Pos | null;
  }>(),
  { highlight: null, haptics: true, round: null },
);

const emit = defineEmits<{
  strokeStart: [pos: Pos, tool: Tool];
  strokeMove: [pos: Pos];
  strokeEnd: [];
  /** Un second doigt est arrivé : le trait commencé était un pincement, pas un dessin. */
  strokeCancel: [];
  cellAction: [pos: Pos, tool: Tool];
  undo: [];
}>();

const { t } = useI18n();

const height = computed(() => props.cells.length);
const width = computed(() => props.cells[0]?.length ?? 0);

const vars = computed(() => ({
  '--cols': width.value,
  '--rows': height.value,
  '--row-slots': Math.max(1, ...props.rowClues.map((c) => c.length)),
  '--col-slots': Math.max(1, ...props.colClues.map((c) => c.length)),
}));

const rowDone = computed(() =>
  props.showProgress
    ? props.rowClues.map((clues, row) => clueStatus(props.cells[row] ?? [], clues))
    : [],
);
const colDone = computed(() =>
  props.showProgress
    ? props.colClues.map((clues, col) => clueStatus(getColumn(props.cells, col), clues))
    : [],
);

// --- Pointeur -------------------------------------------------------------
const frameEl = ref<HTMLElement>();
const boardEl = ref<HTMLElement>();
const gridEl = ref<HTMLElement>();
const hover = ref<Pos | null>(null);
const cursor = ref<Pos>({ row: 0, col: 0 });
/** Le curseur clavier n'est visible que si on navigue au clavier (pas après un clic). */
const keyboardMode = ref(false);
let dragging = false;
let mouseDrag = true;
/** Trait en cours : point de départ (fractionnaire), case d'origine et axe une fois décidé. */
let strokeFrom: FracPos | null = null;
let strokeOrigin: Pos | null = null;
let strokeDir: 'row' | 'col' | null = null;
let lastEmitted = '';
/**
 * Au doigt, le trait ne commence qu'après un court instant (ou dès que le doigt glisse, ou se lève) :
 * si un second doigt arrive entre-temps, c'était un pincement, et rien n'a été dessiné (ni erreur, ni son).
 */
const PINCH_GRACE_MS = 120;
let pendingStart: { pos: Pos; tool: Tool } | null = null;
let pendingTimer: ReturnType<typeof setTimeout> | undefined;
function flushStart() {
  clearTimeout(pendingTimer);
  clearTimeout(holdTimer);
  holdFrom = null;
  if (!pendingStart) return;
  const { pos, tool } = pendingStart;
  pendingStart = null;
  emit('strokeStart', pos, tool);
}

/**
 * Aimant : toucher l'indice d'une ligne (ou d'une colonne) la sélectionne ; le prochain toucher
 * qui tombe à côté est attiré dessus (à l'intersection si les deux sont choisies). Sert une fois.
 */
const magnet = ref<Magnet>({ row: null, col: null });
const hasMagnet = computed(() => magnet.value.row !== null || magnet.value.col !== null);
function toggleMagnet(axis: 'row' | 'col', index: number) {
  if (!props.interactive) return;
  magnet.value = { ...magnet.value, [axis]: magnet.value[axis] === index ? null : index };
}
// Nouvelle grille : plus d'aimant.
watch([width, height], () => (magnet.value = { row: null, col: null }));

// --- Zoom (pincement à deux doigts, Ctrl + molette) --------------------------
const view = ref<View>({ ...IDENTITY });
const zoomed = computed(() => view.value.scale > 1.001);
const pointers = new Map<number, { x: number; y: number }>();
let pinch: { dist: number; x: number; y: number } | null = null;

function layout(): Layout | null {
  const frame = frameEl.value;
  const board = boardEl.value;
  if (!frame || !board) return null;
  return {
    board: {
      left: board.offsetLeft,
      top: board.offsetTop,
      width: board.offsetWidth,
      height: board.offsetHeight,
    },
    frame: { width: frame.clientWidth, height: frame.clientHeight },
  };
}

function relativeToFrame(clientX: number, clientY: number) {
  const rect = frameEl.value?.getBoundingClientRect();
  return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) };
}

/** Zoom à une échelle donnée, autour d'un point du cadre (par défaut son centre). */
function zoomTo(scale: number, center?: { x: number; y: number }) {
  const l = layout();
  if (!l) return;
  const at = center ?? { x: l.frame.width / 2, y: l.frame.height / 2 };
  view.value = zoomAt(view.value, scale / view.value.scale, at, l);
}

// --- Curseur de zoom (au doigt, grandes grilles) ------------------------------
/** Écran tactile : le pincement est peu pratique d'une main, on propose un curseur. */
const coarse = ref(false);
onMounted(() => {
  coarse.value = window.matchMedia?.('(pointer: coarse)').matches ?? false;
});
const showZoomSlider = computed(
  () => props.interactive && coarse.value && Math.max(width.value, height.value) >= 10,
);
/** Dernière case touchée : le premier zoom se fait autour d'elle (là où l'on jouait). */
let lastTouched: Pos | null = null;
function zoomFocus(): { x: number; y: number } | undefined {
  if (zoomed.value || !lastTouched) return undefined;
  const grid = gridEl.value?.getBoundingClientRect();
  if (!grid) return undefined;
  return relativeToFrame(
    grid.left + ((lastTouched.col + 0.5) / width.value) * grid.width,
    grid.top + ((lastTouched.row + 0.5) / height.value) * grid.height,
  );
}
const trackEl = ref<HTMLElement>();
let sliding = false;
/** Point fixe pendant tout un glissé du curseur (la case touchée en dernier, sinon le centre). */
let slideFocus: { x: number; y: number } | undefined;
function slideTo(event: PointerEvent) {
  const rect = trackEl.value?.getBoundingClientRect();
  if (!rect?.height) return;
  // Le rail laisse 8 px en haut et en bas (le pouce y reste entier).
  const along = (event.clientY - rect.top - 8) / Math.max(rect.height - 16, 1);
  const ratio = 1 - Math.min(Math.max(along, 0), 1);
  zoomTo(MIN_SCALE + ratio * (MAX_SCALE - MIN_SCALE), slideFocus);
}
function onSliderDown(event: PointerEvent) {
  event.preventDefault();
  sliding = true;
  slideFocus = zoomFocus();
  try {
    trackEl.value?.setPointerCapture?.(event.pointerId);
  } catch {
    // sans capture, le glissé suit quand même tant que le doigt reste sur le curseur
  }
  slideTo(event);
}
function onSliderMove(event: PointerEvent) {
  if (sliding) slideTo(event);
}
function onSliderUp() {
  sliding = false;
}
const ZOOM_STEP = 1.5;
function zoomStep(direction: 1 | -1) {
  zoomTo(view.value.scale * ZOOM_STEP ** direction, zoomFocus());
}
function onSliderKey(event: KeyboardEvent) {
  if (event.key === 'ArrowUp' || event.key === 'ArrowRight') zoomStep(1);
  else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') zoomStep(-1);
  else if (event.key === 'Home') resetZoom();
  else if (event.key === 'End') zoomTo(MAX_SCALE, zoomFocus());
  else return;
  event.preventDefault();
}
const sliderRatio = computed(() => (view.value.scale - MIN_SCALE) / (MAX_SCALE - MIN_SCALE));

// --- Déplacement à un doigt (quand on a zoomé) -----------------------------------
// Sur les cases, un doigt dessine ; partout ailleurs dans le cadre (indices, marges), il déplace la vue.
let panFrom: { id: number; x: number; y: number; moved: boolean } | null = null;
/** Après un glissé sur les indices, le « clic » qui suit ne sélectionne pas la ligne. */
let swallowClick = false;
function onPanDown(event: PointerEvent) {
  if (!zoomed.value || panFrom || (event.pointerType === 'mouse' && event.button !== 0)) return;
  const target = event.target as Element | null;
  if (target && (gridEl.value?.contains(target) || target.closest('button'))) return;
  panFrom = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
}
function onPanMove(event: PointerEvent) {
  if (!panFrom || panFrom.id !== event.pointerId) return;
  const dx = event.clientX - panFrom.x;
  const dy = event.clientY - panFrom.y;
  if (!panFrom.moved && Math.hypot(dx, dy) < 8) return;
  if (!panFrom.moved) {
    panFrom.moved = true;
    try {
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    } catch {
      // sans capture, le glissé suit quand même tant que le doigt reste dans le cadre
    }
  }
  const l = layout();
  if (l) view.value = panBy(view.value, dx, dy, l);
  panFrom.x = event.clientX;
  panFrom.y = event.clientY;
}
function onPanUp(event: PointerEvent) {
  if (!panFrom || panFrom.id !== event.pointerId) return;
  swallowClick = panFrom.moved;
  panFrom = null;
}
function onPanClick(event: MouseEvent) {
  if (!swallowClick) return;
  swallowClick = false;
  event.stopPropagation();
}

// --- Sur les cases, quand on a zoomé : glisser déplace, rester appuyé dessine -----------
// Au doigt, en zoom, rien n'est posé tout de suite. Si le doigt glisse (plus de HOLD_SLOP), c'est un
// déplacement de la vue. S'il reste immobile HOLD_MS, on vibre, un repère s'affiche et le trait
// commence (une case, puis des lignes en glissant) jusqu'à ce que le doigt se lève. Si le doigt
// reste appuyé sur la grille puis lève sans bouger : une case est posée.
const HOLD_MS = 400;
/** Tremblement toléré (en px) avant de considérer que le doigt déplace la vue. */
const HOLD_SLOP = 10;
let holdTimer: ReturnType<typeof setTimeout> | undefined;
let holdFrom: { id: number; x: number; y: number } | null = null;
/** Mode dessin (appui long) : position du doigt (relative au cadre) pour le repère, ou `null`. */
const paint = ref<{ id: number; x: number; y: number } | null>(null);
/** Glissé qui déplace la vue (doigt posé sur les cases, avant tout appui long). */
let swipe: { id: number; x: number; y: number } | null = null;

function enterPaint() {
  const from = holdFrom;
  if (!from || !pendingStart) return;
  flushStart(); // la première case est posée maintenant ; les suivantes viennent en glissant
  paint.value = { id: from.id, ...relativeToFrame(from.x, from.y) };
  if (props.haptics) vibrate(20);
}
function cancelHold() {
  clearTimeout(holdTimer);
  holdFrom = null;
}
/** Le doigt a glissé avant l'appui long : on abandonne le trait et la vue suit le doigt. */
function startSwipe(event: PointerEvent, from: { x: number; y: number }) {
  cancelHold();
  clearTimeout(pendingTimer);
  pendingStart = null;
  dragging = false;
  strokeFrom = strokeOrigin = null;
  hover.value = null;
  swipe = { id: event.pointerId, x: from.x, y: from.y };
  moveSwipe(event);
}
function moveSwipe(event: PointerEvent) {
  if (!swipe) return;
  const l = layout();
  if (l) view.value = panBy(view.value, event.clientX - swipe.x, event.clientY - swipe.y, l);
  swipe.x = event.clientX;
  swipe.y = event.clientY;
}

// Tracé près d'un bord (doigt ou souris) : la vue défile tant qu'il reste de la place, et le trait
// suit ce qui passe sous le doigt immobile.
let lastClient = { x: 0, y: 0 };
let edgeFrame = 0;
function edgeLoop() {
  edgeFrame = 0;
  if (!dragging || !zoomed.value) return;
  if (!pendingStart) {
    const l = layout();
    if (l) {
      continueStroke(lastClient.x, lastClient.y);
      const speed = edgeScroll(relativeToFrame(lastClient.x, lastClient.y), l.frame);
      if (speed.x !== 0 || speed.y !== 0) view.value = panBy(view.value, speed.x, speed.y, l);
    }
  }
  edgeFrame = requestAnimationFrame(edgeLoop);
}
function startEdgeLoop() {
  if (!edgeFrame && typeof requestAnimationFrame === 'function') {
    edgeFrame = requestAnimationFrame(edgeLoop);
  }
}
function stopEdgeLoop() {
  if (edgeFrame) cancelAnimationFrame(edgeFrame);
  edgeFrame = 0;
}

// --- Mini-carte (quand on a zoomé) : la partie visible, qu'on déplace au doigt -----
const MINIMAP_WIDTH = 36;
const minimapSize = computed(() => {
  const ratio = height.value / Math.max(width.value, 1);
  return { width: MINIMAP_WIDTH, height: Math.min(MINIMAP_WIDTH * ratio, MINIMAP_WIDTH * 2) };
});
/** Partie visible de la grille, en fractions (0 à 1) de sa largeur et de sa hauteur. */
const minimapView = computed(() => {
  const o = overlay.value;
  const l = layout();
  if (!o || !l) return null;
  const w = o.cell * width.value;
  const h = o.cell * height.value;
  const clamp = (v: number) => Math.min(Math.max(v, 0), 1);
  const x0 = clamp(-o.gridX / w);
  const y0 = clamp(-o.gridY / h);
  return {
    x: x0,
    y: y0,
    width: clamp((l.frame.width - o.gridX) / w) - x0,
    height: clamp((l.frame.height - o.gridY) / h) - y0,
  };
});
const minimapEl = ref<HTMLElement>();
let minimapDrag = false;
/** Centre la vue sur le point touché de la mini-carte. */
function minimapJump(event: PointerEvent) {
  const rect = minimapEl.value?.getBoundingClientRect();
  const o = overlay.value;
  const l = layout();
  if (!rect?.width || !o || !l) return;
  const u = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
  const v = Math.min(Math.max((event.clientY - rect.top) / rect.height, 0), 1);
  const dx = l.frame.width / 2 - u * o.cell * width.value - o.gridX;
  const dy = l.frame.height / 2 - v * o.cell * height.value - o.gridY;
  view.value = panBy(view.value, dx, dy, l);
}
function onMinimapDown(event: PointerEvent) {
  event.preventDefault();
  minimapDrag = true;
  try {
    minimapEl.value?.setPointerCapture?.(event.pointerId);
  } catch {
    // idem
  }
  minimapJump(event);
}
function onMinimapMove(event: PointerEvent) {
  if (minimapDrag) minimapJump(event);
}
function onMinimapUp() {
  minimapDrag = false;
}

/** Première fois qu'on zoome au doigt : on explique comment se déplacer. */
const HINT_KEY = 'picross:pan-hint';
const panHint = ref(false);
let panHintTimer: ReturnType<typeof setTimeout> | undefined;
watch(zoomed, (now) => {
  if (!now || !showZoomSlider.value) return;
  try {
    if (localStorage.getItem(HINT_KEY)) return;
    localStorage.setItem(HINT_KEY, '1');
  } catch {
    return;
  }
  panHint.value = true;
  clearTimeout(panHintTimer);
  panHintTimer = setTimeout(() => (panHint.value = false), 5000);
});
onBeforeUnmount(() => {
  clearTimeout(panHintTimer);
  clearTimeout(pendingTimer);
  clearTimeout(holdTimer);
  stopEdgeLoop();
});

/** Indices lisibles par-dessus le plateau zoomé (voir `clueOverlay`). */
const overlay = computed(() => {
  const l = zoomed.value ? layout() : null;
  const grid = gridEl.value;
  if (!l || !grid) return null;
  return clueOverlay(
    view.value,
    l,
    { x: grid.offsetLeft, y: grid.offsetTop, cell: grid.offsetWidth / Math.max(width.value, 1) },
    { rows: props.rowClues, cols: props.colClues },
  );
});
/** Décalage des bandes d'indices superposées (la bande des colonnes passe avant celle des lignes). */
const overlayTop = computed(() =>
  overlay.value?.cols ? overlay.value.cols.top + overlay.value.cols.height : 0,
);
const overlayLeft = computed(() =>
  overlay.value?.rows ? overlay.value.rows.left + overlay.value.rows.width : 0,
);
/** Indices d'une ligne / colonne : couleur si indice, aimant ou case survolée. */
function overlayClass(axis: 'row' | 'col', index: number): string {
  if (props.highlight?.axis === axis && props.highlight.index === index)
    return 'bg-amber-200 dark:bg-amber-800/60';
  if (magnet.value[axis] === index) return 'bg-sky-200 dark:bg-sky-800/60';
  if ((axis === 'row' ? hover.value?.row : hover.value?.col) === index)
    return 'bg-slate-200 dark:bg-slate-800';
  return '';
}

function resetZoom() {
  view.value = { ...IDENTITY };
}
// Une autre grille (ou un autre format) repart à l'échelle 1.
watch([width, height], resetZoom);

function pinchState() {
  const [a, b] = [...pointers.values()];
  if (!a || !b) return null;
  return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function onWheel(event: WheelEvent) {
  const l = layout();
  if (!l || !props.interactive) return;
  if (event.ctrlKey) {
    // Pincement du pavé tactile (ou Ctrl + molette) : zoom autour du curseur.
    event.preventDefault();
    const center = relativeToFrame(event.clientX, event.clientY);
    view.value = zoomAt(view.value, Math.exp(-event.deltaY * 0.01), center, l);
  } else if (zoomed.value) {
    event.preventDefault();
    view.value = panBy(view.value, -event.deltaX, -event.deltaY, l);
  }
}

/** Position du pointeur en cases, non arrondie (2.5 = milieu de la troisième case). */
function fracFromEvent(event: PointerEvent): FracPos | null {
  return fracFromClient(event.clientX, event.clientY);
}
function fracFromClient(clientX: number, clientY: number): FracPos | null {
  const rect = gridEl.value?.getBoundingClientRect();
  if (!rect || !rect.width || !rect.height) return null;
  // Calcul par coordonnées : fonctionne aussi pendant un glissé tactile (où le doigt reste
  // « capturé » par la première case) et ne dépend d'aucun gestionnaire par case.
  return {
    col: ((clientX - rect.left) / rect.width) * width.value,
    row: ((clientY - rect.top) / rect.height) * height.value,
  };
}

function posFromEvent(event: PointerEvent): Pos | null {
  const frac = fracFromEvent(event);
  if (!frac) return null;
  return clampPos(
    { col: Math.floor(frac.col), row: Math.floor(frac.row) },
    width.value,
    height.value,
  );
}

function onPointerDown(event: PointerEvent) {
  if (!props.interactive || (event.pointerType === 'mouse' && event.button > 2)) return;
  event.preventDefault();
  try {
    gridEl.value?.setPointerCapture?.(event.pointerId);
  } catch {
    // pointeur déjà relâché : sans capture, le glissé suit quand même via les coordonnées
  }
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pointers.size >= 2) {
    // Deuxième doigt : on abandonne le trait du premier et on passe en zoom / déplacement.
    if (pendingStart) {
      // Le trait n'avait pas encore commencé : rien à annuler.
      clearTimeout(pendingTimer);
      pendingStart = null;
      dragging = false;
      strokeFrom = strokeOrigin = null;
    } else if (dragging) {
      dragging = false;
      strokeFrom = strokeOrigin = null;
      emit('strokeCancel');
    }
    cancelHold();
    swipe = null;
    paint.value = null;
    hover.value = null;
    pinch = pinchState();
    return;
  }
  const frac = fracFromEvent(event);
  if (!frac) return;
  keyboardMode.value = false;
  mouseDrag = event.pointerType === 'mouse';
  const secondary = event.pointerType === 'mouse' && event.button === 2;
  const tool: Tool = secondary && props.allowCross ? 'crossed' : props.tool;
  const pos = aimCell(frac, props.cells, tool, {
    magnet: hasMagnet.value ? magnet.value : null,
    touch: !mouseDrag,
  });
  if (hasMagnet.value) magnet.value = { row: null, col: null };
  dragging = true;
  strokeFrom = frac;
  strokeOrigin = pos;
  strokeDir = null;
  lastEmitted = `${pos.row}:${pos.col}`;
  cursor.value = pos;
  lastTouched = pos;
  // Au doigt, la case est cachée : on éclaire sa ligne et sa colonne (et leurs indices).
  if (!mouseDrag) hover.value = pos;
  lastClient = { x: event.clientX, y: event.clientY };
  if (zoomed.value) startEdgeLoop();
  if (mouseDrag) {
    emit('strokeStart', pos, tool);
    return;
  }
  pendingStart = { pos, tool };
  clearTimeout(pendingTimer);
  cancelHold();
  if (zoomed.value) {
    // En zoom : rien n'est posé tant que le doigt n'a ni glissé ni été levé ; immobile, il dessine.
    holdFrom = { id: event.pointerId, x: event.clientX, y: event.clientY };
    holdTimer = setTimeout(enterPaint, HOLD_MS);
  } else {
    pendingTimer = setTimeout(flushStart, PINCH_GRACE_MS);
  }
}

function onPointerMove(event: PointerEvent) {
  if (pointers.has(event.pointerId)) {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }
  if (pinch) {
    const now = pinchState();
    const l = layout();
    if (now && l) {
      const center = relativeToFrame(pinch.x, pinch.y);
      let next = zoomAt(view.value, now.dist / pinch.dist, center, l);
      next = panBy(next, now.x - pinch.x, now.y - pinch.y, l);
      view.value = next;
      pinch = now;
    }
    return;
  }
  if (swipe) {
    if (swipe.id === event.pointerId) moveSwipe(event);
    return;
  }
  if (
    holdFrom?.id === event.pointerId &&
    Math.hypot(event.clientX - holdFrom.x, event.clientY - holdFrom.y) > HOLD_SLOP
  ) {
    // Le doigt glisse avant l'appui long : on déplace la vue, rien n'est dessiné.
    startSwipe(event, holdFrom);
    return;
  }
  if (paint.value?.id === event.pointerId) {
    paint.value = { id: event.pointerId, ...relativeToFrame(event.clientX, event.clientY) };
  }
  if (!dragging || !strokeFrom || !strokeOrigin) {
    if (event.pointerType === 'mouse') hover.value = posFromEvent(event);
    return;
  }
  lastClient = { x: event.clientX, y: event.clientY };
  continueStroke(event.clientX, event.clientY);
}

/** Prolonge le trait vers la case qui est sous ce point de l'écran (le doigt ou la vue ont pu bouger). */
function continueStroke(clientX: number, clientY: number) {
  if (!dragging || !strokeFrom || !strokeOrigin) return;
  const frac = fracFromClient(clientX, clientY);
  if (!frac) return;
  strokeDir ??= strokeAxis(strokeFrom, frac, AXIS_THRESHOLD[mouseDrag ? 'mouse' : 'touch']);
  const pos = projectOnAxis(strokeOrigin, frac, strokeDir, width.value, height.value);
  hover.value = pos;
  const key = `${pos.row}:${pos.col}`;
  if (key === lastEmitted) return;
  lastEmitted = key;
  flushStart();
  emit('strokeMove', pos);
}

function endDrag(event?: PointerEvent) {
  if (event) pointers.delete(event.pointerId);
  if (pointers.size < 2) pinch = null;
  if (paint.value && (!event || paint.value.id === event.pointerId)) paint.value = null;
  if (swipe && (!event || swipe.id === event.pointerId)) swipe = null;
  if (!dragging) return;
  stopEdgeLoop();
  dragging = false;
  strokeFrom = strokeOrigin = null;
  if (!mouseDrag) hover.value = null;
  // Un toucher bref : le trait commence et finit au lever du doigt.
  flushStart();
  emit('strokeEnd');
}

function onFocus() {
  // Focus obtenu au clavier (Tab) : on affiche le curseur tout de suite.
  if (gridEl.value?.matches(':focus-visible')) keyboardMode.value = true;
}

// --- Clavier --------------------------------------------------------------
// Écouté sur la fenêtre : le curseur répond sans qu'il faille d'abord cliquer ou tabuler sur la
// grille (après un clic sur un bouton, le focus n'y est plus). Le gestionnaire de la grille reste
// branché pour le lecteur d'écran ; un événement déjà traité n'est jamais rejoué.
/** Trait tracé au clavier : Maj maintenu pendant les déplacements (comme un glissé à la souris). */
let keyStroke = false;
function endKeyStroke() {
  if (!keyStroke) return;
  keyStroke = false;
  emit('strokeEnd');
}

function activeTool(): Tool {
  return props.tool === 'crossed' && props.allowCross ? 'crossed' : 'filled';
}

function onKeyDown(event: KeyboardEvent) {
  if (!props.interactive || event.defaultPrevented || event.isComposing) return;
  if (isTyping(event.target) || document.querySelector('dialog[open]')) return;
  const { row, col } = cursor.value;
  const key = event.key.toLowerCase();
  const step = moveFromKey(event);
  const slider = (event.target as HTMLElement | null)?.getAttribute?.('role') === 'slider';

  if (step && !(slider && key.startsWith('arrow'))) {
    keyboardMode.value = true;
    const next = clampPos({ row: row + step[0], col: col + step[1] }, width.value, height.value);
    event.preventDefault();
    if (event.shiftKey) {
      if (!keyStroke) {
        keyStroke = true;
        emit('strokeStart', cursor.value, activeTool());
      }
      if (next.row !== row || next.col !== col) emit('strokeMove', next);
    } else endKeyStroke();
    cursor.value = next;
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) {
    if (key === 'z' && !event.shiftKey && (event.ctrlKey || event.metaKey)) {
      emit('undo');
      event.preventDefault();
    }
    return;
  }
  // Entrée / Espace sur un bouton ou un lien : c'est à lui d'agir.
  const own = isActivatable(event.target);
  if ((key === ' ' || key === 'enter') && !own) {
    keyboardMode.value = true;
    emit('cellAction', cursor.value, activeTool());
    event.preventDefault();
  } else if (key === 'x' && props.allowCross && !own) {
    keyboardMode.value = true;
    emit('cellAction', cursor.value, 'crossed');
    event.preventDefault();
  } else if ((key === 'backspace' || key === 'delete') && !own) {
    keyboardMode.value = true;
    const state = props.cells[row]?.[col];
    if (state && state !== 'blank') emit('cellAction', cursor.value, state);
    event.preventDefault();
  }
}

function onKeyUp(event: KeyboardEvent) {
  if (event.key === 'Shift') endKeyStroke();
}

useEventListener(window, 'keydown', onKeyDown);
useEventListener(window, 'keyup', onKeyUp);
useEventListener(window, 'blur', endKeyStroke);
onBeforeUnmount(endKeyStroke);

// --- Rendu des cases ------------------------------------------------------
function cellClass(state: CellState, row: number, col: number): string[] {
  const classes: string[] = [];
  const hinted =
    props.highlight &&
    (props.highlight.axis === 'row'
      ? props.highlight.index === row
      : props.highlight.index === col);
  if (state === 'filled' && isRound(row, col)) classes.push('bg-white dark:bg-slate-900');
  else if (state === 'filled') classes.push('bg-ink dark:bg-pearl');
  else if (hinted) classes.push('bg-amber-100 dark:bg-amber-900/40');
  else if (magnet.value.row === row || magnet.value.col === col)
    classes.push('bg-sky-100 dark:bg-sky-900/40');
  else if (hover.value && (hover.value.row === row || hover.value.col === col))
    classes.push('bg-slate-100 dark:bg-slate-800');
  else classes.push('bg-white dark:bg-slate-900');
  // Séparateurs plus épais toutes les 5 cases pour compter plus facilement.
  if (col > 0 && col % 5 === 0) classes.push('ml-[2px]');
  if (row > 0 && row % 5 === 0) classes.push('mt-[2px]');
  if (magnet.value.row === row && magnet.value.col === col)
    classes.push('relative z-10 outline-2 -outline-offset-2 outline-sky-500');
  if (
    keyboardMode.value &&
    props.interactive &&
    cursor.value.row === row &&
    cursor.value.col === col
  )
    classes.push('relative z-10 outline-2 -outline-offset-2 outline-demon');
  return classes;
}

const isRound = (row: number, col: number) => props.round?.row === row && props.round?.col === col;

const stateLabel = (state: CellState) => t(`game.state.${state}`);
</script>

<template>
  <div class="board-shell">
    <div
      ref="frameEl"
      class="board-frame"
      :class="{ 'has-zoom': zoomed, 'is-painting': paint }"
      @pointerdown="onPanDown"
      @pointermove="onPanMove"
      @pointerup="onPanUp"
      @pointercancel="onPanUp"
      @click.capture="onPanClick"
    >
      <div
        ref="boardEl"
        class="board"
        :class="{ 'is-zoomed': zoomed }"
        :style="{
          ...vars,
          transform: zoomed
            ? `translate(${view.x}px, ${view.y}px) scale(${view.scale})`
            : undefined,
        }"
      >
        <div class="board-col-clues" aria-hidden="true">
          <ClueLine
            v-for="(clues, col) in colClues"
            :key="col"
            direction="col"
            :clues="clues"
            :done="colDone[col]"
            :active="hover?.col === col"
            :hinted="highlight?.axis === 'col' && highlight.index === col"
            :selected="magnet.col === col"
            :class="{ 'cursor-pointer': interactive }"
            @click="toggleMagnet('col', col)"
          />
        </div>
        <div class="board-row-clues" aria-hidden="true">
          <ClueLine
            v-for="(clues, row) in rowClues"
            :key="row"
            direction="row"
            :clues="clues"
            :done="rowDone[row]"
            :active="hover?.row === row"
            :hinted="highlight?.axis === 'row' && highlight.index === row"
            :selected="magnet.row === row"
            :class="{ 'cursor-pointer': interactive }"
            @click="toggleMagnet('row', row)"
          />
        </div>

        <div
          ref="gridEl"
          class="board-cells"
          role="grid"
          tabindex="0"
          :aria-label="t('game.boardLabel', { width, height })"
          :aria-readonly="!interactive"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="endDrag"
          @pointercancel="endDrag"
          @lostpointercapture="endDrag"
          @wheel="onWheel"
          @pointerleave="hover = null"
          @contextmenu.prevent
          @keydown="onKeyDown"
          @focus="onFocus"
        >
          <div v-for="(line, row) in cells" :key="row" role="row" class="contents">
            <div
              v-for="(state, col) in line"
              :key="col"
              role="gridcell"
              class="flex items-center justify-center"
              :class="cellClass(state, row, col)"
              :aria-label="`${t('game.cell', { row: row + 1, col: col + 1 })}, ${stateLabel(state)}`"
            >
              <svg
                v-if="state === 'crossed'"
                class="size-[60%] text-slate-400 dark:text-slate-500"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="3"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
              <span
                v-else-if="state === 'filled' && isRound(row, col)"
                class="round-dot"
                aria-hidden="true"
              />
            </div>
          </div>
        </div>
      </div>
      <template v-if="overlay">
        <div
          v-if="overlay.rows"
          class="clue-overlay clue-overlay-rows"
          :style="{
            left: `${overlay.rows.left}px`,
            width: `${overlay.rows.width}px`,
            top: `${overlayTop}px`,
            fontSize: `${overlay.font}px`,
          }"
          aria-hidden="true"
        >
          <div
            v-for="(clues, row) in rowClues"
            :key="row"
            class="clue-overlay-line inset-x-0 justify-end gap-[0.35em] pr-1"
            :class="overlayClass('row', row)"
            :style="{
              top: `${overlay.gridY + row * overlay.cell - overlayTop}px`,
              height: `${overlay.cell}px`,
            }"
            @click="toggleMagnet('row', row)"
          >
            <span
              v-for="(value, index) in clues.length ? clues : [0]"
              :key="index"
              :class="rowDone[row]?.[index] ? 'opacity-30' : ''"
              >{{ value }}</span
            >
          </div>
        </div>
        <div
          v-if="overlay.cols"
          class="clue-overlay clue-overlay-cols"
          :style="{
            top: `${overlay.cols.top}px`,
            height: `${overlay.cols.height}px`,
            left: `${overlayLeft}px`,
            fontSize: `${overlay.font}px`,
          }"
          aria-hidden="true"
        >
          <div
            v-for="(clues, col) in colClues"
            :key="col"
            class="clue-overlay-line inset-y-0 flex-col justify-end pb-0.5"
            :class="overlayClass('col', col)"
            :style="{
              left: `${overlay.gridX + col * overlay.cell - overlayLeft}px`,
              width: `${overlay.cell}px`,
            }"
            @click="toggleMagnet('col', col)"
          >
            <span
              v-for="(value, index) in clues.length ? clues : [0]"
              :key="index"
              :class="colDone[col]?.[index] ? 'opacity-30' : ''"
              >{{ value }}</span
            >
          </div>
        </div>
        <div
          v-if="overlay.rows && overlay.cols"
          class="clue-overlay"
          :style="{
            left: `${overlay.rows.left}px`,
            top: `${overlay.cols.top}px`,
            width: `${overlay.rows.width}px`,
            height: `${overlay.cols.height}px`,
          }"
          aria-hidden="true"
        />
      </template>
      <div
        v-if="paint"
        class="paint-marker"
        :style="{ left: `${paint.x}px`, top: `${paint.y}px` }"
        aria-hidden="true"
      >
        <Icon name="pencil" class="size-6" />
      </div>
      <p v-if="paint" class="pan-hint" role="status">{{ t('game.painting') }}</p>
      <p v-else-if="panHint" class="pan-hint" role="status">{{ t('game.panHint') }}</p>
      <button
        v-if="zoomed"
        type="button"
        class="zoom-reset btn btn-icon"
        :aria-label="t('game.resetZoom')"
        :title="t('game.resetZoom')"
        @click="resetZoom"
      >
        <Icon name="shrink" />
      </button>
    </div>
    <div v-if="showZoomSlider" class="zoom-slider">
      <button
        type="button"
        class="zoom-slider-btn"
        :aria-label="t('game.zoomIn')"
        tabindex="-1"
        @click="zoomStep(1)"
      >
        <Icon name="plus" class="size-4" />
      </button>
      <div
        ref="trackEl"
        class="zoom-slider-track"
        role="slider"
        tabindex="0"
        aria-orientation="vertical"
        :aria-label="t('game.zoom')"
        :aria-valuemin="MIN_SCALE"
        :aria-valuemax="MAX_SCALE"
        :aria-valuenow="Math.round(view.scale * 10) / 10"
        :aria-valuetext="`×${view.scale.toFixed(1)}`"
        @pointerdown="onSliderDown"
        @pointermove="onSliderMove"
        @pointerup="onSliderUp"
        @pointercancel="onSliderUp"
        @keydown="onSliderKey"
      >
        <div class="zoom-slider-rail" />
        <div
          class="zoom-slider-thumb"
          :style="{ top: `calc(8px + (100% - 16px) * ${1 - sliderRatio})` }"
        />
      </div>
      <button
        type="button"
        class="zoom-slider-btn"
        :aria-label="t('game.zoomOut')"
        tabindex="-1"
        :disabled="!zoomed"
        @click="zoomStep(-1)"
      >
        <Icon name="minus" class="size-4" />
      </button>
      <div
        v-if="zoomed && minimapView"
        ref="minimapEl"
        class="minimap"
        role="img"
        :aria-label="t('game.minimap')"
        :style="{ width: `${minimapSize.width}px`, height: `${minimapSize.height}px` }"
        @pointerdown="onMinimapDown"
        @pointermove="onMinimapMove"
        @pointerup="onMinimapUp"
        @pointercancel="onMinimapUp"
      >
        <svg
          :viewBox="`0 0 ${width} ${height}`"
          preserveAspectRatio="none"
          class="absolute inset-0 size-full"
          aria-hidden="true"
        >
          <template v-for="(line, row) in cells" :key="row">
            <template v-for="(state, col) in line" :key="col">
              <rect
                v-if="state === 'filled'"
                :x="col"
                :y="row"
                width="1"
                height="1"
                class="fill-ink dark:fill-pearl"
              />
            </template>
          </template>
        </svg>
        <div
          class="minimap-view"
          :style="{
            left: `${minimapView.x * 100}%`,
            top: `${minimapView.y * 100}%`,
            width: `${minimapView.width * 100}%`,
            height: `${minimapView.height * 100}%`,
          }"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
@reference '../assets/css/main.css';
/* Le pixel rond : la case garde son fond, un disque d'encre s'y arrondit (carré → rond). */
.round-dot {
  @apply size-full rounded-full bg-ink dark:bg-pearl;
}
@media (prefers-reduced-motion: no-preference) {
  .round-dot {
    animation: round-morph 0.6s ease-in-out 0.4s both;
  }
}
@keyframes round-morph {
  from {
    border-radius: 0;
  }
  to {
    border-radius: 9999px;
  }
}
/* Le cadre mesure l'espace disponible ; la taille d'une case en découle (unités de conteneur). */
.board-shell {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  height: 100%;
}
.board-frame {
  container-type: size;
  flex: 1;
  min-width: 0;
  height: 100%;
  display: grid;
  place-items: center;
  position: relative;
}
/* Rogner seulement quand on zoome ; au repos, rien ne doit être coupé. */
.board-frame.has-zoom {
  overflow: hidden;
  touch-action: none; /* en zoom, glisser hors des cases déplace la vue, pas la page */
}

/* Mode dessin (appui long) : cadre souligné et repère sous le doigt. */
.board-frame.is-painting {
  cursor: crosshair;
}
.board-frame.is-painting::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 4;
  border-radius: 6px;
  pointer-events: none;
  box-shadow: inset 0 0 0 3px var(--color-demon, #b91c1c);
}
.paint-marker {
  position: absolute;
  z-index: 6;
  display: grid;
  place-items: center;
  width: 64px;
  height: 64px;
  /* Décalé au-dessus du doigt pour rester visible. */
  transform: translate(-50%, calc(-50% - 56px));
  border-radius: 9999px;
  pointer-events: none;
  animation: paint-pop 160ms ease-out;
  @apply bg-ink/85 text-pearl shadow-lg ring-4 ring-demon/60 dark:bg-pearl/90 dark:text-ink;
}
@keyframes paint-pop {
  from {
    transform: translate(-50%, calc(-50% - 56px)) scale(0.4);
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .paint-marker {
    animation: none;
  }
}

.zoom-reset {
  position: absolute;
  right: 4px;
  bottom: 4px;
  z-index: 5;
  opacity: 0.85;
}

.board {
  position: relative; /* repère des positions de la grille (offsetLeft / offsetTop) */
  --cell: clamp(
    12px,
    min(
      calc(100cqw / (var(--cols) + var(--row-slots) * 0.6 + 0.5)),
      calc(100cqh / (var(--rows) + var(--col-slots) * 0.6 + 0.3))
    ),
    72px
  );
  display: grid;
  grid-template-columns: auto calc(var(--cell) * var(--cols));
  grid-template-rows: auto calc(var(--cell) * var(--rows));
  grid-template-areas:
    '. cols'
    'rows cells';
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  transform-origin: 0 0;
}
.board.is-zoomed {
  will-change: transform;
}

.board-col-clues {
  grid-area: cols;
  display: grid;
  grid-template-columns: repeat(var(--cols), 1fr);
  /* Toute la hauteur est touchable (aimant), les nombres restent en bas. */
  align-items: stretch;
}
.board-row-clues {
  grid-area: rows;
  display: grid;
  grid-template-rows: repeat(var(--rows), 1fr);
}
.has-zoom .board-col-clues,
.has-zoom .board-row-clues {
  /* En zoom, glisser les indices déplace la vue (pas la page). */
  touch-action: none;
  position: relative;
}
/* Indices par-dessus le plateau zoomé : taille fixe, fond opaque, au bord du cadre. */
.clue-overlay {
  position: absolute;
  z-index: 3;
  overflow: hidden;
  touch-action: none;
  @apply bg-pearl shadow-sm dark:bg-ink;
}
.clue-overlay-rows {
  bottom: 0;
}
.clue-overlay-cols {
  right: 0;
}
.clue-overlay-line {
  position: absolute;
  display: flex;
  align-items: center;
  line-height: 1.15;
  border-radius: 2px;
  cursor: pointer;
  @apply font-semibold tabular-nums;
}

.pan-hint {
  position: absolute;
  left: 50%;
  bottom: 8px;
  z-index: 6;
  width: max-content;
  max-width: calc(100% - 64px);
  transform: translateX(-50%);
  padding: 6px 12px;
  border-radius: 12px;
  font-size: 0.8125rem;
  text-align: center;
  pointer-events: none;
  @apply bg-ink text-pearl shadow-lg dark:bg-pearl dark:text-ink;
}

.minimap {
  position: relative;
  flex-shrink: 0;
  margin-top: 4px;
  touch-action: none;
  cursor: grab;
  border-radius: 3px;
  @apply bg-white ring-1 ring-slate-300 dark:bg-slate-900 dark:ring-slate-600;
}
.minimap-view {
  position: absolute;
  pointer-events: none;
  border-radius: 2px;
  @apply bg-sky-400/25 ring-2 ring-sky-500 ring-inset;
}

.zoom-slider {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  width: 44px;
  padding: 4px 0;
  border-radius: 9999px;
  @apply bg-slate-100/90 text-slate-600 dark:bg-slate-800/90 dark:text-slate-300;
}
.zoom-slider-btn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 9999px;
}
.zoom-slider-btn:disabled {
  opacity: 0.35;
}
.zoom-slider-track {
  position: relative;
  width: 32px;
  height: clamp(96px, 30vh, 200px);
  touch-action: none;
  cursor: ns-resize;
}
.zoom-slider-rail {
  position: absolute;
  left: 50%;
  top: 8px;
  bottom: 8px;
  width: 4px;
  transform: translateX(-50%);
  border-radius: 9999px;
  @apply bg-slate-300 dark:bg-slate-600;
}
.zoom-slider-thumb {
  position: absolute;
  left: 50%;
  width: 20px;
  height: 20px;
  transform: translate(-50%, -50%);
  border-radius: 9999px;
  @apply bg-ink shadow dark:bg-pearl;
}
.zoom-slider-track:focus-visible {
  @apply outline-2 outline-demon;
  border-radius: 9999px;
}

.board-cells {
  grid-area: cells;
  display: grid;
  grid-template-columns: repeat(var(--cols), 1fr);
  grid-auto-rows: 1fr;
  gap: 1px;
  /* La couleur du fond « fuit » dans les gouttières : ce sont les lignes de la grille. */
  @apply bg-slate-300 dark:bg-slate-600;
  border: 2px solid;
  @apply border-slate-400 dark:border-slate-500;
  box-sizing: content-box;
  margin: -2px;
  touch-action: none; /* le glissé sur la grille ne fait pas défiler la page */
  outline-offset: 4px;
}
</style>
