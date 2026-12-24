// Mapas que já vêm com o encaixe de peças pronto.
import type { MapScope } from './generate';

/** O mapa do jogo. */
export const BOARD_SCOPE: MapScope = { kind: 'board' };

/**
 * Liga a escolha de outros mapas (países, continentes, tamanhos) na tela
 * inicial. Está desligada: por enquanto o jogo usa só o mapa-múndi. Tudo que
 * eles precisam continua aqui: gerador, encaixes prontos e tela de opções.
 */
export const OTHER_MAPS: boolean = false;

export const READY_SCOPES: MapScope[] = [
  { kind: 'world' },
  { kind: 'continents', ids: ['South America'] },
  { kind: 'continents', ids: ['North America'] },
  { kind: 'continents', ids: ['Europe'] },
  { kind: 'continents', ids: ['Africa'] },
  { kind: 'continents', ids: ['Asia'] },
  { kind: 'regions', a3: 'BRA' },
  { kind: 'regions', a3: 'USA' },
  { kind: 'countries', a3s: ['BRA', 'ARG', 'URY', 'PRY', 'CHL'] },
];
