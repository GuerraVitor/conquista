import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildAdjacency, isConnected } from './graph';
import type { MapData } from './types';

const world: MapData = JSON.parse(readFileSync('public/maps/world.json', 'utf8'));

describe('mapa do mundo gerado', () => {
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

  it('tem rotas marítimas clássicas', () => {
    const adj = buildAdjacency(world);
    const id = (name: string) => world.territories.find((t) => t.name === name)!.id;
    const linked = (a: string, b: string) => adj[id(a)].some((n) => n.id === id(b));
    expect(linked('Alasca', 'Rússia')).toBe(true);
    expect(linked('Espanha', 'Argélia')).toBe(true);
  });
});
