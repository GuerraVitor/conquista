import { describe, expect, it } from 'vitest';
import { autoTurn } from './bot';
import { applyAction, newGame } from './engine';
import type { GameMap, GameState } from './types';

// 0 - 1 - 2 - 3 - 4 em linha; 0 e 1 têm medalha.
const line: GameMap = {
  territoryCount: 5,
  adjacency: [[1], [0, 2], [1, 3], [2, 4], [3]],
  special: ['atk', 'def', null, null, null],
  groups: [{ id: 'A', name: 'A', territories: [0, 1, 2, 3, 4], bonus: 1 }],
};
const fixture = (patch: Partial<GameState> = {}): GameState => ({
  ...newGame(line, [{ name: 'Ana', color: 1, kind: 'human' }, { name: 'Bia', color: 2, kind: 'human' }], 1, { winMode: 'domination' }).state,
  owner: [0, 0, 0, 1, 1], armies: [5, 1, 3, 3, 3], current: 0, phase: 'attack', reinforcements: 0, ...patch,
});
const play = (s: GameState, until: 'boost' | 'end') => {
  const actions = autoTurn(s, line, until);
  return { actions, end: actions.reduce((x, a) => applyAction(x, line, a).state, s) };
};

describe('escolhas automáticas da vez', () => {
  it('levam as tropas paradas um passo para a frente, reforçam os dados na fronteira e passam a vez', () => {
    const { actions, end } = play(fixture(), 'end');
    expect(end.current).toBe(1);
    expect(end.armies.slice(0, 3)).toEqual([1, 5, 3]);
    expect([end.atkLevel[2], end.defLevel[2]]).toEqual([1, 1]);
    expect(actions.some((a) => a.type === 'attack')).toBe(false);
  });

  it('param antes dos dados quando ainda dá para escolher', () => {
    const { end } = play(fixture({ phase: 'fortify' }), 'boost');
    expect(end).toMatchObject({ current: 0, phase: 'boost', boosts: { atk: 1, def: 1 } });
  });

  it('respeitam quem já moveu', () => {
    const s = applyAction(fixture({ phase: 'fortify' }), line, { type: 'fortify', from: 0, to: 1, count: 1 }).state;
    expect(play(s, 'end').end.armies.slice(0, 3)).toEqual([4, 2, 3]);
  });

  it('completam só o que falta dos dados', () => {
    let s = play(fixture(), 'boost').end;
    s = applyAction(s, line, { type: 'boost', territory: 0, kind: 'atk' }).state;
    const { end } = play(s, 'end');
    expect([end.atkLevel[0], end.atkLevel[2], end.defLevel[2]]).toEqual([1, 0, 1]);
  });
});
