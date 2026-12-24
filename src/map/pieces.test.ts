// O mapa de peças tem de ser o mesmo jogo do mapa geográfico: mesmos
// territórios, continentes, bônus e fronteiras. As fronteiras são conferidas
// pela geometria das peças, não pelos dados copiados.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toGameMap } from '../game/rules';
import type { Atlas } from './atlas';
import { generateMap, type MapConfig, type MapSize } from './generate';
import { applyPieces, fingerprint, pointInRing, type PieceSet } from './pieces';
import { BOARD_SCOPE, READY_SCOPES } from './readyMaps';

const atlas = JSON.parse(readFileSync('public/maps/atlas.json', 'utf8')) as Atlas;
const SIZES: MapSize[] = ['small', 'medium', 'large', 'huge'];
const file = (id: string) => `src/map/pieces/${id}.json`;

const configs: MapConfig[] = [{ scope: BOARD_SCOPE, size: 'medium' }, ...READY_SCOPES.flatMap((scope) => SIZES.map((size) => ({ scope, size })))];
const maps = configs.map((config) => ({ label: `${JSON.stringify(config.scope)} ${config.size}`, map: generateMap(atlas, config) }))
  .map((m) => ({ ...m, id: fingerprint(m.map) }));
const ready = maps.filter((m) => existsSync(file(m.id)));

it('o mapa do jogo tem encaixe pronto, e não sobram encaixes antigos', () => {
  expect(existsSync(file(maps[0].id))).toBe(true);
  const known = new Set(maps.map((m) => `${m.id}.json`));
  expect(readdirSync('src/map/pieces').filter((f) => !known.has(f))).toEqual([]);
});

describe.each(ready)('peças de $label', ({ map, id }) => {
  const set = JSON.parse(readFileSync(file(id), 'utf8')) as PieceSet;
  const pieces = applyPieces(map, set);

  it('mantém territórios, continentes, bônus e fronteiras', () => {
    expect(pieces.territories.map((t) => [t.name, t.group, t.special])).toEqual(map.territories.map((t) => [t.name, t.group, t.special]));
    expect(toGameMap(pieces)).toEqual(toGameMap(map));
  });

  // Triângulos da malha: cada um pertence a no máximo uma peça, e duas peças são
  // vizinhas quando têm triângulos lado a lado.
  const h = (set.side * Math.sqrt(3)) / 2;
  const boxes = set.pieces.map((p) => {
    const all = [...p.rings, ...(p.islands ?? [])];
    const xs = all.flatMap((r) => r.filter((_, i) => i % 2 === 0)), ys = all.flatMap((r) => r.filter((_, i) => i % 2 === 1));
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  });
  const inside = (t: number, x: number, y: number) => {
    const [x0, y0, x1, y1] = boxes[t];
    return x > x0 && x < x1 && y > y0 && y < y1 && [...set.pieces[t].rings, ...(set.pieces[t].islands ?? [])].filter((r) => pointInRing(x, y, r)).length % 2 === 1;
  };
  // Origem da malha: qualquer vértice serve.
  const [ox, oy] = set.pieces[0].rings[0];
  const X0 = Math.min(...boxes.map((b) => b[0])), X1 = Math.max(...boxes.map((b) => b[2]));
  const Y0 = Math.min(...boxes.map((b) => b[1])), Y1 = Math.max(...boxes.map((b) => b[3]));
  const owner = new Map<string, number>();
  let overlaps = 0;
  for (let r = Math.floor((Y0 - oy) / h) - 1; r <= (Y1 - oy) / h + 1; r++) {
    const shift = (r / 2) * set.side;
    for (let q = Math.floor((X0 - ox - shift) / set.side) - 1; q <= (X1 - ox - shift) / set.side + 1; q++) {
      // Triângulo 0: vértices (q,r) (q+1,r) (q,r+1). Triângulo 1: (q+1,r) (q+1,r+1) (q,r+1).
      for (const k of [0, 1]) {
        const x = ox + shift + (q + (k ? 1 : 0.5)) * set.side, y = oy + (r + (k ? 2 : 1) / 3) * h;
        const owners = set.pieces.map((_, t) => t).filter((t) => inside(t, x, y));
        if (owners.length > 1) overlaps++;
        if (owners.length) owner.set(`${q},${r},${k}`, owners[0]);
      }
    }
  }
  const touching = new Set<string>();
  const linked = set.pieces.map(() => new Map<string, string[]>());
  for (const [key, t] of owner) {
    const [q, r, k] = key.split(',').map(Number);
    const around = k === 0 ? [[q, r, 1], [q - 1, r, 1], [q, r - 1, 1]] : [[q, r, 0], [q + 1, r, 0], [q, r + 1, 0]];
    const same: string[] = [];
    for (const a of around) {
      const o = owner.get(a.join(','));
      if (o === undefined) continue;
      if (o === t) same.push(a.join(','));
      else touching.add(o < t ? `${o}-${t}` : `${t}-${o}`);
    }
    linked[t].set(key, same);
  }

  it('não sobrepõe peças', () => {
    expect(owner.size).toBeGreaterThan(set.pieces.length * 3);
    expect(overlaps).toBe(0);
  });

  it('peças se encostam exatamente quando são vizinhas por terra', () => {
    const land = map.links.filter((l) => l.type === 'land').map((l) => (l.a < l.b ? `${l.a}-${l.b}` : `${l.b}-${l.a}`));
    expect([...touching].sort()).toEqual(land.sort());
  });

  it('cada território tem um pedaço por ilha, com o número dentro do principal', () => {
    linked.forEach((cells, t) => {
      const seen = new Set<string>();
      let parts = 0;
      for (const first of cells.keys()) {
        if (seen.has(first)) continue;
        const before = seen.size, stack = [first];
        parts++;
        while (stack.length) {
          const c = stack.pop()!;
          if (seen.has(c)) continue;
          seen.add(c);
          stack.push(...cells.get(c)!);
        }
        // Ilha pequena demais só sujaria o mapa.
        expect(seen.size - before, map.territories[t].name).toBeGreaterThanOrEqual(6);
      }
      expect(parts, map.territories[t].name).toBe(1 + (set.pieces[t].islands?.length ?? 0));
      expect(pointInRing(...set.pieces[t].center, set.pieces[t].rings[0]), map.territories[t].name).toBe(true);
      expect(inside(t, ...set.pieces[t].center), map.territories[t].name).toBe(true);
    });
  });
});
