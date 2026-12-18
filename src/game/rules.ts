import type { MapData } from '../map/types';
import type { GameMap } from './types';

/** Parâmetros das regras, num lugar só para balancear com facilidade. */
export const RULES = {
  maxAttackDice: 3,
  maxDefenseDice: 2,
  minReinforcement: 3,
  /** Faces do dado por nível de upgrade. */
  dieSides: [6, 8, 10, 12],
  /** Custo em moedas para subir ao nível 1 (d8), 2 (d10) e 3 (d12). */
  upgradeCost: [4, 6, 9],
  /** Máximo de territórios com algum upgrade que um jogador pode ter comprado. */
  maxUpgradedTerritories: 3,
  minPlayers: 1,
  maxPlayers: 10,
} as const;

export const PLAYER_COLORS = [
  0xe53935, // vermelho
  0x1e88e5, // azul
  0x43a047, // verde
  0xfdd835, // amarelo
  0x8e24aa, // roxo
  0xfb8c00, // laranja
  0x00acc1, // ciano
  0xd81b60, // rosa
  0x6d4c41, // marrom
  0xeceff1, // branco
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
    income: map.territories.map((t) => t.income ?? 0),
    groupNoun: map.groupNoun ?? 'continente',
    groups: map.groups.map((g) => ({ id: g.id, name: g.name, territories: g.territories, bonus: groupBonus(g.territories, adjacency) })),
  };
}
