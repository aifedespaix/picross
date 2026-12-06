import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid } from '@/domain/grid';
import fr from '~~/i18n/locales/fr.json';
import { vibrate } from '@/utils/haptics';
import Board from './Board.vue';

vi.mock('@/utils/haptics', () => ({ vibrate: vi.fn() }));

const i18n = createI18n({ legacy: false, locale: 'fr', messages: { fr } } as never);

const mounted: { unmount: () => void }[] = [];
// Le plateau écoute la fenêtre : un plateau oublié répondrait encore aux touches du test suivant.
afterEach(() => mounted.splice(0).forEach((wrapper) => wrapper.unmount()));

function mountBoard(props: Partial<InstanceType<typeof Board>['$props']> = {}) {
  const wrapper = mount(Board, {
    global: { plugins: [i18n] },
    props: {
      cells: createGrid(4, 4),
      rowClues: [[1], [2], [1, 1], []],
      colClues: [[1], [2], [1, 1], []],
      tool: 'filled',
      interactive: true,
      allowCross: true,
      showProgress: false,
      ...props,
    },
  });
  mounted.push(wrapper);
  const grid = wrapper.get('[role=grid]').element;
  // happy-dom ne fait pas de mise en page : on simule un plateau de 400×400 px à l'origine.
  grid.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 400, height: 400, right: 400, bottom: 400, x: 0, y: 0 }) as DOMRect;
  return wrapper;
}

const pointer = (
  type: string,
  x: number,
  y: number,
  {
    pointerType = 'mouse',
    pointerId = 1,
    ...init
  }: MouseEventInit & {
    pointerType?: string;
    pointerId?: number;
  } = {},
) =>
  Object.assign(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, ...init }), {
    pointerType,
    pointerId,
  });

describe('Board', () => {
  it('affiche les indices (0 pour une ligne vide)', () => {
    const wrapper = mountBoard();
    const clues = wrapper.findAll('.clue-line').map((line) =>
      line
        .findAll('.clue-number')
        .map((n) => n.text())
        .join(' '),
    );
    expect(clues).toEqual(['1', '2', '1 1', '0', '1', '2', '1 1', '0']);
    expect(wrapper.findAll('[role=gridcell]')).toHaveLength(16);
  });

  it('convertit les coordonnées du pointeur en case, glissé compris', async () => {
    const wrapper = mountBoard();
    const grid = wrapper.get('[role=grid]');
    grid.element.dispatchEvent(pointer('pointerdown', 150, 250, { button: 0 })); // col 1, row 2
    grid.element.dispatchEvent(pointer('pointermove', 350, 260)); // col 3, row 2
    grid.element.dispatchEvent(pointer('pointermove', 999, 999)); // hors plateau : reste sur sa ligne
    grid.element.dispatchEvent(pointer('pointerup', 350, 260));
    expect(wrapper.emitted('strokeStart')?.[0]).toEqual([{ row: 2, col: 1 }, 'filled']);
    expect(wrapper.emitted('strokeMove')?.map(([pos]) => pos)).toEqual([{ row: 2, col: 3 }]);
    expect(wrapper.emitted('strokeEnd')).toHaveLength(1);
  });

  it('au doigt, un glissé qui dérive reste sur sa ligne et un tremblement ne déborde pas', () => {
    const wrapper = mountBoard();
    const grid = wrapper.get('[role=grid]');
    const touch = { pointerType: 'touch', button: 0 };
    grid.element.dispatchEvent(pointer('pointerdown', 190, 210, touch)); // col 1, row 2 (près du coin)
    grid.element.dispatchEvent(pointer('pointermove', 210, 190, touch)); // tremblement : rien
    expect(wrapper.emitted('strokeMove')).toBeUndefined();
    grid.element.dispatchEvent(pointer('pointermove', 280, 170, touch)); // vers la droite, en remontant
    grid.element.dispatchEvent(pointer('pointerup', 280, 170, touch));
    expect(wrapper.emitted('strokeMove')?.map(([pos]) => pos)).toEqual([{ row: 2, col: 2 }]);
  });

  it('toucher un indice attire le toucher suivant sur sa ligne', async () => {
    const wrapper = mountBoard();
    await wrapper.findAll('.board-row-clues > *')[1]!.trigger('click');
    const grid = wrapper.get('[role=grid]');
    grid.element.dispatchEvent(pointer('pointerdown', 150, 210, { pointerType: 'touch' })); // row 2
    grid.element.dispatchEvent(pointer('pointerup', 150, 210, { pointerType: 'touch' }));
    expect(wrapper.emitted('strokeStart')?.[0]?.[0]).toEqual({ row: 1, col: 1 });
  });

  it('au doigt, un second doigt aussitôt (pincement) ne dessine rien', () => {
    const wrapper = mountBoard();
    const grid = wrapper.get('[role=grid]');
    const touch = (id: number) => ({ pointerType: 'touch', pointerId: id });
    grid.element.dispatchEvent(pointer('pointerdown', 150, 150, touch(1)));
    grid.element.dispatchEvent(pointer('pointerdown', 250, 250, touch(2)));
    grid.element.dispatchEvent(pointer('pointermove', 280, 280, touch(2)));
    grid.element.dispatchEvent(pointer('pointerup', 150, 150, touch(1)));
    grid.element.dispatchEvent(pointer('pointerup', 280, 280, touch(2)));
    expect(wrapper.emitted('strokeStart')).toBeUndefined();
    expect(wrapper.emitted('strokeCancel')).toBeUndefined();
  });

  describe('en zoom : glisser déplace, appui long dessine', () => {
    afterEach(() => vi.useRealTimers());
    const touch = { pointerType: 'touch', pointerId: 1, button: 0 };
    async function zoomedBoard() {
      vi.useFakeTimers();
      const wrapper = mountBoard();
      const grid = wrapper.get('[role=grid]');
      await grid.trigger('wheel', { ctrlKey: true, deltaY: -100 });
      expect(wrapper.find('.board-frame.has-zoom').exists()).toBe(true);
      // Mise en page simulée : plateau et cadre de 400×400 px (zoomé, il déborde du cadre).
      for (const selector of ['.board', '.board-frame']) {
        const element = wrapper.get(selector).element;
        for (const key of ['offsetWidth', 'offsetHeight', 'clientWidth', 'clientHeight']) {
          Object.defineProperty(element, key, { value: 400, configurable: true });
        }
      }
      return { wrapper, grid: grid.element };
    }
    const boardStyle = (wrapper: Awaited<ReturnType<typeof zoomedBoard>>['wrapper']) =>
      wrapper.get('.board').attributes('style');

    it('un doigt qui glisse aussitôt déplace la vue sans rien dessiner', async () => {
      const { wrapper, grid } = await zoomedBoard();
      const before = boardStyle(wrapper);
      grid.dispatchEvent(pointer('pointerdown', 150, 150, touch));
      grid.dispatchEvent(pointer('pointermove', 120, 150, touch));
      grid.dispatchEvent(pointer('pointermove', 80, 150, touch));
      vi.advanceTimersByTime(500);
      grid.dispatchEvent(pointer('pointerup', 80, 150, touch));
      await wrapper.vm.$nextTick();
      expect(wrapper.emitted('strokeStart')).toBeUndefined();
      expect(wrapper.emitted('strokeMove')).toBeUndefined();
      expect(wrapper.find('.paint-marker').exists()).toBe(false);
      expect(vibrate).not.toHaveBeenCalled();
      expect(boardStyle(wrapper)).not.toBe(before);
    });

    it('un doigt immobile passe en mode dessin : vibre, pose une case, puis trace en glissant', async () => {
      const { wrapper, grid } = await zoomedBoard();
      const before = boardStyle(wrapper);
      grid.dispatchEvent(pointer('pointerdown', 150, 150, touch));
      vi.advanceTimersByTime(500);
      await wrapper.vm.$nextTick();
      expect(vibrate).toHaveBeenCalledWith(20);
      expect(wrapper.find('.paint-marker').exists()).toBe(true);
      expect(wrapper.emitted('strokeStart')).toHaveLength(1);
      grid.dispatchEvent(pointer('pointermove', 300, 150, touch));
      grid.dispatchEvent(pointer('pointerup', 300, 150, touch));
      await wrapper.vm.$nextTick();
      expect(wrapper.emitted('strokeMove')?.length).toBeGreaterThan(0);
      expect(wrapper.emitted('strokeEnd')).toHaveLength(1);
      expect(wrapper.find('.paint-marker').exists()).toBe(false);
      expect(boardStyle(wrapper)).toBe(before); // la vue n'a pas bougé : on dessinait
    });

    it('un toucher bref pose une case', async () => {
      const { wrapper, grid } = await zoomedBoard();
      grid.dispatchEvent(pointer('pointerdown', 150, 150, touch));
      vi.advanceTimersByTime(200);
      grid.dispatchEvent(pointer('pointerup', 150, 150, touch));
      expect(wrapper.emitted('strokeStart')).toHaveLength(1);
      expect(wrapper.emitted('strokeEnd')).toHaveLength(1);
    });

    it('un trait au bord du cadre fait défiler la vue', async () => {
      const { wrapper, grid } = await zoomedBoard();
      const before = boardStyle(wrapper);
      grid.dispatchEvent(pointer('pointerdown', 150, 150, touch));
      vi.advanceTimersByTime(500);
      // Le doigt va au bord droit du cadre et y reste immobile : la vue défile seule.
      grid.dispatchEvent(pointer('pointermove', 399, 150, touch));
      vi.advanceTimersByTime(500);
      await wrapper.vm.$nextTick();
      expect(boardStyle(wrapper)).not.toBe(before);
      grid.dispatchEvent(pointer('pointerup', 399, 150, touch));
    });
  });

  it('le clic droit pose une croix, sauf si les croix sont désactivées', () => {
    const withCross = mountBoard();
    withCross
      .get('[role=grid]')
      .element.dispatchEvent(pointer('pointerdown', 10, 10, { button: 2 }));
    expect(withCross.emitted('strokeStart')?.[0]?.[1]).toBe('crossed');

    const editor = mountBoard({ allowCross: false });
    editor.get('[role=grid]').element.dispatchEvent(pointer('pointerdown', 10, 10, { button: 2 }));
    expect(editor.emitted('strokeStart')?.[0]?.[1]).toBe('filled');
  });

  it('répond au clavier sans que la grille ait le focus (flèches, puis ZQSD / WASD)', async () => {
    const wrapper = mountBoard();
    const press = (init: KeyboardEventInit) =>
      window.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
      );
    press({ key: 'ArrowRight', code: 'ArrowRight' });
    // AZERTY : la touche W physique donne « z » (monter) ; QWERTY : « w ».
    press({ key: 'd', code: 'KeyD' });
    press({ key: 's', code: 'KeyS' });
    press({ key: ' ' });
    press({ key: 'z', code: 'KeyW' });
    press({ key: 'Enter' });
    expect(wrapper.emitted('cellAction')).toEqual([
      [{ row: 1, col: 2 }, 'filled'],
      [{ row: 0, col: 2 }, 'filled'],
    ]);
  });

  it('ne prend pas Ctrl+S ni la saisie de texte pour des déplacements', async () => {
    const wrapper = mountBoard();
    const input = document.createElement('input');
    document.body.append(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', bubbles: true }));
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, bubbles: true }),
    );
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(wrapper.emitted('cellAction')).toEqual([[{ row: 0, col: 0 }, 'filled']]);
    input.remove();
  });

  it('trace une ligne au clavier avec Maj maintenu', async () => {
    const wrapper = mountBoard();
    const press = (type: string, init: KeyboardEventInit) =>
      window.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }));
    press('keydown', { key: 'ArrowRight', shiftKey: true });
    press('keydown', { key: 'ArrowRight', shiftKey: true });
    press('keyup', { key: 'Shift' });
    expect(wrapper.emitted('strokeStart')).toEqual([[{ row: 0, col: 0 }, 'filled']]);
    expect(wrapper.emitted('strokeMove')).toEqual([[{ row: 0, col: 1 }], [{ row: 0, col: 2 }]]);
    expect(wrapper.emitted('strokeEnd')).toHaveLength(1);
  });

  it('est utilisable au clavier', async () => {
    const wrapper = mountBoard();
    const grid = wrapper.get('[role=grid]');
    await grid.trigger('keydown', { key: 'ArrowRight' });
    await grid.trigger('keydown', { key: 'ArrowDown' });
    await grid.trigger('keydown', { key: ' ' });
    await grid.trigger('keydown', { key: 'x' });
    await grid.trigger('keydown', { key: 'z', ctrlKey: true });
    expect(wrapper.emitted('cellAction')).toEqual([
      [{ row: 1, col: 1 }, 'filled'],
      [{ row: 1, col: 1 }, 'crossed'],
    ]);
    expect(wrapper.emitted('undo')).toHaveLength(1);
  });

  it('ne réagit pas quand la grille n’est pas interactive', () => {
    const wrapper = mountBoard({ interactive: false });
    wrapper.get('[role=grid]').element.dispatchEvent(pointer('pointerdown', 10, 10, { button: 0 }));
    expect(wrapper.emitted('strokeStart')).toBeUndefined();
  });
});
