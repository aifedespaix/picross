import { describe, expect, it } from 'vitest';
import { createSlipTracker } from './slips';

describe('createSlipTracker', () => {
  it('compte une case fausse, et la pardonne si elle est retirée tout de suite', () => {
    const slips = createSlipTracker(2000, 2);
    expect(slips.update(['0:1'], 1000)).toEqual({ added: 1, forgiven: 0 });
    expect(slips.update([], 1500)).toEqual({ added: 0, forgiven: 1 });
    expect(slips.left).toBe(1);
  });

  it('ne pardonne pas une case retirée trop tard', () => {
    const slips = createSlipTracker(2000, 2);
    slips.update(['0:1'], 1000);
    expect(slips.update([], 3500)).toEqual({ added: 0, forgiven: 0 });
  });

  it('limite le nombre de pardons par grille', () => {
    const slips = createSlipTracker(2000, 2);
    let forgiven = 0;
    for (let i = 0; i < 4; i++) {
      slips.update([`${i}:0`], i * 10_000);
      forgiven += slips.update([], i * 10_000 + 100).forgiven;
    }
    expect(forgiven).toBe(2);
    expect(slips.left).toBe(0);
  });

  it('remplacer une case fausse par une autre compte la nouvelle', () => {
    const slips = createSlipTracker(2000, 2);
    slips.update(['0:0'], 0);
    expect(slips.update(['0:1'], 5000)).toEqual({ added: 1, forgiven: 0 });
  });

  it('une restauration ne compte ni ne pardonne', () => {
    const slips = createSlipTracker(2000, 2);
    expect(slips.update(['0:0'], 0, { count: false })).toEqual({ added: 0, forgiven: 0 });
    expect(slips.update([], 100)).toEqual({ added: 0, forgiven: 0 });
  });
});
