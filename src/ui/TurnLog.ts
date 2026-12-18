// Registro de jogadas: um resumo por turno (reforços, ataques, conquistas,
// compras e remanejamentos), num painel lateral recolhível.
import { dieSides } from '../game/engine';
import type { Action, GameEvent, GameState } from '../game/types';
import type { MapData } from '../map/types';
import { $, esc, hex } from './dom';

const COLLAPSED_KEY = 'conquista.logCollapsed';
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
  income: number;
  placed: Map<number, number>;
  attacks: AttackLine[];
  buys: { territory: number; kind: 'atk' | 'def'; level: number; cost: number }[];
  moves: { from: number; to: number; count: number }[];
  eliminated: number[];
  won: 'objective' | 'domination' | null;
  timedOut: boolean;
}

export class TurnLog {
  private turns: TurnSummary[] = [];
  private showAll = false;
  private collapsed = localStorage.getItem(COLLAPSED_KEY) === '1';

  constructor(private map: MapData, private onToggle: () => void) {}

  get isCollapsed() {
    return this.collapsed;
  }

  /** Começa o registro no turno em andamento (partida nova ou carregada). */
  start(state: GameState) {
    this.turns = [];
    this.newTurn(state.round, state.current, null, 0);
    this.render(state);
  }

  private newTurn(round: number, player: number, reinforcements: number | null, income: number) {
    this.turns.push({ round, player, reinforcements, income, placed: new Map(), attacks: [], buys: [], moves: [], eliminated: [], won: null, timedOut: false });
    if (this.turns.length > MAX_TURNS) this.turns.shift();
  }

  /** Marca que o tempo do turno atual acabou. */
  markTimeout() {
    this.turns[this.turns.length - 1].timedOut = true;
  }

  /** Registra o resultado de uma ação. */
  record(action: Action, events: GameEvent[], state: GameState) {
    for (const e of events) {
      if (e.type === 'turnStarted') { this.newTurn(e.round, e.player, e.reinforcements, e.income); continue; }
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
        case 'upgraded':
          cur.buys.push({ territory: e.territory, kind: e.kind, level: e.level, cost: e.cost });
          break;
        case 'eliminated':
          cur.eliminated.push(e.player);
          break;
        case 'won':
          cur.won = e.reason;
          break;
      }
    }
    this.render(state);
  }

  render(state: GameState) {
    const el = $('log');
    el.hidden = false;
    el.classList.toggle('collapsed', this.collapsed);
    if (this.collapsed) {
      el.innerHTML = `<button id="log-open" class="log-tab" title="Mostrar jogadas">📜 Jogadas</button>`;
      el.querySelector<HTMLButtonElement>('#log-open')!.onclick = () => this.setCollapsed(false, state);
      return;
    }
    const shown = this.showAll ? this.turns : this.turns.slice(-2);
    const cards = shown.slice().reverse().map((t, k) => this.card(t, state, k === 0)).join('');
    el.innerHTML = `
      <div class="log-head">
        <b>Jogadas</b>
        <button id="log-all" class="mini ${this.showAll ? 'toggled' : 'secondary'}" title="Mostrar todos os turnos">${this.showAll ? 'Só os últimos' : 'Histórico'}</button>
        <button id="log-hide" class="mini secondary" title="Recolher">✕</button>
      </div>
      <div class="log-body">${cards}</div>`;
    el.querySelector<HTMLButtonElement>('#log-all')!.onclick = () => { this.showAll = !this.showAll; this.render(state); };
    el.querySelector<HTMLButtonElement>('#log-hide')!.onclick = () => this.setCollapsed(true, state);
  }

  private setCollapsed(on: boolean, state: GameState) {
    this.collapsed = on;
    localStorage.setItem(COLLAPSED_KEY, on ? '1' : '0');
    this.render(state);
    this.onToggle();
  }

  private card(t: TurnSummary, s: GameState, live: boolean): string {
    const p = s.players[t.player];
    const tn = (id: number) => esc(this.map.territories[id].name);
    const pn = (id: number) => `<b style="color:${hex(s.players[id].color)}">${esc(s.players[id].name)}</b>`;
    const rows: string[] = [];

    if (t.reinforcements !== null || t.placed.size) {
      const top = [...t.placed].sort((a, b) => b[1] - a[1]);
      const where = top.slice(0, 3).map(([id, n]) => `${tn(id)} +${n}`).join(', ') + (top.length > 3 ? `, +${top.length - 3} território(s)` : '');
      rows.push(row('＋', `Reforço <b>+${t.reinforcements ?? [...t.placed.values()].reduce((a, b) => a + b, 0)}</b>${t.income ? ` <span class="coin-text">◉ +${t.income}</span>` : ''}`, where));
    }
    for (const a of t.attacks) {
      const result = a.conquered
        ? `<span class="res win">conquistou${a.moved ? ` · moveu ${a.moved}` : ''}</span>`
        : `<span class="res lose">não conquistou</span>`;
      rows.push(`<div class="row atk"><span class="ic">⚔</span><div class="grow">
        <div>${tn(a.from)} → <b>${tn(a.to)}</b> <small>(${pn(a.defender)})</small> ${result}</div>
        <div class="dice-line">${diceSet(a.lastAtk, a.atkSides, 'a')}<span class="vs">×</span>${diceSet(a.lastDef, a.defSides, 'd')}
          <small>${a.battles > 1 ? `${a.battles} rolagens · ` : ''}perdas <span class="loss-a">−${a.atkLoss}</span> / <span class="loss-d">−${a.defLoss}</span></small></div>
      </div></div>`);
    }
    for (const b of t.buys) {
      rows.push(row('🛒', `Comprou <b>d${dieSides(b.level)}</b> de ${b.kind === 'atk' ? 'ataque' : 'defesa'} em ${tn(b.territory)}`, `−${b.cost} ◉`));
    }
    if (t.moves.length) {
      const total = t.moves.reduce((a, m) => a + m.count, 0);
      const detail = t.moves.slice(0, 3).map((m) => `${tn(m.from)} → ${tn(m.to)} ${m.count}`).join(', ') + (t.moves.length > 3 ? '…' : '');
      rows.push(row('↔', `Remanejou <b>${total}</b> exército(s)`, detail));
    }
    if (t.timedOut) rows.push(row('⏰', '<b>Tempo esgotado</b>', 'reforços restantes posicionados automaticamente'));
    for (const e of t.eliminated) rows.push(row('☠', `Eliminou ${pn(e)}`, ''));
    if (t.won) rows.push(row('🏆', `<b>Venceu</b> ${t.won === 'objective' ? 'cumprindo o objetivo' : 'conquistando todos os territórios'}`, ''));
    if (!rows.length) rows.push(`<div class="row muted">${live ? (p.kind === 'bot' ? 'Pensando…' : 'Em andamento…') : 'Sem jogadas.'}</div>`);

    return `<div class="tcard ${live ? 'live' : ''}" style="--pc:${hex(p.color)}">
      <div class="th"><span class="chip" style="background:${hex(p.color)}"></span><b>${esc(p.name)}</b><span class="r">Rodada ${t.round}</span></div>
      ${rows.join('')}
    </div>`;
  }
}

function row(icon: string, main: string, detail: string) {
  return `<div class="row"><span class="ic">${icon}</span><div class="grow">${main}${detail ? ` <small>${detail}</small>` : ''}</div></div>`;
}

function diceSet(values: number[], sides: number, side: 'a' | 'd') {
  return `<span class="dset ${side}" title="${side === 'a' ? 'Ataque' : 'Defesa'}: d${sides}">${values.map((v) => `<span class="die ${side}">${v}</span>`).join('')}<sub>d${sides}</sub></span>`;
}
