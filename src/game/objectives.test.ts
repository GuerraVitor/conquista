import { describe, expect, it } from 'vitest';
import type { MapConfig } from '../map/generate';
import { testMap } from '../test/maps';
import { botAction } from './bot';
import { applyAction, newGame, type PlayerSetup } from './engine';
import { describeObjective, mapObjectives, objectiveMet } from './objectives';
import type { GameMap, GameState } from './types';

const world = testMap();
const setups = (n: number, kind: 'human' | 'bot' = 'bot'): PlayerSetup[] =>
  Array.from({ length: n }, (_, i) => ({ name: `J${i}`, color: i, kind }));

// Mapa de teste: 0 - 1 - 2 - 3 - 4 - 5; grupos A={0,1}, B={2,3}, C={4,5}.
const line: GameMap = {
  territoryCount: 6,
  adjacency: [[1], [0, 2], [1, 3], [2, 4], [3, 5], [4]],
  special: [null, null, null, null, null, null],
  groups: [
    { id: 'A', name: 'A', territories: [0, 1], bonus: 1 },
    { id: 'B', name: 'B', territories: [2, 3], bonus: 1 },
    { id: 'C', name: 'C', territories: [4, 5], bonus: 1 },
  ],
};

function withState(patch: Partial<GameState>, objective: GameState['players'][0]['objective']): GameState {
  const s = newGame(line, setups(3, 'human'), 1).state;
  s.players[0].objective = objective;
  return { ...s, current: 0, phase: 'attack', reinforcements: 0, ...patch };
}

describe('objetivos', () => {
  it('cada jogador recebe um objetivo e nunca o de eliminar a si mesmo', () => {
    for (let n = 2; n <= 10; n++) {
      for (let seed = 1; seed <= 20; seed++) {
        const { state } = newGame(world, setups(n), seed);
        for (const p of state.players) {
          expect(p.objective).not.toBeNull();
          if (p.objective!.type === 'eliminate') expect(p.objective!.target).not.toBe(p.id);
          expect(describeObjective(p.objective, world, state.players).length).toBeGreaterThan(10);
        }
      }
    }
  });

  it('gera objetivos de grupos com tamanho razoável no mapa-múndi', () => {
    const groupObjs = mapObjectives(world).filter((o) => o.type === 'groups');
    expect(groupObjs.length).toBeGreaterThanOrEqual(6);
  });

  it('modo dominação não tem objetivos', () => {
    const { state } = newGame(world, setups(3), 1, { winMode: 'domination' });
    expect(state.players.every((p) => p.objective === null)).toBe(true);
  });

  it('verifica territórios, grupos e "mais um à escolha"', () => {
    const terr = withState({ owner: [0, 0, 0, 1, 2, 2], armies: [1, 2, 2, 1, 1, 1] }, { type: 'territories', count: 3, minArmies: 1 });
    expect(objectiveMet(terr, line, 0)).toBe(true);
    const terr2 = { ...terr, players: terr.players.map((p, i) => (i === 0 ? { ...p, objective: { type: 'territories' as const, count: 3, minArmies: 2 } } : p)) };
    expect(objectiveMet(terr2, line, 0)).toBe(false);

    const groups = withState({ owner: [0, 0, 0, 0, 2, 1] }, { type: 'groups', groups: ['A'], plusAny: 1 });
    expect(objectiveMet(groups, line, 0)).toBe(true);
    const groups2 = withState({ owner: [0, 0, 0, 1, 2, 1] }, { type: 'groups', groups: ['A'], plusAny: 1 });
    expect(objectiveMet(groups2, line, 0)).toBe(false);
  });

  it('vence ao cumprir o objetivo no próprio turno', () => {
    const s = withState({ owner: [0, 0, 1, 1, 2, 2], armies: [1, 1, 1, 1, 1, 1], phase: 'reinforce', reinforcements: 3 }, { type: 'territories', count: 2, minArmies: 2 });
    let r = applyAction(s, line, { type: 'place', territory: 0, count: 1 });
    expect(r.state.phase).toBe('reinforce');
    r = applyAction(r.state, line, { type: 'place', territory: 1, count: 1 });
    expect(r.state.winner).toBe(0);
    expect(r.events.at(-1)).toEqual({ type: 'won', player: 0, reason: 'objective' });
  });

  it('quem perde o alvo para outro jogador recebe o objetivo reserva', () => {
    // Jogador 0 elimina o 2, que era o alvo do jogador 1.
    for (let seed = 1; seed < 500; seed++) {
      const s = withState({ owner: [0, 0, 0, 1, 2, 1], armies: [1, 1, 1, 9, 1, 1], rng: seed, current: 1 }, { type: 'territories', count: 6, minArmies: 1 });
      s.players[1].objective = { type: 'eliminate', target: 2, fallback: { type: 'territories', count: 5, minArmies: 1 } };
      const r = applyAction(s, line, { type: 'attack', from: 3, to: 4 });
      // Aqui quem ataca é o 1: ele mesmo elimina o alvo e vence.
      if (r.state.owner[4] !== 1) continue;
      expect(r.state.winner).toBe(1);
      expect(r.events.at(-1)).toMatchObject({ type: 'won', reason: 'objective' });

      const t = withState({ owner: [0, 0, 0, 0, 2, 1], armies: [1, 1, 1, 9, 1, 1], rng: seed }, { type: 'territories', count: 6, minArmies: 1 });
      t.players[1].objective = { type: 'eliminate', target: 2, fallback: { type: 'territories', count: 5, minArmies: 1 } };
      const r2 = applyAction(t, line, { type: 'attack', from: 3, to: 4 });
      if (r2.state.owner[4] !== 0) continue;
      expect(r2.state.players[1].objective).toEqual({ type: 'territories', count: 5, minArmies: 1 });
      expect(r2.state.winner).toBeNull();
      return;
    }
    throw new Error('nenhuma semente conquistou');
  });
});

describe('bots', () => {
  function playOut(n: number, seed: number, winMode: 'objective' | 'domination', map = world) {
    let s = newGame(map, setups(n), seed, { winMode }).state;
    let actions = 0;
    while (s.phase !== 'over' && actions < 60000) {
      s = applyAction(s, map, botAction(s, map)).state;
      actions++;
    }
    return { s, actions };
  }

  const CROPS: [string, MapConfig, number][] = [
    ['Brasil', { scope: { kind: 'regions', a3: 'BRA' }, size: 'medium' }, 4],
    ['Europa grande', { scope: { kind: 'continents', ids: ['Europe'] }, size: 'large' }, 6],
    ['Japão pequeno', { scope: { kind: 'regions', a3: 'JPN' }, size: 'small' }, 3],
    ['Nordeste + Sudeste', { scope: { kind: 'regions', a3: 'BRA', regions: ['Nordeste', 'Sudeste'] }, size: 'medium' }, 2],
  ];
  for (const [label, config, n] of CROPS) {
    it(`jogam até o fim no recorte ${label}`, () => {
      const map = testMap(config);
      const rounds: number[] = [];
      for (let seed = 1; seed <= 4; seed++) {
        const { s } = playOut(n, seed, 'objective', map);
        expect(s.phase).toBe('over');
        rounds.push(s.round);
      }
      console.log(`rodadas (${label}, ${map.territoryCount} terr., ${n} jog.):`, rounds.join(', '));
    }, 60000);
  }

  it('jogam partidas inteiras até alguém vencer (objetivo)', () => {
    const rounds: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const n = 2 + (seed % 9);
      const { s } = playOut(n, seed, 'objective');
      expect(s.phase).toBe('over');
      expect(s.winner).not.toBeNull();
      rounds.push(s.round);
    }
    console.log('rodadas até a vitória (objetivo):', rounds.join(', '));
  });

  it('jogam partidas inteiras até alguém vencer (dominação)', () => {
    const rounds: number[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      const { s } = playOut(2 + seed, seed, 'domination');
      expect(s.phase).toBe('over');
      rounds.push(s.round);
    }
    console.log('rodadas até a vitória (dominação):', rounds.join(', '));
  });
});
