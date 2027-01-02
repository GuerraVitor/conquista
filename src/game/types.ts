// Tipos do motor de regras. Nada aqui depende de tela ou de geometria:
// o motor só conhece o grafo de territórios.

/**
 * Cartas, sorteadas para quem conquista ao menos um território na vez. Todas são
 * usadas num território próprio:
 * - troops: tropas extras na hora;
 * - attack: o território ataca com o dado maior até o fim da vez;
 * - fort: o território defende com o dado maior até ser conquistado, mesmo cercado.
 */
export type CardKind = 'troops' | 'attack' | 'fort';

export interface GameMap {
  territoryCount: number;
  /** Vizinhos de cada território (terra ou mar, tanto faz para as regras). */
  adjacency: number[][];
  groups: { id: string; name: string; territories: number[]; bonus: number }[];
  /** Como chamar os grupos nos textos ("continente" ou "região"). */
  groupNoun?: string;
}

export type PlayerKind = 'human' | 'bot';

/**
 * Objetivo secreto. Gerado a partir do mapa, então funciona em qualquer recorte.
 * - territories: dominar `count` territórios, cada um com ao menos `minArmies` exércitos;
 * - groups: dominar os grupos listados e mais `plusAny` grupo(s) à escolha;
 * - eliminate: eliminar o jogador `target` (se outro o eliminar, vira `fallback`).
 */
export type Objective =
  | { type: 'territories'; count: number; minArmies: number }
  | { type: 'groups'; groups: string[]; plusAny: number }
  | { type: 'eliminate'; target: number; fallback: { type: 'territories'; count: number; minArmies: number } };

export type WinMode = 'objective' | 'domination';

export interface Player {
  id: number;
  name: string;
  color: number;
  kind: PlayerKind;
  alive: boolean;
  /** null no modo "conquistar o mundo". */
  objective: Objective | null;
}

export type Phase = 'reinforce' | 'attack' | 'occupy' | 'fortify' | 'over';

export interface PendingOccupy {
  from: number;
  to: number;
  min: number;
  max: number;
}

export interface GameState {
  /** Muda quando o formato do estado muda (saves antigos são descartados). */
  version: 5;
  /** Semente da partida: sorteia os apelidos do mapa. */
  seed?: number;
  winMode: WinMode;
  rng: number;
  players: Player[];
  /** Dono de cada território (id do jogador). */
  owner: number[];
  armies: number[];
  /** Cartas na mão de cada jogador. */
  cards: CardKind[][];
  /** Quem joga já usou uma carta nesta vez. */
  cardPlayed: boolean;
  /** Território que ataca com o dado maior nesta vez (carta de ataque). */
  charged: number | null;
  /** Territórios com fortaleza. */
  forts: boolean[];
  /** Quem passou a última vez sem conquistar nada: recebe tropas a mais na próxima. */
  rested: boolean[];
  round: number;
  /** Quem abriu a partida; a rodada avança quando a vez volta para ele. */
  firstPlayer: number;
  current: number;
  phase: Phase;
  /** Exércitos ainda a posicionar na fase de reforço. */
  reinforcements: number;
  /** Conquistas feitas no turno atual. */
  conquests: number;
  occupy: PendingOccupy | null;
  /** Exércitos que chegaram por remanejamento neste turno e não podem andar de novo. */
  frozen: number[];
  winner: number | null;
}

export type Action =
  | { type: 'place'; territory: number; count: number }
  | { type: 'attack'; from: number; to: number }
  | { type: 'occupy'; count: number }
  | { type: 'endAttack' }
  | { type: 'fortify'; from: number; to: number; count: number }
  | { type: 'card'; card: CardKind; territory: number }
  | { type: 'endTurn' };

/** O que aconteceu ao aplicar uma ação; a interface usa para animar/registrar. */
export type GameEvent =
  | { type: 'placed'; player: number; territory: number; count: number }
  | { type: 'battle'; from: number; to: number; attacker: number; defender: number; atkDice: number[]; defDice: number[]; atkSides: number; defSides: number; atkLoss: number; defLoss: number }
  | { type: 'conquered'; player: number; territory: number; from: number }
  | { type: 'moved'; player: number; from: number; to: number; count: number }
  | { type: 'eliminated'; player: number; by: number }
  | { type: 'turnStarted'; player: number; round: number; reinforcements: number }
  | { type: 'cardPlayed'; player: number; card: CardKind; territory: number }
  /** `card` nulo: conquistou, mas a mão estava cheia. */
  | { type: 'cardDrawn'; player: number; card: CardKind | null }
  | { type: 'won'; player: number; reason: 'objective' | 'domination' };

export class IllegalAction extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalAction';
  }
}
