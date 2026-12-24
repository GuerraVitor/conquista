// Gera um mapa jogável (MapData) a partir do atlas, para qualquer recorte e
// tamanho. Roda no navegador e é determinístico: a mesma configuração gera
// sempre o mesmo mapa (importante para salvar partidas e para o online).
import { feature, merge, mesh } from 'topojson-client';
import type { MultiPolygon, Polygon } from 'geojson';
import { CONTINENT_NAMES, SUBREGION_NAMES, type Atlas } from './atlas';
import { BOARD, BOARD_GROUPS, BOARD_ROUTES, boardShift, boardTerritoryOf } from './board';
import { CENTER_NAME, countryNickname, DIRECTION_NAMES, regionNickname } from './names';
import { smoothTopology, WORLD_LEVEL_MIN_KM2, type DetailLevel } from './smooth';
import type { Group, Link, MapData, Poly, Territory } from './types';

/** Atlas com a topologia suavizada para um nível de detalhe (em cache). */
const smoothCache = new WeakMap<Atlas, Map<DetailLevel, Atlas>>();
export function smoothedAtlas(atlas: Atlas, level: DetailLevel): Atlas {
  let byLevel = smoothCache.get(atlas);
  if (!byLevel) smoothCache.set(atlas, (byLevel = new Map()));
  let hit = byLevel.get(level);
  if (!hit) {
    hit = { ...atlas, topology: smoothTopology(atlas.topology as never, level) as Atlas['topology'] };
    byLevel.set(level, hit);
  }
  return hit;
}

export type MapScope =
  /** O tabuleiro atual do jogo, montado à mão (board.ts). */
  | { kind: 'board' }
  // Os recortes abaixo são gerados automaticamente. Estão fora da interface por
  // enquanto, guardados para mapas de outros formatos e tamanhos.
  | { kind: 'world' }
  | { kind: 'continents'; ids: string[] }
  | { kind: 'countries'; a3s: string[] }
  | { kind: 'regions'; a3: string; regions?: string[] };

export type MapSize = 'small' | 'medium' | 'large' | 'huge';

export interface MapConfig {
  scope: MapScope;
  size: MapSize;
}

export const SIZE_LABELS: Record<MapSize, string> = { small: 'Pequeno', medium: 'Médio', large: 'Grande', huge: 'Enorme' };
const SIZE_TARGETS: Record<MapSize, number> = { small: 24, medium: 48, large: 72, huge: 100 };

const MICRO_KM2 = 3000; // países menores que isso são absorvidos por um vizinho
const ISOLATED_DROP_KM2 = 50000; // ilhas isoladas menores que isso somem
const SEA_ROUTE_KM = 500;
const SPECIAL_SHARE = 0.25;

// ---- Seleção -----------------------------------------------------------------

export function selectUnits(atlas: Atlas, scope: MapScope): number[] {
  const all = atlas.units.map((_, i) => i);
  switch (scope.kind) {
    case 'board': return all.filter((u) => boardTerritoryOf(atlas.units[u]) >= 0);
    case 'world':
      return all;
    case 'continents': {
      const set = new Set(scope.ids);
      return all.filter((i) => set.has(atlas.units[i].continent));
    }
    case 'countries': {
      const set = new Set(scope.a3s);
      return all.filter((i) => set.has(atlas.units[i].a3));
    }
    case 'regions': {
      const inCountry = all.filter((i) => atlas.units[i].a3 === scope.a3);
      const main = inCountry.filter((i) => !atlas.units[i].detached);
      if (!scope.regions || scope.regions.length === 0) return main;
      const set = new Set(scope.regions);
      return main.filter((i) => set.has(atlas.units[i].region));
    }
  }
}

/** Número de territórios para um recorte e tamanho (limitado pelas unidades disponíveis). */
export function targetCount(atlas: Atlas, config: MapConfig): number {
  if (config.scope.kind === 'board') return BOARD.length;
  const n = usableUnits(atlas, selectUnits(atlas, config.scope)).length;
  return Math.max(Math.min(n, 4), Math.min(n, SIZE_TARGETS[config.size]));
}

/** Remove ilhas pequenas sem nenhuma ligação dentro do recorte. */
function usableUnits(atlas: Atlas, units: number[]): number[] {
  const set = new Set(units);
  return units.filter((u) => {
    if (units.length === 1) return true;
    const linked = atlas.land[u].some((n) => set.has(n)) || atlas.near[u].some(([n]) => set.has(n));
    return linked || atlas.units[u].area >= ISOLATED_DROP_KM2;
  });
}

// ---- Agrupamento (fusão gulosa) ----------------------------------------------

interface Cluster {
  id: number;
  units: number[];
  area: number;
  /** Peso para a fase entre países: soma de área/√(área do país). */
  weight: number;
  /** Área por país dentro do cluster. */
  byA3: Map<string, number>;
  land: Set<number>;
  sea: Map<number, number>;
  version: number;
}

const dominant = (m: Map<string, number>) => [...m].reduce((a, b) => (b[1] > a[1] ? b : a))[0];

class Heap<T> {
  private items: { k: number; v: T }[] = [];
  push(k: number, v: T) {
    const a = this.items;
    a.push({ k, v });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].k <= a[i].k) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): { k: number; v: T } | undefined {
    const a = this.items;
    if (a.length === 0) return undefined;
    const top = a[0];
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l].k < a[m].k) m = l;
        if (r < a.length && a[r].k < a[m].k) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

type CostFn = (a: Cluster, b: Cluster, seaKm: number | null) => number | null;

/** Funde pares de clusters vizinhos, sempre o de menor custo, até chegar a `target`. */
function agglomerate(clusters: Map<number, Cluster>, target: number, cost: CostFn) {
  const heap = new Heap<{ a: number; b: number; va: number; vb: number }>();
  const pushPair = (a: Cluster, b: Cluster) => {
    const c = cost(a, b, a.land.has(b.id) ? null : a.sea.get(b.id) ?? null);
    if (c !== null) heap.push(c, { a: a.id, b: b.id, va: a.version, vb: b.version });
  };
  for (const c of clusters.values()) {
    for (const n of c.land) if (n > c.id) pushPair(c, clusters.get(n)!);
    for (const n of c.sea.keys()) if (n > c.id) pushPair(c, clusters.get(n)!);
  }
  while (clusters.size > target) {
    const top = heap.pop();
    if (!top) break;
    const { a, b, va, vb } = top.v;
    const A = clusters.get(a), B = clusters.get(b);
    if (!A || !B || A.version !== va || B.version !== vb) continue;
    mergeInto(clusters, A, B);
    for (const n of A.land) pushPair(A, clusters.get(n)!);
    for (const n of A.sea.keys()) pushPair(A, clusters.get(n)!);
  }
}

/** B entra em A (A herda unidades, área, vizinhos). */
function mergeInto(clusters: Map<number, Cluster>, A: Cluster, B: Cluster) {
  const a = A.id, b = B.id;
  A.units.push(...B.units);
  A.area += B.area;
  A.weight += B.weight;
  for (const [k, v] of B.byA3) A.byA3.set(k, (A.byA3.get(k) ?? 0) + v);
  for (const n of B.land) {
    if (n === a) continue;
    A.land.add(n);
    const N = clusters.get(n)!;
    N.land.delete(b);
    N.land.add(a);
    N.sea.delete(a);
  }
  for (const [n, d] of B.sea) {
    if (n === a) continue;
    const N = clusters.get(n)!;
    N.sea.delete(b);
    if (A.land.has(n)) continue;
    const cur = A.sea.get(n);
    if (cur === undefined || d < cur) { A.sea.set(n, d); N.sea.set(a, d); }
  }
  A.land.delete(b);
  A.sea.delete(b);
  for (const n of A.land) A.sea.delete(n);
  A.version++;
  clusters.delete(b);
}

/**
 * Absorve clusters pequenos demais num vizinho: ilhas abaixo de `islandMin`
 * e qualquer cluster abaixo de `anyMin` (em peso). O vizinho preferido é,
 * nesta ordem: mesmo país, mesma sub-região, mesmo continente, por terra, mais perto.
 */
function absorbSmall(clusters: Map<number, Cluster>, islandMin: number, anyMin: number, rank: (a: Cluster, b: Cluster) => number) {
  for (;;) {
    let small: Cluster | null = null;
    for (const c of clusters.values()) {
      const limit = c.land.size === 0 ? islandMin : anyMin;
      if (c.weight < limit && (c.land.size || c.sea.size) && (!small || c.weight < small.weight || (c.weight === small.weight && c.id < small.id))) small = c;
    }
    if (!small || clusters.size <= 2) return;
    let best: { c: Cluster; score: number } | null = null;
    const consider = (n: number, km: number) => {
      const N = clusters.get(n)!;
      const score = rank(small!, N) * 1e6 + km * 10 + N.weight / 1e6;
      if (!best || score < best.score) best = { c: N, score };
    };
    for (const n of small.land) consider(n, 0);
    for (const [n, d] of small.sea) consider(n, d);
    if (!best) return;
    mergeInto(clusters, (best as { c: Cluster }).c, small);
  }
}

// ---- Geometria -----------------------------------------------------------------

function ringArea(r: number[]): number {
  let s = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += (r[j] + r[i]) * (r[j + 1] - r[i + 1]);
  return Math.abs(s / 2);
}

function pointInRing(x: number, y: number, r: number[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Converte o resultado de topojson.merge em polígonos (1º anel = contorno, demais = buracos). */
function toPolys(geom: MultiPolygon | Polygon): Poly[] {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  const flatten = (ring: number[][]) => {
    const flat: number[] = [];
    for (const [x, y] of ring) {
      const n = flat.length;
      if (n >= 2 && Math.abs(flat[n - 2] - x) < 0.4 && Math.abs(flat[n - 1] - y) < 0.4) continue;
      flat.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10);
    }
    return flat.length >= 8 ? flat : null;
  };
  const out: Poly[] = [];
  for (const [outer, ...holes] of polys) {
    const o = flatten(outer);
    if (!o) continue;
    out.push({ outer: o, holes: holes.map(flatten).filter((h): h is number[] => h !== null) });
  }
  return out.sort((a, b) => ringArea(b.outer) - ringArea(a.outer));
}

const polyArea = (polys: Poly[]) => polys.reduce((s, p) => s + ringArea(p.outer) - p.holes.reduce((h, r) => h + ringArea(r), 0), 0);

/** Polígonos de cada unidade do atlas (em cache). */
const unitPolyCache = new WeakMap<Atlas, Map<number, { polys: Poly[]; area: number }>>();
function unitPolys(atlas: Atlas, u: number) {
  let cache = unitPolyCache.get(atlas);
  if (!cache) unitPolyCache.set(atlas, (cache = new Map()));
  let hit = cache.get(u);
  if (!hit) {
    const f = feature(atlas.topology, atlas.topology.objects.units.geometries[u] as never) as unknown as { geometry: MultiPolygon };
    const polys = toPolys(f.geometry);
    hit = { polys, area: polyArea(polys) };
    cache.set(u, hit);
  }
  return hit;
}

/**
 * União das unidades num só desenho. Algumas províncias têm geometria
 * imperfeita depois da simplificação (buraco encostando no contorno) e a união
 * sai errada; nesses casos (área diferente da soma) usamos as unidades soltas.
 */
function unionPolys(atlas: Atlas, units: number[]): Poly[] {
  const merged = toPolys(merge(atlas.topology, units.map((u) => atlas.topology.objects.units.geometries[u]) as never));
  const expected = units.reduce((s, u) => s + unitPolys(atlas, u).area, 0);
  if (Math.abs(polyArea(merged) - expected) <= expected * 0.02) return merged;
  return units.flatMap((u) => unitPolys(atlas, u).polys).sort((a, b) => ringArea(b.outer) - ringArea(a.outer));
}

/**
 * Linhas (achatadas) da topologia entre as unidades a e b para as quais
 * `keep(a, b)` é verdadeiro. No litoral, a === b.
 */
function borderLines(atlas: Atlas, keep: (a: number, b: number) => boolean): number[][] {
  const geoms = atlas.topology.objects.units.geometries;
  const index = new Map(geoms.map((g, i) => [g, i]));
  const m = mesh(atlas.topology, atlas.topology.objects.units, (a, b) => keep(index.get(a)!, index.get(b)!));
  return m.coordinates.map((line) => line.flatMap(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]));
}

/** Ponto bem dentro do polígono (aproximação do "polo de inacessibilidade"). */
function labelPoint(p: Poly): [number, number] {
  const r = p.outer;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < r.length; i += 2) {
    x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]);
    y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]);
  }
  const inside = (x: number, y: number) => pointInRing(x, y, r) && !p.holes.some((h) => pointInRing(x, y, h));
  const edgeDist = (x: number, y: number) => {
    let best = Infinity;
    const check = (ring: number[]) => {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const ax = ring[j], ay = ring[j + 1], bx = ring[i], by = ring[i + 1];
        const dx = bx - ax, dy = by - ay;
        const t = dx || dy ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))) : 0;
        best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
      }
    };
    check(r);
    p.holes.forEach(check);
    return best;
  };
  let best: [number, number] = [(x0 + x1) / 2, (y0 + y1) / 2];
  let bestD = inside(best[0], best[1]) ? edgeDist(best[0], best[1]) : -1;
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    for (let j = 0; j <= steps; j++) {
      const x = x0 + ((x1 - x0) * i) / steps, y = y0 + ((y1 - y0) * j) / steps;
      if (!inside(x, y)) continue;
      const d = edgeDist(x, y);
      if (d > bestD) { bestD = d; best = [x, y]; }
    }
  }
  return [Math.round(best[0]), Math.round(best[1])];
}

function bbox(polys: Poly[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) {
    for (let i = 0; i < p.outer.length; i += 2) {
      x0 = Math.min(x0, p.outer[i]); x1 = Math.max(x1, p.outer[i]);
      y0 = Math.min(y0, p.outer[i + 1]); y1 = Math.max(y1, p.outer[i + 1]);
    }
  }
  return [x0, y0, x1, y1];
}

/** Amostras de borda (px) de um território, para medir distâncias por mar. */
function borderSamples(polys: Poly[], step: number): number[] {
  const out: number[] = [];
  for (const p of polys) {
    const r = p.outer;
    let lx = Infinity, ly = Infinity;
    for (let i = 0; i < r.length; i += 2) {
      if (Math.hypot(r[i] - lx, r[i + 1] - ly) >= step) { out.push(r[i], r[i + 1]); lx = r[i]; ly = r[i + 1]; }
    }
  }
  return out;
}

/** Quantas unidades usam cada arco (1 = litoral), em cache por topologia. */
const arcUseCache = new WeakMap<object, Uint8Array>();
function arcUse(geo: Atlas): Uint8Array {
  let hit = arcUseCache.get(geo.topology);
  if (!hit) {
    const use = new Uint8Array(geo.topology.arcs.length);
    const walk = (a: unknown) => {
      if (typeof a === 'number') { const i = a < 0 ? ~a : a; use[i] = Math.min(255, use[i] + 1); } else if (Array.isArray(a)) a.forEach(walk);
    };
    for (const g of geo.topology.objects.units.geometries) walk((g as { arcs?: unknown }).arcs);
    arcUseCache.set(geo.topology, (hit = use));
  }
  return hit;
}

/** Amostras só do litoral das unidades (rotas marítimas partem da costa). */
function coastSamples(geo: Atlas, units: number[], step: number): number[] {
  const use = arcUse(geo);
  const arcs = geo.topology.arcs as unknown as number[][][];
  const out: number[] = [];
  const seen = new Set<number>();
  const walk = (a: unknown) => {
    if (Array.isArray(a)) { a.forEach(walk); return; }
    if (typeof a !== 'number') return;
    const i = a < 0 ? ~a : a;
    if (use[i] !== 1 || seen.has(i)) return;
    seen.add(i);
    let lx = Infinity, ly = Infinity;
    for (const [x, y] of arcs[i]) {
      if (Math.hypot(x - lx, y - ly) >= step) { out.push(x, y); lx = x; ly = y; }
    }
  };
  for (const u of units) walk((geo.topology.objects.units.geometries[u] as { arcs?: unknown }).arcs);
  return out;
}

// ---- Geração -----------------------------------------------------------------

export function generateMap(atlas: Atlas, config: MapConfig): MapData {
  const units = usableUnits(atlas, selectUnits(atlas, config.scope));
  if (units.length === 0) throw new Error('recorte vazio');
  const inScope = new Set(units);
  const target = targetCount(atlas, config);
  const U = atlas.units;
  // Recortes grandes usam contornos mais simples.
  const level: DetailLevel = units.reduce((s, u) => s + U[u].area, 0) > WORLD_LEVEL_MIN_KM2 ? 'world' : 'detail';
  const geo = smoothedAtlas(atlas, level);

  // País "efetivo" de cada unidade: microestados passam a contar como o vizinho.
  const countryArea = new Map<string, number>();
  for (const u of units) countryArea.set(U[u].a3, (countryArea.get(U[u].a3) ?? 0) + U[u].area);
  const effA3 = new Map<number, string>();
  for (const u of units) {
    let a3 = U[u].a3;
    if (countryArea.get(a3)! < MICRO_KM2 && countryArea.size > 1) {
      const host = [...atlas.land[u].map((n) => [n, 0] as [number, number]), ...atlas.near[u]]
        .find(([n]) => inScope.has(n) && U[n].a3 !== a3 && countryArea.get(U[n].a3)! >= MICRO_KM2);
      if (host) a3 = U[host[0]].a3;
    }
    effA3.set(u, a3);
  }
  const effArea = new Map<string, number>();
  for (const u of units) effArea.set(effA3.get(u)!, (effArea.get(effA3.get(u)!) ?? 0) + U[u].area);
  // Chave país|parte: "USA|" é o território principal, "USA|Alasca" uma parte separada.
  const keyOf = (u: number) => `${effA3.get(u)}|${effA3.get(u) === U[u].a3 ? U[u].part : ''}`;

  const clusters = new Map<number, Cluster>();
  for (const u of units) {
    const a3 = effA3.get(u)!;
    clusters.set(u, {
      id: u,
      units: [u],
      area: U[u].area,
      weight: U[u].area / Math.sqrt(effArea.get(a3)!),
      byA3: new Map([[keyOf(u), U[u].area]]),
      land: new Set(atlas.land[u].filter((n) => n !== u && inScope.has(n))),
      sea: new Map(atlas.near[u].filter(([n]) => inScope.has(n)).map(([n, d]) => [n, d])),
      version: 0,
    });
  }
  // Mantém as listas de mar simétricas (o atlas guarda só os K mais próximos).
  for (const c of clusters.values()) for (const [n, d] of c.sea) clusters.get(n)!.sea.set(c.id, d);
  for (const c of clusters.values()) for (const n of c.land) c.sea.delete(n);

  const seaFactor = (km: number | null) => (km === null ? 1 : 1.5 + km / 250);
  const attr = (c: Cluster) => {
    const biggest = c.units.reduce((x, y) => (U[y].area > U[x].area ? y : x));
    return { key: dominant(c.byA3), sub: U[biggest].subregion, cont: U[biggest].continent };
  };
  const a3Of = (key: string) => key.slice(0, key.indexOf('|'));

  const board = config.scope.kind === 'board';
  if (board) assignBoard(clusters, atlas);
  else {
  // Fase 0: ilhas e unidades minúsculas entram num vizinho (de preferência do mesmo país).
  const avgWeight = [...clusters.values()].reduce((s, c) => s + c.weight, 0) / target;
  absorbSmall(clusters, avgWeight * 0.3, avgWeight * 0.04, (a, b) => {
    const A = attr(a), B = attr(b);
    return A.key === B.key ? 0 : a3Of(A.key) === a3Of(B.key) ? 1 : A.sub === B.sub ? 2 : A.cont === B.cont ? 3 : 4;
  });

  // Fase 1: dentro de cada país (ou parte separada), pedaços de área parecida.
  agglomerate(clusters, target, (a, b, km) => {
    if (dominant(a.byA3) !== dominant(b.byA3)) return null;
    return (a.area + b.area) * seaFactor(km);
  });

  // Fase 2: entre países, preferindo a mesma sub-região e o mesmo continente.
  agglomerate(clusters, target, (a, b, km) => {
    const A = attr(a), B = attr(b);
    const penalty = A.sub === B.sub ? 1 : A.cont === B.cont ? 4 : 60;
    return (a.weight + b.weight) * penalty * seaFactor(km);
  });
  }

  // ---- Territórios ---------------------------------------------------------
  // Área de cada país|parte no recorte (para saber se um território tem o país inteiro).
  const realKey = (u: number) => `${U[u].a3}|${U[u].part}`;
  const keyArea = new Map<string, number>();
  for (const u of units) keyArea.set(realKey(u), (keyArea.get(realKey(u)) ?? 0) + U[u].area);

  const list = [...clusters.values()].sort((a, b) => a.units[0] - b.units[0]);
  // Quando um país é dividido, o maior pedaço (com ao menos 40% dele) leva o nome do país.
  const bestPiece = new Map<string, { c: Cluster; area: number }>();
  for (const c of list) {
    const local = new Map<string, number>();
    for (const u of c.units) local.set(realKey(u), (local.get(realKey(u)) ?? 0) + U[u].area);
    for (const [k, area] of local) {
      const cur = bestPiece.get(k);
      if (!cur || area > cur.area) bestPiece.set(k, { c, area });
    }
  }
  const territories: Territory[] = [];
  const unitTerritory = new Map<number, number>();
  const weights: number[] = [];
  const countryName = (a3: string) => atlas.countries[a3]?.name ?? a3;
  for (const c of list) {
    const polys = unionPolys(geo, c.units);
    if (polys.length === 0) continue;
    const id = territories.length;
    for (const u of c.units) unitTerritory.set(u, id);
    // Nome: o maior país (ou parte, ex.: "Alasca") se estiver inteiro aqui;
    // senão, o maior estado dele.
    const realByA3 = new Map<string, number>();
    const byKey = new Map<string, number>();
    for (const u of c.units) {
      realByA3.set(U[u].a3, (realByA3.get(U[u].a3) ?? 0) + U[u].area);
      byKey.set(realKey(u), (byKey.get(realKey(u)) ?? 0) + U[u].area);
    }
    const ranked = [...realByA3].sort((a, b) => b[1] - a[1]);
    const [topKey, topArea] = [...byKey].sort((a, b) => b[1] - a[1])[0];
    const [topA3, topPart] = topKey.split('|');
    const whole = topArea >= keyArea.get(topKey)! * 0.97
      || (bestPiece.get(topKey)!.c === c && topArea >= keyArea.get(topKey)! * 0.4);
    const biggestUnit = c.units.filter((u) => realKey(u) === topKey).reduce((x, y) => (U[y].area > U[x].area ? y : x));
    // Territórios que juntam vários países ou estados ganham um apelido (names.ts).
    const area = ranked.reduce((s, [, a]) => s + a, 0);
    const name = board ? BOARD[boardTerritoryOf(U[c.units[0]])].name : whole && config.scope.kind !== 'regions'
      ? topPart || countryNickname(countryName(topA3), ranked.map(([a3, a]) => [countryName(a3), a / area]))
      : regionNickname(U[biggestUnit].name, U[biggestUnit].area / area);
    const largestPoly = polys.reduce((a, b) => (ringArea(b.outer) > ringArea(a.outer) ? b : a));
    territories.push({
      id,
      name,
      group: '',
      countries: ranked.map(([a3]) => countryName(a3)),
      areaKm2: Math.round(c.area),
      label: labelPoint(largestPoly),
      polys,
      special: null,
    });
    weights.push(c.units.reduce((s, u) => s + U[u].weight, 0));
    // Guarda o estado de referência para nomes repetidos.
    (territories[id] as Territory & { _country?: string }) ._country = countryName(topA3);
  }
  // Nomes repetidos (ex.: "Distrito Federal" no Brasil e no México) ganham o país.
  const count = new Map<string, number>();
  for (const t of territories) count.set(t.name, (count.get(t.name) ?? 0) + 1);
  for (const t of territories as (Territory & { _country?: string })[]) {
    if (count.get(t.name)! > 1) t.name = `${t.name} (${t._country})`;
    delete t._country;
  }

  // ---- Ligações --------------------------------------------------------------
  const links: Link[] = [];
  const linkSet = new Set<string>();
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const addLink = (l: Link) => {
    const k = key(l.a, l.b);
    if (l.a === l.b || linkSet.has(k)) return;
    linkSet.add(k);
    links.push(l);
  };
  for (const u of units) {
    const a = unitTerritory.get(u);
    if (a === undefined) continue;
    for (const n of atlas.land[u]) {
      const b = unitTerritory.get(n);
      if (b !== undefined && b !== a) addLink({ a, b, type: 'land' });
    }
  }

  const W = atlas.width;
  const pxPerKm = W / 40075;
  // Rotas marítimas: até 500 km, ou menos quando os territórios são pequenos (ex.: Japão).
  const avgKm = Math.sqrt(territories.reduce((s, t) => s + t.areaKm2, 0) / territories.length);
  const seaPx = Math.max(60, Math.min(SEA_ROUTE_KM, avgKm)) * pxPerKm;
  const boxes = territories.map((t) => bbox(t.polys));
  // Amostras do litoral, espaçadas conforme o alcance das rotas (precisão ~1/6 dele).
  // Para garantir a conexão de tudo, há também as amostras de toda a borda.
  const step = Math.max(3, seaPx / 6);
  const unitsOf = territories.map(() => [] as number[]);
  for (const [u, t] of unitTerritory) unitsOf[t].push(u);
  const coast = unitsOf.map((us) => coastSamples(geo, us, step));
  const whole = territories.map((t) => borderSamples(t.polys, step));
  let samples = coast;
  /** Rota que passa por cima de terra (de algum território do recorte). */
  const crossesLand = (pa: [number, number], pb: [number, number]) => {
    for (const k of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      const x = pa[0] + (pb[0] - pa[0]) * k, y = pa[1] + (pb[1] - pa[1]) * k;
      for (let t = 0; t < territories.length; t++) {
        const [x0, y0, x1, y1] = boxes[t];
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        if (territories[t].polys.some((p) => pointInRing(x, y, p.outer) && !p.holes.some((h) => pointInRing(x, y, h)))) return true;
      }
    }
    return false;
  };
  // Enquadramento: a maior parte de cada território (ilhas distantes não esticam o mapa).
  const bounds = territories.map((t) => bbox([t.polys[0]]))
    .reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
  const wraps = bounds[2] - bounds[0] > W * 0.9;

  /** Menor distância entre bordas de dois territórios (com volta ao mundo se for o caso). */
  const closest = (i: number, j: number, limit: number) => {
    let best = { d: Infinity, pa: [0, 0] as [number, number], pb: [0, 0] as [number, number], wrap: false };
    const offsets = wraps ? [0, W, -W] : [0];
    for (const off of offsets) {
      const [ax0, ay0, ax1, ay1] = boxes[i];
      const [bx0, by0, bx1, by1] = boxes[j];
      const gapX = Math.max(0, bx0 + off - ax1, ax0 - (bx1 + off));
      const gapY = Math.max(0, by0 - ay1, ay0 - by1);
      const reach = Math.min(limit, best.d);
      if (Math.hypot(gapX, gapY) > reach) continue;
      // Só os pontos de cada lado que estão perto da caixa do outro território.
      const near = (S: number[], [x0, y0, x1, y1]: number[], dx: number) => {
        const out: number[] = [];
        for (let p = 0; p < S.length; p += 2) {
          const x = S[p] + dx, y = S[p + 1];
          if (x >= x0 - reach && x <= x1 + reach && y >= y0 - reach && y <= y1 + reach) out.push(S[p], S[p + 1]);
        }
        return out;
      };
      const A = near(samples[i], [bx0 + off, by0, bx1 + off, by1], 0);
      const B = near(samples[j], [ax0, ay0, ax1, ay1], off);
      for (let p = 0; p < A.length; p += 2) {
        for (let q = 0; q < B.length; q += 2) {
          const d = Math.hypot(A[p] - (B[q] + off), A[p + 1] - B[q + 1]);
          if (d < best.d) best = { d, pa: [A[p], A[p + 1]], pb: [B[q], B[q + 1]], wrap: off !== 0 };
        }
      }
    }
    return best;
  };
  if (board) {
    const id = (name: string) => territories.findIndex((t) => t.name === name);
    for (const { a, b, wrap } of BOARD_ROUTES) {
      const i = Math.min(id(a), id(b)), j = Math.max(id(a), id(b));
      addLink({ a: i, b: j, type: 'sea', pts: [territories[i].label, territories[j].label], ...(wrap ? { wrap } : {}) });
    }
  }
  for (let i = 0; i < territories.length && !board; i++) {
    for (let j = i + 1; j < territories.length; j++) {
      if (linkSet.has(key(i, j))) continue;
      const c = closest(i, j, seaPx);
      if (c.d > seaPx) continue;
      if (!c.wrap && crossesLand(c.pa, c.pb)) continue;
      addLink({ a: i, b: j, type: 'sea', pts: [c.pa, c.pb], ...(c.wrap ? { wrap: true } : {}) });
    }
  }
  // Garante que todos os territórios se alcançam: liga componentes pela rota mais curta
  // (pelo litoral se der; senão, por qualquer ponto da borda).
  for (;;) {
    const comp = components(territories.length, links);
    const nComp = Math.max(...comp) + 1;
    if (nComp <= 1) break;
    let best = null as { i: number; j: number; c: ReturnType<typeof closest> } | null;
    for (const s of [coast, whole]) {
      samples = s;
      for (let i = 0; i < territories.length; i++) {
        if (comp[i] !== 0) continue;
        for (let j = 0; j < territories.length; j++) {
          if (comp[j] === 0) continue;
          const c = closest(i, j, best ? best.c.d : Infinity);
          if (Number.isFinite(c.d) && (!best || c.d < best.c.d)) best = { i, j, c };
        }
      }
      if (best) break;
    }
    samples = coast;
    if (!best) break;
    addLink({ a: best.i, b: best.j, type: 'sea', pts: [best.c.pa, best.c.pb], ...(best.c.wrap ? { wrap: true } : {}) });
  }

  // ---- Grupos (bônus) ------------------------------------------------------
  const { groups, noun: groupNoun } = board ? boardGroups(territories) : buildGroups(atlas, territories, list.filter((c) => unitTerritory.has(c.units[0])), links, config);
  for (const g of groups) for (const t of g.territories) territories[t].group = g.id;

  // Linhas direto da topologia, conforme o território de cada lado (no litoral, a === b).
  const terrOf = (u: number) => unitTerritory.get(u);
  const groupOf = (u: number) => territories[terrOf(u)!].group;
  const inland = (a: number, b: number) => terrOf(a) !== undefined && terrOf(b) !== undefined && terrOf(a) !== terrOf(b);
  const borders = borderLines(geo, (a, b) => inland(a, b) && groupOf(a) === groupOf(b));
  const divides = borderLines(geo, (a, b) => inland(a, b) && groupOf(a) !== groupOf(b));
  // Litoral, ou limite do recorte (só um dos lados está no mapa).
  const coastline = borderLines(geo, (a, b) => (a === b ? terrOf(a) !== undefined : (terrOf(a) === undefined) !== (terrOf(b) === undefined)));
  for (const g of groups) {
    // Rótulo: no território mais perto do centro do grupo (ponderado pela área).
    let cx = 0, cy = 0, total = 0;
    for (const t of g.territories) {
      const w = territories[t].areaKm2;
      cx += territories[t].label[0] * w; cy += territories[t].label[1] * w; total += w;
    }
    cx /= total; cy /= total;
    const host = g.territories.reduce((a, b) =>
      Math.hypot(territories[b].label[0] - cx, territories[b].label[1] - cy) < Math.hypot(territories[a].label[0] - cx, territories[a].label[1] - cy) ? b : a);
    g.label = territories[host].label;
  }

  // ---- Territórios especiais -------------------------------------------------
  const specials: number[] = [];
  for (const g of groups) {
    const want = Math.max(1, Math.round(g.territories.length * SPECIAL_SHARE));
    specials.push(...g.territories.slice().sort((a, b) => weights[b] - weights[a] || a - b).slice(0, want));
  }
  specials.sort((a, b) => weights[b] - weights[a] || a - b);
  specials.forEach((t, i) => { territories[t].special = i % 2 ? 'def' : 'atk'; });
  if (board) for (const t of territories) t.special = BOARD.find((b) => b.name === t.name)!.special ?? null;

  if (board) {
    // Aproxima os continentes. Fronteiras por terra ficam sempre no mesmo bloco ou bem perto.
    const move = (ring: number[], [dx, dy]: [number, number]) => ring.map((v, i) => v + (i % 2 ? dy : dx));
    const at = territories.map((t) => t.label);
    for (const t of territories) {
      const d = boardShift(t.name);
      t.polys = t.polys.map((p) => ({ outer: move(p.outer, d), holes: p.holes.map((h) => move(h, d)) }));
      t.label = [t.label[0] + d[0], t.label[1] + d[1]];
    }
    for (const g of groups) g.label = territories[at.indexOf(g.label)].label;
    for (const l of links) if (l.type === 'sea') l.pts = [territories[l.a].label, territories[l.b].label];
    const moved = territories.map((t) => bbox([t.polys[0]]));
    [0, 1].forEach((k) => { bounds[k] = Math.min(...moved.map((b) => b[k])); bounds[k + 2] = Math.max(...moved.map((b) => b[k + 2])); });
    // As linhas da topologia ficaram no lugar antigo, e as peças não usam.
    borders.length = divides.length = coastline.length = 0;
  }

  const margin = Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]) * 0.03;
  return {
    version: 2,
    width: atlas.width,
    height: atlas.height,
    detail: level === 'detail',
    bounds: [bounds[0] - margin, bounds[1] - margin, bounds[2] + margin, bounds[3] + margin],
    groupNoun,
    groups,
    territories,
    links,
    borders,
    divides,
    coastline,
  };
}

/** Junta as unidades do atlas nos territórios do tabuleiro. */
function assignBoard(clusters: Map<number, Cluster>, atlas: Atlas) {
  const byTerritory = new Map<number, Cluster>();
  for (const c of [...clusters.values()].sort((a, b) => a.id - b.id)) {
    const t = boardTerritoryOf(atlas.units[c.id]);
    const host = byTerritory.get(t);
    if (!host) { byTerritory.set(t, c); continue; }
    host.units.push(...c.units);
    host.area += c.area;
    for (const [k, a] of c.byA3) host.byA3.set(k, (host.byA3.get(k) ?? 0) + a);
    clusters.delete(c.id);
  }
}

function boardGroups(territories: Territory[]): { groups: Group[]; noun: string } {
  const groupOf = new Map(BOARD.map((b) => [b.name, b.group]));
  return {
    noun: 'continente',
    groups: BOARD_GROUPS.map((g) => ({ ...g, territories: territories.filter((t) => groupOf.get(t.name) === g.id).map((t) => t.id), label: [0, 0] as [number, number] })),
  };
}

function components(n: number, links: Link[]): number[] {
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const l of links) { adj[l.a].push(l.b); adj[l.b].push(l.a); }
  const comp = new Array<number>(n).fill(-1);
  let c = 0;
  for (let s = 0; s < n; s++) {
    if (comp[s] !== -1) continue;
    const stack = [s];
    comp[s] = c;
    while (stack.length) {
      const x = stack.pop()!;
      for (const y of adj[x]) if (comp[y] === -1) { comp[y] = c; stack.push(y); }
    }
    c++;
  }
  return comp;
}

/**
 * Escolhe o agrupamento dos bônus: o nível mais amplo que dê de 3 a 9 grupos
 * (continente, sub-região, país, região do país). Se nenhum servir, agrupa
 * os territórios por proximidade.
 */
function buildGroups(atlas: Atlas, territories: Territory[], clusters: Cluster[], links: Link[], config: MapConfig): { groups: Group[]; noun: string } {
  const U = atlas.units;
  const n = territories.length;
  const biggestUnit = clusters.map((c) => c.units.reduce((x, y) => (U[y].area > U[x].area ? y : x)));
  const levels: { values: string[]; name: (v: string) => string }[] = [
    { values: biggestUnit.map((u) => U[u].continent), name: (v) => CONTINENT_NAMES[v] ?? v },
    { values: biggestUnit.map((u) => U[u].subregion), name: (v) => SUBREGION_NAMES[v] ?? v },
    { values: clusters.map((c) => dominant(c.byA3).split('|')[0]), name: (v) => atlas.countries[v]?.name ?? v },
    { values: biggestUnit.map((u) => U[u].region || ''), name: (v) => v },
  ];
  const maxGroups = Math.min(9, Math.max(3, Math.floor(n / 2)));
  const adj: number[][] = territories.map(() => []);
  for (const l of links) { adj[l.a].push(l.b); adj[l.b].push(l.a); }
  for (const level of levels) {
    // Um mapa de um único país usa só as regiões dele.
    if (config.scope.kind === 'regions' && level !== levels[3]) continue;
    const values = level.values.slice();
    // Poucos territórios sem valor herdam o do vizinho.
    const empty = values.filter((v) => !v).length;
    if (empty > n * 0.25) continue;
    for (let pass = 0; pass < n && values.some((v) => !v); pass++) {
      values.forEach((v, i) => { if (!v) values[i] = adj[i].map((j) => values[j]).find((x) => x) ?? ''; });
    }
    if (values.some((v) => !v)) continue;
    const distinct = [...new Set(values)];
    // Regiões de um país valem mesmo se forem só 2 (ex.: Nordeste + Sudeste).
    if (distinct.length < (level === levels[3] ? 2 : 3)) continue;
    // Grupos demais: os menores entram no vizinho menor ("Kinki e Chugoku").
    const merged = mergeSmallGroups(values, adj, maxGroups, n >= 20 ? 3 : 2);
    if (!merged) continue;
    const groups = [...new Set(merged)].map((id) => ({
      id,
      name: id.split('+').map(level.name).join(' e '),
      territories: territories.filter((_, i) => merged[i] === id).map((t) => t.id),
      label: [0, 0] as [number, number],
    }));
    return { groups, noun: level === levels[0] ? 'continente' : 'região' };
  }
  return { groups: clusterGroups(territories, links, Math.max(2, Math.min(8, Math.round(n / 6)))), noun: 'região' };
}

/**
 * Funde grupos pequenos com o vizinho menor até sobrarem `max` e nenhum ter
 * menos de `minSize` territórios; null se precisar fundir 3 ou mais num só.
 */
function mergeSmallGroups(values: string[], adj: number[][], max: number, minSize: number): string[] | null {
  const out = values.slice();
  for (;;) {
    const size = new Map<string, number>();
    for (const v of out) size.set(v, (size.get(v) ?? 0) + 1);
    const [smallest, smallestSize] = [...size].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))[0];
    if (size.size <= max && (smallestSize >= minSize || size.size <= 2)) return out;
    const neighbors = new Set<string>();
    out.forEach((v, i) => { if (v === smallest) for (const j of adj[i]) if (out[j] !== smallest) neighbors.add(out[j]); });
    const target = [...neighbors].filter((v) => !v.includes('+')).sort((a, b) => size.get(a)! - size.get(b)! || a.localeCompare(b))[0];
    if (!target || smallest.includes('+')) return null;
    const id = [target, smallest].sort((a, b) => size.get(b)! - size.get(a)!).join('+');
    out.forEach((v, i) => { if (v === smallest || v === target) out[i] = id; });
  }
}

/** Agrupa territórios vizinhos em k grupos de tamanho parecido, com nomes de direção. */
function clusterGroups(territories: Territory[], links: Link[], k: number): Group[] {
  const clusters = new Map<number, Cluster>();
  for (const t of territories) {
    clusters.set(t.id, { id: t.id, units: [t.id], area: 1, weight: 1, byA3: new Map([['x', 1]]), land: new Set(), sea: new Map(), version: 0 });
  }
  for (const l of links) {
    if (l.type === 'land') { clusters.get(l.a)!.land.add(l.b); clusters.get(l.b)!.land.add(l.a); }
    else { clusters.get(l.a)!.sea.set(l.b, 1); clusters.get(l.b)!.sea.set(l.a, 1); }
  }
  agglomerate(clusters, k, (a, b, km) => (a.area + b.area) * (km === null ? 1 : 1.5));

  // Nome pela posição do grupo em relação ao centro do mapa.
  const center = (ids: number[]) => {
    let x = 0, y = 0;
    for (const t of ids) { x += territories[t].label[0]; y += territories[t].label[1]; }
    return [x / ids.length, y / ids.length];
  };
  const all = center(territories.map((t) => t.id));
  const xs = territories.map((t) => t.label[0]), ys = territories.map((t) => t.label[1]);
  const spanX = Math.max(...xs) - Math.min(...xs) || 1, spanY = Math.max(...ys) - Math.min(...ys) || 1;
  const groups = [...clusters.values()].map((c) => {
    const [cx, cy] = center(c.units);
    const dx = (cx - all[0]) / spanX, dy = (cy - all[1]) / spanY;
    const dir = Math.hypot(dx, dy) < 0.12 ? CENTER_NAME : DIRECTION_NAMES[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8];
    const main = c.units.reduce((x, y) => (territories[y].areaKm2 > territories[x].areaKm2 ? y : x));
    return { dir, main, units: c.units.slice().sort((a, b) => a - b) };
  });
  return groups.map((g) => {
    const dup = groups.filter((o) => o.dir === g.dir).length > 1;
    return {
      id: `g${g.main}`,
      name: dup ? `${g.dir} (${territories[g.main].name})` : g.dir,
      territories: g.units,
      label: [0, 0] as [number, number],
    };
  });
}
