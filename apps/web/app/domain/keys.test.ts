import { describe, expect, it } from 'vitest';
import { layoutFromLanguage, layoutFromMap, moveFromKey, moveLabels } from './keys';

describe('moveFromKey', () => {
  it('lit les flèches', () => {
    expect(moveFromKey({ key: 'ArrowUp' })).toEqual([-1, 0]);
    expect(moveFromKey({ key: 'ArrowRight' })).toEqual([0, 1]);
  });

  it('suit la position des touches : Z Q S D en AZERTY, W A S D en QWERTY', () => {
    // AZERTY : la touche W physique produit « z ».
    expect(moveFromKey({ key: 'z', code: 'KeyW' })).toEqual([-1, 0]);
    expect(moveFromKey({ key: 'q', code: 'KeyA' })).toEqual([0, -1]);
    // QWERTY
    expect(moveFromKey({ key: 'w', code: 'KeyW' })).toEqual([-1, 0]);
    expect(moveFromKey({ key: 's', code: 'KeyS' })).toEqual([1, 0]);
    expect(moveFromKey({ key: 'd', code: 'KeyD' })).toEqual([0, 1]);
  });

  it('ne vole ni Ctrl+Z ni Ctrl+S', () => {
    expect(moveFromKey({ key: 'z', code: 'KeyW', ctrlKey: true })).toBeNull();
    expect(moveFromKey({ key: 's', code: 'KeyS', metaKey: true })).toBeNull();
    expect(moveFromKey({ key: 'ArrowUp', altKey: true })).toBeNull();
  });

  it('ignore les autres touches', () => {
    expect(moveFromKey({ key: 'x', code: 'KeyX' })).toBeNull();
  });
});

describe('disposition', () => {
  it('affiche les bonnes lettres', () => {
    expect(moveLabels('azerty')).toEqual(['Z', 'Q', 'S', 'D']);
    expect(moveLabels('qwerty')).toEqual(['W', 'A', 'S', 'D']);
  });

  it('devine la disposition', () => {
    expect(layoutFromMap('z')).toBe('azerty');
    expect(layoutFromMap('w')).toBe('qwerty');
    expect(layoutFromMap(undefined)).toBeNull();
    expect(layoutFromLanguage('fr-FR')).toBe('azerty');
    expect(layoutFromLanguage('en-US')).toBe('qwerty');
  });
});
