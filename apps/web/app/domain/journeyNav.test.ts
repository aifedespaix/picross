import { describe, expect, it } from 'vitest';
import { pickNeighbor, type Box } from './journeyNav';

const at = (x: number, y: number): Box => ({ left: x - 32, top: y - 32, width: 64, height: 64 });
const node = (id: string, x: number, y: number) => ({ id, box: at(x, y) });

describe('pickNeighbor', () => {
  // Chemin en zigzag (une grille par rangée) puis une bifurcation (deux grilles côte à côte).
  const nodes = [
    node('a', 180, 64),
    node('b', 112, 176),
    node('c', 180, 288),
    node('forkL', 96, 400),
    node('forkR', 264, 400),
  ];

  it('descend d’une rangée', () => {
    expect(pickNeighbor(at(180, 64), nodes, 'down')?.id).toBe('b');
    expect(pickNeighbor(at(112, 176), nodes, 'down')?.id).toBe('c');
  });

  it('remonte', () => {
    expect(pickNeighbor(at(180, 288), nodes, 'up')?.id).toBe('b');
  });

  it('choisit une branche de la bifurcation', () => {
    expect(pickNeighbor(at(180, 288), nodes, 'down')?.id).toBe('forkL');
    expect(pickNeighbor(at(96, 400), nodes, 'right')?.id).toBe('forkR');
    expect(pickNeighbor(at(264, 400), nodes, 'left')?.id).toBe('forkL');
  });

  it('ne bouge pas quand il n’y a rien dans cette direction', () => {
    expect(pickNeighbor(at(180, 64), nodes, 'up')).toBeNull();
  });
});
