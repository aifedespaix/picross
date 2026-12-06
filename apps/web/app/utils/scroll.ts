/** Défilement vers un élément : animé (courbe douce, durée proportionnelle à la distance) ou instantané. */

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

let cancel: (() => void) | null = null;

/** Position verticale à atteindre pour centrer `el` dans la fenêtre. */
function centeredTop(el: HTMLElement): number {
  const box = el.getBoundingClientRect();
  const target = window.scrollY + box.top - (window.innerHeight - box.height) / 2;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return Math.min(Math.max(0, target), Math.max(0, max));
}

/** Centre `el` à l'écran. `animate: false` (ou « réduire les animations ») : on y est directement. */
export function scrollToCenter(el: HTMLElement, animate = true): void {
  scrollToY(centeredTop(el), animate);
}

/** Amène le haut de `el` à `offset` px du haut de la fenêtre (sous les barres fixes). */
export function scrollToStart(el: HTMLElement, offset: number, animate = true): void {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const top = window.scrollY + el.getBoundingClientRect().top - offset;
  scrollToY(Math.min(Math.max(0, top), Math.max(0, max)), animate);
}

function scrollToY(to: number, animate: boolean): void {
  cancel?.();
  const from = window.scrollY;
  const distance = Math.abs(to - from);
  if (!animate || prefersReducedMotion() || distance < 4) {
    window.scrollTo({ top: to, behavior: 'instant' });
    return;
  }
  const duration = Math.min(900, Math.max(350, distance * 0.35));
  const start = performance.now();
  let frame = 0;
  // Si la personne reprend la main (doigt, molette, clavier), l'animation s'arrête.
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of ['wheel', 'touchstart', 'keydown']) window.removeEventListener(type, stop);
    cancel = null;
  };
  for (const type of ['wheel', 'touchstart', 'keydown'])
    window.addEventListener(type, stop, { passive: true, once: true });
  const step = (now: number) => {
    const progress = Math.min(1, (now - start) / duration);
    window.scrollTo({ top: from + (to - from) * easeInOut(progress), behavior: 'instant' });
    if (progress < 1) frame = requestAnimationFrame(step);
    else stop();
  };
  cancel = stop;
  frame = requestAnimationFrame(step);
}
