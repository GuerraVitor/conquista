import { describe, expect, it } from 'vitest';
import { applyAction, dieSides } from './engine';
import { conquestOdds } from './odds';
import type { GameMap, GameState } from './types';

/** Dois territórios vizinhos: o 0 ataca o 1. O 2 e o 3 só evitam o fim da partida. */
const map: GameMap = { territoryCount: 4, adjacency: [[1], [0, 2], [1, 3], [2]], special: [null, null, null, null], groups: [] };

function simulate(attackers: number, defenders: number, atkLevel: number, defLevel: number, runs: number) {
  let wins = 0;
  for (let i = 0; i < runs; i++) {
    let s: GameState = {
      version: 4, winMode: 'domination', rng: i * 7919 + 1, owner: [0, 1, 1, 1], armies: [attackers, defenders, 1, 1],
      players: [0, 1].map((id) => ({ id, name: `${id}`, color: 0, kind: 'human' as const, alive: true, objective: null })),
      atkLevel: [atkLevel, 0, 0, 0], defLevel: [0, defLevel, 0, 0], round: 1, firstPlayer: 0, current: 0, phase: 'attack',
      reinforcements: 0, conquests: 0, occupy: null, placed: [], boosts: { atk: 0, def: 0 }, frozen: [0, 0, 0, 0], winner: null,
    };
    while (s.phase === 'attack' && s.armies[0] >= 2) s = applyAction(s, map, { type: 'attack', from: 0, to: 1 }).state;
    if (s.owner[1] === 0) wins++;
  }
  return wins / runs;
}

describe('chance de conquista', () => {
  it('casos conhecidos', () => {
    expect(conquestOdds(1, 1)).toBe(0);
    // Um dado contra um: 15/36.
    expect(conquestOdds(2, 1)).toBeCloseTo(15 / 36, 6);
    expect(conquestOdds(30, 1)).toBeGreaterThan(0.999);
  });
  for (const [a, d, al, dl] of [[4, 2, 0, 0], [7, 6, 0, 0], [6, 5, 2, 1], [5, 6, 0, 3]]) {
    it(`${a} contra ${d} (d${dieSides(al)} × d${dieSides(dl)}) bate com o motor`, () => {
      expect(Math.abs(conquestOdds(a, d, dieSides(al), dieSides(dl)) - simulate(a, d, al, dl, 6000))).toBeLessThan(0.03);
    });
  }
});
