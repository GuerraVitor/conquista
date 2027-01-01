import { describe, expect, it } from 'vitest';
import { botAction, planCombat } from './bot';
import { applyAction, newGame } from './engine';
import { testMap } from '../test/maps';

describe('combate do bot de uma vez só', () => {
  it('a partida é a mesma de quando cada rolagem é uma jogada', () => {
    const map = testMap();
    const players = Array.from({ length: 4 }, (_, i) => ({ name: `B${i}`, color: i, kind: 'bot' as const }));
    let whole = newGame(map, players, 11, { winMode: 'objective' }).state, single = whole;
    let rolls = 0, combats = 0;
    while (whole.phase !== 'over' && whole.round < 12) {
      const plan = planCombat(whole, map);
      const actions = plan?.actions ?? [botAction(whole, map)];
      for (const a of actions) {
        expect(botAction(single, map)).toEqual(a);
        single = applyAction(single, map, a).state;
        whole = applyAction(whole, map, a).state;
      }
      if (!plan) continue;
      combats++;
      rolls += plan.battles.length;
      expect(whole.owner[plan.to] === whole.owner[plan.from]).toBe(plan.conquered);
      expect(whole.phase).not.toBe('occupy');
    }
    expect(single).toEqual(whole);
    expect(rolls).toBeGreaterThan(combats);
  });
});
