// Objetivos secretos: gerados a partir do mapa, então valem para qualquer recorte.
import { shuffle, type RngHolder } from './rng';
import type { GameMap, GameState, Objective, Player } from './types';

/** Frações do mapa usadas nos objetivos de território. */
const TERRITORIES_SHARE = 0.56; // dominar ~56% do mapa
const TERRITORIES_ARMIES_SHARE = 0.42; // ~42% com 2+ exércitos cada
const FALLBACK_SHARE = 0.5; // quando o alvo de "eliminar" sai do jogo por outra mão

export function fallbackObjective(map: GameMap) {
  return { type: 'territories' as const, count: Math.round(map.territoryCount * FALLBACK_SHARE), minArmies: 1 };
}

/** Objetivos que não dependem dos jogadores (territórios e grupos). */
export function mapObjectives(map: GameMap): Objective[] {
  const n = map.territoryCount;
  const out: Objective[] = [
    { type: 'territories', count: Math.round(n * TERRITORIES_SHARE), minArmies: 1 },
    { type: 'territories', count: Math.round(n * TERRITORIES_ARMIES_SHARE), minArmies: 2 },
  ];
  // Pares de grupos que somam entre ~38% e ~50% do mapa; pares menores (25–38%)
  // ganham "+1 grupo à escolha" para manter a dificuldade parecida.
  const gs = map.groups;
  for (let i = 0; i < gs.length; i++) {
    for (let j = i + 1; j < gs.length; j++) {
      const share = (gs[i].territories.length + gs[j].territories.length) / n;
      if (share >= 0.38 && share <= 0.5) out.push({ type: 'groups', groups: [gs[i].id, gs[j].id], plusAny: 0 });
      else if (share >= 0.25 && share < 0.38 && gs.length >= 3) out.push({ type: 'groups', groups: [gs[i].id, gs[j].id], plusAny: 1 });
    }
  }
  return out;
}

/** Sorteia um objetivo diferente para cada jogador (o alvo de "eliminar" nunca é ele mesmo). */
export function assignObjectives(holder: RngHolder, map: GameMap, players: Player[]) {
  const pool: Objective[] = [
    ...mapObjectives(map),
    ...players.map((p) => ({ type: 'eliminate' as const, target: p.id, fallback: fallbackObjective(map) })),
  ];
  let deck = shuffle(holder, pool);
  for (const p of players) {
    let idx = deck.findIndex((o) => !(o.type === 'eliminate' && o.target === p.id));
    if (idx === -1) {
      // Baralho esgotado (muitos jogadores): reaproveita os objetivos de território.
      deck = shuffle(holder, mapObjectives(map).filter((o) => o.type === 'territories'));
      idx = 0;
    }
    p.objective = deck[idx];
    deck.splice(idx, 1);
  }
}

export function objectiveMet(s: GameState, map: GameMap, player: number): boolean {
  const obj = s.players[player].objective;
  if (!obj) return false;
  const owns = (t: number) => s.owner[t] === player;
  const ownsGroup = (id: string) => map.groups.find((g) => g.id === id)!.territories.every(owns);
  switch (obj.type) {
    case 'territories': {
      let n = 0;
      for (let t = 0; t < map.territoryCount; t++) if (owns(t) && s.armies[t] >= obj.minArmies) n++;
      return n >= obj.count;
    }
    case 'groups': {
      if (!obj.groups.every(ownsGroup)) return false;
      const extra = map.groups.filter((g) => !obj.groups.includes(g.id) && ownsGroup(g.id)).length;
      return extra >= obj.plusAny;
    }
    case 'eliminate':
      return !s.players[obj.target].alive;
  }
}

/** Progresso do objetivo de 0 a 1 (usado pelos bots e para mostrar ao jogador). */
export function objectiveProgress(s: GameState, map: GameMap, player: number): number {
  const obj = s.players[player].objective;
  if (!obj) return 0;
  const owns = (t: number) => s.owner[t] === player;
  switch (obj.type) {
    case 'territories': {
      let n = 0;
      for (let t = 0; t < map.territoryCount; t++) if (owns(t) && s.armies[t] >= obj.minArmies) n++;
      return Math.min(1, n / obj.count);
    }
    case 'groups': {
      const targets = obj.groups.flatMap((id) => map.groups.find((g) => g.id === id)!.territories);
      return targets.filter(owns).length / targets.length;
    }
    case 'eliminate': {
      const left = s.owner.filter((o) => o === obj.target).length;
      return 1 - left / map.territoryCount;
    }
  }
}

export function describeObjective(obj: Objective | null, map: GameMap, players: Player[]): string {
  if (!obj) return 'Conquistar o mundo inteiro.';
  const groupName = (id: string) => map.groups.find((g) => g.id === id)?.name ?? id;
  switch (obj.type) {
    case 'territories':
      return obj.minArmies > 1
        ? `Dominar ${obj.count} territórios com pelo menos ${obj.minArmies} exércitos em cada.`
        : `Dominar ${obj.count} territórios.`;
    case 'groups': {
      const names = obj.groups.map(groupName).join(' e ');
      return obj.plusAny > 0 ? `Dominar ${names}, e mais ${obj.plusAny} continente à sua escolha.` : `Dominar ${names} por completo.`;
    }
    case 'eliminate':
      return `Eliminar ${players[obj.target].name}. Se outro jogador fizer isso antes, seu objetivo passa a ser dominar ${obj.fallback.count} territórios.`;
  }
}
