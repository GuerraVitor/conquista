import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Atlas } from './atlas';
import { generateMap, type MapConfig } from './generate';
import { isConnected } from './graph';

const atlas = JSON.parse(readFileSync('public/maps/atlas.json', 'utf8')) as Atlas;

const CASES: [string, MapConfig][] = [
  ['tabuleiro', { scope: { kind: 'board' }, size: 'medium' }],
  ['mundo pequeno', { scope: { kind: 'world' }, size: 'small' }],
  ['mundo médio', { scope: { kind: 'world' }, size: 'medium' }],
  ['mundo enorme', { scope: { kind: 'world' }, size: 'huge' }],
  ['Américas', { scope: { kind: 'continents', ids: ['North America', 'South America'] }, size: 'medium' }],
  ['Europa', { scope: { kind: 'continents', ids: ['Europe'] }, size: 'medium' }],
  ['África', { scope: { kind: 'continents', ids: ['Africa'] }, size: 'large' }],
  ['Brasil + Argentina', { scope: { kind: 'countries', a3s: ['BRA', 'ARG'] }, size: 'medium' }],
  ['Brasil', { scope: { kind: 'regions', a3: 'BRA' }, size: 'medium' }],
  ['EUA', { scope: { kind: 'regions', a3: 'USA' }, size: 'large' }],
  ['Japão', { scope: { kind: 'regions', a3: 'JPN' }, size: 'medium' }],
  ['França', { scope: { kind: 'regions', a3: 'FRA' }, size: 'medium' }],
  ['México', { scope: { kind: 'regions', a3: 'MEX' }, size: 'small' }],
  ['Rússia', { scope: { kind: 'regions', a3: 'RUS' }, size: 'large' }],
  ['Nordeste + Sudeste', { scope: { kind: 'regions', a3: 'BRA', regions: ['Nordeste', 'Sudeste'] }, size: 'medium' }],
];

describe('generateMap', () => {
  for (const [label, config] of CASES) {
    it(label, () => {
      const t0 = performance.now();
      const map = generateMap(atlas, config);
      const ms = Math.round(performance.now() - t0);
      const n = map.territories.length;
      // Todo território tem forma, grupo, e o grafo é conexo.
      expect(n).toBeGreaterThanOrEqual(4);
      for (const t of map.territories) {
        expect(t.polys.length).toBeGreaterThan(0);
        expect(map.groups.some((g) => g.id === t.group)).toBe(true);
      }
      expect(isConnected(map)).toBe(true);
      expect(map.groups.length).toBeGreaterThanOrEqual(2);
      expect(map.territories.some((t) => t.special !== null)).toBe(true);
      // Determinístico.
      expect(JSON.stringify(generateMap(atlas, config).territories.map((t) => t.name))).toBe(JSON.stringify(map.territories.map((t) => t.name)));
      if (process.env.SHOW_MAPS) {
        console.log(`\n== ${label}: ${n} territórios, ${map.groups.length} grupos, ${ms} ms`);
        for (const g of map.groups) {
          console.log(`  ${g.name}: ${g.territories.map((t) => map.territories[t].name + (map.territories[t].special ? `(${map.territories[t].special})` : '')).join(', ')}`);
        }
      }
    }, 30000);
  }
});
