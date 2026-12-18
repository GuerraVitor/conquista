// Motor de regras: funções puras (estado + ação -> novo estado + eventos).
// Nenhuma função aqui altera o estado recebido.
import { assignObjectives, objectiveMet } from './objectives';
import { nextInt, rollDie, shuffle } from './rng';
import { RULES } from './rules';
import { IllegalAction, type Action, type GameEvent, type GameMap, type GameState, type Player, type PlayerKind, type WinMode } from './types';

export interface PlayerSetup {
  name: string;
  color: number;
  kind: PlayerKind;
}

export interface Result {
  state: GameState;
  events: GameEvent[];
}

// ---- Consultas ---------------------------------------------------------------

export function territoriesOf(s: GameState, player: number): number[] {
  const out: number[] = [];
  s.owner.forEach((o, t) => { if (o === player) out.push(t); });
  return out;
}

export function reinforcementsFor(s: GameState, map: GameMap, player: number): number {
  const owned = territoriesOf(s, player).length;
  let total = Math.max(RULES.minReinforcement, Math.floor(owned / 2));
  for (const g of map.groups) if (g.territories.every((t) => s.owner[t] === player)) total += g.bonus;
  return total;
}

export const dieSides = (level: number) => RULES.dieSides[Math.min(level, RULES.dieSides.length - 1)];

/** Territórios inimigos que `from` pode atacar agora. */
export function attackTargets(s: GameState, map: GameMap, from: number): number[] {
  if (s.phase !== 'attack' || s.owner[from] !== s.current || s.armies[from] < 2) return [];
  return map.adjacency[from].filter((n) => s.owner[n] !== s.current);
}

/** Quantos exércitos podem sair de `from` no remanejamento. */
export function movableFrom(s: GameState, from: number): number {
  return Math.max(0, s.armies[from] - 1 - s.frozen[from]);
}

export function fortifyTargets(s: GameState, map: GameMap, from: number): number[] {
  if (s.phase !== 'fortify' || s.owner[from] !== s.current || movableFrom(s, from) === 0) return [];
  return map.adjacency[from].filter((n) => s.owner[n] === s.current);
}

// ---- Início ------------------------------------------------------------------

export interface GameOptions {
  winMode?: WinMode;
}

export function newGame(map: GameMap, setups: PlayerSetup[], seed: number, options: GameOptions = {}): Result {
  if (setups.length < 2 || setups.length > RULES.maxPlayers) {
    throw new IllegalAction(`a partida precisa de 2 a ${RULES.maxPlayers} participantes`);
  }
  const winMode = options.winMode ?? 'objective';
  const n = map.territoryCount;
  const holder = { rng: seed >>> 0 };
  const players: Player[] = setups.map((p, id) => ({ id, name: p.name, color: p.color, kind: p.kind, alive: true, objective: null }));
  const first = nextInt(holder, players.length);
  if (winMode === 'objective') assignObjectives(holder, map, players);

  // Distribui os territórios embaralhados um a um. A distribuição começa pelo
  // último a jogar, para que as sobras fiquem com quem joga depois.
  const owner = new Array<number>(n).fill(-1);
  const order = shuffle(holder, Array.from({ length: n }, (_, i) => i));
  order.forEach((t, i) => {
    owner[t] = (first - 1 - (i % players.length) + players.length * 2) % players.length;
  });

  const s: GameState = {
    version: 1,
    winMode,
    rng: holder.rng,
    players,
    owner,
    armies: new Array(n).fill(1),
    atkLevel: new Array(n).fill(0),
    defLevel: new Array(n).fill(0),
    round: 1,
    firstPlayer: first,
    current: first,
    phase: 'reinforce',
    reinforcements: 0,
    conquests: 0,
    occupy: null,
    frozen: new Array(n).fill(0),
    winner: null,
  };
  s.reinforcements = reinforcementsFor(s, map, first);
  return { state: s, events: [{ type: 'turnStarted', player: first, round: 1, reinforcements: s.reinforcements }] };
}

// ---- Combate -----------------------------------------------------------------

/** Compara os dados do maior para o menor; empate é do defensor. */
export function resolveCombat(atk: number[], def: number[]): { atkLoss: number; defLoss: number } {
  const a = atk.slice().sort((x, y) => y - x);
  const d = def.slice().sort((x, y) => y - x);
  let atkLoss = 0, defLoss = 0;
  for (let i = 0; i < Math.min(a.length, d.length); i++) {
    if (a[i] > d[i]) defLoss++;
    else atkLoss++;
  }
  return { atkLoss, defLoss };
}

// ---- Ações -------------------------------------------------------------------

export function applyAction(prev: GameState, map: GameMap, action: Action): Result {
  if (prev.phase === 'over') throw new IllegalAction('a partida já terminou');
  const s: GameState = structuredClone(prev);
  const events: GameEvent[] = [];
  const me = s.current;
  const own = (t: number) => {
    if (t < 0 || t >= map.territoryCount) throw new IllegalAction('território inválido');
    return s.owner[t] === me;
  };
  const needPhase = (...phases: GameState['phase'][]) => {
    if (!phases.includes(s.phase)) throw new IllegalAction(`ação "${action.type}" não é permitida na fase "${s.phase}"`);
  };
  const adjacent = (a: number, b: number) => map.adjacency[a].includes(b);

  switch (action.type) {
    case 'place': {
      needPhase('reinforce');
      if (!own(action.territory)) throw new IllegalAction('só pode reforçar territórios próprios');
      if (!Number.isInteger(action.count) || action.count < 1 || action.count > s.reinforcements) {
        throw new IllegalAction('quantidade de reforço inválida');
      }
      s.armies[action.territory] += action.count;
      s.reinforcements -= action.count;
      events.push({ type: 'placed', player: me, territory: action.territory, count: action.count });
      if (s.reinforcements === 0) s.phase = 'attack';
      break;
    }

    case 'attack': {
      needPhase('attack');
      const { from, to } = action;
      if (!own(from)) throw new IllegalAction('ataque precisa sair de território próprio');
      if (own(to)) throw new IllegalAction('não pode atacar território próprio');
      if (!adjacent(from, to)) throw new IllegalAction('territórios não fazem fronteira');
      if (s.armies[from] < 2) throw new IllegalAction('precisa de ao menos 2 exércitos para atacar');

      const defender = s.owner[to];
      const atkSides = dieSides(s.atkLevel[from]);
      const defSides = dieSides(s.defLevel[to]);
      const nAtk = Math.min(RULES.maxAttackDice, s.armies[from] - 1);
      const nDef = Math.min(RULES.maxDefenseDice, s.armies[to]);
      const atkDice = Array.from({ length: nAtk }, () => rollDie(s, atkSides)).sort((a, b) => b - a);
      const defDice = Array.from({ length: nDef }, () => rollDie(s, defSides)).sort((a, b) => b - a);
      const { atkLoss, defLoss } = resolveCombat(atkDice, defDice);
      s.armies[from] -= atkLoss;
      s.armies[to] -= defLoss;
      events.push({ type: 'battle', from, to, attacker: me, defender, atkDice, defDice, atkSides, defSides, atkLoss, defLoss });

      if (s.armies[to] === 0) {
        s.owner[to] = me;
        s.conquests++;
        // Um território conquistado perde um nível de upgrade (ver plano).
        s.atkLevel[to] = Math.max(0, s.atkLevel[to] - 1);
        s.defLevel[to] = Math.max(0, s.defLevel[to] - 1);
        events.push({ type: 'conquered', player: me, territory: to, from });

        if (territoriesOf(s, defender).length === 0) {
          s.players[defender].alive = false;
          events.push({ type: 'eliminated', player: defender, by: me });
          // Quem tinha de eliminar esse jogador, e não foi quem eliminou, recebe o objetivo reserva.
          for (const p of s.players) {
            if (p.id !== me && p.objective?.type === 'eliminate' && p.objective.target === defender) p.objective = p.objective.fallback;
          }
        }
        if (territoriesOf(s, me).length === map.territoryCount) {
          // Conquistou tudo: move 1 exército para não deixar o território vazio.
          s.armies[from] -= 1;
          s.armies[to] = 1;
          s.phase = 'over';
          s.winner = me;
          events.push({ type: 'won', player: me, reason: 'domination' });
          break;
        }
        const min = Math.min(nAtk, s.armies[from] - 1);
        const max = s.armies[from] - 1;
        s.occupy = { from, to, min: Math.max(1, min), max };
        s.phase = 'occupy';
      }
      break;
    }

    case 'occupy': {
      needPhase('occupy');
      const o = s.occupy!;
      if (!Number.isInteger(action.count) || action.count < o.min || action.count > o.max) {
        throw new IllegalAction(`mova entre ${o.min} e ${o.max} exércitos`);
      }
      s.armies[o.from] -= action.count;
      s.armies[o.to] += action.count;
      events.push({ type: 'moved', player: me, from: o.from, to: o.to, count: action.count });
      s.occupy = null;
      s.phase = 'attack';
      break;
    }

    case 'endAttack': {
      needPhase('attack');
      s.phase = 'fortify';
      break;
    }

    case 'fortify': {
      needPhase('fortify');
      const { from, to, count } = action;
      if (!own(from) || !own(to)) throw new IllegalAction('só pode mover entre territórios próprios');
      if (!adjacent(from, to)) throw new IllegalAction('territórios não fazem fronteira');
      if (!Number.isInteger(count) || count < 1 || count > movableFrom(s, from)) {
        throw new IllegalAction(`pode mover no máximo ${movableFrom(s, from)} exército(s) daqui`);
      }
      s.armies[from] -= count;
      s.armies[to] += count;
      s.frozen[to] += count;
      events.push({ type: 'moved', player: me, from, to, count });
      break;
    }

    case 'endTurn': {
      needPhase('attack', 'fortify');
      let next = me;
      do {
        next = (next + 1) % s.players.length;
        if (next === s.firstPlayer) s.round++;
      } while (!s.players[next].alive);
      s.current = next;
      s.phase = 'reinforce';
      s.conquests = 0;
      s.frozen.fill(0);
      s.reinforcements = reinforcementsFor(s, map, next);
      events.push({ type: 'turnStarted', player: next, round: s.round, reinforcements: s.reinforcements });
      break;
    }

    default:
      throw new IllegalAction('ação desconhecida');
  }

  // Objetivo cumprido durante o próprio turno: vitória imediata.
  if (s.phase !== 'over' && s.players[me].alive && objectiveMet(s, map, me)) {
    if (s.phase === 'occupy') {
      // Fecha a conquista pendente com o mínimo, para o estado final ficar válido.
      const o = s.occupy!;
      s.armies[o.from] -= o.min;
      s.armies[o.to] += o.min;
      s.occupy = null;
    }
    s.phase = 'over';
    s.winner = me;
    events.push({ type: 'won', player: me, reason: 'objective' });
  }
  return { state: s, events };
}
