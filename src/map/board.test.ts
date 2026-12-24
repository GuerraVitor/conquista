import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RULES, toGameMap } from '../game/rules';
import { boardTerritoryOf, BOARD, BOARD_GROUPS, BOARD_ROUTES } from './board';
import type { Atlas } from './atlas';
import { generateMap } from './generate';
import { isConnected } from './graph';

const atlas = JSON.parse(readFileSync('public/maps/atlas.json', 'utf8')) as Atlas;
const map = generateMap(atlas, { scope: { kind: 'board' }, size: 'medium' });
const gm = toGameMap(map);

describe('tabuleiro', () => {
  it('tem todos os territórios previstos, uma vez cada', () => {
    expect(map.territories.map((t) => t.name).sort()).toEqual(BOARD.map((b) => b.name).sort());
    expect(isConnected(map)).toBe(true);
  });

  it('nenhum país citado ficou sem unidades, e nenhuma área grande ficou de fora', () => {
    const codes = new Set(atlas.units.map((u) => u.a3));
    for (const b of BOARD) for (const f of b.from) expect(codes, `${b.name}: ${f}`).toContain(f.split(':')[0]);
    const lost = atlas.units.filter((u) => boardTerritoryOf(u) < 0 && u.area > 60000).map((u) => u.name);
    expect(lost).toEqual([]);
  });

  it('divide-se igual entre 2, 3, 4, 6 e 8 jogadores', () => {
    for (const n of [2, 3, 4, 6, 8]) expect(gm.territoryCount % n).toBe(0);
    expect(gm.territoryCount / RULES.maxPlayers).toBeGreaterThanOrEqual(4);
  });

  it('todo continente tem ao menos duas entradas, e nenhum território é beco', () => {
    for (const g of gm.groups) {
      const inside = new Set(g.territories);
      const entries = g.territories.filter((t) => gm.adjacency[t].some((n) => !inside.has(n)));
      expect(entries.length, g.name).toBeGreaterThanOrEqual(2);
    }
    gm.adjacency.forEach((a, t) => {
      expect(a.length, map.territories[t].name).toBeGreaterThanOrEqual(2);
      expect(a.length, map.territories[t].name).toBeLessThanOrEqual(8);
    });
  });

  it('não liga a América do Sul à Oceania', () => {
    const of = (id: string) => map.territories.flatMap((t, i) => (t.group === id ? [i] : []));
    expect(of('SA').some((t) => gm.adjacency[t].some((n) => of('OC').includes(n)))).toBe(false);
  });

  it('tem as rotas marítimas escolhidas, e só elas', () => {
    const name = (t: number) => map.territories[t].name;
    const key = (a: string, b: string) => [a, b].sort().join(' - ');
    expect(map.links.filter((l) => l.type === 'sea').map((l) => key(name(l.a), name(l.b))).sort())
      .toEqual(BOARD_ROUTES.map((r) => key(r.a, r.b)).sort());
  });

  it('os especiais são metade ataque e metade defesa, em todos os continentes', () => {
    expect(gm.special.filter((x) => x === 'atk')).toHaveLength(6);
    expect(gm.special.filter((x) => x === 'def')).toHaveLength(6);
    for (const g of BOARD_GROUPS) expect(BOARD.filter((b) => b.group === g.id && b.special).length, g.name).toBeGreaterThan(0);
  });

  it('continente maior e mais difícil de defender rende mais', () => {
    const effort = gm.groups.map((g) => {
      const inside = new Set(g.territories);
      return { bonus: g.bonus, n: g.territories.length, entries: g.territories.filter((t) => gm.adjacency[t].some((x) => !inside.has(x))).length };
    });
    for (const a of effort) for (const b of effort) if (a.n >= b.n && a.entries >= b.entries) expect(a.bonus).toBeGreaterThanOrEqual(b.bonus);
  });
});
