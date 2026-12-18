// Liga o motor de regras à tela: cliques no mapa viram ações, o estado
// resultante é desenhado no mapa e nos painéis, e os bots jogam sozinhos.
import { botAction } from '../game/bot';
import { applyAction, attackTargets, dieSides, fortifyTargets, incomeFor, movableFrom, nextUpgradeCost, reinforcementsFor, territoriesOf, upgradeBlocker, upgradedCount } from '../game/engine';
import { RULES } from '../game/rules';
import { describeObjective, objectiveProgress } from '../game/objectives';
import { IllegalAction, type Action, type GameEvent, type GameMap, type GameState } from '../game/types';
import type { MapConfig } from '../map/generate';
import type { MapView } from '../map/MapView';
import type { MapData } from '../map/types';
import { $, esc, hex, hideModal, showModal } from './dom';
import { TurnLog } from './TurnLog';

const SAVE_KEY = 'conquista.save.v2';
const FAST_KEY = 'conquista.fastBots';
const OVERLAY_KEY = 'conquista.bonusOverlay';
const ATTACK_COLOR = 0xff4d4d;
const FORTIFY_COLOR = 0x4dff88;

/** Pausa (ms) antes de cada tipo de ação dos bots, para dar para acompanhar. */
const BOT_DELAY: Record<Action['type'], number> = {
  place: 450, attack: 380, occupy: 250, endAttack: 300, fortify: 300, endTurn: 500, upgrade: 500,
};

/** Partida salva: a configuração do mapa (para gerá-lo de novo) e o estado. */
export interface SavedGame {
  config: MapConfig;
  state: GameState;
  /** Tempo por turno em segundos (0 = sem limite). */
  turnSeconds?: number;
}

/** Espaço dos painéis laterais (px), para enquadrar o mapa entre eles. */
const PANEL_LEFT = 274;
const PANEL_RIGHT = 352;
const PANEL_RIGHT_COLLAPSED = 64;

export function loadSave(): SavedGame | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const s = raw ? (JSON.parse(raw) as SavedGame) : null;
    // Saves de versões antigas não são compatíveis.
    return s && s.config && s.state?.version === 2 ? s : null;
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
  private turnLog: TurnLog;
  private botTimer = 0;
  /** Fim do tempo do turno (ms, relógio do navegador); 0 = sem cronômetro rodando. */
  private deadline = 0;
  private clockTimer = 0;
  private fast = localStorage.getItem(FAST_KEY) === '1';
  private overlay = localStorage.getItem(OVERLAY_KEY) === '1';
  /** Modo loja: clicar num território seu abre a compra de dados. */
  private shopMode = false;
  private destroyed = false;

  constructor(
    private config: MapConfig,
    private map: MapData,
    private gm: GameMap,
    private view: MapView,
    private state: GameState,
    private onNewGame: () => void,
    private turnSeconds = 0,
  ) {
    $('players').hidden = false;
    this.turnLog = new TurnLog(map, () => { this.applyInsets(); this.view.fitToScreen(); });
    this.turnLog.start(state);
    this.applyInsets();
    this.view.fitToScreen();
    window.addEventListener('keydown', this.onKey);
    this.view.setGroupBonuses(this.gm.groups);
    this.view.setBonusOverlay(this.overlay);
    this.clockTimer = window.setInterval(() => this.tickClock(), 250);
    this.render();
    // Partida salva no meio de uma conquista: reabre a escolha de ocupação.
    if (state.phase === 'occupy' && !this.isBotTurn()) { this.startClock(); this.askOccupy(); }
    else this.announceTurn();
    this.scheduleBot();
  }

  private applyInsets() {
    this.view.setInsets(PANEL_LEFT, this.turnLog.isCollapsed ? PANEL_RIGHT_COLLAPSED : PANEL_RIGHT);
  }

  private isBotTurn() {
    return this.state.players[this.state.current].kind === 'bot';
  }

  private humans() {
    return this.state.players.filter((p) => p.kind === 'human');
  }

  // ---- Entrada --------------------------------------------------------------

  handleClick(t: number, shift: boolean) {
    const s = this.state;
    if (s.phase === 'over' || this.isBotTurn() || !$('modal').hidden) return;
    const me = s.current;
    if (this.shopMode) {
      if (s.owner[t] !== me) return this.flash('Na loja, clique num território seu.');
      this.openShop(t);
      return;
    }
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

  private hovered: number | null = null;

  handleHover(t: number | null) {
    this.hovered = t;
    const tip = $('tooltip');
    if (t === null) { tip.hidden = true; return; }
    const s = this.state;
    const terr = this.map.territories[t];
    const owner = s.players[s.owner[t]];
    const group = this.gm.groups.find((g) => g.id === terr.group);
    const atk = dieSides(s.atkLevel[t]);
    const def = dieSides(s.defLevel[t]);
    tip.innerHTML = `<strong>${esc(terr.name)}</strong><br>
      <span class="chip" style="background:${hex(owner.color)}"></span> ${esc(owner.name)} · ${s.armies[t]} exército(s)<br>
      ${group ? `${this.noun(true)}: ${esc(group.name)} <b>(bônus +${group.bonus})</b><br>` : ''}
      ${terr.income > 0 ? `<span class="coin-text">◉ Polo econômico: +${terr.income} moeda(s)/turno</span><br>` : ''}
      Dados: ataque d${atk} · defesa d${def}<br>
      <small>${esc(terr.countries.slice(0, 4).join(', '))}${terr.countries.length > 4 ? '…' : ''}</small>`;
    tip.hidden = false;
  }

  private onKey = (e: KeyboardEvent) => {
    if (!$('modal').hidden) return;
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'Escape') { this.select(null); if (this.shopMode) this.toggleShop(); }
    if (e.key === 'b' || e.key === 'B') this.toggleOverlay();
    if ((e.key === 'l' || e.key === 'L') && this.canShop()) this.toggleShop();
    if (e.key === 'Enter') $('actions').querySelector<HTMLButtonElement>('button.primary')?.click();
    if (e.key === 'Home') this.view.fitToScreen();
  };

  // ---- Ações ----------------------------------------------------------------

  private dispatch(action: Action): boolean {
    try {
      const { state, events } = applyAction(this.state, this.gm, action);
      this.state = state;
      if (state.phase === 'over') clearSave();
      else localStorage.setItem(SAVE_KEY, JSON.stringify({ config: this.config, state, turnSeconds: this.turnSeconds } satisfies SavedGame));
      this.render();
      this.turnLog.record(action, events, state);
      this.handleEvents(events);
      if (state.phase === 'occupy' && !this.isBotTurn()) this.askOccupy();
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

  /** Agenda a próxima ação do bot da vez (uma por vez, com pausa). */
  private scheduleBot() {
    if (this.destroyed || this.botTimer || this.state.phase === 'over' || !this.isBotTurn()) return;
    const next = botAction(this.state, this.gm);
    const delay = BOT_DELAY[next.type] / (this.fast ? 5 : 1);
    this.botTimer = window.setTimeout(() => {
      this.botTimer = 0;
      if (this.destroyed) return;
      // Se um diálogo estiver aberto (ex.: aviso de eliminação), espera fechar.
      if (!$('modal').hidden) { this.botTimer = window.setTimeout(() => { this.botTimer = 0; this.scheduleBot(); }, 300); return; }
      this.dispatch(botAction(this.state, this.gm));
      this.scheduleBot();
    }, delay);
  }

  private handleEvents(events: GameEvent[]) {
    const s = this.state;
    for (const e of events) {
      switch (e.type) {
        case 'battle':
          this.view.pulse(e.to);
          break;
        case 'eliminated':
          if (s.players[e.player].kind === 'human' && s.phase !== 'over') this.humanEliminated(e.player);
          break;
        case 'upgraded':
          this.view.pulse(e.territory);
          break;
        case 'turnStarted':
          this.shopMode = false;
          this.deadline = 0;
          this.select(null);
          this.announceTurn();
          break;
      }
    }
  }

  // ---- Tempo por turno --------------------------------------------------------

  /** Liga o cronômetro do turno de um humano (se houver limite). */
  private startClock() {
    if (!this.turnSeconds || this.isBotTurn() || this.state.phase === 'over') { this.deadline = 0; return; }
    this.deadline = Date.now() + this.turnSeconds * 1000;
    this.renderTopbar();
  }

  private tickClock() {
    const el = document.getElementById('clock');
    if (!this.deadline) return;
    const left = Math.max(0, this.deadline - Date.now());
    if (el) {
      const sec = Math.ceil(left / 1000);
      el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      el.classList.toggle('low', sec <= 15);
      const bar = document.getElementById('clockbar');
      if (bar) bar.style.width = `${(left / (this.turnSeconds * 1000)) * 100}%`;
    }
    if (left === 0) this.timeUp();
  }

  /** Tempo esgotado: reforços restantes são posicionados e o turno acaba. */
  private timeUp() {
    this.deadline = 0;
    const me = this.state.current;
    if (!$('modal').hidden) hideModal();
    this.shopMode = false;
    this.select(null);
    this.turnLog.markTimeout();
    for (let guard = 0; guard < 1000; guard++) {
      const s = this.state;
      if (s.phase === 'over' || s.current !== me) break;
      let action: Action;
      if (s.phase === 'reinforce') {
        const bot = botAction(s, this.gm);
        action = bot.type === 'place' ? bot : { type: 'place', territory: territoriesOf(s, me)[0], count: s.reinforcements };
      } else if (s.phase === 'occupy') action = { type: 'occupy', count: s.occupy!.min };
      else if (s.phase === 'attack') action = { type: 'endAttack' };
      else action = { type: 'endTurn' };
      if (!this.dispatch(action)) break;
    }
    this.flash('⏰ Tempo esgotado: o turno passou para o próximo jogador.');
  }

  private select(t: number | null) {
    this.selected = t;
    this.renderHighlight();
  }

  // ---- Diálogos -------------------------------------------------------------

  private announceTurn() {
    const s = this.state;
    if (s.phase === 'over' || this.isBotTurn()) return;
    // Só faz sentido "passar a vez" quando há mais de um humano vivo.
    if (s.players.filter((x) => x.alive && x.kind === 'human').length < 2) { this.startClock(); return; }
    const p = s.players[s.current];
    const m = showModal(`
      <h2><span class="chip big" style="background:${hex(p.color)}"></span> Vez de ${esc(p.name)}</h2>
      <p>Rodada ${s.round} · você recebe <b>${s.reinforcements}</b> exércitos.</p>
      ${s.winMode === 'objective' ? '<p class="hint">Só você deve ver seu objetivo: use o botão "Meu objetivo".</p>' : ''}
      <div class="buttons"><button id="go" class="primary">Jogar</button></div>`);
    const go = m.querySelector<HTMLButtonElement>('#go')!;
    go.onclick = () => { hideModal(); this.startClock(); };
    go.focus();
  }

  private showObjective() {
    const s = this.state;
    const p = s.players[s.current];
    const pct = Math.round(objectiveProgress(s, this.gm, p.id) * 100);
    const m = showModal(`
      <h2>🎯 Objetivo de ${esc(p.name)}</h2>
      <p class="objective">${esc(describeObjective(p.objective, this.gm, s.players))}
        <div class="progress"><div style="width:${pct}%"></div></div></p>
      <div class="buttons"><button id="ok" class="primary">Fechar</button></div>`);
    m.querySelector<HTMLButtonElement>('#ok')!.onclick = () => hideModal();
  }

  private humanEliminated(player: number) {
    const humansAlive = this.state.players.filter((p) => p.alive && p.kind === 'human').length;
    const name = esc(this.state.players[player].name);
    if (humansAlive > 0) {
      const m = showModal(`<h2>☠ ${name} foi eliminado</h2><div class="buttons"><button id="ok" class="primary">Continuar</button></div>`);
      m.querySelector<HTMLButtonElement>('#ok')!.onclick = () => hideModal();
      return;
    }
    const m = showModal(`
      <h2>☠ ${name} foi eliminado</h2>
      <p>Não há mais humanos na partida. Você pode assistir os bots até o fim.</p>
      <div class="buttons"><button id="new" class="secondary">Nova partida</button><button id="watch" class="primary">Assistir</button></div>`);
    m.querySelector<HTMLButtonElement>('#watch')!.onclick = () => { hideModal(); this.setFast(true); };
    m.querySelector<HTMLButtonElement>('#new')!.onclick = () => { hideModal(); this.destroy(); clearSave(); this.onNewGame(); };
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
      if (this.state.armies[o.from] < 2) this.select(null);
    };
    ok.focus();
  }

  private showVictory() {
    const s = this.state;
    const w = s.players[s.winner!];
    const how = s.winMode === 'objective' && w.objective ? `cumpriu o objetivo: <i>${esc(describeObjective(w.objective, this.gm, s.players))}</i>` : 'conquistou todos os territórios!';
    const reveal = s.winMode === 'objective'
      ? `<h3>Objetivos</h3><ul class="reveal">${s.players.map((p) => `<li><span class="chip" style="background:${hex(p.color)}"></span> <b>${esc(p.name)}</b>: ${esc(describeObjective(p.objective, this.gm, s.players))}</li>`).join('')}</ul>`
      : '';
    const m = showModal(`
      <h2>🏆 ${esc(w.name)} venceu!</h2>
      <p>${esc(w.name)} ${how}</p>
      <p class="hint">Partida encerrada na rodada ${s.round}.</p>
      ${reveal}
      <div class="buttons"><button id="again" class="primary">Nova partida</button></div>`);
    m.querySelector<HTMLButtonElement>('#again')!.onclick = () => { hideModal(); this.destroy(); this.onNewGame(); };
  }

  // ---- Loja e camada de bônus ------------------------------------------------

  private canShop() {
    const s = this.state;
    return !this.isBotTurn() && ['reinforce', 'attack', 'fortify'].includes(s.phase);
  }

  private toggleShop() {
    this.shopMode = !this.shopMode && this.canShop();
    this.select(null);
    this.renderTopbar();
  }

  private toggleOverlay() {
    this.overlay = !this.overlay;
    localStorage.setItem(OVERLAY_KEY, this.overlay ? '1' : '0');
    this.view.setBonusOverlay(this.overlay);
    this.renderTopbar();
  }

  private openShop(t: number) {
    const s = this.state;
    const me = s.players[s.current];
    const terr = this.map.territories[t];
    const row = (kind: 'atk' | 'def', label: string) => {
      const level = kind === 'atk' ? s.atkLevel[t] : s.defLevel[t];
      const cost = nextUpgradeCost(level);
      const blocker = upgradeBlocker(s, t, kind);
      const now = `d${dieSides(level)}`;
      const next = cost === null ? '' : ` → <b>d${dieSides(level + 1)}</b>`;
      return `<div class="shop-row">
        <span>${label}: ${now}${next}</span>
        ${cost === null ? '<span class="hint">máximo</span>' : `<button data-buy="${kind}" class="primary" ${blocker ? 'disabled' : ''} title="${esc(blocker ?? '')}">Comprar · ${cost} ◉</button>`}
      </div>${blocker && cost !== null ? `<div class="hint shop-why">${esc(blocker)}</div>` : ''}`;
    };
    const m = showModal(`
      <h2>🛒 Loja · ${esc(terr.name)}</h2>
      <p>Você tem <b class="coin-text">${me.coins} moeda(s)</b>. Territórios melhorados: ${upgradedCount(s, me.id)}/${RULES.maxUpgradedTerritories}.</p>
      ${row('atk', 'Ataque (ataques que saem daqui)')}
      ${row('def', 'Defesa (quando atacarem aqui)')}
      <p class="hint">Quem conquistar este território herda os dados com um nível a menos.</p>
      <div class="buttons"><button id="close" class="secondary">Fechar</button></div>`);
    m.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => {
      b.onclick = () => {
        hideModal();
        if (this.dispatch({ type: 'upgrade', territory: t, kind: b.dataset.buy as 'atk' | 'def' })) this.openShop(t);
      };
    });
    m.querySelector<HTMLButtonElement>('#close')!.onclick = () => hideModal();
  }

  private setFast(on: boolean) {
    this.fast = on;
    localStorage.setItem(FAST_KEY, on ? '1' : '0');
    this.renderTopbar();
  }

  // ---- Desenho --------------------------------------------------------------

  private render() {
    const s = this.state;
    for (let t = 0; t < this.gm.territoryCount; t++) {
      this.view.setOwnerColor(t, s.players[s.owner[t]].color);
      this.view.setArmies(t, s.armies[t]);
      this.view.setDice(t, dieSides(s.atkLevel[t]), dieSides(s.defLevel[t]));
    }
    this.renderHighlight();
    this.renderTopbar();
    this.renderPlayers();
    if (this.hovered !== null) this.handleHover(this.hovered);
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
    const bot = this.isBotTurn();
    const hints: Record<GameState['phase'], string> = {
      reinforce: `Clique nos seus territórios para posicionar <b>${s.reinforcements}</b> exército(s). <kbd>Shift</kbd>+clique põe todos.`,
      attack: 'Selecione um território seu e clique num vizinho inimigo. <kbd>Shift</kbd>+clique ataca até conquistar.',
      occupy: 'Escolha quantos exércitos ocupam o território conquistado.',
      fortify: 'Mova exércitos entre territórios vizinhos seus. <kbd>Shift</kbd>+clique move todos.',
      over: '',
    };
    const hint = bot && s.phase !== 'over'
      ? 'Pensando…'
      : this.shopMode
        ? 'Loja: clique num território seu para comprar dados melhores. <kbd>Esc</kbd> sai da loja.'
        : hints[s.phase];
    // Etapas do turno, com a atual em destaque (a ocupação faz parte do ataque).
    const steps: GameState['phase'][] = ['reinforce', 'attack', 'fortify'];
    const now = s.phase === 'occupy' ? 'attack' : s.phase;
    const nowIdx = steps.indexOf(now);
    const stepsHtml = s.phase === 'over'
      ? `<span class="step now">${PHASE_LABEL.over}</span>`
      : steps.map((st, i) => `<span class="step ${i < nowIdx ? 'done' : i === nowIdx ? 'now' : ''}">${i + 1}. ${PHASE_LABEL[st]}</span>`).join('<span class="sep">›</span>');
    const clock = this.deadline
      ? `<div class="clock" title="Tempo restante no turno"><span id="clock">–:––</span><div class="clockbar"><div id="clockbar"></div></div></div>`
      : '';
    $('turn').innerHTML = `
      <div class="banner" style="--pc:${hex(p.color)}">
        <span class="chip big" style="background:${hex(p.color)}"></span>
        <div class="who-block">
          <div class="who">${esc(p.name)}${bot ? '<span class="bot-tag">BOT</span>' : ''}</div>
          <div class="sub">Rodada ${s.round}${bot && s.phase !== 'over' ? ' · jogando…' : ''}</div>
        </div>
        <div class="steps">${stepsHtml}</div>
        ${clock}
      </div>`;
    this.tickClock();
    const hintEl = $('hint');
    hintEl.innerHTML = hint;
    hintEl.hidden = !hint || (bot && s.phase !== 'over');

    const actions = $('actions');
    const btn = (id: string, label: string, cls = 'primary') => `<button id="${id}" class="${cls}">${label}</button>`;
    let html = '';
    const severalHumans = this.humans().length >= 2;
    if (!bot && s.phase !== 'over' && s.winMode === 'objective' && severalHumans) html += btn('objective', '🎯 Meu objetivo', 'secondary');
    if (this.canShop()) html += btn('shop', `🛒 Loja · ${p.coins} ◉`, this.shopMode ? 'toggled' : 'secondary');
    html += btn('overlay', this.overlay ? 'Ocultar bônus' : 'Mostrar bônus', this.overlay ? 'toggled' : 'secondary');
    if (!bot && s.phase === 'attack') html += btn('endAttack', 'Encerrar ataques ⏎');
    if (!bot && s.phase === 'fortify') html += btn('endTurn', 'Encerrar turno ⏎');
    if (s.players.some((x) => x.kind === 'bot')) html += btn('speed', this.fast ? 'Bots: rápido' : 'Bots: normal', 'secondary');
    html += btn('menu', 'Nova partida', 'secondary');
    actions.innerHTML = html;
    actions.querySelector<HTMLButtonElement>('#objective')?.addEventListener('click', () => this.showObjective());
    actions.querySelector<HTMLButtonElement>('#shop')?.addEventListener('click', () => this.toggleShop());
    actions.querySelector<HTMLButtonElement>('#overlay')!.onclick = () => this.toggleOverlay();
    actions.querySelector<HTMLButtonElement>('#endAttack')?.addEventListener('click', () => { this.select(null); this.dispatch({ type: 'endAttack' }); });
    actions.querySelector<HTMLButtonElement>('#endTurn')?.addEventListener('click', () => this.dispatch({ type: 'endTurn' }));
    actions.querySelector<HTMLButtonElement>('#speed')?.addEventListener('click', () => this.setFast(!this.fast));
    actions.querySelector<HTMLButtonElement>('#menu')!.onclick = () => this.confirmNewGame();
  }

  private renderPlayers() {
    const s = this.state;
    // Com um único humano, o objetivo dele fica sempre visível no painel.
    const humans = this.humans();
    let objectiveBox = '';
    if (s.winMode === 'objective' && humans.length === 1 && humans[0].alive) {
      const h = humans[0];
      const pct = Math.round(objectiveProgress(s, this.gm, h.id) * 100);
      objectiveBox = `<h3>🎯 Seu objetivo</h3><div class="objective">${esc(describeObjective(h.objective, this.gm, s.players))}
        <div class="progress"><div style="width:${pct}%"></div></div></div>`;
    }
    const rows = s.players.map((p) => {
      const terr = territoriesOf(s, p.id);
      const armies = terr.reduce((a, t) => a + s.armies[t], 0);
      const groups = this.gm.groups.filter((g) => g.territories.every((t) => s.owner[t] === p.id)).map((g) => g.name);
      return `<li class="${p.id === s.current ? 'current' : ''} ${p.alive ? '' : 'dead'}">
        <span class="chip" style="background:${hex(p.color)}"></span>
        <span class="name">${esc(p.name)}${p.kind === 'bot' ? '<span class="bot-tag">BOT</span>' : ''}</span>
        <span class="stats" title="territórios · exércitos · reforço do próximo turno">${terr.length} terr. · ${armies} exérc.${p.alive ? ` · <b>+${reinforcementsFor(s, this.gm, p.id)}</b>` : ''}</span>
        ${p.alive ? `<span class="stats coin-text" title="moedas · renda por turno">◉ ${p.coins} moeda(s) · +${incomeFor(s, this.gm, p.id)}/turno</span>` : ''}
        ${groups.length ? `<div class="groups">${groups.map(esc).join(', ')}</div>` : ''}
      </li>`;
    }).join('');
    const bonuses = this.gm.groups.map((g) => `<li>${esc(g.name)} <b>+${g.bonus}</b> <small>(${g.territories.length})</small></li>`).join('');
    $('players').innerHTML = `${objectiveBox}<h3>Jogadores</h3><ul class="plist">${rows}</ul><h3>Bônus por ${this.noun(false)}</h3><ul class="bonus">${bonuses}</ul>`;
  }

  private flashTimer = 0;
  private flash(msg: string) {
    const el = $('hint');
    el.hidden = false;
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

  /** "continente" ou "região" (com maiúscula se pedido). */
  private noun(capital: boolean) {
    const n = this.gm.groupNoun ?? 'continente';
    return capital ? n[0].toUpperCase() + n.slice(1) : n;
  }

  destroy() {
    this.destroyed = true;
    $('tooltip').hidden = true;
    $('hint').hidden = true;
    $('log').hidden = true;
    clearInterval(this.clockTimer);
    clearTimeout(this.botTimer);
    clearTimeout(this.flashTimer);
    window.removeEventListener('keydown', this.onKey);
  }
}
