import { describe, expect, it } from 'vitest';
import { applyAction, incomeFor, newGame, upgradeBlocker, upgradedCount, type PlayerSetup } from './engine';
import { IllegalAction, type GameMap, type GameState } from './types';

// 0 - 1 - 2 - 3 - 4 em linha; 1 rende 2 moedas e 3 rende 3.
const line: GameMap = {
  territoryCount: 5,
  adjacency: [[1], [0, 2], [1, 3], [2, 4], [3]],
  income: [0, 2, 0, 3, 0],
  groups: [{ id: 'A', name: 'A', territories: [0, 1, 2, 3, 4], bonus: 1 }],
};
const two: PlayerSetup[] = [
  { name: 'Ana', color: 1, kind: 'human' },
  { name: 'Bia', color: 2, kind: 'human' },
];

function fixture(patch: Partial<GameState> = {}, coins = [0, 0]): GameState {
  const base = newGame(line, two, 1, { winMode: 'domination' }).state;
  const s: GameState = { ...base, owner: [0, 0, 1, 1, 1], armies: [3, 3, 3, 3, 3], current: 0, phase: 'reinforce', reinforcements: 3, ...patch };
  s.players = s.players.map((p, i) => ({ ...p, coins: coins[i] }));
  return s;
}

describe('renda', () => {
  it('soma a renda dos especiais dominados', () => {
    const s = fixture();
    expect(incomeFor(s, line, 0)).toBe(2);
    expect(incomeFor(s, line, 1)).toBe(3);
  });

  it('é paga no início do turno', () => {
    let s = fixture({ phase: 'fortify' }, [1, 10]);
    const r = applyAction(s, line, { type: 'endTurn' });
    s = r.state;
    expect(s.players[1].coins).toBe(13);
    expect(r.events.at(-1)).toMatchObject({ type: 'turnStarted', player: 1, income: 3 });
  });

  it('o primeiro jogador já recebe a renda no início da partida', () => {
    const { state, events } = newGame(line, two, 5, { winMode: 'domination' });
    const first = state.current;
    expect(state.players[first].coins).toBe(incomeFor(state, line, first));
    expect(events[0]).toMatchObject({ type: 'turnStarted', income: incomeFor(state, line, first) });
  });
});

describe('loja de dados', () => {
  it('compra d8, d10 e d12 com custos crescentes', () => {
    let s = fixture({}, [4 + 6 + 9, 0]);
    for (const [level, coinsLeft] of [[1, 15], [2, 9], [3, 0]]) {
      s = applyAction(s, line, { type: 'upgrade', territory: 1, kind: 'atk' }).state;
      expect(s.atkLevel[1]).toBe(level);
      expect(s.players[0].coins).toBe(coinsLeft);
    }
    expect(upgradeBlocker(s, 1, 'atk')).toMatch(/máximo/);
  });

  it('recusa sem moedas, em território alheio ou fora de fase', () => {
    const s = fixture({}, [3, 0]);
    expect(() => applyAction(s, line, { type: 'upgrade', territory: 1, kind: 'def' })).toThrow(/moedas/);
    const rich = fixture({}, [20, 0]);
    expect(() => applyAction(rich, line, { type: 'upgrade', territory: 2, kind: 'def' })).toThrow(IllegalAction);
    const occupying = fixture({ phase: 'occupy', occupy: { from: 1, to: 2, min: 1, max: 2 } }, [20, 0]);
    expect(() => applyAction(occupying, line, { type: 'upgrade', territory: 1, kind: 'def' })).toThrow(IllegalAction);
  });

  it('limita o número de territórios melhorados', () => {
    const big: GameMap = { ...line, territoryCount: 5, groups: line.groups };
    let s = fixture({ owner: [0, 0, 0, 0, 1] }, [100, 0]);
    for (const t of [0, 1, 2]) s = applyAction(s, big, { type: 'upgrade', territory: t, kind: 'def' }).state;
    expect(upgradedCount(s, 0)).toBe(3);
    expect(() => applyAction(s, big, { type: 'upgrade', territory: 3, kind: 'def' })).toThrow(/limite/);
    // Melhorar de novo um território que já tem upgrade continua valendo.
    s = applyAction(s, big, { type: 'upgrade', territory: 0, kind: 'atk' }).state;
    expect(s.atkLevel[0]).toBe(1);
  });

  it('os dados melhorados aparecem no combate', () => {
    const s = fixture({ phase: 'attack', reinforcements: 0, armies: [3, 6, 3, 3, 3], atkLevel: [0, 2, 0, 0, 0], defLevel: [0, 0, 3, 0, 0] });
    const battle = applyAction(s, line, { type: 'attack', from: 1, to: 2 }).events[0];
    expect(battle).toMatchObject({ type: 'battle', atkSides: 10, defSides: 12 });
    if (battle.type !== 'battle') throw new Error();
    expect(Math.max(...battle.atkDice)).toBeLessThanOrEqual(10);
    expect(Math.max(...battle.defDice)).toBeLessThanOrEqual(12);
  });

  it('território conquistado perde um nível de cada dado', () => {
    for (let seed = 1; seed < 500; seed++) {
      const s = fixture({ phase: 'attack', reinforcements: 0, rng: seed, armies: [3, 12, 1, 3, 3], atkLevel: [0, 0, 2, 0, 0], defLevel: [0, 0, 1, 0, 0] });
      const r = applyAction(s, line, { type: 'attack', from: 1, to: 2 });
      if (r.state.owner[2] !== 0) continue;
      expect(r.state.atkLevel[2]).toBe(1);
      expect(r.state.defLevel[2]).toBe(0);
      return;
    }
    throw new Error('nenhuma semente conquistou');
  });
});
