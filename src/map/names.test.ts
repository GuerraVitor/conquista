import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Atlas } from './atlas';
import { generateMap, type MapSize } from './generate';
import { countryNickname, regionNickname } from './names';

const atlas = JSON.parse(readFileSync('public/maps/atlas.json', 'utf8')) as Atlas;

describe('nomes dos territórios', () => {
  it('país sozinho mantém o nome; mistura ganha apelido', () => {
    expect(countryNickname('África do Sul', [['África do Sul', 0.96], ['Lesoto', 0.04]])).toBe('África do Sul');
    expect(countryNickname('África do Sul', [['África do Sul', 0.47], ['Namíbia', 0.31], ['Botsuana', 0.22]])).toBe('Grande África do Sul');
    expect(countryNickname('Butão', [['Butão', 0.5], ['Nepal', 0.5]])).toContain('Butão');
    expect(regionNickname('Bahia', 0.9)).toBe('Bahia');
    expect(regionNickname('Bahia', 0.4)).not.toBe('Bahia');
  });

  for (const size of ['small', 'medium', 'large', 'huge'] as MapSize[]) {
    it(`mundo ${size}: nomes únicos e curtos`, () => {
      const names = generateMap(atlas, { scope: { kind: 'world' }, size }).territories.map((t) => t.name);
      expect(new Set(names).size).toBe(names.length);
      for (const n of names) expect(n.length, n).toBeLessThanOrEqual(32);
    }, 30000);
  }
});
