import { describe, expect, it } from 'vitest';
import { newGame } from './engine';
import { conquestEffects, lostSince, recapSince } from './preview';
import type { GameMap, GameState } from './types';
import { generateMap } from '../map/generate';
import { toGameMap } from './rules';
import { readFileSync } from 'node:fs';

const map: GameMap = toGameMap(generateMap(JSON.parse(readFileSync('public/maps/atlas.json', 'utf8')), { scope: { kind: 'board' }, size: 'medium' }));
const start = () => {
  const s: GameState = structuredClone(newGame(map, [0, 1, 2].map((i) => ({ name: `J${i}`, color: i, kind: 'human' as const })), 7).state);
  s.current = 0;
  return s;
};

describe('prévia de uma conquista', () => {
  it('avisa que fecha o continente, e só quando falta exatamente aquele território', () => {
    const s = start(), g = map.groups[0], [t, other] = g.territories;
    for (const x of g.territories) s.owner[x] = 0;
    s.owner[t] = 1;
    expect(conquestEffects(s, map, t).closes?.name).toBe(g.name);
    s.owner[other] = 2;
    expect(conquestEffects(s, map, t).closes).toBeNull();
  });

  it('avisa que tira o bônus do inimigo', () => {
    const s = start(), g = map.groups[1];
    for (const x of g.territories) s.owner[x] = 1;
    expect(conquestEffects(s, map, g.territories[0]).breaks?.name).toBe(g.name);
    s.owner[g.territories[1]] = 2;
    expect(conquestEffects(s, map, g.territories[0]).breaks).toBeNull();
  });

  it('avisa do reforço de dado, menos se o anterior daquela medalha ainda vale', () => {
    const s = start(), t = map.special.findIndex((k) => k === 'atk');
    s.owner[t] = 1;
    expect(conquestEffects(s, map, t).boost).toBe('atk');
    s.placed.push({ special: t, player: 0, territory: 0 } as GameState['placed'][number]);
    expect(conquestEffects(s, map, t).boost).toBeNull();
  });

  it('avisa que elimina o dono do último território', () => {
    const s = start();
    s.owner = s.owner.map(() => 0);
    s.owner[5] = 1;
    expect(conquestEffects(s, map, 5).eliminates).toBe(true);
    s.owner[6] = 1;
    expect(conquestEffects(s, map, 5).eliminates).toBe(false);
  });

  it('lista o que foi perdido desde a última vez', () => {
    expect(lostSince([0, 0, 1, 0], [0, 1, 0, 2], 0)).toEqual([1, 3]);
  });

  it('resume o que mudou: primeiro as perdas, e os continentes que outros fecharam', () => {
    const g = map.groups[0];
    const before = Array.from({ length: map.territoryCount }, () => 1);
    for (const t of g.territories) before[t] = 2;
    const mine = g.territories[g.territories.length - 1], other = map.groups[1].territories[0];
    before[mine] = 0;
    const now = before.slice();
    now[mine] = 2;
    now[other] = 2;
    const r = recapSince(before, now, map, 0);
    expect(r.changes[0]).toEqual({ territory: mine, by: 2, mine: true });
    expect(r.changes).toHaveLength(2);
    expect(r.closed).toEqual([{ player: 2, name: g.name, bonus: g.bonus }]);
    expect(recapSince(now, now, map, 0)).toEqual({ changes: [], closed: [] });
  });
});
