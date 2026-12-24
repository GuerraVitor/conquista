// Chance de conquistar um território atacando até o fim, calculada (não
// sorteada) a partir das mesmas regras de dados do motor.
import { RULES } from './rules';

/** Probabilidade de cada resultado de uma rolagem: quantos exércitos a defesa perde. */
const rollCache = new Map<string, number[]>();

/** Resultados possíveis de `dice` dados, em ordem decrescente, com a probabilidade de cada um. */
function sortedRolls(dice: number, sides: number): Map<string, number> {
  let rolls = new Map<string, number>([['', 1]]);
  for (let i = 0; i < dice; i++) {
    const next = new Map<string, number>();
    for (const [key, p] of rolls) {
      const have = key ? key.split(',').map(Number) : [];
      for (let face = 1; face <= sides; face++) {
        const k = [...have, face].sort((a, b) => b - a).join();
        next.set(k, (next.get(k) ?? 0) + p / sides);
      }
    }
    rolls = next;
  }
  // Só os dois maiores dados são comparados.
  const top = new Map<string, number>();
  for (const [key, p] of rolls) {
    const k = key.split(',').slice(0, RULES.maxDefenseDice).join();
    top.set(k, (top.get(k) ?? 0) + p);
  }
  return top;
}

function rollOutcomes(atk: number, def: number, atkSides: number, defSides: number): number[] {
  const key = `${atk},${def},${atkSides},${defSides}`;
  let out = rollCache.get(key);
  if (out) return out;
  out = [0, 0, 0];
  const defRolls = [...sortedRolls(def, defSides)].map(([k, p]) => [k.split(',').map(Number), p] as const);
  for (const [k, pa] of sortedRolls(atk, atkSides)) {
    const a = k.split(',').map(Number);
    for (const [d, pd] of defRolls) {
      let wins = 0;
      // Empate é da defesa.
      for (let i = 0; i < Math.min(a.length, d.length); i++) if (a[i] > d[i]) wins++;
      out[wins] += pa * pd;
    }
  }
  rollCache.set(key, out);
  return out;
}

/** Chance (0 a 1) de `attackers` exércitos num território conquistarem um com `defenders`. */
export function conquestOdds(attackers: number, defenders: number, atkSides = 6, defSides = 6): number {
  // win[d] para a quantidade atual de atacantes, de baixo para cima.
  const table: number[][] = [];
  for (let a = 0; a <= attackers; a++) {
    table[a] = [1];
    for (let d = 1; d <= defenders; d++) {
      if (a < 2) { table[a][d] = 0; continue; }
      const nAtk = Math.min(RULES.maxAttackDice, a - 1), nDef = Math.min(RULES.maxDefenseDice, d);
      const compared = Math.min(nAtk, nDef);
      const p = rollOutcomes(nAtk, nDef, atkSides, defSides);
      let win = 0;
      for (let k = 0; k <= compared; k++) win += p[k] * table[a - (compared - k)][d - k];
      table[a][d] = win;
    }
  }
  return table[attackers][defenders];
}
