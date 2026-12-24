// Tipos do motor de regras. Nada aqui depende de tela ou de geometria:
// o motor só conhece o grafo de territórios.

/** O que um território especial oferece a quem o domina: um nível a mais no dado de ataque ou de defesa. */
export type SpecialKind = 'atk' | 'def';

export interface GameMap {
  territoryCount: number;
  /** Vizinhos de cada território (terra ou mar, tanto faz para as regras). */
  adjacency: number[][];
  /** Tipo de cada território especial (null = comum). */
  special: (SpecialKind | null)[];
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

export type Phase = 'reinforce' | 'attack' | 'occupy' | 'fortify' | 'boost' | 'over';

export interface PendingOccupy {
  from: number;
  to: number;
  min: number;
  max: number;
}

export interface GameState {
  /** Muda quando o formato do estado muda (saves antigos são descartados). */
  version: 4;
  /** Semente da partida: sorteia os apelidos do mapa. */
  seed?: number;
  winMode: WinMode;
  rng: number;
  players: Player[];
  /** Dono de cada território (id do jogador). */
  owner: number[];
  armies: number[];
  /**
   * Nível dos dados por território: 0 = d6, 1 = d8, 2 = d10, 3 = d12. Vem dos
   * territórios especiais e fica até o território ser conquistado.
   */
  atkLevel: number[];
  defLevel: number[];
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
  /**
   * Reforços de dado em jogo: qual especial deu, a quem e onde está. Cada
   * especial dá um por jogador, e outro só se o primeiro se perder.
   */
  placed: { special: number; player: number; territory: number }[];
  /** Reforços de dado ainda a colocar na fase "boost". */
  boosts: Record<SpecialKind, number>;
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
  | { type: 'boost'; territory: number; kind: SpecialKind }
  | { type: 'endTurn' };

/** O que aconteceu ao aplicar uma ação; a interface usa para animar/registrar. */
export type GameEvent =
  | { type: 'placed'; player: number; territory: number; count: number }
  | { type: 'battle'; from: number; to: number; attacker: number; defender: number; atkDice: number[]; defDice: number[]; atkSides: number; defSides: number; atkLoss: number; defLoss: number }
  | { type: 'conquered'; player: number; territory: number; from: number }
  | { type: 'moved'; player: number; from: number; to: number; count: number }
  | { type: 'eliminated'; player: number; by: number }
  | { type: 'turnStarted'; player: number; round: number; reinforcements: number }
  | { type: 'boosted'; player: number; territory: number; kind: SpecialKind; level: number }
  | { type: 'won'; player: number; reason: 'objective' | 'domination' };

export class IllegalAction extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalAction';
  }
}
