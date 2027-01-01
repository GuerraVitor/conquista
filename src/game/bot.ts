// Bot heurístico. É determinístico (não sorteia nada): dado o mesmo estado,
// escolhe sempre a mesma ação. O azar fica só nos dados do motor.
import { applyAction, attackTargets, dieSides, fortifyTargets, movableFrom, territoriesOf, boostBlocker } from './engine';
import type { Action, GameEvent, GameMap, GameState } from './types';

interface Ctx {
  s: GameState;
  map: GameMap;
  me: number;
  mine: number[];
  interest: Map<string, number>;
  /** Índice do grupo de cada território. */
  gIdx: number[];
}

export function botAction(s: GameState, map: GameMap): Action {
  const me = s.current;
  const ctx: Ctx = { s, map, me, mine: territoriesOf(s, me), interest: groupInterest(s, map, me), gIdx: groupIndex(map) };

  switch (s.phase) {
    case 'reinforce': {
      return { type: 'place', territory: bestPlacement(ctx), count: s.reinforcements };
    }
    case 'attack':
      return bestAttack(ctx);
    case 'occupy':
      return occupyChoice(ctx);
    case 'fortify':
      return bestFortify(ctx);
    case 'boost':
      return bestBoost(ctx);
    default:
      throw new Error(`bot não sabe jogar na fase ${s.phase}`);
  }
}

/**
 * O que falta decidir na vez, escolhido pelo melhor cenário de quem joga. Nunca ataca sozinho.
 * `until` = 'boost' para antes dos reforços de dado; 'end' vai até passar a vez.
 */
export function autoTurn(start: GameState, map: GameMap, until: 'boost' | 'end'): Action[] {
  const actions: Action[] = [];
  // Quem já moveu alguma tropa fez a sua escolha: o resto fica onde está.
  const moved = start.phase === 'fortify' && start.frozen.some((n) => n > 0);
  let s = start;
  while (s.phase !== 'over' && s.current === start.current && !(until === 'boost' && s.phase === 'boost') && actions.length < 1000) {
    const action: Action = s.phase === 'attack' ? { type: 'endAttack' } : s.phase === 'fortify' && moved ? { type: 'endTurn' } : botAction(s, map);
    actions.push(action);
    s = applyAction(s, map, action).state;
  }
  return actions;
}

/** Um combate inteiro do bot: todas as rolagens seguidas do mesmo ataque e, se conquistar, a ocupação. */
export interface Combat {
  from: number;
  to: number;
  actions: Action[];
  battles: Extract<GameEvent, { type: 'battle' }>[];
  conquered: boolean;
}

/** O combate que o bot da vez vai fazer agora, sem aplicar nada. Null se a próxima jogada não é um ataque. */
export function planCombat(start: GameState, map: GameMap): Combat | null {
  const first = botAction(start, map);
  if (first.type !== 'attack') return null;
  const out: Combat = { from: first.from, to: first.to, actions: [], battles: [], conquered: false };
  let s = start;
  for (let next: Action = first; next.type === 'attack' && next.from === first.from && next.to === first.to;) {
    const { state, events } = applyAction(s, map, next);
    out.actions.push(next);
    for (const e of events) {
      if (e.type === 'battle') out.battles.push(e);
      if (e.type === 'conquered') out.conquered = true;
    }
    s = state;
    if (s.phase === 'over') return out;
    next = botAction(s, map);
    if (next.type === 'occupy') { out.actions.push(next); return out; }
  }
  return out;
}

// ---- Avaliação --------------------------------------------------------------

/** Interesse do bot em cada grupo (continente), de 0 a ~2. */
function groupInterest(s: GameState, map: GameMap, me: number): Map<string, number> {
  const obj = s.players[me].objective;
  const out = new Map<string, number>();
  for (const g of map.groups) {
    const owned = g.territories.filter((t) => s.owner[t] === me).length;
    let v = owned / g.territories.length + (g.bonus / g.territories.length) * 0.5;
    if (obj?.type === 'groups' && obj.groups.includes(g.id)) v += 1;
    if (obj?.type === 'groups' && obj.plusAny > 0 && !obj.groups.includes(g.id)) v += 0.3;
    out.set(g.id, v);
  }
  return out;
}

function groupIndex(map: GameMap): number[] {
  const out = new Array<number>(map.territoryCount).fill(-1);
  map.groups.forEach((g, gi) => g.territories.forEach((t) => (out[t] = gi)));
  return out;
}

/** Valor de atacar `to` a partir de `from` (maior = melhor); null se não vale a pena. */
function attackScore(ctx: Ctx, s: GameState, from: number, to: number): number | null {
  const { map, me, interest, gIdx } = ctx;
  // Força "efetiva": dados maiores valem mais (d8 vale ~8/6 de um d6).
  const atk = ((s.armies[from] - 1) * dieSides(s.atkLevel[from])) / 6;
  const def = (s.armies[to] * dieSides(s.defLevel[to])) / 6;
  if (s.armies[from] - 1 < 2 && s.armies[to] > 1) return null;
  if (atk < def + 1) return null;
  const obj = s.players[me].objective;
  const g = map.groups[gIdx[to]];
  let score = (atk - def) * 0.5 + (interest.get(g?.id ?? '') ?? 0) * 3 + (map.special[to] ? 2.5 : 0);
  if (obj?.type === 'eliminate' && s.owner[to] === obj.target) score += 6;
  if (g) {
    // Completa um grupo.
    if (g.territories.filter((t) => s.owner[t] !== me).length === 1) score += 5;
    // Quebra o bônus de um adversário.
    if (g.territories.every((t) => s.owner[t] === s.owner[to])) score += 3;
  }
  return score;
}

/** Melhor lugar para concentrar os reforços (todos num lugar só). */
function bestPlacement(ctx: Ctx): number {
  const { s, map, me, mine, gIdx } = ctx;
  let best = { t: mine[0], score: -Infinity };
  for (const t of mine) {
    const enemies = map.adjacency[t].filter((n) => s.owner[n] !== me);
    if (enemies.length === 0) continue;
    const boosted = { ...s, armies: s.armies.slice() };
    boosted.armies[t] += s.reinforcements;
    // Defesa: territórios ameaçados dentro de grupos já dominados também contam.
    const threat = enemies.reduce((a, n) => a + s.armies[n], 0) - s.armies[t];
    const g = map.groups[gIdx[t]];
    const guarding = g && g.territories.every((x) => s.owner[x] === me) ? threat * 0.4 : 0;
    for (const e of enemies) {
      const total = (attackScore(ctx, boosted, t, e) ?? -100) + guarding;
      if (total > best.score) best = { t, score: total };
    }
  }
  return best.t;
}

/** Pressão inimiga em volta de um território. */
const pressure = ({ s, map, me }: Ctx, t: number) => map.adjacency[t].filter((n) => s.owner[n] !== me).reduce((a, n) => a + s.armies[n], 0);

/** Ataque onde há mais tropas na frente; defesa no território valioso mais ameaçado. */
function bestBoost(ctx: Ctx): Action {
  const { s, map, me, mine, gIdx } = ctx;
  const pick = (kind: 'atk' | 'def', score: (t: number) => number): Action | null => {
    const open = mine.filter((t) => boostBlocker(s, t, kind) === null);
    if (!open.length) return null;
    const t = open.reduce((a, b) => (score(b) > score(a) ? b : a));
    return { type: 'boost', territory: t, kind };
  };
  const front = (t: number) => (pressure(ctx, t) > 0 ? 0 : -1000);
  return pick('atk', (t) => front(t) + s.armies[t])
    ?? pick('def', (t) => {
      const g = map.groups[gIdx[t]];
      const valuable = (map.special[t] ? 1 : 0) + (g?.territories.every((x) => s.owner[x] === me) ? 2 : 0);
      return front(t) + pressure(ctx, t) * (1 + valuable) - s.defLevel[t] * 3;
    })
    ?? { type: 'endTurn' };
}

// ---- Fases ------------------------------------------------------------------

function bestAttack(ctx: Ctx): Action {
  const { s, map, mine } = ctx;
  let best: { from: number; to: number; score: number } | null = null;
  for (const from of mine) {
    for (const to of attackTargets(s, map, from)) {
      const sc = attackScore(ctx, s, from, to);
      if (sc !== null && (!best || sc > best.score)) best = { from, to, score: sc };
    }
  }
  return best ? { type: 'attack', from: best.from, to: best.to } : { type: 'endAttack' };
}

function occupyChoice(ctx: Ctx): Action {
  const { s, map, me } = ctx;
  const o = s.occupy!;
  // Se a origem ainda faz fronteira com inimigos, divide; senão, leva tudo.
  const fromThreat = map.adjacency[o.from].filter((n) => n !== o.to && s.owner[n] !== me).reduce((a, n) => a + s.armies[n], 0);
  if (fromThreat === 0) return { type: 'occupy', count: o.max };
  return { type: 'occupy', count: Math.max(o.min, Math.min(o.max, Math.ceil(o.max / 2))) };
}

/** Distância (em saltos por territórios próprios) até o inimigo mais próximo. */
function frontDistance(ctx: Ctx): number[] {
  const { s, map, me, mine } = ctx;
  const dist = new Array<number>(map.territoryCount).fill(Infinity);
  const queue: number[] = [];
  for (const t of mine) {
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

/** Leva exércitos do interior para a frente de batalha. */
function bestFortify(ctx: Ctx): Action {
  const { s, map, mine } = ctx;
  const dist = frontDistance(ctx);
  let best: { from: number; to: number; count: number; need: number } | null = null;
  for (const from of mine) {
    if (dist[from] === 0 || movableFrom(s, from) === 0) continue;
    for (const to of fortifyTargets(s, map, from)) {
      if (dist[from] - dist[to] <= 0) continue;
      const count = movableFrom(s, from);
      // Entre dois destinos, o que está mais ameaçado.
      const need = pressure(ctx, to) - s.armies[to];
      if (!best || count > best.count || (count === best.count && need > best.need)) best = { from, to, count, need };
    }
  }
  return best ? { type: 'fortify', from: best.from, to: best.to, count: best.count } : { type: 'endTurn' };
}
