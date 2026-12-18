import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Atlas } from './atlas';
import { generateMap } from './generate';
import { chaikin, decodeArcs, simplifyLine, smoothTopology } from './smooth';

const atlas = JSON.parse(readFileSync('public/maps/atlas.json', 'utf8')) as Atlas;

const ringArea = (r: number[]) => {
  let s = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += (r[j] + r[i]) * (r[j + 1] - r[i + 1]);
  return Math.abs(s / 2);
};
const inRing = (x: number, y: number, r: number[]) => {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
  }
  return inside;
};

describe('suavização dos contornos', () => {
  it('linha aberta mantém as pontas; anel fechado continua fechado', () => {
    const line: [number, number][] = [[0, 0], [10, 0], [10, 10], [20, 10]];
    const open = chaikin(line, 2, false);
    expect(open[0]).toEqual([0, 0]);
    expect(open[open.length - 1]).toEqual([20, 10]);
    const ring: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
    const closed = chaikin(ring, 2, true);
    expect(closed[0]).toEqual(closed[closed.length - 1]);
    expect(closed.length).toBeGreaterThan(ring.length);
  });

  it('simplificação de anel minúsculo não degenera', () => {
    const tiny: [number, number][] = [[0, 0], [0.1, 0], [0.1, 0.1], [0.05, 0.12], [0, 0.1], [0, 0]];
    expect(simplifyLine(tiny, 5, true).length).toBeGreaterThanOrEqual(4);
  });

  it('arcos compartilhados mantêm as junções (sem buracos entre vizinhos)', () => {
    const before = decodeArcs(atlas.topology as never);
    for (const level of ['world', 'detail'] as const) {
      const after = smoothTopology(atlas.topology as never, level) as unknown as { arcs: number[][][] };
      expect(after.arcs.length).toBe(before.length);
      for (let i = 0; i < before.length; i++) {
        const a = before[i], b = after.arcs[i];
        const closed = a[0][0] === a[a.length - 1][0] && a[0][1] === a[a.length - 1][1];
        if (closed) continue;
        expect(Math.hypot(b[0][0] - a[0][0], b[0][1] - a[0][1])).toBeLessThan(0.02);
        expect(Math.hypot(b[b.length - 1][0] - a[a.length - 1][0], b[b.length - 1][1] - a[a.length - 1][1])).toBeLessThan(0.02);
      }
    }
  });

  it('a área de cada território continua proporcional à real (projeção de área igual)', () => {
    for (const config of [{ scope: { kind: 'world' as const }, size: 'medium' as const }, { scope: { kind: 'regions' as const, a3: 'BRA' }, size: 'medium' as const }]) {
      const map = generateMap(atlas, config);
      const drawn = map.territories.map((t) => t.polys.reduce((a, p) => a + ringArea(p.outer) - p.holes.reduce((h, r) => h + ringArea(r), 0), 0));
      const k = drawn.reduce((a, b) => a + b, 0) / map.territories.reduce((s, t) => s + t.areaKm2, 0);
      const total = drawn.reduce((a, b) => a + b, 0);
      map.territories.forEach((t, i) => {
        if (drawn[i] < total * 0.01) return; // territórios minúsculos variam mais
        expect(Math.abs(drawn[i] / (t.areaKm2 * k) - 1), t.name).toBeLessThan(0.1);
      });
    }
  });
});

describe('rotas marítimas', () => {
  it('não atravessam terra', () => {
    for (const config of [
      { scope: { kind: 'continents' as const, ids: ['Europe'] }, size: 'large' as const },
      { scope: { kind: 'world' as const }, size: 'huge' as const },
    ]) {
      const map = generateMap(atlas, config);
      for (const l of map.links) {
        if (l.type !== 'sea' || !l.pts || l.wrap) continue;
        const [[x1, y1], [x2, y2]] = l.pts;
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        const owner = map.territories.find((t) => t.polys.some((p) => inRing(mx, my, p.outer)));
        expect(owner, `${map.territories[l.a].name} – ${map.territories[l.b].name}`).toBeUndefined();
      }
    }
  });
});
