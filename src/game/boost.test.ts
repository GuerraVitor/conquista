import { describe, expect, it } from 'vitest';
import { botAction } from './bot';
import { applyAction, boostBlocker, dieSides, newGame, pendingBoosts, specialsOf, type PlayerSetup } from './engine';
import { IllegalAction, type GameMap, type GameState } from './types';
import { botVote, MAX_VOTES, shareByVotes } from './votes';

// 0 - 1 - 2 - 3 - 4 em linha; 1 reforça o ataque e 3 a defesa.
const line: GameMap = {
  territoryCount: 5,
  adjacency: [[1], [0, 2], [1, 3], [2, 4], [3]],
  special: [null, 'atk', null, 'def', null],
  groups: [{ id: 'A', name: 'A', territories: [0, 1, 2, 3, 4], bonus: 1 }],
};
const two: PlayerSetup[] = [
  { name: 'Ana', color: 1, kind: 'human' },
  { name: 'Bia', color: 2, kind: 'human' },
];

function fixture(patch: Partial<GameState> = {}): GameState {
  const base = newGame(line, two, 1, { winMode: 'domination' }).state;
  return { ...base, owner: [0, 0, 1, 1, 1], armies: [3, 3, 3, 3, 3], current: 0, phase: 'attack', reinforcements: 0, ...patch };
}

describe('territórios especiais', () => {
  it('abrem o reforço de dados no fim da vez', () => {
    let s = applyAction(fixture(), line, { type: 'endTurn' }).state;
    expect(s.phase).toBe('boost');
    expect(s.boosts).toEqual({ atk: 1, def: 0 });
    s = applyAction(s, line, { type: 'boost', territory: 0, kind: 'atk' }).state;
    expect(dieSides(s.atkLevel[0])).toBe(8);
    expect(boostBlocker(s, 0, 'atk')).not.toBeNull();
    s = applyAction(s, line, { type: 'endTurn' }).state;
    expect(s).toMatchObject({ current: 1, phase: 'reinforce', boosts: { atk: 0, def: 0 } });
    // Vale enquanto os outros jogam.
    expect(s.atkLevel[0]).toBe(1);
  });

  it('sem especiais, a vez passa direto', () => {
    const s = applyAction(fixture({ owner: [0, 1, 1, 1, 1] }), line, { type: 'endTurn' }).state;
    expect(s.current).toBe(1);
  });

  it('a vez segue a ordem: distribuir, atacar, mover, reforçar os dados', () => {
    let s = fixture({ phase: 'reinforce', reinforcements: 1 });
    expect(() => applyAction(s, line, { type: 'fortify', from: 0, to: 1, count: 1 })).toThrow(IllegalAction);
    expect(() => applyAction(s, line, { type: 'endAttack' })).toThrow(IllegalAction);
    s = applyAction(s, line, { type: 'place', territory: 0, count: 1 }).state;
    expect(s.phase).toBe('attack');
    expect(() => applyAction(s, line, { type: 'fortify', from: 0, to: 1, count: 1 })).toThrow(IllegalAction);
    s = applyAction(s, line, { type: 'endAttack' }).state;
    expect(s.phase).toBe('fortify');
    expect(() => applyAction(s, line, { type: 'attack', from: 1, to: 2 })).toThrow(IllegalAction);
    s = applyAction(s, line, { type: 'fortify', from: 0, to: 1, count: 1 }).state;
    s = applyAction(s, line, { type: 'endTurn' }).state;
    expect(s.phase).toBe('boost');
    expect(() => applyAction(s, line, { type: 'fortify', from: 1, to: 0, count: 1 })).toThrow(IllegalAction);
  });

  it('sem tropas para mover, pula o passo de mover', () => {
    expect(applyAction(fixture({ armies: [1, 1, 3, 3, 3] }), line, { type: 'endAttack' }).state.phase).toBe('boost');
  });

  it('o reforço é permanente, e o mesmo especial não dá outro', () => {
    let s = applyAction(fixture(), line, { type: 'endTurn' }).state;
    s = applyAction(s, line, { type: 'boost', territory: 0, kind: 'atk' }).state;
    s = applyAction(s, line, { type: 'endTurn' }).state;
    s = { ...s, current: 0, phase: 'attack', reinforcements: 0 };
    s = applyAction(s, line, { type: 'endTurn' }).state;
    expect(s).toMatchObject({ current: 1, phase: 'reinforce' });
    expect(s.atkLevel[0]).toBe(1);
    // Perdeu o especial, mas não o território reforçado: o dado fica.
    const lost = { ...s, owner: [0, 1, 1, 1, 1], current: 0, phase: 'attack' as const };
    expect(applyAction(lost, line, { type: 'endTurn' }).state.atkLevel[0]).toBe(1);
  });

  it('perder o território reforçado devolve o reforço a quem ainda tem o especial', () => {
    const placed = [{ special: 1, player: 0, territory: 2 }];
    for (let rng = 1; ; rng++) {
      // 1 (Bia) toma o território 2, onde estava o reforço de Ana.
      const s = applyAction(fixture({ rng, current: 1, owner: [0, 0, 0, 1, 1], armies: [3, 3, 1, 9, 3], atkLevel: [0, 0, 1, 0, 0], placed }), line, { type: 'attack', from: 3, to: 2 }).state;
      if (s.owner[2] !== 1) continue;
      expect(s.atkLevel[2]).toBe(0);
      expect(pendingBoosts(s, line, 0)).toEqual({ atk: 1, def: 0 });
      break;
    }
    expect(pendingBoosts(fixture({ owner: [0, 0, 0, 1, 1], placed }), line, 0)).toEqual({ atk: 0, def: 0 });
  });

  it('chega até o d12', () => {
    const maxed = fixture({ phase: 'boost', boosts: { atk: 1, def: 0 }, atkLevel: [3, 0, 0, 0, 0] });
    expect(() => applyAction(maxed, line, { type: 'boost', territory: 0, kind: 'atk' })).toThrow(IllegalAction);
  });

  it('só vale em território próprio e no tipo disponível', () => {
    const s = fixture({ phase: 'boost', boosts: { atk: 1, def: 0 } });
    expect(() => applyAction(s, line, { type: 'boost', territory: 2, kind: 'atk' })).toThrow(IllegalAction);
    expect(() => applyAction(s, line, { type: 'boost', territory: 0, kind: 'def' })).toThrow(IllegalAction);
    expect(() => applyAction(fixture(), line, { type: 'boost', territory: 0, kind: 'atk' })).toThrow(IllegalAction);
  });

  it('o combate usa os dados reforçados', () => {
    let atk = 0, def = 0;
    for (let rng = 1; rng < 200; rng++) {
      const e = applyAction(fixture({ rng, atkLevel: [0, 3, 0, 0, 0], defLevel: [0, 0, 2, 0, 0] }), line, { type: 'attack', from: 1, to: 2 }).events[0];
      if (e.type !== 'battle') throw new Error('esperava batalha');
      atk = Math.max(atk, ...e.atkDice);
      def = Math.max(def, ...e.defDice);
    }
    expect([atk, def]).toEqual([12, 10]);
  });

  it('a conquista apaga o reforço do território', () => {
    for (let rng = 1; ; rng++) {
      const s = applyAction(fixture({ rng, armies: [3, 9, 1, 3, 3], defLevel: [0, 0, 1, 0, 0] }), line, { type: 'attack', from: 1, to: 2 }).state;
      if (s.owner[2] !== 0) continue;
      expect(s.defLevel[2]).toBe(0);
      break;
    }
  });

  it('o bot coloca todos os reforços e passa a vez', () => {
    let s = fixture({ owner: [0, 0, 0, 0, 1] });
    s = applyAction(s, line, { type: 'endTurn' }).state;
    expect(specialsOf(s, line, 0)).toEqual({ atk: 1, def: 1 });
    for (let i = 0; i < 5 && s.current === 0; i++) s = applyAction(s, line, botAction(s, line)).state;
    expect(s.current).toBe(1);
    expect([...s.atkLevel, ...s.defLevel].filter((l) => l > 0)).toHaveLength(2);
  });
});

describe('votação', () => {
  it('divide as tropas na proporção dos votos', () => {
    // 5 votos: 3 no território 7, 1 no 2 e 1 no 4.
    expect(shareByVotes([[7, 2], [7, 4], [7]], 10)).toEqual([{ territory: 7, count: 6 }, { territory: 2, count: 2 }, { territory: 4, count: 2 }]);
  });

  it('nunca perde nem inventa tropas', () => {
    for (let n = 1; n < 40; n++) {
      const total = shareByVotes([[1, 2, 3], [2, 3], [3, 5, 6, 8]], n).reduce((a, p) => a + p.count, 0);
      expect(total).toBe(n);
    }
    expect(shareByVotes([[], []], 5)).toEqual([]);
  });

  it('o bot vota só em territórios do jogador da vez, até o limite', () => {
    const s = fixture({ phase: 'reinforce', reinforcements: 3 });
    const picks = botVote(s, line, 1);
    expect(picks.length).toBeGreaterThan(0);
    expect(picks.length).toBeLessThanOrEqual(MAX_VOTES);
    expect(picks.every((t) => s.owner[t] === 0)).toBe(true);
    // O território longe da fronteira é o que menos ajuda.
    expect(picks[0]).toBe(0);
  });
});
