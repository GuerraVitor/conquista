// Contornos suavizados: simplificação (Douglas-Peucker) seguida de cantos
// arredondados (Chaikin), aplicados a cada arco da topologia. Como os arcos são
// compartilhados entre vizinhos, não abre buracos nem sobreposições.
//
// Usado no navegador (gerador de mapas) e nos scripts de build (fundo pintado),
// por isso só usa TypeScript "apagável" e não importa nada.

/** Nível de detalhe: "world" para mapas grandes (mundo, continentes enormes), "detail" para recortes. */
export type DetailLevel = 'world' | 'detail';

export const SMOOTH: Record<DetailLevel, { tol: number; iterations: number }> = {
  /** Tolerância em pixels do mapa (largura 8192). */
  world: { tol: 2.6, iterations: 2 },
  detail: { tol: 0.6, iterations: 2 },
};

/** Recortes com mais área que isto usam o nível "world" (e o fundo em meia resolução). */
export const WORLD_LEVEL_MIN_KM2 = 25e6;

type Pt = [number, number];

/** Topologia mínima (compatível com topojson-specification). */
interface TopoLike {
  type: 'Topology';
  objects: Record<string, unknown>;
  arcs: number[][][];
  transform?: { scale: [number, number]; translate: [number, number] };
  bbox?: number[];
}

/** Arcos em coordenadas absolutas (desfaz a quantização delta do TopoJSON). */
export function decodeArcs(topo: TopoLike): Pt[][] {
  const t = topo.transform;
  if (!t) return topo.arcs.map((a) => a.map(([x, y]) => [x, y] as Pt));
  const [sx, sy] = t.scale, [tx, ty] = t.translate;
  return topo.arcs.map((arc) => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => {
      x += dx; y += dy;
      return [x * sx + tx, y * sy + ty] as Pt;
    });
  });
}

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Douglas-Peucker mantendo as pontas. */
function dp(pts: Pt[], tol: number): Pt[] {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let best = -1, bestD = tol;
    for (let k = i + 1; k < j; k++) {
      const d = segDist(pts[k], pts[i], pts[j]);
      if (d > bestD) { bestD = d; best = k; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([i, best], [best, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}

/** Simplifica uma linha; num anel fechado, garante ao menos 3 pontos distintos. */
export function simplifyLine(pts: Pt[], tol: number, closed: boolean): Pt[] {
  if (!closed) return dp(pts, tol);
  if (pts.length < 5) return pts.slice();
  // Divide o anel no ponto mais distante do início.
  let far = 1, farD = -1;
  for (let k = 1; k < pts.length - 1; k++) {
    const d = Math.hypot(pts[k][0] - pts[0][0], pts[k][1] - pts[0][1]);
    if (d > farD) { farD = d; far = k; }
  }
  const out = [...dp(pts.slice(0, far + 1), tol), ...dp(pts.slice(far), tol).slice(1)];
  if (out.length >= 4) return out;
  const n = pts.length - 1;
  return [pts[0], pts[Math.floor(n / 3)], pts[Math.floor((2 * n) / 3)], pts[0]];
}

/** Cantos arredondados (Chaikin). Linha aberta mantém as pontas; anel fechado é cíclico. */
export function chaikin(pts: Pt[], iterations: number, closed: boolean): Pt[] {
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    if (cur.length < 3) return cur;
    const out: Pt[] = [];
    const n = cur.length;
    if (closed) {
      for (let i = 0; i < n - 1; i++) {
        const a = cur[i], b = cur[i + 1];
        out.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
      }
      out.push(out[0]);
    } else {
      out.push(cur[0]);
      for (let i = 0; i < n - 1; i++) {
        const a = cur[i], b = cur[i + 1];
        if (i > 0) out.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]]);
        if (i < n - 2) out.push([0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
      }
      out.push(cur[n - 1]);
    }
    cur = out;
  }
  return cur;
}

/** Simplifica e arredonda uma linha (ou anel). */
export function smoothLine(pts: Pt[], level: DetailLevel, closed: boolean): Pt[] {
  const { tol, iterations } = SMOOTH[level];
  const out = chaikin(simplifyLine(pts, tol, closed), iterations, closed);
  return out.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100] as Pt);
}

/**
 * Topologia com todos os arcos suavizados (sem quantização). Anéis fechados
 * cuja ponta não toca outro arco (ilhas) são arredondados por inteiro.
 */
export function smoothTopology<T extends TopoLike>(topo: T, level: DetailLevel): T {
  const arcs = decodeArcs(topo);
  const key = (p: Pt) => `${p[0]},${p[1]}`;
  const ends = new Map<string, number>();
  for (const a of arcs) {
    ends.set(key(a[0]), (ends.get(key(a[0])) ?? 0) + 1);
    ends.set(key(a[a.length - 1]), (ends.get(key(a[a.length - 1])) ?? 0) + 1);
  }
  const out = arcs.map((a) => {
    const first = a[0], last = a[a.length - 1];
    const closed = first[0] === last[0] && first[1] === last[1] && ends.get(key(first)) === 2;
    return smoothLine(a, level, closed);
  });
  const copy = { ...topo, arcs: out } as T;
  delete copy.transform;
  delete copy.bbox;
  return copy;
}
