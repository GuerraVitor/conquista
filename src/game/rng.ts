// Gerador pseudoaleatório determinístico (mulberry32).
// O estado é um único número inteiro guardado no GameState, então a mesma
// semente + as mesmas ações produzem sempre a mesma partida. Isso é a base
// para o online (todos reproduzem o mesmo resultado) e para os testes.

export interface RngHolder {
  rng: number;
}

/** Próximo float em [0, 1); avança holder.rng. */
export function nextFloat(holder: RngHolder): number {
  let t = (holder.rng = (holder.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Inteiro em [0, n). */
export function nextInt(holder: RngHolder, n: number): number {
  return Math.floor(nextFloat(holder) * n);
}

/** Rola um dado de `sides` faces: 1..sides. */
export function rollDie(holder: RngHolder, sides: number): number {
  return 1 + nextInt(holder, sides);
}

/** Embaralha uma cópia do array (Fisher–Yates). */
export function shuffle<T>(holder: RngHolder, items: readonly T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = nextInt(holder, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Semente a partir de texto ou aleatória. */
export function makeSeed(text?: string): number {
  if (text === undefined) return (Math.random() * 2 ** 32) >>> 0;
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
