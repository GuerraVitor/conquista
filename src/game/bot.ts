// Bot heurístico. É determinístico (não sorteia nada): dado o mesmo estado,
// escolhe sempre a mesma ação. O azar fica só nos dados do motor.
import { attackTargets, fortifyTargets, movableFrom, territoriesOf } from './engine';
import type { Action, GameMap, GameState } from './types';

/** Interesse do bot em cada grupo (continente), de 0 a ~2. */
function groupInterest(s: GameState, map: GameMap, me: number): Map<string, number> {
  const obj = s.players[me].objective;
  const out = new Map<string, number>();
  for (const g of map.groups) {
    const owned = g.territories.filter((t) => s.owner[t] === me).length;
    const frac = owned / g.territories.length;
    let v = frac + (g.bonus / g.territories.length) * 0.5;
    if (obj?.type === 'groups' && obj.groups.includes(g.id)) v += 1;
    if (obj?.type === 'groups' && obj.plusAny > 0 && !obj.groups.includes(g.id)) v += 0.3;
    out.set(g.id, v);
  }
  return out;
}

function groupOf(map: GameMap): number[] {
  const out = new Array<number>(map.territoryCount).fill(-1);
  map.groups.forEach((g, gi) => g.territories.forEach((t) => (out[t] = gi)));
  return out;
}

/** Valor de atacar `to` a partir de `from` (maior = melhor); null se não vale a pena. */
function attackScore(s: GameState, map: GameMap, me: number, from: number, to: number, interest: Map<string, number>, gIdx: number[]): number | null {
  const atk = s.armies[from] - 1;
  const def = s.armies[to];
  // Só ataca com vantagem razoável.
  if (atk < 2 && def > 1) return null;
  if (atk < def + 1) return null;
  const obj = s.players[me].objective;
  const g = map.groups[gIdx[to]];
  let score = (atk - def) * 0.5 + (interest.get(g?.id ?? '') ?? 0) * 3;
  if (obj?.type === 'eliminate' && s.owner[to] === obj.target) score += 6;
  // Prefere alvos que completam um grupo.
  if (g) {
    const missing = g.territories.filter((t) => s.owner[t] !== me).length;
    if (missing === 1) score += 5;
  }
  // Quebra o bônus de um adversário.
  if (g && g.territories.every((t) => s.owner[t] === s.owner[to])) score += 3;
  return score;
}

/** Distância (em saltos por territórios próprios) até o inimigo mais próximo. */
function frontDistance(s: GameState, map: GameMap, me: number): number[] {
  const dist = new Array<number>(map.territoryCount).fill(Infinity);
  const queue: number[] = [];
  for (const t of territoriesOf(s, me)) {
    if (map.adjacency[t].some((n) => s.owner[n] !== me)) { dist[t] = 0; queue.push(t); }
  }
  for (let i = 0; i < queue.length; i++) {
    const t = queue[i];
    for (const n of map.adjacency[t]) {
      if (s.owner[n] === me && dist[n] === Infinity) { dist[n] = dist[t] + 1; queue.push(n); }
    }
  }
  return dist;
}

export function botAction(s: GameState, map: GameMap): Action {
  const me = s.current;
  const mine = territoriesOf(s, me);
  const interest = groupInterest(s, map, me);
  const gIdx = groupOf(map);

  switch (s.phase) {
    case 'reinforce': {
      // Melhor ataque disponível depois de reforçar: o território que ganha mais
      // com exércitos extras. Coloca tudo num lugar só (concentra força).
      let best = { t: mine[0], score: -Infinity };
      for (const t of mine) {
        const enemies = map.adjacency[t].filter((n) => s.owner[n] !== me);
        if (enemies.length === 0) continue;
        for (const e of enemies) {
          const fake = { ...s, armies: s.armies.slice() };
          fake.armies[t] += s.reinforcements;
          const sc = attackScore(fake, map, me, t, e, interest, gIdx) ?? -100;
          // Defesa: territórios ameaçados dentro de grupos já dominados também contam.
          const threat = enemies.reduce((a, n) => a + s.armies[n], 0) - s.armies[t];
          const g = map.groups[gIdx[t]];
          const guarding = g && g.territories.every((x) => s.owner[x] === me) ? threat * 0.4 : 0;
          const total = sc + guarding;
          if (total > best.score) best = { t, score: total };
        }
      }
      return { type: 'place', territory: best.t, count: s.reinforcements };
    }

    case 'attack': {
      let best: { from: number; to: number; score: number } | null = null;
      for (const from of mine) {
        for (const to of attackTargets(s, map, from)) {
          const sc = attackScore(s, map, me, from, to, interest, gIdx);
          if (sc !== null && (!best || sc > best.score)) best = { from, to, score: sc };
        }
      }
      return best ? { type: 'attack', from: best.from, to: best.to } : { type: 'endAttack' };
    }

    case 'occupy': {
      const o = s.occupy!;
      // Se a origem ainda faz fronteira com inimigos, divide; senão, leva tudo.
      const fromThreat = map.adjacency[o.from].filter((n) => n !== o.to && s.owner[n] !== me).reduce((a, n) => a + s.armies[n], 0);
      if (fromThreat === 0) return { type: 'occupy', count: o.max };
      const half = Math.ceil(o.max / 2);
      return { type: 'occupy', count: Math.max(o.min, Math.min(o.max, half)) };
    }

    case 'fortify': {
      // Leva exércitos do interior para a frente de batalha.
      const dist = frontDistance(s, map, me);
      let best: { from: number; to: number; count: number; gain: number } | null = null;
      for (const from of mine) {
        if (dist[from] === 0 || movableFrom(s, from) === 0) continue;
        for (const to of fortifyTargets(s, map, from)) {
          const gain = dist[from] - dist[to];
          if (gain <= 0) continue;
          const count = movableFrom(s, from);
          if (!best || count > best.count) best = { from, to, count, gain };
        }
      }
      return best ? { type: 'fortify', from: best.from, to: best.to, count: best.count } : { type: 'endTurn' };
    }

    default:
      throw new Error(`bot não sabe jogar na fase ${s.phase}`);
  }
}
