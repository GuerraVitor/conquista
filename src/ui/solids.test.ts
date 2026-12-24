import { describe, expect, it } from 'vitest';
import { apply, dot, SOLIDS, times, turn } from './solids';

describe.each([[6, 4], [8, 3], [10, 4], [12, 5]])('d%i', (sides, corners) => {
  const { faces } = SOLIDS[sides];

  it('tem uma face plana para cada número', () => {
    expect(faces).toHaveLength(sides);
    for (const f of faces) {
      expect(f.corners).toHaveLength(corners);
      for (const c of f.corners) expect(dot(c, f.normal)).toBeCloseTo(dot(f.center, f.normal), 6);
    }
    expect(new Set(faces.map((f) => f.normal.map((v) => v.toFixed(3)).join())).size).toBe(sides);
  });

  it('é fechado: cada aresta pertence a duas faces', () => {
    const count = new Map<string, number>();
    const key = (c: number[]) => c.map((v) => (v + 0).toFixed(3).replace('-0.000', '0.000')).join();
    for (const f of faces) f.corners.forEach((c, i) => {
      const e = [key(c), key(f.corners[(i + 1) % f.corners.length])].sort().join('|');
      count.set(e, (count.get(e) ?? 0) + 1);
    });
    expect([...count.values()].every((n) => n === 2)).toBe(true);
  });

  it('tem número de pé e não espelhado em toda face', () => {
    for (const f of faces) {
      expect(dot(f.up, f.normal)).toBeCloseTo(0, 6);
      expect(dot(f.right, f.normal)).toBeCloseTo(0, 6);
      // right, up e normal formam uma base direita.
      const m = times([f.right, f.up, f.normal], turn([0, 0, 1], 0));
      expect(apply(m, f.normal)[2]).toBeCloseTo(1, 6);
      const [r, u, n] = [f.right, f.up, f.normal];
      expect(r[0] * (u[1] * n[2] - u[2] * n[1]) - r[1] * (u[0] * n[2] - u[2] * n[0]) + r[2] * (u[0] * n[1] - u[1] * n[0])).toBeCloseTo(1, 6);
    }
  });
});
