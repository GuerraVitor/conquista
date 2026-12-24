// Os quatro dados do jogo como sólidos: d6 cubo, d8 octaedro, d10 trapezoedro
// pentagonal e d12 dodecaedro. Só geometria, sem desenho.
export type Vec = [number, number, number];
/** Matriz 3×3 por linhas. */
export type Mat = [Vec, Vec, Vec];

export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: Vec): Vec => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
export const apply = (m: Mat, v: Vec): Vec => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
export const times = (a: Mat, b: Mat): Mat => {
  const col = (i: number): Vec => [b[0][i], b[1][i], b[2][i]];
  return a.map((row) => [dot(row, col(0)), dot(row, col(1)), dot(row, col(2))]) as Mat;
};
/** Giro de `a` radianos em torno de um eixo unitário. */
export function turn([x, y, z]: Vec, a: number): Mat {
  const c = Math.cos(a), s = Math.sin(a), k = 1 - c;
  return [[c + x * x * k, x * y * k - z * s, x * z * k + y * s], [y * x * k + z * s, c + y * y * k, y * z * k - x * s], [z * x * k - y * s, z * y * k + x * s, c + z * z * k]];
}

export interface Face {
  corners: Vec[];
  center: Vec;
  normal: Vec;
  /** Para onde aponta o topo do número. */
  up: Vec;
  right: Vec;
}

export interface Solid {
  faces: Face[];
  /** Altura do número em relação ao raio. */
  text: number;
}

const sum = (vs: Vec[]): Vec => vs.reduce<Vec>((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]], [0, 0, 0]);
const scale = (v: Vec, k: number): Vec => [v[0] * k, v[1] * k, v[2] * k];
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** Monta a face com os cantos em ordem. O número aponta para o primeiro canto, ou para o meio da primeira aresta. */
function face(corners: Vec[], toEdge: boolean): Face {
  const center = scale(sum(corners), 1 / corners.length);
  let normal = unit(cross(minus(corners[1], corners[0]), minus(corners[2], corners[0])));
  if (dot(normal, center) < 0) normal = scale(normal, -1);
  const x = unit(minus(corners[0], center)), y = cross(normal, x);
  const angle = (v: Vec) => { const d = minus(v, center), a = Math.atan2(dot(d, y), dot(d, x)); return a < -1e-6 ? a + 2 * Math.PI : a; };
  const ring = [...corners].sort((a, b) => angle(a) - angle(b));
  const up = unit(minus(toEdge ? scale(sum([ring[0], ring[1]]), 0.5) : ring[0], center));
  return { corners: ring, center, normal, up, right: cross(up, normal) };
}

/** Faces de um sólido convexo a partir dos cantos e da direção de cada face. */
const hull = (points: Vec[], normals: Vec[], toEdge = false) => normals.map((n) => {
  const far = Math.max(...points.map((p) => dot(p, n)));
  return face(points.filter((p) => dot(p, n) > far - 1e-6), toEdge);
});

const signs = [1, -1];
const corners: Vec[] = signs.flatMap((x) => signs.flatMap((y) => signs.map((z): Vec => [x, y, z])));
const axes: Vec[] = signs.flatMap((s): Vec[] => [[s, 0, 0], [0, s, 0], [0, 0, s]]);
const PHI = (1 + Math.sqrt(5)) / 2;
/** (0, ±a, ±b) e suas trocas cíclicas. */
const cyclic = (a: number, b: number): Vec[] => signs.flatMap((s) => signs.flatMap((t): Vec[] => [[0, s * a, t * b], [t * b, 0, s * a], [s * a, t * b, 0]]));

function d10(): Face[] {
  // A altura do meio que deixa cada pipa plana, dada a da ponta.
  const c = Math.cos(Math.PI / 5), top = 1.08, h = (top * (1 - c)) / (1 + c);
  const at = (k: number): Vec => [Math.cos((k * Math.PI) / 5), Math.sin((k * Math.PI) / 5), k % 2 ? h : -h];
  return Array.from({ length: 10 }, (_, k) => face([[0, 0, k % 2 ? -top : top], at(k + 9), at(k), at(k + 1)], false));
}

/** Tudo cabe numa esfera de raio 1. */
function solid(faces: Face[], text: number): Solid {
  const r = Math.max(...faces.flatMap((f) => f.corners.map((c) => Math.hypot(...c))));
  return { text, faces: faces.map((f) => ({ ...f, corners: f.corners.map((c) => scale(c, 1 / r)), center: scale(f.center, 1 / r) })) };
}

export const SOLIDS: Record<number, Solid> = {
  6: solid(hull(corners, axes, true), 0.98),
  8: solid(hull(axes, corners.map(unit)), 0.8),
  10: solid(d10(), 0.7),
  12: solid(hull([...corners, ...cyclic(1 / PHI, PHI)], cyclic(PHI, 1).map(unit)), 0.8),
};
