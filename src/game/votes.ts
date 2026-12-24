// Votação dos últimos segundos: se o jogador da vez não posicionou as tropas,
// os adversários escolhem em quais territórios dele elas vão entrar.
import type { GameMap, GameState } from './types';
import { territoriesOf } from './engine';

/** Quantos territórios cada adversário pode escolher. */
export const MAX_VOTES = 4;

/** Divide as tropas na proporção dos votos (sobras vão para as maiores frações). */
export function shareByVotes(ballots: number[][], troops: number): { territory: number; count: number }[] {
  const votes = new Map<number, number>();
  for (const b of ballots) for (const t of b) votes.set(t, (votes.get(t) ?? 0) + 1);
  const total = [...votes.values()].reduce((a, b) => a + b, 0);
  if (total === 0) return [];
  const parts = [...votes].map(([territory, v]) => {
    const exact = (troops * v) / total;
    return { territory, votes: v, count: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let left = troops - parts.reduce((a, p) => a + p.count, 0);
  for (const p of [...parts].sort((a, b) => b.rest - a.rest || b.votes - a.votes || a.territory - b.territory)) {
    if (left === 0) break;
    p.count++;
    left--;
  }
  return parts.filter((p) => p.count > 0).map(({ territory, count }) => ({ territory, count }));
}

/** Voto de um bot: onde as tropas menos ajudam o jogador da vez e menos ameaçam o bot. */
export function botVote(s: GameState, map: GameMap, voter: number): number[] {
  const me = s.current;
  const harm = (t: number) => {
    const near = map.adjacency[t].filter((n) => s.owner[n] !== me);
    return near.length * 2 + near.filter((n) => s.owner[n] === voter).length * 6;
  };
  const sorted = territoriesOf(s, me).sort((a, b) => harm(a) - harm(b) || s.armies[b] - s.armies[a] || a - b);
  // Só os tão inofensivos quanto o melhor, até o limite de votos.
  return sorted.filter((t) => harm(t) <= harm(sorted[0]) + 2).slice(0, MAX_VOTES);
}
