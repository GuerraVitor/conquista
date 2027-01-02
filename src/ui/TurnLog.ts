// Registro de jogadas: um resumo por turno (reforços, ataques, conquistas,
// reforços de dado e remanejamentos), mostrado na gaveta "Jogadas".
import type { Action, GameEvent, GameState, CardKind } from '../game/types';
import type { MapData } from '../map/types';
import { CARD_INFO } from './cards';
import { esc, hex, plural } from './dom';
import { icon, type IconName } from './icons';
import { symbolSvg } from './symbols';

const MAX_TURNS = 60;

interface AttackLine {
  from: number;
  to: number;
  defender: number;
  battles: number;
  atkLoss: number;
  defLoss: number;
  lastAtk: number[];
  lastDef: number[];
  atkSides: number;
  defSides: number;
  conquered: boolean;
  moved: number;
}

interface TurnSummary {
  round: number;
  player: number;
  reinforcements: number | null;
  placed: Map<number, number>;
  attacks: AttackLine[];
  card: { kind: CardKind; territory: number } | null;
  /** Conquistou e ganhou uma carta no fim da vez. */
  drew: boolean;
  moves: { from: number; to: number; count: number }[];
  eliminated: number[];
  won: 'objective' | 'domination' | null;
  /** O tempo acabou; `voted`: quantas tropas os adversários posicionaram. */
  timedOut: { voted: number } | null;
}

export class TurnLog {
  private turns: TurnSummary[] = [];

  constructor(private map: MapData) {}

  /** Começa o registro no turno em andamento (partida nova ou carregada). */
  start(state: GameState) {
    this.turns = [];
    this.newTurn(state.round, state.current, null);
  }

  private newTurn(round: number, player: number, reinforcements: number | null) {
    this.turns.push({ round, player, reinforcements, placed: new Map(), attacks: [], card: null, drew: false, moves: [], eliminated: [], won: null, timedOut: null });
    if (this.turns.length > MAX_TURNS) this.turns.shift();
  }

  /** Marca que o tempo do turno atual acabou. */
  markTimeout(voted: number) {
    this.turns[this.turns.length - 1].timedOut = { voted };
  }

  /** Reforço desfeito pelo jogador. */
  unplace(territory: number, count: number) {
    const { placed } = this.turns[this.turns.length - 1];
    const n = (placed.get(territory) ?? 0) - count;
    if (n > 0) placed.set(territory, n);
    else placed.delete(territory);
  }

  /** Registra o resultado de uma ação. */
  record(action: Action, events: GameEvent[]) {
    for (const e of events) {
      if (e.type === 'turnStarted') { this.newTurn(e.round, e.player, e.reinforcements); continue; }
      const cur = this.turns[this.turns.length - 1];
      switch (e.type) {
        case 'placed':
          cur.placed.set(e.territory, (cur.placed.get(e.territory) ?? 0) + e.count);
          break;
        case 'battle': {
          // Ataques seguidos do mesmo território ao mesmo alvo viram uma linha só.
          let line = cur.attacks.find((a) => a.from === e.from && a.to === e.to && !a.conquered);
          if (!line) {
            line = { from: e.from, to: e.to, defender: e.defender, battles: 0, atkLoss: 0, defLoss: 0, lastAtk: [], lastDef: [], atkSides: 6, defSides: 6, conquered: false, moved: 0 };
            cur.attacks.push(line);
          }
          line.battles++;
          line.atkLoss += e.atkLoss;
          line.defLoss += e.defLoss;
          line.lastAtk = e.atkDice;
          line.lastDef = e.defDice;
          line.atkSides = e.atkSides;
          line.defSides = e.defSides;
          break;
        }
        case 'conquered': {
          const line = [...cur.attacks].reverse().find((a) => a.to === e.territory);
          if (line) line.conquered = true;
          break;
        }
        case 'moved':
          if (action.type === 'occupy') {
            const line = [...cur.attacks].reverse().find((a) => a.from === e.from && a.to === e.to);
            if (line) line.moved = e.count;
          } else {
            cur.moves.push({ from: e.from, to: e.to, count: e.count });
          }
          break;
        case 'cardPlayed':
          cur.card = { kind: e.card, territory: e.territory };
          break;
        case 'cardDrawn':
          cur.drew = e.card !== null;
          break;
        case 'eliminated':
          cur.eliminated.push(e.player);
          break;
        case 'won':
          cur.won = e.reason;
          break;
      }
    }
  }

  /** Conteúdo da gaveta "Jogadas", do turno mais recente para o mais antigo. */
  html(state: GameState): string {
    return this.turns.slice().reverse().map((t, k) => this.card(t, state, k === 0)).join('');
  }

  private card(t: TurnSummary, s: GameState, live: boolean): string {
    const p = s.players[t.player];
    const tn = (id: number) => esc(this.map.territories[id].name);
    const pn = (id: number) => `<b class="pname">${symbolSvg(id, hex(s.players[id].color))} ${esc(s.players[id].name)}</b>`;
    const rows: string[] = [];

    if (t.reinforcements !== null || t.placed.size) {
      const top = [...t.placed].sort((a, b) => b[1] - a[1]);
      const where = top.slice(0, 3).map(([id, n]) => `${tn(id)} +${n}`).join(', ') + (top.length > 3 ? ` e mais ${plural(top.length - 3, 'território', 'territórios')}` : '');
      rows.push(row('plus', `Reforço <b>+${t.reinforcements ?? [...t.placed.values()].reduce((a, b) => a + b, 0)}</b>`, where));
    }
    if (t.card) rows.push(row(CARD_INFO[t.card.kind].icon, `Carta <b>${CARD_INFO[t.card.kind].name}</b> em ${tn(t.card.territory)}`, ''));
    for (const a of t.attacks) {
      const result = a.conquered
        ? `<span class="res win">conquistou${a.moved ? `, moveu ${a.moved}` : ''}</span>`
        : `<span class="res lose">não conquistou</span>`;
      rows.push(`<div class="row atk"><span class="ic">${icon('swords')}</span><div class="grow">
        <div>${tn(a.from)} → <b>${tn(a.to)}</b> <small>(${pn(a.defender)})</small> ${result}</div>
        <div class="dice-line">${diceSet(a.lastAtk, a.atkSides, 'a')}${diceSet(a.lastDef, a.defSides, 'd')}
          <small>${a.battles > 1 ? `${a.battles} rolagens, ` : ''}perdas: ataque ${a.atkLoss}, defesa ${a.defLoss}</small></div>
      </div></div>`);
    }
    if (t.moves.length) {
      const total = t.moves.reduce((a, m) => a + m.count, 0);
      const detail = t.moves.slice(0, 3).map((m) => `${tn(m.from)} → ${tn(m.to)} ${m.count}`).join(', ') + (t.moves.length > 3 ? '…' : '');
      rows.push(row('move', `Moveu <b>${plural(total, 'tropa', 'tropas')}</b>`, detail));
    }
    if (t.drew) rows.push(row('cards', 'Ganhou <b>uma carta</b>', ''));
    if (t.timedOut) rows.push(row('clock', '<b>Tempo esgotado</b>', t.timedOut.voted ? `os adversários posicionaram ${plural(t.timedOut.voted, 'tropa', 'tropas')} por votação` : ''));
    for (const e of t.eliminated) rows.push(row('skull', `Eliminou ${pn(e)}`, ''));
    if (t.won) rows.push(row('trophy', `<b>Venceu</b> ${t.won === 'objective' ? 'cumprindo o objetivo' : 'conquistando todos os territórios'}`, ''));
    if (!rows.length) rows.push(`<div class="row muted">${live ? (p.kind === 'bot' ? 'Pensando…' : 'Em andamento…') : 'Sem jogadas.'}</div>`);

    return `<div class="tcard ${live ? 'live' : ''}" style="--pc:${hex(p.color)}">
      <div class="th">${symbolSvg(p.id, hex(p.color))}<b>${esc(p.name)}</b><span class="r">Rodada ${t.round}</span></div>
      ${rows.join('')}
    </div>`;
  }
}

function row(name: IconName, main: string, detail: string) {
  return `<div class="row"><span class="ic">${icon(name)}</span><div class="grow">${main}${detail ? ` <small>${detail}</small>` : ''}</div></div>`;
}

function diceSet(values: number[], sides: number, side: 'a' | 'd') {
  return `<span class="dset ${side}" title="${side === 'a' ? 'Ataque' : 'Defesa'}: d${sides}">${values.map((v) => `<span class="die ${side}">${v}</span>`).join('')}</span>`;
}
