import { describe, expect, it } from 'vitest';
import { BOARD } from './board';
import { NICKNAMES, withNicknames } from './boardNames';
import type { MapData } from './types';

const map = { territories: BOARD.map((b, id) => ({ id, name: b.name })) } as unknown as MapData;
const names = (seed?: number) => withNicknames(map, seed).territories.map((t) => t.name);

describe('apelidos do tabuleiro', () => {
  it('todo território tem variações, sem repetir nome no mapa', () => {
    expect(Object.keys(NICKNAMES).sort()).toEqual(BOARD.map((b) => b.name).sort());
    const all = Object.entries(NICKNAMES).flatMap(([k, v]) => [k, ...v]);
    expect(new Set(all).size).toBe(all.length);
    for (const n of all) expect(n.length, n).toBeLessThanOrEqual(25);
    for (const v of Object.values(NICKNAMES)) expect(v.length).toBeGreaterThanOrEqual(4);
  });

  it('a mesma partida tem sempre os mesmos nomes', () => {
    expect(names(1234)).toEqual(names(1234));
    expect(names(1234)).not.toEqual(names(1235));
    expect(names()).toEqual(BOARD.map((b) => b.name));
  });

  it('"e Cia" aparece no máximo uma vez por partida', () => {
    for (let s = 1; s < 400; s++) expect(names(s * 104729).filter((n) => n.endsWith(' e Cia')).length).toBeLessThanOrEqual(1);
  });

  it('toda variação aparece em alguma partida', () => {
    const seen = new Set<string>();
    for (let s = 1; s < 400; s++) for (const n of names(s * 104729)) seen.add(n);
    expect(seen.size).toBe(Object.values(NICKNAMES).reduce((a, v) => a + v.length + 1, 0));
  });
});
