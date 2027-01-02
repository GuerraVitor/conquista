import { describe, expect, it } from 'vitest';
import { botAction } from './bot';
import { applyAction, attackSides, cardBlocker, defenseSides, isSieged, isSupported, newGame } from './engine';
import { RULES } from './rules';
import { IllegalAction, type CardKind, type GameMap, type GameState } from './types';
import { testMap } from '../test/maps';

// Todos vizinhos de 0; 1-2 e 3-4 também se tocam.
const star: GameMap = {
  territoryCount: 6,
  adjacency: [[1, 2, 3, 4], [0, 2], [0, 1], [0, 4, 5], [0, 3], [3]],
  groups: [{ id: 'A', name: 'A', territories: [0, 1, 2, 3, 4, 5], bonus: 1 }],
};
const fixture = (patch: Partial<GameState> = {}): GameState => ({
  ...newGame(star, [{ name: 'Ana', color: 1, kind: 'human' }, { name: 'Bia', color: 2, kind: 'human' }], 1, { winMode: 'domination' }).state,
  owner: [0, 0, 0, 1, 1, 1], armies: [5, 3, 3, 3, 3, 3], current: 0, phase: 'attack', reinforcements: 0, ...patch,
});
const use = (s: GameState, card: CardKind, territory: number) => applyAction(s, star, { type: 'card', card, territory }).state;

describe('apoio e cerco', () => {
  it('dois vizinhos do mesmo dono dão o dado maior à defesa', () => {
    // 0 tem 1 e 2 ao lado, e é cercado por 3 e 4.
    const s = fixture();
    expect(isSupported(s, star, 0)).toBe(true);
    expect(isSupported(s, star, 5)).toBe(false);
    expect(defenseSides(s, star, 5, 0)).toBe(6);
  });

  it('o cerco tira o apoio, mas não a fortaleza', () => {
    const s = fixture();
    expect(isSieged(s, star, 0, 1)).toBe(true);
    expect(defenseSides(s, star, 0, 1)).toBe(6);
    expect(defenseSides({ ...s, forts: [true, false, false, false, false, false] }, star, 0, 1)).toBe(8);
    // Com um só território do atacante em volta, o apoio vale.
    const open = fixture({ owner: [0, 0, 0, 1, 0, 1] });
    expect(defenseSides(open, star, 0, 1)).toBe(8);
  });

  it('a batalha usa esses dados', () => {
    const s = fixture({ owner: [0, 0, 0, 1, 0, 1], current: 1, armies: [3, 3, 3, 9, 3, 3] });
    expect(applyAction(s, star, { type: 'attack', from: 3, to: 0 }).events[0]).toMatchObject({ type: 'battle', atkSides: 6, defSides: 8 });
  });
});

describe('cartas', () => {
  it('conquistar na vez sorteia uma carta, e só uma; sem conquista, vêm tropas a mais', () => {
    const won = applyAction(fixture({ conquests: 3 }), star, { type: 'endTurn' });
    expect(won.events[0]).toMatchObject({ type: 'cardDrawn', player: 0 });
    expect(won.state.cards[0]).toHaveLength(1);
    expect(won.state.rested).toEqual([false, false]);

    const held = applyAction(fixture({ round: 2 }), star, { type: 'endTurn' }).state;
    expect(held.cards[0]).toHaveLength(0);
    expect(held.rested[0]).toBe(true);
    const back = applyAction({ ...held, phase: 'attack' }, star, { type: 'endTurn' }).state;
    expect(back.current).toBe(0);
    expect(back.reinforcements).toBe(3 + RULES.restBonus);
  });

  it('com a mão cheia não vem outra', () => {
    const full: CardKind[] = ['fort', 'fort', 'troops'];
    const r = applyAction(fixture({ conquests: 1, cards: [full, []] }), star, { type: 'endTurn' });
    expect(r.state.cards[0]).toEqual(full);
    expect(r.events[0]).toMatchObject({ type: 'cardDrawn', card: null });
  });

  it('tropas entram na hora no território escolhido', () => {
    const s = use(fixture({ cards: [['troops', 'troops'], []] }), 'troops', 1);
    expect(s.armies[1]).toBe(3 + RULES.cardTroops);
    expect(s.cards[0]).toEqual(['troops']);
    // Uma por vez.
    expect(cardBlocker(s, star, 'troops', 1)).not.toBeNull();
    expect(() => use(s, 'troops', 1)).toThrow(IllegalAction);
  });

  it('ataque vale para um território, só nesta vez', () => {
    const s = use(fixture({ cards: [['attack'], []] }), 'attack', 0);
    expect([attackSides(s, 0), attackSides(s, 1)]).toEqual([8, 6]);
    expect(attackSides(applyAction(s, star, { type: 'endTurn' }).state, 0)).toBe(6);
  });

  it('fortaleza fica até o território ser tomado', () => {
    let s = use(fixture({ cards: [['fort'], []] }), 'fort', 0);
    s = applyAction(s, star, { type: 'endTurn' }).state;
    expect(s.forts[0]).toBe(true);
    for (let rng = 1; rng < 500; rng++) {
      const r = applyAction({ ...s, rng, phase: 'attack', armies: [1, 3, 3, 9, 3, 3] }, star, { type: 'attack', from: 3, to: 0 }).state;
      if (r.owner[0] !== 1) continue;
      expect(r.forts[0]).toBe(false);
      return;
    }
    throw new Error('nenhuma semente conquistou');
  });

  it('recusa território alheio, carta que não está na mão e uso no meio da ocupação', () => {
    const s = fixture({ cards: [['fort'], []] });
    expect(() => use(s, 'fort', 3)).toThrow(IllegalAction);
    expect(() => use(s, 'troops', 0)).toThrow(IllegalAction);
    expect(() => use({ ...s, phase: 'occupy', occupy: { from: 0, to: 3, min: 1, max: 4 } }, 'fort', 0)).toThrow(IllegalAction);
  });

  it('bots usam as cartas durante a partida', () => {
    const map = testMap();
    let s = newGame(map, [0, 1, 2, 3].map((i) => ({ name: `B${i}`, color: i, kind: 'bot' as const })), 5).state;
    const used = new Set<CardKind>();
    while (s.phase !== 'over' && s.round < 15) {
      const a = botAction(s, map);
      if (a.type === 'card') used.add(a.card);
      s = applyAction(s, map, a).state;
    }
    expect([...used].sort()).toEqual(['attack', 'fort', 'troops']);
  });
});
