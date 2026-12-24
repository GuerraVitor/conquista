// Peças do mapa: transforma cada território numa peça geométrica única, que se
// encaixa nas vizinhas como um quebra-cabeça.
//
// As peças são feitas de triângulos de uma malha comum (só ângulos de 60° e
// 120°). Partimos da forma real e trocamos triângulos de dono por recozimento
// simulado, buscando: área proporcional à real (com um mínimo que dê para
// tocar), contorno simples, peça inteira e contato só entre vizinhos de verdade.
//
// Isto só cuida do desenho: quem é vizinho de quem, os continentes e os bônus
// continuam vindo de generate.ts.
import type { Link, MapData, Poly } from './types';

export type PieceInput = Pick<MapData, 'links' | 'bounds' | 'width' | 'height'> & {
  territories: { id: number; label: [number, number]; polys: Poly[] }[];
};

export interface Piece {
  /** Contornos achatados [x0, y0, ...]: o primeiro é o de fora, os demais são buracos. */
  rings: number[][];
  /** Contornos das ilhas separadas do pedaço principal. */
  islands?: number[][];
  /** Ponto mais longe da borda: é onde vai o número. */
  center: [number, number];
  /** Distância do centro até a borda. */
  radius: number;
}

export interface PieceSet {
  /** Lado do triângulo da malha, em pixels do mapa. */
  side: number;
  pieces: Piece[];
  /** Vizinhos por terra que não se encostaram (vazio nos mapas prontos). */
  missing: [number, number][];
}

export interface PieceReport {
  missing: [number, number][];
  /** Pares que se encostam sem serem vizinhos no jogo. */
  extra: [number, number][];
  /** Territórios partidos em pedaços a mais. */
  split: number[];
}

export interface PieceStyle {
  /** Triângulos por território, em média, e o mínimo para um país pequeno. */
  mean: number;
  min: number;
  /** Quanto pesa fugir da forma real e quanto pesam as quinas. */
  shape: number;
  corner: number;
  /** Quanto as peças pequenas são puxadas para um disco. */
  round: number;
  /** Temperatura inicial: quanto maior, mais a forma muda. */
  heat: number;
  /** Mantém ilhas separadas com ao menos esta quantidade de triângulos (0: uma peça só). */
  island: number;
}
/** Poucas quinas, uma peça por território: para mapas gerados na hora. */
export const SIMPLE: PieceStyle = { mean: 120, min: 56, shape: 0.12, corner: 1.1, round: 1, heat: 5, island: 0 };
/** Malha fina, com silhuetas reconhecíveis e ilhas separadas: o mapa do jogo. */
export const FAITHFUL: PieceStyle = { mean: 520, min: 200, shape: 0.4, corner: 0.8, round: 0.1, heat: 2, island: 10 };
const AREA_WEIGHT = 7.2;
const H = Math.sqrt(3) / 2;
const FAR = 99;

function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function ringArea(r: number[]): number {
  let s = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += (r[j] + r[i]) * (r[j + 1] - r[i + 1]);
  return Math.abs(s / 2);
}

export function pointInRing(x: number, y: number, r: number[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
  }
  return inside;
}

/** Identifica o mapa a que as peças pertencem: muda se territórios ou fronteiras mudarem. */
export function fingerprint(map: MapData): string {
  let h = 2166136261;
  const add = (s: string) => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); };
  for (const t of map.territories) add(`${t.countries[0]}|${t.areaKm2}|${t.group};`);
  for (const l of map.links) add(`${l.a},${l.b},${l.type};`);
  return (h >>> 0).toString(36);
}

export function generatePieces(map: PieceInput, seed = 1, steps = 2.2e6, style = SIMPLE): { set: PieceSet; report: PieceReport } {
  const V = map.territories.length;
  const rand = random(seed);
  const areas = map.territories.map((t) => t.polys.reduce((s, p) => s + ringArea(p.outer) - p.holes.reduce((a, h) => a + ringArea(h), 0), 0));
  const total = areas.reduce((a, b) => a + b, 0);
  /** Área mínima, em pixels do mapa. */
  const needed = () => (total / V / style.mean) * style.min;
  /** Só tem vizinhos pelo mar: pode crescer sem empurrar ninguém. */
  const alone = map.territories.map((t) => style.island > 0 && !map.links.some((l) => l.type === 'land' && (l.a === t.id || l.b === t.id)));
  /** Quanto cada ilha cresce além do mínimo: até onde não encosta em outra peça. */
  const room = map.territories.map((t) => !alone[t.id] ? 1 : [1.5, 1.25, 1].find((k) => enlarged(t.polys, areas[t.id], needed() * k * 1.12)
    .every((p) => map.territories.every((o) => o.id === t.id || o.polys.every((q) => ringArea(q.outer) < needed() * 0.1 || !touches(p.outer, q.outer))))) ?? 0.8);
  const least = (t: number) => style.min * room[t];
  const polysOf = map.territories.map((t) => (alone[t.id] ? enlarged(t.polys, areas[t.id], needed() * room[t.id]) : t.polys));

  // ---- Malha de triângulos ----------------------------------------------------
  // Célula (r, c): aponta para cima quando r + c é par. O vértice (r, c) fica em
  // (X0 + c·lado/2, Y0 + r·altura) e só existe quando r + c é ímpar.
  const side = Math.sqrt(total / V / style.mean / (H / 2));
  const h = side * H;
  const [bx0, by0, bx1, by1] = map.bounds ?? [0, 0, map.width, map.height];
  const margin = 5 * side;
  const X0 = bx0 - margin, Y0 = by0 - margin;
  const C = Math.ceil((bx1 - bx0 + 2 * margin) / (side / 2));
  const R = Math.ceil((by1 - by0 + 2 * margin) / h);
  const N = C * R;
  const cell = (r: number, c: number) => (r < 0 || c < 0 || r >= R || c >= C ? -1 : r * C + c);
  const nb = new Int32Array(N * 3);
  const mid = new Float64Array(N * 2);
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      const k = r * C + c, up = (r + c) % 2 === 0;
      nb[k * 3] = cell(r, c - 1);
      nb[k * 3 + 1] = cell(r, c + 1);
      nb[k * 3 + 2] = up ? cell(r + 1, c) : cell(r - 1, c);
      mid[k * 2] = X0 + ((c + 1) * side) / 2;
      mid[k * 2 + 1] = Y0 + (r + (up ? 2 / 3 : 1 / 3)) * h;
    }
  }
  const vertices = (k: number): [number, number][] => {
    const r = (k / C) | 0, c = k % C;
    return (r + c) % 2 === 0 ? [[r, c + 1], [r + 1, c], [r + 1, c + 2]] : [[r, c], [r, c + 2], [r + 1, c + 1]];
  };
  /** Percorre a malha a partir de `start` e devolve a distância de cada célula. */
  const flood = (start: number[]) => {
    const d = new Float32Array(N).fill(FAR);
    const q = start.slice();
    for (const k of q) d[k] = 0;
    for (let i = 0; i < q.length; i++) {
      for (let j = 0; j < 3; j++) {
        const m = nb[q[i] * 3 + j];
        if (m >= 0 && d[m] === FAR) { d[m] = d[q[i]] + 1; q.push(m); }
      }
    }
    return d;
  };

  // ---- Ponto de partida: a forma real ------------------------------------------
  /** Dono de cada célula; -1 é mar. */
  const lab = new Int16Array(N).fill(-1);
  for (const t of map.territories) {
    for (const p of polysOf[t.id]) {
      const thin = style.island > 0 && ringArea(p.outer) < 90 * ((side * h) / 2) && ringArea(p.outer) > 1.5 * ((side * h) / 2);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < p.outer.length; i += 2) {
        x0 = Math.min(x0, p.outer[i]); x1 = Math.max(x1, p.outer[i]);
        y0 = Math.min(y0, p.outer[i + 1]); y1 = Math.max(y1, p.outer[i + 1]);
      }
      for (let r = Math.max(0, Math.floor((y0 - Y0) / h) - 1); r <= Math.min(R - 1, (y1 - Y0) / h + 1); r++) {
        for (let c = Math.max(0, Math.floor((x0 - X0) / (side / 2)) - 2); c <= Math.min(C - 1, (x1 - X0) / (side / 2) + 2); c++) {
          const k = r * C + c;
          const x = mid[k * 2], y = mid[k * 2 + 1];
          if (pointInRing(x, y, p.outer)) lab[k] = t.id;
          // Ilha estreita: basta a célula encostar nela, senão some da malha.
          else if (thin && lab[k] < 0 && [[0, h / 3], [0, -h / 3], [side / 4, 0], [-side / 4, 0]].some(([dx, dy]) => pointInRing(x + dx, y + dy, p.outer))) lab[k] = t.id;
        }
      }
    }
  }
  const real = lab.slice();
  const chunks = (t: number) => {
    const seen = new Set<number>(), out: number[][] = [];
    for (let k = 0; k < N; k++) {
      if (lab[k] !== t || seen.has(k)) continue;
      const q = [k];
      seen.add(k);
      for (let i = 0; i < q.length; i++) {
        for (let j = 0; j < 3; j++) {
          const m = nb[q[i] * 3 + j];
          if (m >= 0 && lab[m] === t && !seen.has(m)) { seen.add(m); q.push(m); }
        }
      }
      out.push(q);
    }
    return out.sort((a, b) => b.length - a.length);
  };
  /** Fora: pedaços do outro lado do mundo (a ponta da Rússia além da linha de data). */
  const near = (part: number[], main: number[]) => Math.abs(mid[part[0] * 2] - mid[main[0] * 2]) < (bx1 - bx0) * 0.2;
  // Cada peça começa como um bloco só: o maior pedaço, ou uma semente no rótulo.
  for (let t = 0; t < V; t++) {
    const parts = chunks(t);
    for (const part of parts.slice(1)) {
      if (style.island && part.length >= style.island && near(part, parts[0])) continue;
      for (const k of part) { lab[k] = -1; if (style.island) real[k] = -1; }
    }
    if (parts.length) continue;
    const [lx, ly] = map.territories[t].label;
    let best = -1, bestD = Infinity;
    for (let k = 0; k < N; k++) {
      const d = Math.hypot(mid[k * 2] - lx, mid[k * 2 + 1] - ly);
      if (d >= bestD || (lab[k] >= 0 && chunks(lab[k])[0].length < 3)) continue;
      bestD = d;
      best = k;
    }
    lab[best] = real[best] = t;
  }
  /** Distância até a forma real de cada território; a última é até o mar. */
  const fromReal = Array.from({ length: V + 1 }, (_, t) => {
    const cells: number[] = [];
    for (let k = 0; k < N; k++) if (real[k] === (t === V ? -1 : t)) cells.push(k);
    return flood(cells);
  });

  // ---- Medidas mantidas a cada troca ---------------------------------------------
  const goal = areas.map((a, t) => Math.max(least(t), Math.round((a / total) * V * style.mean)));
  const size = new Int32Array(V);
  const sumX = new Float64Array(V), sumY = new Float64Array(V);
  const tally = (k: number, t: number, sign: number) => {
    if (t < 0) return;
    sumX[t] += sign * mid[k * 2];
    sumY[t] += sign * mid[k * 2 + 1];
  };
  for (let k = 0; k < N; k++) if (lab[k] >= 0) { size[lab[k]]++; tally(k, lab[k], 1); }

  const land = map.links.filter((l) => l.type === 'land');
  const linked = new Uint8Array(V * V);
  for (const l of land) linked[l.a * V + l.b] = linked[l.b * V + l.a] = 1;
  /** Arestas em comum entre cada par de peças. */
  const contact = new Int32Array(V * V);
  const countContact = (k: number, sign: number) => {
    const a = lab[k];
    if (a < 0) return;
    for (let j = 0; j < 3; j++) {
      const m = nb[k * 3 + j], b = m < 0 ? -1 : lab[m];
      if (b >= 0 && b !== a) { contact[a * V + b] += sign; contact[b * V + a] += sign; }
    }
  };
  for (let k = 0; k < N; k++) {
    const a = lab[k];
    if (a < 0) continue;
    for (let j = 0; j < 3; j++) {
      const m = nb[k * 3 + j];
      if (m > k && lab[m] >= 0 && lab[m] !== a) { contact[a * V + lab[m]]++; contact[lab[m] * V + a]++; }
    }
  }

  // ---- Custos -------------------------------------------------------------------
  // Em volta de um vértice há 6 células. Uma ponta de 60° (1 célula seguida do
  // mesmo dono) custa caro; reta (3) é de graça; reentrância de 300° (5) também pesa.
  const PIECE_RUN = [0, 3.2, 0.35, 0, 0.8, 3.4, 0];
  const SEA_RUN = [0, 2.2, 0.3, 0, 0, 0, 0];
  const around = new Int16Array(6);
  const cornerCost = (r: number, c: number) => {
    const cells = [cell(r - 1, c - 2), cell(r - 1, c - 1), cell(r - 1, c), cell(r, c), cell(r, c - 1), cell(r, c - 2)];
    let same = true;
    for (let i = 0; i < 6; i++) {
      around[i] = cells[i] < 0 ? -1 : lab[cells[i]];
      if (around[i] !== around[0]) same = false;
    }
    if (same) return 0;
    let start = 0;
    while (around[(start + 5) % 6] === around[start]) start++;
    let e = 0;
    const seen: number[] = [];
    for (let i = 0; i < 6;) {
      const v = around[(start + i) % 6];
      let run = 1;
      while (i + run < 6 && around[(start + i + run) % 6] === v) run++;
      e += (v < 0 ? SEA_RUN : PIECE_RUN)[run];
      if (seen.includes(v)) e += 5; // a peça se toca só por um vértice
      seen.push(v);
      i += run;
    }
    return e;
  };
  // Peças pequenas precisam de um miolo largo para o número: célula fora do
  // disco de mesma área custa mais.
  const roundness = goal.map((a) => (a < style.min * 1.6 ? 5 : a < style.min * 3 ? 1.2 : 0.25));
  const spread = (k: number, t: number) => {
    if (t < 0 || !size[t]) return 0;
    const dx = mid[k * 2] - sumX[t] / size[t], dy = mid[k * 2 + 1] - sumY[t] / size[t];
    return style.round * roundness[t] * Math.min(6, Math.max(0, ((dx * dx + dy * dy) * Math.PI) / ((Math.max(goal[t], size[t]) * side * h) / 2) - 1));
  };
  let contactWeight = 4;
  const localCost = (k: number, corners: [number, number][]) => {
    const a = lab[k];
    let e = 0;
    for (let j = 0; j < 3; j++) { const m = nb[k * 3 + j]; if ((m < 0 ? -1 : lab[m]) !== a) e += 0.9; }
    for (const [r, c] of corners) e += cornerCost(r, c) * style.corner;
    return e + style.shape * (a < 0 ? fromReal[V][k] * 1.2 : fromReal[a][k]) ** 1.5;
  };
  const contactCost = (a: number, b: number) => {
    const n = contact[a * V + b];
    if (!linked[a * V + b]) return n * 3 * contactWeight;
    return n === 0 ? 14 * contactWeight : n === 1 ? 1.5 * contactWeight : 0;
  };
  const areaCost = (t: number) => (t < 0 ? 0 : ((AREA_WEIGHT * (size[t] - goal[t]) ** 2) / goal[t]) * (size[t] < goal[t] ? 1.4 : 1));
  /** A peça continua inteira sem a célula k? */
  const staysWhole = (k: number, a: number) => {
    const own: number[] = [];
    for (let j = 0; j < 3; j++) { const m = nb[k * 3 + j]; if (m >= 0 && lab[m] === a) own.push(m); }
    if (own.length < 2) return own.length === 1;
    const seen = new Set([k, own[0]]), q = [own[0]];
    let left = own.length - 1;
    for (let i = 0; i < q.length; i++) {
      for (let j = 0; j < 3; j++) {
        const m = nb[q[i] * 3 + j];
        if (m < 0 || lab[m] !== a || seen.has(m)) continue;
        seen.add(m);
        q.push(m);
        if (own.includes(m) && --left === 0) return true;
      }
    }
    return false;
  };

  // ---- Vizinhos que ainda não se encostam: um puxa o outro --------------------------
  const apart: number[][] = Array.from({ length: V }, () => []);
  const distTo = new Map<number, Float32Array>();
  const gap = new Map<number, number>();
  const measureGaps = () => {
    for (const f of apart) f.length = 0;
    for (const l of land) if (!contact[l.a * V + l.b]) { apart[l.a].push(l.b); apart[l.b].push(l.a); }
    distTo.clear();
    gap.clear();
    for (let t = 0; t < V; t++) {
      if (!apart[t].length) continue;
      const cells: number[] = [];
      for (let k = 0; k < N; k++) if (lab[k] === t) cells.push(k);
      distTo.set(t, flood(cells));
    }
    for (let t = 0; t < V; t++) {
      for (const b of apart[t]) {
        const d = distTo.get(b)!;
        let near = FAR;
        for (let k = 0; k < N; k++) if (lab[k] === t && d[k] < near) near = d[k];
        gap.set(t * V + b, near);
      }
    }
  };
  /** Avançar na direção do vizinho rende; recuar o ponto mais próximo custa. */
  const pullGain = (k: number, t: number) => {
    let e = 0;
    if (t >= 0) for (const b of apart[t]) if (!contact[t * V + b]) e += 10 * Math.max(0, gap.get(t * V + b)! - distTo.get(b)![k]);
    return e;
  };
  const pullLoss = (k: number, t: number) => {
    let e = 0;
    if (t >= 0) for (const b of apart[t]) if (!contact[t * V + b] && distTo.get(b)![k] <= gap.get(t * V + b)!) e += 7;
    return e;
  };

  /** Células em volta de contatos errados, remexidas com mais força no fim. */
  const troubled = () => {
    const seen = new Set<number>(), q: [number, number][] = [];
    const add = (k: number, d: number) => { if (k >= 0 && !seen.has(k)) { seen.add(k); q.push([k, d]); } };
    for (let k = 0; k < N; k++) {
      const a = lab[k];
      if (a < 0) continue;
      for (let j = 0; j < 3; j++) {
        const m = nb[k * 3 + j], b = m < 0 ? -1 : lab[m];
        if (b >= 0 && b !== a && !linked[a * V + b]) { add(k, 0); add(m, 0); }
      }
      for (const b of apart[a]) if (distTo.get(b)![k] <= gap.get(a * V + b)! + 1) add(k, 0);
    }
    for (let i = 0; i < q.length; i++) if (q[i][1] < 5) for (let j = 0; j < 3; j++) add(nb[q[i][0] * 3 + j], q[i][1] + 1);
    return q.map((x) => x[0]);
  };

  // ---- Recozimento ------------------------------------------------------------------
  let edge: number[] = [];
  let trouble: number[] = [];
  const pairs: [number, number][] = [];
  const addPair = (a: number, b: number) => {
    if (a >= 0 && b >= 0 && a !== b && !pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) pairs.push([a, b]);
  };
  for (let step = 0; step < steps; step++) {
    const f = step / steps;
    if (step % 3000 === 0) {
      edge = [];
      for (let k = 0; k < N; k++) for (let j = 0; j < 3; j++) { const m = nb[k * 3 + j]; if (m >= 0 && lab[m] !== lab[k]) { edge.push(k); break; } }
      measureGaps();
      trouble = f > 0.55 && f < 0.97 ? troubled() : [];
    }
    const repairing = trouble.length > 0 && rand() < 0.5;
    const heat = repairing ? 3 + 9 * ((step % 60000) / 60000) : f < 0.7 ? style.heat * 0.03 ** (f / 0.7) : 1.6 * 0.03 ** ((f - 0.7) / 0.3);
    contactWeight = f < 0.7 ? 1 + 6 * f : 16;

    const pool = repairing ? trouble : edge;
    const k = pool[(rand() * pool.length) | 0], a = lab[k];
    const m = nb[k * 3 + ((rand() * 3) | 0)];
    if (m < 0) continue;
    const b = lab[m];
    if (a === b) continue;
    const r = (k / C) | 0, c = k % C;
    if (r < 2 || c < 3 || r >= R - 2 || c >= C - 3) continue;
    if (a >= 0 && !staysWhole(k, a)) continue;
    // Ilhas do mesmo território não se emendam.
    if (style.island && b >= 0 && !staysWhole(k, b)) continue;

    const corners = vertices(k);
    pairs.length = 0;
    for (let j = 0; j < 3; j++) { const o = lab[nb[k * 3 + j]]; addPair(a, o); addPair(b, o); }
    const cost = () => {
      let e = localCost(k, corners) + areaCost(a) + areaCost(b);
      for (const [x, y] of pairs) e += contactCost(x, y);
      return e;
    };
    const before = cost() + spread(k, a) - pullLoss(k, a) + pullGain(k, b);
    const arriving = spread(k, b);
    const swap = (from: number, to: number) => {
      countContact(k, -1);
      lab[k] = to;
      countContact(k, 1);
      if (from >= 0) size[from]--;
      if (to >= 0) size[to]++;
    };
    swap(a, b);
    const after = cost() + arriving;
    if (after > before && rand() >= Math.exp((before - after) / heat)) { swap(b, a); continue; }
    tally(k, a, -1);
    tally(k, b, 1);
    if (b >= 0) for (const o of apart[b]) gap.set(b * V + o, Math.min(gap.get(b * V + o)!, distTo.get(o)![k]));
    for (let j = 0; j < 3; j++) if (edge.length < 6e4) edge.push(nb[k * 3 + j]);
  }

  // ---- Acabamento: sem furinhos nem farelos ------------------------------------------------
  if (style.island) {
    const small = (t: number, limit: number) => chunks(t).filter((c) => c.length < limit);
    for (let t = 0; t < V; t++) for (const c of small(t, style.island * 0.6)) for (const k of c) { size[t]--; tally(k, t, -1); lab[k] = -1; }
    for (const c of small(-1, 16)) {
      const owners = new Set(c.flatMap((k) => [0, 1, 2].map((j) => lab[nb[k * 3 + j]])).filter((o) => o >= 0));
      if (owners.size !== 1) continue;
      const [t] = owners;
      for (const k of c) { size[t]++; tally(k, t, 1); lab[k] = t; }
    }
  }

  // ---- Contornos ------------------------------------------------------------------------
  const round = (v: number) => Math.round(v * 10) / 10;
  const at = ([r, c]: [number, number]): [number, number] => [X0 + (c * side) / 2, Y0 + r * h];
  const pieces: Piece[] = map.territories.map((t) => {
    const next = new Map<string, [number, number][]>();
    const cells: number[] = [];
    for (let k = 0; k < N; k++) {
      if (lab[k] !== t.id) continue;
      cells.push(k);
      const up = (((k / C) | 0) + (k % C)) % 2 === 0, [v0, v1, v2] = vertices(k);
      // Sentido horário na tela; o número é o vizinho do outro lado da aresta.
      const sides: [[number, number], [number, number], number][] = up ? [[v0, v2, 1], [v2, v1, 2], [v1, v0, 0]] : [[v0, v1, 2], [v1, v2, 1], [v2, v0, 0]];
      for (const [p, q, j] of sides) {
        const m = nb[k * 3 + j];
        if (m < 0 || lab[m] !== t.id) next.set(p.join(), [...(next.get(p.join()) ?? []), q]);
      }
    }
    const rings: number[][] = [];
    const depth = (k: number) => Math.min(...rings.map((o) => distanceToRing(mid[k * 2], mid[k * 2 + 1], o)));
    while (next.size) {
      let cur = next.keys().next().value!.split(',').map(Number) as [number, number];
      let dir: [number, number] | null = null;
      const path: [number, number][] = [];
      for (let options = next.get(cur.join()); options; options = next.get(cur.join())) {
        let i = 0;
        if (options.length > 1 && dir) {
          const from = dir;
          const turn = (o: [number, number]) => (Math.atan2((o[0] - cur[0]) * 2 * H, o[1] - cur[1]) - Math.atan2(from[1], from[0]) + 3 * Math.PI) % (2 * Math.PI);
          i = turn(options[0]) > turn(options[1]) ? 0 : 1;
        }
        const [to] = options.splice(i, 1);
        if (!options.length) next.delete(cur.join());
        path.push(cur);
        dir = [to[1] - cur[1], (to[0] - cur[0]) * 2 * H];
        cur = to;
      }
      const pts = path.map(at), L = pts.length;
      const turns = pts.filter((p, i) => {
        const a = pts[(i + L - 1) % L], b = pts[(i + 1) % L];
        return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > side * side * 0.01;
      });
      rings.push(turns.flatMap((p) => p.map(round)));
    }
    rings.sort((a, b) => ringArea(b) - ringArea(a));
    if (style.island) {
      // O número vai no pedaço mais largo, que passa a ser o principal.
      const widest = Math.max(...cells.map(depth));
      const at = cells.find((k) => depth(k) === widest)!;
      const i = rings.findIndex((o) => pointInRing(mid[at * 2], mid[at * 2 + 1], o));
      if (i > 0) rings.unshift(...rings.splice(i, 1));
    }
    // Contorno dentro de outro é buraco; fora de todos, é ilha.
    const main = rings[0];
    const inMain = (o: number[]) => pointInRing((o[0] + o[4]) / 2, (o[1] + o[5]) / 2, main) || pointInRing(o[0], o[1], main);
    const islands = style.island ? rings.slice(1).filter((o) => !inMain(o)) : [];
    if (islands.length) rings.splice(0, rings.length, main, ...rings.slice(1).filter(inMain));

    // Centro visual: o ponto mais longe da borda, com leve preferência pelo meio.
    const mx = sumX[t.id] / cells.length, my = sumY[t.id] / cells.length;
    const spots: [number, number][] = cells.flatMap((k) => [[mid[k * 2], mid[k * 2 + 1]] as [number, number], ...vertices(k).map(at)]);
    if (rings.length === 1 && pointInRing(mx, my, rings[0])) spots.push([mx, my]);
    let center: [number, number] = [0, 0], radius = -1;
    for (const [x, y] of spots) {
      if (islands.length && !pointInRing(x, y, main)) continue;
      let d = Infinity;
      for (const ring of rings) d = Math.min(d, distanceToRing(x, y, ring));
      d -= 0.06 * Math.hypot(x - mx, y - my);
      if (d > radius) { radius = d; center = [x, y]; }
    }
    return { rings, ...(islands.length ? { islands } : {}), center: [round(center[0]), round(center[1])], radius: round(radius) };
  });

  // ---- Conferência direto na malha -----------------------------------------------------------
  const touching = new Set<number>();
  for (let k = 0; k < N; k++) {
    for (let j = 0; j < 3; j++) {
      const m = nb[k * 3 + j], a = lab[k], b = m < 0 ? -1 : lab[m];
      if (a >= 0 && b > a) touching.add(a * V + b);
    }
  }
  const report: PieceReport = {
    missing: land.filter((l) => !touching.has(Math.min(l.a, l.b) * V + Math.max(l.a, l.b))).map((l) => [l.a, l.b]),
    extra: [...touching].filter((x) => !linked[x]).map((x) => [Math.floor(x / V), x % V]),
    split: map.territories.filter((t) => (style.island ? chunks(t.id).some((c) => c.length < style.island * 0.6) : chunks(t.id).length !== 1)).map((t) => t.id),
  };
  return { set: { side: Math.round(side * 1000) / 1000, pieces, missing: report.missing }, report };
}

/** Forma de partida: a real, ampliada em volta do próprio centro quando é uma ilha pequena demais para tocar. */
function enlarged(polys: Poly[], area: number, least: number): Poly[] {
  if (area >= least) return polys;
  let x = 0, y = 0, sum = 0;
  for (const p of polys) {
    const a = ringArea(p.outer), n = p.outer.length / 2;
    for (let i = 0; i < p.outer.length; i += 2) { x += (p.outer[i] * a) / n; y += (p.outer[i + 1] * a) / n; }
    sum += a;
  }
  x /= sum; y /= sum;
  const k = Math.sqrt(least / area);
  const grow = (r: number[]) => r.map((v, i) => (i % 2 ? y + (v - y) * k : x + (v - x) * k));
  return polys.map((p) => ({ ...p, outer: grow(p.outer), holes: p.holes.map(grow) }));
}

/** Dois contornos se cruzam ou um tem um ponto dentro do outro. */
function touches(a: number[], b: number[]): boolean {
  const box = (r: number[]) => r.reduce((o, v, i) => { const j = i % 2; o[j] = Math.min(o[j], v); o[j + 2] = Math.max(o[j + 2], v); return o; }, [Infinity, Infinity, -Infinity, -Infinity]);
  const p = box(a), q = box(b);
  if (p[0] > q[2] || q[0] > p[2] || p[1] > q[3] || q[1] > p[3]) return false;
  const hit = (x: number[], y: number[]) => { for (let i = 0; i < x.length; i += 2) if (pointInRing(x[i], x[i + 1], y)) return true; return false; };
  return hit(a, b) || hit(b, a);
}

function distanceToRing(x: number, y: number, r: number[]): number {
  let best = Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const dx = r[i] - r[j], dy = r[i + 1] - r[j + 1];
    const u = Math.max(0, Math.min(1, ((x - r[j]) * dx + (y - r[j + 1]) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(x - r[j] - u * dx, y - r[j + 1] - u * dy));
  }
  return best;
}

/** Cada aresta da malha no contorno das peças: pontas e quem encosta nela. */
export function pieceEdges(set: PieceSet): Map<string, { line: [number, number, number, number]; owners: number[] }> {
  const edges = new Map<string, { line: [number, number, number, number]; owners: number[] }>();
  // Compara pelo meio da aresta, com folga para o arredondamento das coordenadas.
  const cellSize = set.side / 4;
  set.pieces.forEach((piece, id) => {
    for (const r of [...piece.rings, ...(piece.islands ?? [])]) {
      for (let i = 0; i < r.length; i += 2) {
        const x0 = r[i], y0 = r[i + 1], x1 = r[(i + 2) % r.length], y1 = r[(i + 3) % r.length];
        const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / set.side));
        for (let s = 0; s < n; s++) {
          const line: [number, number, number, number] = [x0 + ((x1 - x0) * s) / n, y0 + ((y1 - y0) * s) / n, x0 + ((x1 - x0) * (s + 1)) / n, y0 + ((y1 - y0) * (s + 1)) / n];
          const cx = Math.round((line[0] + line[2]) / 2 / cellSize), cy = Math.round((line[1] + line[3]) / 2 / cellSize);
          let hit: { line: [number, number, number, number]; owners: number[] } | undefined;
          for (let ox = -1; ox <= 1 && !hit; ox++) for (let oy = -1; oy <= 1 && !hit; oy++) hit = edges.get(`${cx + ox},${cy + oy}`);
          if (hit) hit.owners.push(id);
          else edges.set(`${cx},${cy}`, { line, owners: [id] });
        }
      }
    }
  });
  return edges;
}

/** O mesmo mapa, desenhado com peças. As regras (vizinhos, grupos, renda) não mudam. */
export function applyPieces(map: MapData, set: PieceSet): MapData {
  const territories = map.territories.map((t, i) => {
    const p = set.pieces[i];
    return { ...t, label: p.center, polys: [{ outer: p.rings[0], holes: p.rings.slice(1) }, ...(p.islands ?? []).map((outer) => ({ outer, holes: [] }))] };
  });
  const missing = new Set(set.missing.map(([a, b]) => `${a},${b}`));
  const links: Link[] = map.links.map((l) => (l.type === 'sea' || missing.has(`${l.a},${l.b}`)
    ? { ...l, pts: [set.pieces[l.a].center, set.pieces[l.b].center] }
    : l));
  const divides: number[][] = [];
  for (const { line, owners } of pieceEdges(set).values()) {
    if (owners.length === 2 && map.territories[owners[0]].group !== map.territories[owners[1]].group) divides.push(line);
  }
  return { ...map, territories, links, divides, borders: [], coastline: [], pieces: { side: set.side, radius: set.pieces.map((p) => p.radius) } };
}

/** Quinas de um contorno recuado e arredondado: [entrada, vértice, saída] de cada uma. */
export function roundedCorners(ring: number[], inset: number, radius: number, dy = 0): [number, number, number, number, number, number][] {
  const n = ring.length / 2;
  // O contorno de fora vem no sentido horário da tela e os buracos ao contrário:
  // o mesmo cálculo recua os dois para dentro da peça.
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const x = ring[i * 2], y = ring[i * 2 + 1];
    const ux = x - ring[((i + n - 1) % n) * 2], uy = y - ring[((i + n - 1) % n) * 2 + 1];
    const wx = ring[((i + 1) % n) * 2] - x, wy = ring[((i + 1) % n) * 2 + 1] - y;
    const lu = Math.hypot(ux, uy), lw = Math.hypot(wx, wy);
    const n1x = (-uy / lu), n1y = (ux / lu), n2x = (-wy / lw), n2y = (wx / lw);
    const k = inset / (1 + n1x * n2x + n1y * n2y);
    pts.push([x + (n1x + n2x) * k, y + (n1y + n2y) * k + dy]);
  }
  return pts.map((v, i) => {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - v[0], a[1] - v[1]), lb = Math.hypot(b[0] - v[0], b[1] - v[1]);
    const r = Math.min(radius, la / 2.2, lb / 2.2);
    return [v[0] + ((a[0] - v[0]) / la) * r, v[1] + ((a[1] - v[1]) / la) * r, v[0], v[1], v[0] + ((b[0] - v[0]) / lb) * r, v[1] + ((b[1] - v[1]) / lb) * r];
  });
}
