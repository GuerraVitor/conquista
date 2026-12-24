import type { MapData } from '../map/types';
import type { GameMap } from './types';

/** Parâmetros das regras, num lugar só para balancear com facilidade. */
export const RULES = {
  maxAttackDice: 3,
  maxDefenseDice: 2,
  minReinforcement: 3,
  /** Faces do dado por nível de reforço. */
  dieSides: [6, 8, 10, 12],
  /** Tropas em cada território no começo da partida. */
  startArmies: 3,
  /**
   * Reforço da primeira rodada, em fração do normal: do primeiro ao último a
   * jogar. Compensa a vantagem de quem começa (medida com `npm run maps:justica`).
   */
  firstRound: [0.25, 1],
  minPlayers: 1,
  maxPlayers: 10,
} as const;

/** Cores vivas, distintas entre si e do mar escuro. */
export const PLAYER_COLORS = [
  0xff5a5f, // vermelho
  0x3d9bff, // azul
  0x2fbf71, // verde
  0xf2a71b, // amarelo
  0xa66bff, // roxo
  0xff8a3d, // laranja
  0x1fc4c4, // ciano
  0xff7fc0, // rosa
  0xb07a4f, // marrom
  0xc9d6e2, // branco
];

export const PLAYER_COLOR_NAMES = ['Vermelho', 'Azul', 'Verde', 'Amarelo', 'Roxo', 'Laranja', 'Ciano', 'Rosa', 'Marrom', 'Branco'];

/**
 * Bônus de um grupo (continente): cresce com o tamanho e com o número de
 * "portas de entrada" (territórios que fazem fronteira com outros grupos),
 * porque grupos com mais entradas são mais difíceis de defender.
 */
export function groupBonus(territories: number[], adjacency: number[][]): number {
  const inGroup = new Set(territories);
  const entries = territories.filter((t) => adjacency[t].some((n) => !inGroup.has(n))).length;
  return Math.max(1, Math.round(territories.length * 0.4 + entries * 0.5));
}

/** Converte o mapa geográfico no grafo usado pelas regras. */
export function toGameMap(map: MapData): GameMap {
  const adjacency: number[][] = map.territories.map(() => []);
  for (const l of map.links) {
    adjacency[l.a].push(l.b);
    adjacency[l.b].push(l.a);
  }
  return {
    territoryCount: map.territories.length,
    adjacency,
    special: map.territories.map((t) => t.special),
    groupNoun: map.groupNoun ?? 'continente',
    groups: map.groups.map((g) => ({ id: g.id, name: g.name, territories: g.territories, bonus: groupBonus(g.territories, adjacency) })),
  };
}
