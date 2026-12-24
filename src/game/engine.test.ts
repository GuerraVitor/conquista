import { describe, expect, it } from 'vitest';
import { applyAction, attackTargets, boostBlocker, fortifyTargets, movableFrom, newGame, reinforcementsFor, resolveCombat, territoriesOf, type PlayerSetup } from './engine';
import { nextInt, type RngHolder } from './rng';
import { RULES } from './rules';
import { IllegalAction, type Action, type GameMap, type GameState } from './types';
import { testMap } from '../test/maps';

// Mapa de teste: 0 - 1 - 2 - 3 em linha; grupo A = {0,1}, grupo B = {2,3}.
const line: GameMap = {
  territoryCount: 4,
  adjacency: [[1], [0, 2], [1, 3], [2]],
  special: [null, null, null, null],
  groups: [
    { id: 'A', name: 'A', territories: [0, 1], bonus: 2 },
    { id: 'B', name: 'B', territories: [2, 3], bonus: 3 },
  ],
};
const two: PlayerSetup[] = [
  { name: 'Ana', color: 1, kind: 'human' },
  { name: 'Bia', color: 2, kind: 'human' },
];

/** Estado controlado: dono e exércitos definidos pelo teste. */
function fixture(owner: number[], armies: number[], patch: Partial<GameState> = {}): GameState {
  const base = newGame(line, two, 1, { winMode: 'domination' }).state;
  return { ...base, owner, armies, current: 0, phase: 'attack', reinforcements: 0, ...patch };
}

describe('newGame', () => {
  it('distribui todos os territórios de forma equilibrada', () => {
    const map = { ...line, territoryCount: 10, adjacency: Array.from({ length: 10 }, () => []), special: new Array(10).fill(null) };
    const three = [...two, { name: 'Caio', color: 3, kind: 'human' as const }];
    const { state } = newGame(map, three, 42);
    const counts = [0, 1, 2].map((p) => territoriesOf(state, p).length);
    expect(counts.reduce((a, b) => a + b)).toBe(10);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    expect(state.armies.every((a) => a === RULES.startArmies)).toBe(true);
  });

  it('é determinístico pela semente', () => {
    expect(newGame(line, two, 7).state).toEqual(newGame(line, two, 7).state);
  });

  it('exige de 2 a 10 participantes', () => {
    expect(() => newGame(line, two.slice(0, 1), 1)).toThrow(IllegalAction);
  });
});

describe('reforços', () => {
  it('mínimo 3 mais bônus de grupo completo', () => {
    const s = fixture([0, 0, 1, 1], [1, 1, 1, 1]);
    expect(reinforcementsFor(s, line, 0)).toBe(3 + 2);
    expect(reinforcementsFor(s, line, 1)).toBe(3 + 3);
    const mixed = fixture([0, 1, 0, 1], [1, 1, 1, 1]);
    expect(reinforcementsFor(mixed, line, 0)).toBe(3);
  });

  it('place só em território próprio e muda para ataque ao acabar', () => {
    let s = fixture([0, 0, 1, 1], [1, 1, 1, 1], { phase: 'reinforce', reinforcements: 2 });
    expect(() => applyAction(s, line, { type: 'place', territory: 2, count: 1 })).toThrow(IllegalAction);
    expect(() => applyAction(s, line, { type: 'place', territory: 0, count: 3 })).toThrow(IllegalAction);
    s = applyAction(s, line, { type: 'place', territory: 1, count: 2 }).state;
    expect(s.armies[1]).toBe(3);
    expect(s.phase).toBe('attack');
  });
});

describe('combate', () => {
  it('compara maiores com maiores e empate é do defensor', () => {
    expect(resolveCombat([6, 5, 1], [6, 4])).toEqual({ atkLoss: 1, defLoss: 1 });
    expect(resolveCombat([6, 6, 6], [5, 5])).toEqual({ atkLoss: 0, defLoss: 2 });
    expect(resolveCombat([2], [3, 1])).toEqual({ atkLoss: 1, defLoss: 0 });
  });

  it('valida origem, alvo e fronteira', () => {
    const s = fixture([0, 0, 1, 1], [4, 1, 3, 1]);
    expect(() => applyAction(s, line, { type: 'attack', from: 0, to: 2 })).toThrow(/fronteira/);
    expect(() => applyAction(s, line, { type: 'attack', from: 1, to: 2 })).toThrow(/2 exércitos/);
    expect(() => applyAction(s, line, { type: 'attack', from: 0, to: 1 })).toThrow(/próprio/);
    expect(attackTargets(s, line, 0)).toEqual([]);
  });

  it('perdas batem com os dados e conquista exige ocupação', () => {
    // Procura uma semente em que o ataque conquiste o território.
    for (let seed = 1; seed < 500; seed++) {
      const s = fixture([0, 0, 1, 1], [1, 10, 1, 1], { rng: seed });
      const r = applyAction(s, line, { type: 'attack', from: 1, to: 2 });
      const battle = r.events.find((e) => e.type === 'battle')!;
      if (battle.type !== 'battle') throw new Error();
      expect(battle.atkDice).toHaveLength(3);
      expect(battle.defDice).toHaveLength(1);
      expect(r.state.armies[1]).toBe(10 - battle.atkLoss);
      if (battle.defLoss === 0) continue;
      expect(r.state.owner[2]).toBe(0);
      expect(r.state.phase).toBe('occupy');
      expect(r.state.occupy).toMatchObject({ from: 1, to: 2, min: 3, max: 9 });
      expect(() => applyAction(r.state, line, { type: 'attack', from: 1, to: 3 })).toThrow(IllegalAction);
      expect(() => applyAction(r.state, line, { type: 'occupy', count: 2 })).toThrow(IllegalAction);
      const o = applyAction(r.state, line, { type: 'occupy', count: 5 }).state;
      expect(o.armies[1]).toBe(5);
      expect(o.armies[2]).toBe(5);
      expect(o.phase).toBe('attack');
      return;
    }
    throw new Error('nenhuma semente conquistou');
  });

  it('elimina o jogador sem territórios e declara vitória', () => {
    for (let seed = 1; seed < 500; seed++) {
      const s = fixture([0, 0, 0, 1], [1, 1, 10, 1], { rng: seed });
      const r = applyAction(s, line, { type: 'attack', from: 2, to: 3 });
      if (r.state.owner[3] !== 0) continue;
      expect(r.state.players[1].alive).toBe(false);
      expect(r.state.winner).toBe(0);
      expect(r.state.phase).toBe('over');
      expect(r.events.map((e) => e.type)).toEqual(['battle', 'conquered', 'eliminated', 'won']);
      expect(() => applyAction(r.state, line, { type: 'endTurn' })).toThrow(IllegalAction);
      return;
    }
    throw new Error('nenhuma semente conquistou');
  });
});

describe('remanejamento', () => {
  it('exércitos movidos não andam de novo no mesmo turno', () => {
    let s = fixture([0, 0, 0, 1], [5, 1, 1, 1], { phase: 'fortify' });
    s = applyAction(s, line, { type: 'fortify', from: 0, to: 1, count: 4 }).state;
    expect(s.armies).toEqual([1, 5, 1, 1]);
    expect(movableFrom(s, 1)).toBe(0);
    expect(fortifyTargets(s, line, 1)).toEqual([]);
    expect(() => applyAction(s, line, { type: 'fortify', from: 1, to: 2, count: 1 })).toThrow(IllegalAction);
  });

  it('endTurn passa a vez, zera bloqueios e calcula reforços', () => {
    let s = fixture([0, 0, 1, 1], [5, 1, 1, 1], { phase: 'fortify' });
    s = applyAction(s, line, { type: 'fortify', from: 0, to: 1, count: 2 }).state;
    s = applyAction(s, line, { type: 'endTurn' }).state;
    expect(s.current).toBe(1);
    expect(s.phase).toBe('reinforce');
    expect(s.frozen.every((f) => f === 0)).toBe(true);
    expect(s.reinforcements).toBe(6);
  });

  it('não altera o estado original', () => {
    const s = fixture([0, 0, 1, 1], [5, 1, 1, 1], { phase: 'fortify' });
    const copy = structuredClone(s);
    applyAction(s, line, { type: 'fortify', from: 0, to: 1, count: 2 });
    expect(s).toEqual(copy);
  });
});

// ---- Simulação: partidas aleatórias no mapa-múndi, checando invariantes ----

const world = testMap();

function randomAction(s: GameState, map: GameMap, r: RngHolder): Action {
  const mine = territoriesOf(s, s.current);
  const pick = <T,>(xs: T[]) => xs[nextInt(r, xs.length)];
  switch (s.phase) {
    case 'reinforce':
      return { type: 'place', territory: pick(mine), count: 1 + nextInt(r, s.reinforcements) };
    case 'occupy':
      return { type: 'occupy', count: s.occupy!.max };
    case 'attack': {
      const options = mine.flatMap((f) => attackTargets(s, map, f).map((t) => ({ f, t })));
      if (options.length === 0 || nextInt(r, 10) === 0) return { type: 'endAttack' };
      const o = pick(options);
      return { type: 'attack', from: o.f, to: o.t };
    }
    case 'fortify': {
      const options = mine.flatMap((f) => fortifyTargets(s, map, f).map((t) => ({ f, t })));
      if (options.length === 0 || nextInt(r, 3) === 0) return { type: 'endTurn' };
      const o = pick(options);
      return { type: 'fortify', from: o.f, to: o.t, count: movableFrom(s, o.f) };
    }
    case 'boost': {
      const kind = s.boosts.atk ? 'atk' : 'def';
      const t = mine.find((x) => boostBlocker(s, x, kind) === null);
      return t === undefined || nextInt(r, 4) === 0 ? { type: 'endTurn' } : { type: 'boost', territory: t, kind };
    }
    default:
      throw new Error('fase inesperada');
  }
}

describe('simulação no mapa-múndi', () => {
  it('mantém os invariantes em partidas aleatórias', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const players = Array.from({ length: 2 + seed }, (_, i) => ({ name: `J${i}`, color: i, kind: 'human' as const }));
      let s = newGame(world, players, seed, { winMode: 'domination' }).state;
      const r = { rng: seed * 999 };
      for (let step = 0; step < 4000 && s.phase !== 'over'; step++) {
        s = applyAction(s, world, randomAction(s, world, r)).state;
        // Só o território recém-conquistado, aguardando ocupação, pode ficar vazio.
        expect(s.armies.every((a, t) => a >= 1 || (s.phase === 'occupy' && s.occupy!.to === t))).toBe(true);
        expect(s.owner.every((o) => o >= 0 && o < players.length)).toBe(true);
        for (const p of s.players) expect(p.alive).toBe(territoriesOf(s, p.id).length > 0);
        expect(s.players[s.current].alive).toBe(true);
      }
    }
  });
});
