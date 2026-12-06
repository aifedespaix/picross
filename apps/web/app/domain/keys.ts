/** Clavier : lecture des touches de déplacement et de la disposition (AZERTY / QWERTY). */

export type KeyLayout = 'azerty' | 'qwerty';

export interface KeyLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

/** Touches de la « croix » WASD, par position physique : sur un clavier français, ce sont Z Q S D. */
const PHYSICAL: Record<string, [number, number]> = {
  KeyW: [-1, 0],
  KeyS: [1, 0],
  KeyA: [0, -1],
  KeyD: [0, 1],
};
const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

/**
 * Déplacement `[ligne, colonne]` demandé par une touche : flèches, ou croix WASD / ZQSD.
 * La croix suit la position des touches (`code`) : le joueur AZERTY appuie sur Z Q S D, le joueur
 * QWERTY sur W A S D, sans qu'on ait à deviner sa disposition. Aucun raccourci avec Ctrl / Alt / Cmd.
 */
export function moveFromKey(event: KeyLike): [number, number] | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  return ARROWS[event.key] ?? (event.code ? (PHYSICAL[event.code] ?? null) : null);
}

/** Touches de déplacement à afficher (haut, gauche, bas, droite). */
export function moveLabels(layout: KeyLayout): [string, string, string, string] {
  return layout === 'azerty' ? ['Z', 'Q', 'S', 'D'] : ['W', 'A', 'S', 'D'];
}

/** Disposition devinée d'après la touche qui se trouve à la place du W (carte du clavier). */
export function layoutFromMap(letterAtKeyW: string | undefined): KeyLayout | null {
  if (!letterAtKeyW) return null;
  return letterAtKeyW.toLowerCase() === 'z' ? 'azerty' : 'qwerty';
}

/** Repli quand le navigateur ne donne pas la carte du clavier : la langue du navigateur. */
export function layoutFromLanguage(language: string | undefined): KeyLayout {
  return /^(fr|be|nl-be)\b/i.test(language ?? '') ? 'azerty' : 'qwerty';
}

/** Éléments où l'on tape du texte : les raccourcis de jeu ne doivent pas les voler. */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable === true;
}

/** Éléments qui réagissent déjà à Entrée / Espace : on leur laisse ces touches. */
export function isActivatable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (['BUTTON', 'A', 'SUMMARY'].includes(el.tagName)) return true;
  const role = el.getAttribute?.('role');
  return role === 'button' || role === 'tab' || role === 'slider' || role === 'switch';
}
