// O que uma jogada mudaria, para mostrar antes de o jogador decidir.
import { territoriesOf } from './engine';
import { RULES } from './rules';
import type { GameMap, GameState } from './types';

export interface ConquestEffects {
  /** Continente que o atacante fecharia. */
  closes: { name: string; bonus: number } | null;
  /** Continente que o dono atual deixaria de ter completo. */
  breaks: { name: string; bonus: number } | null;
  /** Seria a primeira conquista da vez, a que garante uma carta. */
  card: boolean;
  /** É o último território do dono atual. */
  eliminates: boolean;
}

/** Consequências de o jogador da vez conquistar `t`. */
export function conquestEffects(s: GameState, map: GameMap, t: number): ConquestEffects {
  const me = s.current, foe = s.owner[t];
  const group = map.groups.find((g) => g.territories.includes(t));
  return {
    closes: group && group.territories.every((x) => x === t || s.owner[x] === me) ? group : null,
    breaks: group && group.territories.every((x) => s.owner[x] === foe) ? group : null,
    card: s.conquests === 0 && s.cards[me].length < RULES.maxCards,
    eliminates: territoriesOf(s, foe).length === 1,
  };
}

/** Territórios que eram de `player` em `before` e não são mais. */
export function lostSince(before: number[], now: number[], player: number): number[] {
  return before.flatMap((o, t) => (o === player && now[t] !== player ? [t] : []));
}

export interface Recap {
  /** Territórios que mudaram de dono, os perdidos primeiro. */
  changes: { territory: number; by: number; mine: boolean }[];
  /** Continentes que um adversário fechou nesse tempo. */
  closed: { player: number; name: string; bonus: number }[];
}

/** O que mudou no mapa desde a última vez de `player`. */
export function recapSince(before: number[], now: number[], map: GameMap, player: number): Recap {
  const changes = now.flatMap((by, territory) => (by !== before[territory] ? [{ territory, by, mine: before[territory] === player }] : []));
  const closed = map.groups.flatMap((g) => {
    const o = now[g.territories[0]];
    const whole = (own: number[]) => g.territories.every((t) => own[t] === o);
    return o !== player && whole(now) && !whole(before) ? [{ player: o, name: g.name, bonus: g.bonus }] : [];
  });
  return { changes: changes.sort((a, b) => Number(b.mine) - Number(a.mine)), closed };
}
