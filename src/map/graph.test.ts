import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Atlas } from './atlas';
import { generateMap } from './generate';
import { buildAdjacency, isConnected } from './graph';

const atlas = JSON.parse(readFileSync('public/maps/atlas.json', 'utf8')) as Atlas;
const world = generateMap(atlas, { scope: { kind: 'world' }, size: 'huge' });

describe('mapa do mundo gerado (enorme)', () => {
  it('tem todos os territórios conectados', () => {
    expect(isConnected(world)).toBe(true);
  });

  it('não tem ligações duplicadas nem laços', () => {
    const keys = new Set<string>();
    for (const l of world.links) {
      expect(l.a).not.toBe(l.b);
      const k = l.a < l.b ? `${l.a}-${l.b}` : `${l.b}-${l.a}`;
      expect(keys.has(k)).toBe(false);
      keys.add(k);
    }
  });

  it('cada território pertence a um grupo e tem geometria', () => {
    const inGroups = new Set(world.groups.flatMap((g) => g.territories));
    for (const t of world.territories) {
      expect(inGroups.has(t.id)).toBe(true);
      expect(t.polys.length).toBeGreaterThan(0);
    }
  });

  it('tem nomes únicos', () => {
    const names = world.territories.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('tem rotas marítimas clássicas', () => {
    const adj = buildAdjacency(world);
    // Pelo país principal quando o território tem apelido (names.ts).
    const id = (name: string) => (world.territories.find((t) => t.name === name) ?? world.territories.find((t) => t.countries[0] === name))!.id;
    const linked = (a: string, b: string) => adj[id(a)].some((n) => n.id === id(b));
    expect(linked('Alasca', 'Sibéria')).toBe(true);
    expect(linked('Espanha', 'Marrocos')).toBe(true);
    expect(linked('Reino Unido', 'França')).toBe(true);
  });
});
