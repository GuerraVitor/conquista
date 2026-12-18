// Liga o motor de regras à tela: cliques no mapa viram ações, e o estado
// resultante é desenhado no mapa e nos painéis.
import { applyAction, attackTargets, fortifyTargets, movableFrom, reinforcementsFor, territoriesOf } from '../game/engine';
import { IllegalAction, type Action, type GameEvent, type GameMap, type GameState } from '../game/types';
import type { MapView } from '../map/MapView';
import type { MapData } from '../map/types';
import { $, esc, hex, hideModal, showModal } from './dom';

const SAVE_KEY = 'conquista.save.v1';
const ATTACK_COLOR = 0xff4d4d;
const FORTIFY_COLOR = 0x4dff88;

export function loadSave(): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? (JSON.parse(raw) as GameState) : null;
  } catch {
    return null;
  }
}

export function clearSave() {
  localStorage.removeItem(SAVE_KEY);
}

const PHASE_LABEL: Record<GameState['phase'], string> = {
  reinforce: 'Reforço',
  attack: 'Ataque',
  occupy: 'Ocupação',
  fortify: 'Remanejamento',
  over: 'Fim de jogo',
};

export class GameScreen {
  private selected: number | null = null;
  private logLines: string[] = [];

  constructor(
    private map: MapData,
    private gm: GameMap,
    private view: MapView,
    private state: GameState,
    private onNewGame: () => void,
  ) {
    $('players').hidden = false;
    $('log').innerHTML = '';
    $('log').hidden = true;
    window.addEventListener('keydown', this.onKey);
    this.render();
    // Partida salva no meio de uma conquista: reabre a escolha de ocupação.
    if (state.phase === 'occupy') this.askOccupy();
    else this.announceTurn();
  }

  // ---- Entrada --------------------------------------------------------------

  handleClick(t: number, shift: boolean) {
    const s = this.state;
    const me = s.current;
    switch (s.phase) {
      case 'reinforce':
        if (s.owner[t] !== me) return this.flash('Reforce um território seu.');
        this.dispatch({ type: 'place', territory: t, count: shift ? s.reinforcements : 1 });
        return;

      case 'attack':
        if (s.owner[t] === me) {
          if (s.armies[t] < 2) return this.flash('Precisa de ao menos 2 exércitos para atacar.');
          this.select(this.selected === t ? null : t);
          return;
        }
        if (this.selected === null) return this.flash('Escolha primeiro um território seu para atacar.');
        if (!attackTargets(s, this.gm, this.selected).includes(t)) return this.flash('Esse território não faz fronteira com o selecionado.');
        if (shift) this.blitz(this.selected, t);
        else this.dispatch({ type: 'attack', from: this.selected, to: t });
        return;

      case 'fortify':
        if (s.owner[t] !== me) return this.flash('Só é possível mover entre territórios seus.');
        if (this.selected !== null && fortifyTargets(s, this.gm, this.selected).includes(t)) {
          const from = this.selected;
          this.dispatch({ type: 'fortify', from, to: t, count: shift ? movableFrom(s, from) : 1 });
          if (movableFrom(this.state, from) === 0) this.select(null);
          return;
        }
        if (movableFrom(s, t) === 0) return this.flash('Nenhum exército pode sair daqui neste turno.');
        this.select(this.selected === t ? null : t);
        return;
    }
  }

  handleBackground() {
    this.select(null);
  }

  handleHover(t: number | null) {
    const tip = $('tooltip');
    if (t === null) { tip.hidden = true; return; }
    const s = this.state;
    const terr = this.map.territories[t];
    const owner = s.players[s.owner[t]];
    const group = this.gm.groups.find((g) => g.id === terr.group);
    tip.innerHTML = `<strong>${esc(terr.name)}</strong><br>
      <span class="chip" style="background:${hex(owner.color)}"></span> ${esc(owner.name)} · ${s.armies[t]} exército(s)<br>
      <small>${esc(group?.name ?? '')} · ${esc(terr.countries.slice(0, 4).join(', '))}${terr.countries.length > 4 ? '…' : ''}</small>`;
    tip.hidden = false;
  }

  private onKey = (e: KeyboardEvent) => {
    if (!$('modal').hidden) return;
    if (e.key === 'Escape') this.select(null);
    if (e.key === 'Enter') $('actions').querySelector<HTMLButtonElement>('button.primary')?.click();
    if (e.key === 'Home') this.view.fitToScreen();
  };

  // ---- Ações ----------------------------------------------------------------

  private dispatch(action: Action): boolean {
    try {
      const { state, events } = applyAction(this.state, this.gm, action);
      this.state = state;
      this.handleEvents(events);
      if (state.phase === 'over') clearSave();
      else localStorage.setItem(SAVE_KEY, JSON.stringify(state));
      this.render();
      if (state.phase === 'occupy') this.askOccupy();
      if (state.phase === 'over') this.showVictory();
      return true;
    } catch (err) {
      if (err instanceof IllegalAction) { this.flash(err.message); return false; }
      throw err;
    }
  }

  /** Ataca repetidamente até conquistar ou não poder mais. */
  private blitz(from: number, to: number) {
    const me = this.state.current;
    while (this.state.phase === 'attack' && this.state.owner[to] !== me && this.state.armies[from] >= 2) {
      if (!this.dispatch({ type: 'attack', from, to })) break;
    }
  }

  private handleEvents(events: GameEvent[]) {
    const s = this.state;
    const tn = (t: number) => esc(this.map.territories[t].name);
    const pn = (p: number) => `<b style="color:${hex(s.players[p].color)}">${esc(s.players[p].name)}</b>`;
    const dice = (vals: number[], sides: number) => vals.map((v) => `<span class="die" title="d${sides}">${v}</span>`).join('');
    for (const e of events) {
      switch (e.type) {
        case 'battle':
          this.log(`${pn(e.attacker)} ${tn(e.from)} → ${tn(e.to)} ${dice(e.atkDice, e.atkSides)} × ${dice(e.defDice, e.defSides)} <small>(−${e.atkLoss} / −${e.defLoss})</small>`);
          this.view.pulse(e.to);
          break;
        case 'conquered':
          this.log(`${pn(e.player)} conquistou <b>${tn(e.territory)}</b>!`);
          break;
        case 'eliminated':
          this.log(`☠ ${pn(e.player)} foi eliminado por ${pn(e.by)}.`);
          break;
        case 'turnStarted':
          this.log(`<hr>Rodada ${e.round}: vez de ${pn(e.player)} (+${e.reinforcements} exércitos)`);
          this.select(null);
          this.announceTurn();
          break;
        case 'won':
          this.log(`🏆 ${pn(e.player)} venceu!`);
          break;
      }
    }
  }

  private select(t: number | null) {
    this.selected = t;
    this.renderHighlight();
  }

  // ---- Diálogos -------------------------------------------------------------

  private announceTurn() {
    const s = this.state;
    if (s.phase === 'over') return;
    const p = s.players[s.current];
    // Com vários humanos no mesmo computador, avisa de quem é a vez.
    if (s.players.filter((x) => x.alive && x.kind === 'human').length < 2) return;
    const m = showModal(`
      <h2><span class="chip big" style="background:${hex(p.color)}"></span> Vez de ${esc(p.name)}</h2>
      <p>Rodada ${s.round} · você recebe <b>${s.reinforcements}</b> exércitos.</p>
      <div class="buttons"><button id="go" class="primary">Jogar</button></div>`);
    const go = m.querySelector<HTMLButtonElement>('#go')!;
    go.onclick = () => hideModal();
    go.focus();
  }

  private askOccupy() {
    const o = this.state.occupy!;
    const from = esc(this.map.territories[o.from].name);
    const to = esc(this.map.territories[o.to].name);
    if (o.min === o.max) { this.dispatch({ type: 'occupy', count: o.min }); return; }
    const m = showModal(`
      <h2>Conquista!</h2>
      <p>Quantos exércitos mover de <b>${from}</b> para <b>${to}</b>?</p>
      <div class="occupy">
        <button id="omin" class="secondary">${o.min}</button>
        <input id="orange" type="range" min="${o.min}" max="${o.max}" value="${o.max}" />
        <button id="omax" class="secondary">${o.max}</button>
      </div>
      <p class="center"><b id="oval">${o.max}</b></p>
      <div class="buttons"><button id="ook" class="primary">Mover</button></div>`);
    const range = m.querySelector<HTMLInputElement>('#orange')!;
    const val = m.querySelector('#oval')!;
    range.oninput = () => { val.textContent = range.value; };
    m.querySelector<HTMLButtonElement>('#omin')!.onclick = () => { range.value = String(o.min); val.textContent = range.value; };
    m.querySelector<HTMLButtonElement>('#omax')!.onclick = () => { range.value = String(o.max); val.textContent = range.value; };
    const ok = m.querySelector<HTMLButtonElement>('#ook')!;
    ok.onclick = () => {
      hideModal();
      this.dispatch({ type: 'occupy', count: Number(range.value) });
      // Mantém a seleção no território de onde o ataque saiu, se ainda puder atacar.
      if (this.state.armies[o.from] < 2) this.select(null);
    };
    ok.focus();
  }

  private showVictory() {
    const w = this.state.players[this.state.winner!];
    const m = showModal(`
      <h2>🏆 ${esc(w.name)} conquistou o mundo!</h2>
      <p>Partida encerrada na rodada ${this.state.round}.</p>
      <div class="buttons"><button id="again" class="primary">Nova partida</button></div>`);
    m.querySelector<HTMLButtonElement>('#again')!.onclick = () => { hideModal(); this.destroy(); this.onNewGame(); };
  }

  // ---- Desenho --------------------------------------------------------------

  private render() {
    const s = this.state;
    for (let t = 0; t < this.gm.territoryCount; t++) {
      this.view.setOwnerColor(t, s.players[s.owner[t]].color);
      this.view.setArmies(t, s.armies[t]);
    }
    this.renderHighlight();
    this.renderTopbar();
    this.renderPlayers();
  }

  private renderHighlight() {
    const s = this.state;
    let targets: number[] = [];
    let color = ATTACK_COLOR;
    if (this.selected !== null) {
      if (s.phase === 'attack') targets = attackTargets(s, this.gm, this.selected);
      if (s.phase === 'fortify') { targets = fortifyTargets(s, this.gm, this.selected); color = FORTIFY_COLOR; }
    }
    this.view.setHighlight({ selected: this.selected, targets, targetColor: color });
  }

  private renderTopbar() {
    const s = this.state;
    const p = s.players[s.current];
    const hints: Record<GameState['phase'], string> = {
      reinforce: `Clique nos seus territórios para posicionar <b>${s.reinforcements}</b> exército(s). <kbd>Shift</kbd>+clique põe todos.`,
      attack: 'Selecione um território seu e clique num vizinho inimigo. <kbd>Shift</kbd>+clique ataca até conquistar.',
      occupy: 'Escolha quantos exércitos ocupam o território conquistado.',
      fortify: 'Mova exércitos entre territórios vizinhos seus. <kbd>Shift</kbd>+clique move todos.',
      over: '',
    };
    $('turn').innerHTML = `
      <span class="chip big" style="background:${hex(p.color)}"></span>
      <div><div class="who">${esc(p.name)} <small>· Rodada ${s.round} · ${PHASE_LABEL[s.phase]}</small></div>
      <div class="hint">${hints[s.phase]}</div></div>`;

    const actions = $('actions');
    const btn = (id: string, label: string, cls = 'primary') => `<button id="${id}" class="${cls}">${label}</button>`;
    let html = '';
    if (s.phase === 'attack') html = btn('endAttack', 'Encerrar ataques ⏎');
    if (s.phase === 'fortify') html = btn('endTurn', 'Encerrar turno ⏎');
    html += btn('menu', 'Nova partida', 'secondary');
    actions.innerHTML = html;
    actions.querySelector<HTMLButtonElement>('#endAttack')?.addEventListener('click', () => { this.select(null); this.dispatch({ type: 'endAttack' }); });
    actions.querySelector<HTMLButtonElement>('#endTurn')?.addEventListener('click', () => this.dispatch({ type: 'endTurn' }));
    actions.querySelector<HTMLButtonElement>('#menu')!.onclick = () => this.confirmNewGame();
  }

  private renderPlayers() {
    const s = this.state;
    const rows = s.players.map((p) => {
      const terr = territoriesOf(s, p.id);
      const armies = terr.reduce((a, t) => a + s.armies[t], 0);
      const groups = this.gm.groups.filter((g) => g.territories.every((t) => s.owner[t] === p.id)).map((g) => g.name);
      return `<li class="${p.id === s.current ? 'current' : ''} ${p.alive ? '' : 'dead'}">
        <span class="chip" style="background:${hex(p.color)}"></span>
        <span class="name">${esc(p.name)}</span>
        <span class="stats" title="territórios · exércitos · reforço do próximo turno">${terr.length} terr. · ${armies} exérc.${p.alive ? ` · <b>+${reinforcementsFor(s, this.gm, p.id)}</b>` : ''}</span>
        ${groups.length ? `<div class="groups">${groups.map(esc).join(', ')}</div>` : ''}
      </li>`;
    }).join('');
    const bonuses = this.gm.groups.map((g) => `<li>${esc(g.name)} <b>+${g.bonus}</b> <small>(${g.territories.length})</small></li>`).join('');
    $('players').innerHTML = `<h3>Jogadores</h3><ul class="plist">${rows}</ul><h3>Bônus por continente</h3><ul class="bonus">${bonuses}</ul>`;
  }

  private log(html: string) {
    this.logLines.push(html);
    if (this.logLines.length > 60) this.logLines.shift();
    const el = $('log');
    el.hidden = false;
    el.innerHTML = this.logLines.map((l) => `<div>${l}</div>`).join('');
    el.scrollTop = el.scrollHeight;
  }

  private flashTimer = 0;
  private flash(msg: string) {
    const el = $('turn').querySelector('.hint');
    if (!el) return;
    el.innerHTML = `<span class="warn">${esc(msg)}</span>`;
    clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => this.renderTopbar(), 2200);
  }

  private confirmNewGame() {
    const m = showModal(`
      <h2>Nova partida?</h2>
      <p>A partida atual continua salva até você começar outra.</p>
      <div class="buttons"><button id="no" class="secondary">Voltar</button><button id="yes" class="primary">Nova partida</button></div>`);
    m.querySelector<HTMLButtonElement>('#no')!.onclick = () => hideModal();
    m.querySelector<HTMLButtonElement>('#yes')!.onclick = () => { hideModal(); this.destroy(); this.onNewGame(); };
  }

  /** Só para depuração/testes. */
  get snapshot(): GameState {
    return this.state;
  }

  destroy() {
    window.removeEventListener('keydown', this.onKey);
  }
}
