// Liga o motor de regras à tela: toques no mapa viram ações, o estado
// resultante é desenhado, e os bots jogam sozinhos.
//
// O mapa ocupa a tela toda. Por cima dele ficam só a barra de domínio (em
// cima), a bola da vez e poucos botões (embaixo). Atacar e mover abrem um
// painel na base da tela.
import { autoTurn, botAction, planCombat, type Combat } from '../game/bot';
import { applyAction, attackSides, attackTargets, canFortify, cardBlocker, defenseSides, fortifyTargets, isSieged, isSupported, movableFrom, reinforcementsFor, territoriesOf } from '../game/engine';
import { setBackInGame } from './back';
import { CARD_INFO, cardHtml } from './cards';
import { canFullscreen, isFullscreen, toggleFullscreen } from './fullscreen';
import { conquestOdds } from '../game/odds';
import { describeObjective, objectiveProgress } from '../game/objectives';
import { RULES } from '../game/rules';
import { IllegalAction, type Action, type GameEvent, type GameMap, type GameState, type CardKind } from '../game/types';
import { conquestEffects, lostSince, recapSince } from '../game/preview';
import { botVote, MAX_VOTES, shareByVotes } from '../game/votes';
import type { MapConfig } from '../map/generate';
import { groupColor, type MapView } from '../map/MapView';
import { roundedCorners } from '../map/pieces';
import type { MapData } from '../map/types';
import { turnKey, type NetPlay } from '../net/NetPlay';
import { roomLink } from '../net/room';
import { $, esc, hex, hideModal, plural, showModal, textOn } from './dom';
import { diceHtml, DiceRoller, type Side } from './DiceRoller';
import { introSeen, showGuide, showIntro } from './guide';
import { icon, type IconName } from './icons';
import { symbolSvg } from './symbols';
import { ALERT_SECONDS, clock, TurnBall } from './TurnBall';
import { TurnLog } from './TurnLog';

const SAVE_KEY = 'conquista.save.v5';
const SPEED_KEY = 'conquista.fastBots';
const OVERLAY_KEY = 'conquista.bonusOverlay';

/** Pausa (ms) antes de cada tipo de ação dos bots, para dar para acompanhar. */
const BOT_DELAY: Record<Action['type'], number> = {
  place: 300, attack: 260, occupy: 260, endAttack: 60, fortify: 260, endTurn: 200, card: 450,
};
/** Pausa a mais depois de um combate contra alguém deste aparelho, para ler o resultado. */
const READ_DEFENSE_MS = 250;
/** Normal: dá para acompanhar, com os dados quando atacam você. Rápida: só os ataques no mapa. Turbo: vai direto à sua vez. */
const BOT_SPEEDS = [
  { label: 'Normal', times: 1 },
  { label: 'Rápida', times: 3 },
  { label: 'Turbo', times: 25 },
];
/** Segundos finais da vez: hora de reforçar os dados ou, se faltarem tropas, da votação. */
const FINAL_SECONDS = 10;
/** Folga para a jogada final de outro aparelho chegar. */
const OVERDUE_SECONDS = 5;
/** Tempo da bola no centro, anunciando a vez, antes de um bot começar. */
const BOT_ANNOUNCE_MS = 500;

/** Partida salva: a configuração do mapa (para gerá-lo de novo) e o estado. */
export interface SavedGame {
  config: MapConfig;
  state: GameState;
  /** Tempo por turno em segundos. */
  turnSeconds?: number;
  /** Sala de uma partida a distância criada neste aparelho. */
  room?: { code: string; seats: (string | null)[] };
}

export function loadSave(): SavedGame | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const s = raw ? (JSON.parse(raw) as SavedGame) : null;
    // Saves de versões antigas não são compatíveis.
    return s && s.config && s.state?.version === 5 ? s : null;
  } catch {
    return null;
  }
}

export function clearSave() {
  localStorage.removeItem(SAVE_KEY);
}

/** Celular em pé: os controles ficam numa barra só, embaixo. Igual ao style.css. */
const DOCK = matchMedia('(max-width: 759px) and (orientation: portrait)');
/** Distância entre alvos para o dedo não errar. */
const TOUCH_GAP = 48;
/** Espaço dos dados, que no celular flutuam acima do painel de combate. */
const DICE_ROOM = 104;

type Sheet = 'players' | 'log' | 'objective' | 'cards';

type Battle = Extract<GameEvent, { type: 'battle' }>;
const armiesText = (n: number) => plural(n, 'tropa', 'tropas');
const lossText = (n: number) => (n ? `perdeu ${armiesText(n)}` : 'não perdeu');
/** Escurece uma cor, para a lateral dos botões e das peças. */
const shade = (color: number, k = 0.66) => hex([16, 8, 0].reduce((v, b) => v | (Math.round(((color >> b) & 255) * k) << b), 0));

export class GameScreen {
  private selected: number | null = null;
  /** Alvo escolhido para atacar, ou destino do remanejamento. */
  private target: number | null = null;
  /** Exércitos no controle deslizante (ocupação e remanejamento). */
  private moveCount = 1;
  private lastBattle: Extract<GameEvent, { type: 'battle' }> | null = null;
  /** Última jogada, em uma frase: é como se acompanha os bots. */
  private feed = '';
  private sheet: Sheet | null = null;
  private turnLog: TurnLog;
  private botTimer = 0;
  private ball: TurnBall;
  /** Reforços desta vez, para o botão de desfazer. */
  private undo: { state: GameState; territory: number; count: number }[] = [];
  /** Toque longo posicionando tropas em sequência. */
  private holdTimer = 0;
  /** "Atacar" em andamento, uma rolagem por vez. */
  /** Atacando até o fim. */
  private blitzing = false;
  /** Várias jogadas de uma vez: só a última desenha a tela. */
  private quiet = false;
  /** Pausa a mais antes da próxima jogada do bot. */
  private botRest = 0;
  /** O resumo do que mudou está aberto. */
  private recap = false;
  /** Rolagens do combate em andamento que chegam de outro aparelho. */
  private incoming: Battle[] = [];
  /** Dados rolando: a jogada só vale quando eles param. */
  private rolling = false;
  private dice = new DiceRoller();
  private defenseDice = new DiceRoller();
  private defenseTimer = 0;
  /** Segundos que restam na vez, e se o relógio está andando. */
  private left = 0;
  private running = false;
  private lastTick = performance.now();
  private clockTimer = 0;
  private toastTimer = 0;
  private speed = Math.min(BOT_SPEEDS.length - 1, Number(localStorage.getItem(SPEED_KEY)) || 0);
  private overlay = localStorage.getItem(OVERLAY_KEY) === '1';
  /** Carta escolhida: o próximo toque num território usa. */
  private card: CardKind | null = null;
  private cardTimer = 0;
  /** Votação em andamento: escolhas de cada adversário; `voter` é a pessoa votando agora. */
  private vote: { ballots: Map<number, number[]>; bots: { id: number; at: number }[]; voter: number | null } | null = null;
  private destroyed = false;
  /** A vez acabou de começar (o primeiro lance do bot espera o anúncio). */
  private starting = false;
  private width = window.innerWidth;

  constructor(
    private config: MapConfig,
    private map: MapData,
    private gm: GameMap,
    private view: MapView,
    private state: GameState,
    private onNewGame: () => void,
    private turnSeconds: number,
    private net: NetPlay | null = null,
  ) {
    document.body.classList.add('playing');
    this.left = turnSeconds;
    this.ball = new TurnBall(turnSeconds, () => this.applyInsets());
    this.turnLog = new TurnLog(map);
    this.turnLog.start(state);
    window.addEventListener('keydown', this.onKey);
    setBackInGame(() => this.handleBack());
    window.addEventListener('resize', this.onResize);
    window.addEventListener('pointerdown', this.hideInfo, true);
    if (state.phase === 'occupy') this.moveCount = state.occupy!.min;
    this.render();
    this.frameMap();
    this.view.setBonusOverlay(this.overlay);
    this.renderToggle();
    this.renderZoom();
    this.clockTimer = window.setInterval(() => this.tickClock(), 200);
    if (state.phase === 'occupy' && !this.watching()) this.startClock();
    else this.announceTurn();
    if (!introSeen() && this.humans().length === 1 && state.phase !== 'over') {
      const me = this.humans()[0];
      this.paused = !this.net;
      showIntro(state.winMode === 'objective' ? describeObjective(me.objective, gm, state.players) : 'conquiste o mapa inteiro.', () => { this.paused = false; this.showBanner(); });
    }
    this.net?.start({
      state: () => this.state,
      left: () => this.left,
      play: (action) => this.remotePlay(action),
      reset: (next, left) => this.remoteReset(next, left),
      vote: (seat, turn, ballot) => this.remoteVote(seat, turn, ballot),
      status: (text) => { $('net').textContent = text; $('net').hidden = !text; },
    });
    this.scheduleBot();
  }

  // ---- Partida a distância ----------------------------------------------------

  private remotePlay(action: Action): boolean {
    const ok = this.dispatch(action, true);
    this.scheduleBot();
    return ok;
  }

  private remoteReset(next: GameState, left?: number) {
    const sameTurn = turnKey(next) === turnKey(this.state);
    this.state = next;
    this.undo = [];
    this.selected = this.target = this.card = null;
    if (next.phase === 'occupy') this.moveCount = next.occupy!.min;
    if (!sameTurn) {
      this.vote = null;
      this.view.setVotes(new Map());
      this.feed = '';
      this.turnLog.start(next);
      this.announceTurn();
    }
    if (left !== undefined) this.left = left;
    this.save();
    this.render();
    this.scheduleBot();
    if (next.phase === 'over') this.showVictory();
  }

  private remoteVote(seat: number, turn: number, ballot: number[]) {
    const s = this.state;
    if (s.phase !== 'reinforce' || turn !== turnKey(s) || !s.players[seat].alive || seat === s.current) return;
    if (!this.vote) this.startVote();
    this.vote!.ballots.set(seat, ballot.filter((t) => s.owner[t] === s.current).slice(0, MAX_VOTES));
    this.showVotes();
  }

  private isBotTurn() {
    return this.state.players[this.state.current].kind === 'bot';
  }

  /** A vez não é de alguém que joga neste aparelho. */
  private watching() {
    return this.isBotTurn() || (this.net !== null && this.state.current !== this.net.mySeat);
  }

  /** Pessoas que jogam neste aparelho. */
  private humans() {
    return this.state.players.filter((p) => p.kind === 'human' && (!this.net || p.id === this.net.mySeat));
  }

  /** Este aparelho joga pelos bots e decide quando o tempo de alguém acabou. */
  private leads() {
    return !this.net || this.net.host;
  }

  private terr(t: number) {
    return esc(this.map.territories[t].name);
  }

  // ---- Enquadramento ----------------------------------------------------------

  /** Mede as barras e mostra o mapa no espaço que sobra. */
  private applyInsets() {
    const low = matchMedia('(orientation: landscape) and (max-height: 520px)').matches;
    const panel = this.recap ? $('recap') : $('panel');
    const open = !panel.hidden;
    // offsetTop/Left ignoram a animação de abertura do painel.
    const p = { top: panel.offsetTop, left: panel.offsetLeft };
    const actions = $('actions').getBoundingClientRect();
    document.body.style.setProperty('--dock', `${$('actions').offsetHeight}px`);
    if (DOCK.matches) {
      const dice = !this.recap && open && this.state.phase === 'attack' ? DICE_ROOM : 0;
      this.view.setInsets({ top: $('topbar').getBoundingClientRect().bottom + 6, left: 6, right: 6, bottom: window.innerHeight - (open ? p.top - dice : actions.top) + 6 });
      return;
    }
    const wide = window.innerWidth >= 760;
    // Mesmos limites do style.css: em coluna no computador, a legenda não gasta altura.
    const desk = window.innerHeight >= 660;
    const legend = low || !wide || (desk && window.innerWidth >= 1140) ? 8 : desk && window.innerWidth >= 900 ? 76 : 62;
    // Celular deitado: o painel é uma coluna à direita e os botões ficam nos cantos.
    this.view.setInsets({
      // O lugar da legenda de bônus fica sempre reservado, e ligar os bônus não mexe no mapa.
      top: $('status').getBoundingClientRect().bottom + legend,
      left: low ? 116 : 6,
      right: low ? window.innerWidth - (open ? p.left : actions.left) + 8 : 6,
      bottom: low ? 8 : window.innerHeight - (open ? p.top : $('caption').getBoundingClientRect().top) + 6,
    });
    this.ball.setLift(open && !low ? window.innerHeight - p.top : 0);
  }

  /** Territórios seus que fazem fronteira com inimigos. */
  private front(player: number) {
    const s = this.state;
    const mine = territoriesOf(s, player), edge = mine.filter((t) => this.gm.adjacency[t].some((n) => s.owner[n] !== player));
    return edge.length ? edge : mine;
  }

  /** Alterna entre o mapa inteiro e perto da frente de batalha. */
  private toggleFrame() {
    this.applyInsets();
    if (!this.view.whole) { this.view.showWhole(); return; }
    const me = this.humans().find((p) => p.alive) ?? this.state.players[this.state.current];
    this.view.showMost(this.front(me.id), true);
  }

  private frameMap() {
    this.applyInsets();
    this.view.setGroupBonuses(this.gm.groups, window.innerHeight <= 520);
    const s = this.state;
    const me = this.humans().find((p) => p.alive) ?? s.players[s.current];
    this.view.fitForPlay(territoriesOf(s, me.id));
  }

  private onResize = () => {
    // Só a altura muda quando a barra do navegador some: aí não mexe na câmera.
    if (window.innerWidth === this.width) { this.ball.place(); this.applyInsets(); return; }
    this.width = window.innerWidth;
    // Um quadro depois, para medir o leiaute já virado.
    requestAnimationFrame(() => { if (!this.destroyed) { this.ball.place(); this.frameMap(); } });
  };

  // ---- Entrada --------------------------------------------------------------

  handleClick(t: number, shift: boolean, x = 0, y = 0) {
    const s = this.state;
    if (!$('modal').hidden || this.busy) return;
    this.closeRecap();
    // Fora da própria vez, tocar mostra as informações do território.
    if (this.vote?.voter != null) { this.castVote(this.vote.voter, t); return; }
    if (s.phase === 'over' || this.watching()) { this.showInfo(t, x, y); return; }
    const me = s.current;
    if (this.card) { this.playCard(this.card, t); return; }
    switch (s.phase) {
      case 'reinforce': {
        if (s.owner[t] !== me) return this.flash('Reforce um território seu.');
        this.placeTroops(t, shift ? s.reinforcements : 1);
        return;
      }

      case 'attack':
        if (s.owner[t] === me) {
          if (this.selected === t) return this.select(null);
          if (s.armies[t] < 2) return this.flash('Precisa de ao menos 2 tropas para atacar.');
          if (!attackTargets(s, this.gm, t).length) return this.flash('Nenhum inimigo faz fronteira com esse território.');
          this.select(t);
          return;
        }
        if (this.selected === null) return this.flash('Escolha primeiro um território seu.');
        if (!attackTargets(s, this.gm, this.selected).includes(t)) return this.flash('Esse território não faz fronteira com o selecionado.');
        if (shift) void this.blitz(this.selected, t);
        else this.select(this.selected, t);
        return;

      case 'occupy':
        // Tocar no destino manda mais uma; na origem, traz uma de volta.
        if (t === s.occupy!.to) this.changeMove(this.moveCount + 1);
        else if (t === s.occupy!.from) this.changeMove(this.moveCount - 1);
        else this.flash('Escolha primeiro quantas tropas ocupam o território.');
        return;

      case 'fortify':
        if (s.owner[t] !== me) return this.flash('Só é possível mover entre territórios seus.');
        if (this.selected === t) return this.select(null);
        if (this.selected !== null && fortifyTargets(s, this.gm, this.selected).includes(t)) {
          this.moveCount = 1;
          this.select(this.selected, this.target === t ? null : t);
          return;
        }
        if (movableFrom(s, t) === 0) return this.flash(s.frozen[t] ? 'Essas tropas já andaram nesta vez.' : 'Precisa de ao menos 2 tropas para mover.');
        if (!fortifyTargets(s, this.gm, t).length) return this.flash('Esse território não tem vizinhos seus.');
        this.select(t);
        return;
    }
  }

  handleBackground() {
    this.closeRecap();
    if (this.card) this.holdCard(null);
    else if (this.selected !== null && !this.busy) this.select(null);
  }

  /** Segurar o dedo: posiciona várias tropas num território seu, ou mostra os detalhes. */
  handleLongPress(t: number, x: number, y: number) {
    this.closeRecap();
    const s = this.state;
    if (this.card || s.phase !== 'reinforce' || this.watching() || this.vote?.voter != null || s.owner[t] !== s.current || !$('modal').hidden) { this.showInfo(t, x, y); return; }
    let k = 0;
    const step = () => {
      this.holdTimer = 0;
      const now = this.state;
      if (now.phase !== 'reinforce' || now.current !== s.current || this.destroyed) return;
      this.placeTroops(t, Math.min(now.reinforcements, k < 8 ? 1 : k < 16 ? 2 : 5));
      k++;
      this.holdTimer = window.setTimeout(step, 130);
    };
    step();
  }

  handleLongPressEnd() {
    clearTimeout(this.holdTimer);
    this.holdTimer = 0;
  }

  private placeTroops(t: number, count: number) {
    const before = this.state;
    if (!this.dispatch({ type: 'place', territory: t, count })) return;
    if (this.state.phase !== 'over') this.undo.push({ state: before, territory: t, count });
    this.view.pulse(t);
    this.floatText(t, `+${count}`);
    this.renderHud();
  }

  private undoPlace() {
    const last = this.undo.pop();
    if (!last) return;
    this.state = last.state;
    this.net?.played({ state: last.state });
    this.turnLog.unplace(last.territory, last.count);
    this.selected = this.target = null;
    this.save();
    this.render();
  }

  /** Texto que sobe e some em cima de um território. */
  private floatText(t: number, text: string) {
    const [x, y] = this.view.territoryScreenPos(t);
    const el = document.createElement('div');
    el.className = 'float';
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    document.body.append(el);
    setTimeout(() => el.remove(), 700);
  }

  /** Informações do território: ao passar o mouse, no toque longo ou fora da própria vez. */
  showInfo(t: number | null, x: number, y: number) {
    const tip = $('tooltip');
    if (t === null) { tip.hidden = true; return; }
    const s = this.state;
    const terr = this.map.territories[t];
    const owner = s.players[s.owner[t]];
    const group = this.gm.groups.find((g) => g.id === terr.group);
    tip.innerHTML = `<strong>${esc(terr.name)}</strong>
      <div>${symbolSvg(owner.id, hex(owner.color))} ${esc(owner.name)}, ${armiesText(s.armies[t])}</div>
      ${group ? `<div>${esc(group.name)}: bônus +${group.bonus}</div>` : ''}
      <div class="special">${icon('shield')}${this.defenseText(t)}</div>
      <small>${esc(terr.countries.slice(0, 4).join(', '))}${terr.countries.length > 4 ? '…' : ''}</small>`;
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    const left = x + 16 + r.width > window.innerWidth - 8 ? x - r.width - 16 : x + 16;
    const top = y + 16 + r.height > window.innerHeight - 8 ? y - r.height - 16 : y + 16;
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${Math.max(8, top)}px`;
  }

  private hideInfo = () => { $('tooltip').hidden = true; };

  /** Voltar do celular: fecha a camada de cima; sem nenhuma, abre a pausa. */
  private handleBack() {
    const zoomMenu = $('zoom').querySelector<HTMLElement>('#z-menu');
    if (this.sheet) this.openSheet(null);
    else if (this.recap) this.closeRecap();
    else if (zoomMenu && !zoomMenu.hidden) $('z-now').click();
    else if (this.blitzing) { this.stopBlitz(); this.renderHud(); }
    else if (this.rolling) return;
    else if (this.card) this.holdCard(null);
    else if (this.selected !== null && !this.watching()) this.select(this.target !== null ? this.selected : null);
    else this.openMenu();
  }

  private onKey = (e: KeyboardEvent) => {
    if (!$('modal').hidden) return;
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    const key = e.key.toLowerCase();
    if (key === 'escape') {
      if (this.sheet) this.openSheet(null);
      else if (this.card) this.holdCard(null);
      else if (!this.busy) this.select(null);
    }
    if (key === 'b') this.toggleOverlay();
    if ((key === 'arrowleft' || key === 'arrowright') && !(e.target instanceof HTMLInputElement)) this.changeMove(this.moveCount + (key === 'arrowright' ? 1 : -1));
    // Num botão com foco, o próprio navegador já trata o Enter.
    if (key === 'enter' && !(e.target instanceof HTMLButtonElement)) document.querySelector<HTMLButtonElement>('#recap:not([hidden]) .big, #panel:not([hidden]) .big.main, #actions .big')?.click();
    if (key === 'z' && this.undo.length) this.undoPlace();
    if (key === 'home') { this.applyInsets(); this.view.fitToScreen(); }
  };

  // ---- Ações ----------------------------------------------------------------

  private dispatch(action: Action, remote = false): boolean {
    try {
      const { state, events } = applyAction(this.state, this.gm, action);
      const before = this.state;
      this.state = state;
      if (state.current !== before.current && before.players[before.current].kind !== 'bot') this.lastSeen.set(before.current, state.owner.slice());
      if (!remote) this.net?.played({ action });
      if (action.type !== 'place') this.undo = [];
      const battle = events.find((e) => e.type === 'battle');
      // De outro aparelho a jogada já chega valendo: os dados rolam por cima.
      if (remote && battle && this.watching() && this.humans().some((p) => p.id === battle.defender)) {
        const last = this.incoming[this.incoming.length - 1];
        if (last?.from !== battle.from || last.to !== battle.to || before.owner[battle.to] !== last.defender) this.incoming = [];
        this.incoming.push(battle);
        void this.showDefense(this.incoming, events.some((e) => e.type === 'conquered'));
      }
      this.save();
      this.turnLog.record(action, events);
      this.handleEvents(events);
      if (state.phase === 'occupy' && !this.watching()) {
        const o = state.occupy!;
        // Sem escolha a fazer: ocupa direto.
        if (o.min === o.max) return this.occupy(o.min);
        // Sempre começa pelo mínimo: mandar mais é uma escolha.
        this.moveCount = o.min;
      }
      this.fixSelection();
      this.render();
      // O painel fecha quando não dá mais para atacar: o resultado da última rolagem fica no aviso.
      if (action.type === 'attack' && !this.watching() && state.phase === 'attack' && state.armies[action.from] < 2 && this.lastBattle) {
        const { atkDice, defDice, atkLoss } = this.lastBattle;
        this.flash(`Você tirou ${atkDice.join(' e ')} contra ${defDice.join(' e ')} e perdeu ${armiesText(atkLoss)}. Sobrou 1, que não pode atacar.`);
      }
      if (state.phase === 'over') this.showVictory();
      return true;
    } catch (err) {
      if (err instanceof IllegalAction) { this.flash(err.message); return false; }
      throw err;
    }
  }

  private save() {
    // O convidado não guarda a partida: ela é de quem criou a sala.
    if (this.quiet || !this.leads()) return;
    if (this.state.phase === 'over') clearSave();
    else localStorage.setItem(SAVE_KEY, JSON.stringify({ config: this.config, state: this.state, turnSeconds: this.turnSeconds, ...(this.net ? { room: { code: this.net.code, seats: this.net.seats } } : {}) } satisfies SavedGame));
  }

  /** Conclui a conquista e deixa selecionado quem pode continuar atacando. */
  private occupy(count: number): boolean {
    const { from, to } = this.state.occupy!;
    const ok = this.dispatch({ type: 'occupy', count });
    const s = this.state;
    if (ok && s.phase === 'attack' && !this.watching()) {
      this.select([to, from].find((t) => s.armies[t] >= 2 && attackTargets(s, this.gm, t).length > 0) ?? null);
    }
    return ok;
  }

  /** Dados rolando ou ataque até o fim em andamento: o mapa espera. */
  private get busy() { return this.rolling || this.blitzing; }

  /** Batalha que uma ação vai causar. As regras são determinísticas: dá para saber antes de valer. */
  private foresee(action: Action): Battle | null {
    try {
      return applyAction(this.state, this.gm, action).events.find((e) => e.type === 'battle') ?? null;
    } catch (err) {
      if (err instanceof IllegalAction) { this.flash(err.message); return null; }
      throw err;
    }
  }

  /** Lados da batalha para desenhar os dados. */
  private sides(b: Battle): Side[] {
    const s = this.state, pairs = Math.min(b.atkDice.length, b.defDice.length);
    return [
      { color: s.players[b.attacker].color, dice: b.atkDice.map((value, i) => ({ value, sides: b.atkSides, lost: i < pairs && value <= b.defDice[i] })) },
      { color: s.players[b.defender].color, dice: b.defDice.map((value, i) => ({ value, sides: b.defSides, lost: i < pairs && b.atkDice[i] > value })) },
    ];
  }

  /** Uma rolagem: os dados giram e, quando param, o ataque vale. */
  private async rollAttack(from: number, to: number): Promise<boolean> {
    const action: Action = { type: 'attack', from, to };
    const battle = this.rolling ? null : this.foresee(action);
    if (!battle) return false;
    this.rolling = true;
    this.renderPanel();
    const done = await this.dice.roll(this.sides(battle), () => {
      const spans = $('panel').querySelectorAll('.dice span');
      [battle.atkLoss, battle.defLoss].forEach((n, i) => { if (spans[i]) spans[i].textContent = lossText(n); });
    });
    this.rolling = false;
    return done && !this.destroyed && this.dispatch(action);
  }

  /** Ataca até conquistar ou não poder mais, todas as rolagens no mesmo ritmo. */
  private async blitz(from: number, to: number) {
    if (this.busy) return;
    const me = this.state.current;
    this.blitzing = true;
    for (;;) {
      if (!(await this.rollAttack(from, to)) || !this.blitzing) break;
      const s = this.state;
      if (s.phase !== 'attack' || s.current !== me || s.owner[to] === me || s.armies[from] < 2) break;
    }
    this.blitzing = false;
    if (!this.destroyed) this.renderHud();
  }

  /** Para o ataque até o fim. A rolagem em andamento termina, a menos que `now`. */
  private stopBlitz(now = false) {
    this.blitzing = false;
    if (now) this.dice.cancel();
  }

  /** Alguém atacou um território seu: mostra os dados num cartão. */
  private async showDefense(battles: Battle[], conquered: boolean): Promise<boolean> {
    // Rola a última, e o resultado soma o combate todo.
    const b = battles[battles.length - 1];
    const atkLoss = battles.reduce((n, x) => n + x.atkLoss, 0), defLoss = battles.reduce((n, x) => n + x.defLoss, 0);
    const el = $('defense'), s = this.state;
    const names: [string, string] = [esc(s.players[b.attacker].name), this.humans().length === 1 ? 'Você' : esc(s.players[b.defender].name)];
    const fill = (labels: [string, string], title = `<b>${names[0]}</b> ataca <b>${this.terr(b.to)}</b>`) => {
      el.innerHTML = `<p class="defense-title">${title}</p>${diceHtml(labels)}`;
      el.querySelectorAll('.dice p').forEach((p, i) => p.append(this.defenseDice.canvases[i]));
    };
    clearTimeout(this.defenseTimer);
    fill(names);
    el.hidden = false;
    const done = await this.defenseDice.roll(this.sides(b), () => fill(
      [`${names[0]} ${lossText(atkLoss)}`, `${names[1]} ${lossText(defLoss)}`],
      conquered ? `<b>${names[0]}</b> tomou <b>${this.terr(b.to)}</b>` : `<b>${names[1]}</b> segurou <b>${this.terr(b.to)}</b>`,
    ));
    if (this.destroyed || !done) return false;
    this.defenseTimer = window.setTimeout(() => { el.hidden = true; }, 1300);
    return true;
  }

  private hideDefense() {
    clearTimeout(this.defenseTimer);
    this.defenseDice.cancel();
    $('defense').hidden = true;
  }

  /** Os dados de um ataque de bot a este aparelho estão rolando. */
  private defending = false;

  /** O território é de alguém que joga neste aparelho, e quem ataca não. */
  private attacksMe(to: number) {
    return this.watching() && this.humans().some((p) => p.id === this.state.owner[to]);
  }

  /** Agenda a próxima ação do bot da vez (uma por vez, com pausa). */
  private scheduleBot() {
    if (this.destroyed || this.botTimer || this.defending || this.state.phase === 'over' || !this.isBotTurn() || !this.leads()) return;
    const next = botAction(this.state, this.gm);
    const delay = (BOT_DELAY[next.type] + this.botRest + (this.starting ? BOT_ANNOUNCE_MS : 0)) / BOT_SPEEDS[this.speed].times;
    this.starting = false;
    this.botRest = 0;
    this.botTimer = window.setTimeout(() => {
      this.botTimer = 0;
      if (this.destroyed) return;
      // Se um diálogo estiver aberto (ex.: aviso de eliminação), espera fechar.
      if (!$('modal').hidden && !this.net) { this.botTimer = window.setTimeout(() => { this.botTimer = 0; this.scheduleBot(); }, 300); return; }
      // Uma pessoa pode ter assumido o lugar do bot nesse meio tempo.
      if (this.isBotTurn() && this.state.phase !== 'over') {
        const combat = planCombat(this.state, this.gm);
        if (combat && this.attacksMe(combat.to) && this.speed === 0) {
          const before = this.state;
          this.defending = true;
          if (DOCK.matches) this.view.reveal([combat.from, combat.to]);
          this.view.showAttack(combat.from, combat.to);
          void this.showDefense(combat.battles, combat.conquered).then((done) => {
            this.defending = false;
            if (this.destroyed) return;
            if (done && this.state === before) { this.playCombat(combat); this.botRest = READ_DEFENSE_MS; }
            this.scheduleBot();
          });
          return;
        }
        if (combat) this.playCombat(combat);
        else this.dispatch(botAction(this.state, this.gm));
      }
      this.scheduleBot();
    }, delay);
  }

  /** Aplica um combate inteiro e mostra só o resultado. */
  private playCombat(c: Combat) {
    const s = this.state, won = c.conquered ? conquestEffects(s, this.gm, c.to) : null;
    const attacker = s.players[s.current], defender = s.owner[c.to];
    c.actions.forEach((a, i) => { this.quiet = i < c.actions.length - 1; this.dispatch(a); });
    this.quiet = false;
    if (this.destroyed || this.state.phase === 'over') return;
    this.view.showAttack(c.from, c.to);
    this.view.pulse(c.to);
    if (!c.conquered) {
      this.feed = `Atacou <b>${this.terr(c.to)}</b>, sem conquistar`;
      this.renderHud();
    }
    if (won?.closes) this.flash(`${attacker.name} fechou ${won.closes.name}: +${won.closes.bonus} por vez.`);
    else if (won?.breaks && this.humans().some((p) => p.id === defender)) this.flash(`Você perdeu o bônus de ${won.breaks.name}.`);
  }

  /** Pular só faz sentido sozinho, com a própria vez ainda por vir. */
  private canSkip() {
    return !this.net && this.humans().some((p) => p.alive);
  }

  /** Joga tudo até a vez de alguém deste aparelho, sem mostrar cada lance. */
  private skipBots() {
    if (!this.canSkip() || !this.isBotTurn()) return;
    clearTimeout(this.botTimer);
    this.botTimer = 0;
    this.hideDefense();
    this.quiet = true;
    while (this.isBotTurn() && this.state.phase !== 'over' && $('modal').hidden && this.canSkip()) {
      if (!this.dispatch(botAction(this.state, this.gm))) break;
    }
    this.quiet = false;
    this.save();
    this.render();
    this.scheduleBot();
  }

  // ---- Resumo do que mudou ------------------------------------------------------

  /** No começo da própria vez, mostra o que aconteceu desde a última. Falso se nada mudou. */
  private openRecap(): boolean {
    const s = this.state, before = this.lastSeen.get(s.current);
    if (!before) return false;
    const { changes, closed } = recapSince(before, s.owner, this.gm, s.current);
    if (!changes.length) return false;
    const who = (p: number) => `${symbolSvg(p, hex(s.players[p].color))}`;
    const lost = changes.filter((c) => c.mine).length;
    const el = $('recap');
    el.innerHTML = `
      <h2>Enquanto você esperava</h2>
      <p>${changes.length === 1 ? '1 território mudou' : `${changes.length} territórios mudaram`} de dono${lost ? `, ${lost === 1 ? '1 era seu' : `${lost} eram seus`}` : ''}</p>
      <ul>${closed.map((c) => `<li><div>${who(c.player)}<span>${esc(s.players[c.player].name)} fechou <b>${esc(c.name)}</b></span><em>+${c.bonus} por vez</em></div></li>`).join('')}
        ${changes.map((c) => `<li><button data-t="${c.territory}">${who(c.by)}<span>${esc(s.players[c.by].name)} tomou <b>${this.terr(c.territory)}</b></span>${c.mine ? '<em>era seu</em>' : ''}</button></li>`).join('')}</ul>
      <button class="big">Distribuir ${armiesText(s.reinforcements)}${icon('next')}</button>`;
    el.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => {
      b.onclick = () => { const t = Number(b.dataset.t); this.view.reveal([t]); this.view.pulse(t); };
    });
    el.querySelector<HTMLButtonElement>('.big')!.onclick = () => this.closeRecap();
    el.hidden = false;
    this.recap = true;
    document.body.classList.add('panel-open');
    this.applyInsets();
    return true;
  }

  private closeRecap() {
    if (!this.recap) return;
    this.recap = false;
    $('recap').hidden = true;
    document.body.classList.toggle('panel-open', !$('panel').hidden);
    this.applyInsets();
    this.view.restore();
  }

  private handleEvents(events: GameEvent[]) {
    const s = this.state;
    for (const e of events) {
      switch (e.type) {
        case 'placed':
          this.feed = `Reforçou <b>${this.terr(e.territory)}</b> com +${e.count}`;
          break;
        case 'battle':
          this.lastBattle = e;
          this.feed = `Atacou <b>${this.terr(e.to)}</b> a partir de ${this.terr(e.from)}`;
          if (this.quiet) break;
          this.view.pulse(e.to);
          if (this.watching()) this.view.showAttack(e.from, e.to);
          else if (e.defLoss) this.floatText(e.to, `−${e.defLoss}`);
          break;
        case 'conquered':
          this.feed = `Conquistou <b>${this.terr(e.territory)}</b>`;
          if (!this.watching()) this.floatText(e.territory, 'Conquistado!');
          break;
        case 'eliminated':
          if (this.humans().some((p) => p.id === e.player) && s.phase !== 'over') this.humanEliminated(e.player);
          else if (s.phase !== 'over') this.flash(`${s.players[e.player].name} foi eliminado da partida.`);
          break;
        case 'cardPlayed':
          this.feed = `Carta ${CARD_INFO[e.card].name} em <b>${this.terr(e.territory)}</b>`;
          if (this.quiet) break;
          this.view.pulse(e.territory);
          this.floatText(e.territory, e.card === 'troops' ? `+${RULES.cardTroops}` : CARD_INFO[e.card].name);
          break;
        case 'cardDrawn':
          // Numa tela só de várias pessoas, a carta é segredo até a vez de quem ganhou.
          if (this.humans().some((p) => p.id === e.player)) {
            if (!e.card) this.flash(`Mão cheia: use uma carta para ganhar outra.`);
            else if (this.humans().length === 1) this.showCardWon(e.card);
            else this.flash(`${s.players[e.player].name} ganhou uma carta.`);
          }
          break;
        case 'turnStarted':
          this.closeRecap();
          this.vote = null;
          this.view.setVotes(new Map());
          this.running = false;
          this.undo = [];
          this.stopBlitz(true);
          this.handleLongPressEnd();
          this.selected = this.target = this.lastBattle = this.card = null;
          this.feed = '';
          // O objetivo é secreto: não fica aberto para o próximo jogador.
          if ((this.sheet === 'objective' || this.sheet === 'cards') && this.humans().length > 1) this.sheet = null;
          this.announceTurn();
          break;
      }
    }
  }

  // ---- Tempo por turno --------------------------------------------------------

  /** Começa a contar o tempo da vez; vale para humanos e bots. */
  private startClock() {
    if (this.state.phase === 'over') return;
    this.left = this.turnSeconds;
    this.running = true;
    this.showBanner();
    this.ball.time(this.left, false);
    if (!this.quiet && (this.speed === 0 || !this.watching())) this.ball.announce();
  }

  /** O tempo da vez na barra do celular. */
  private dockTime() {
    const line = document.getElementById('dock-time');
    if (!line) return;
    line.style.transform = `scaleX(${this.left / this.turnSeconds})`;
    const hurry = !this.watching() && this.left > 0 && this.left <= ALERT_SECONDS;
    $('dock').classList.toggle('hurry', hurry);
    const text = clock(this.left), el = $('dock-clock');
    if (el.textContent !== text) el.textContent = text;
  }

  private tickClock() {
    const now = performance.now();
    // Com o app em segundo plano o navegador para de chamar: o relógio também para.
    const dt = Math.min(1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    if (!this.running || this.paused || this.state.phase === 'over') return;
    this.left = Math.max(0, this.left - dt);
    this.ball.time(this.left, !this.watching());
    this.dockTime();
    if (this.left > 0) {
      this.overdue = 0;
      if (this.left <= FINAL_SECONDS && !this.isBotTurn()) this.finalSeconds();
      return;
    }
    // A distância, quem joga encerra a própria vez; se o aparelho dele sumiu, o anfitrião encerra.
    this.overdue += dt;
    if (!this.watching() || (this.leads() && (this.isBotTurn() || this.overdue > OVERDUE_SECONDS))) this.timeUp();
  }

  /** Fim da vez chegando: votação se ainda faltam tropas. */
  private finalSeconds() {
    const s = this.state;
    if (s.phase === 'reinforce') {
      if (!this.vote) this.startVote();
      // Os bots votam aos poucos, para dar para acompanhar.
      const due = this.vote!.bots.filter((b) => this.left <= b.at);
      if (!due.length) return;
      this.vote!.bots = this.vote!.bots.filter((b) => !due.includes(b));
      for (const b of due) this.vote!.ballots.set(b.id, botVote(s, this.gm, b.id));
      this.showVotes();
    }
  }

  // ---- Votação ------------------------------------------------------------------

  private startVote() {
    this.handleLongPressEnd();
    const s = this.state;
    const others = s.players.filter((p) => p.alive && p.id !== s.current);
    const bots = others.filter((p) => p.kind === 'bot');
    this.vote = {
      ballots: new Map(),
      voter: this.net && this.watching() && s.players[this.net.mySeat]?.alive ? this.net.mySeat : null,
      bots: bots.map((p, i) => ({ id: p.id, at: FINAL_SECONDS - 1.5 - (i * (FINAL_SECONDS - 4)) / bots.length })),
    };
    this.flash(`Votação! Se ${s.players[s.current].name} não posicionar as tropas, os adversários escolhem o lugar.`);
    navigator.vibrate?.(200);
    this.renderHud();
  }

  private castVote(voter: number, t: number) {
    const s = this.state;
    if (s.owner[t] !== s.current) return this.flash(`Vote em territórios de ${s.players[s.current].name}.`);
    const picks = this.vote!.ballots.get(voter) ?? [];
    if (picks.includes(t)) this.vote!.ballots.set(voter, picks.filter((x) => x !== t));
    else if (picks.length >= MAX_VOTES) return this.flash(`São até ${MAX_VOTES} territórios por jogador.`);
    else this.vote!.ballots.set(voter, [...picks, t]);
    this.net?.vote(this.vote!.ballots.get(voter)!);
    this.showVotes();
    this.renderHud();
  }

  private showVotes() {
    const n = new Map<number, number>();
    for (const b of this.vote?.ballots.values() ?? []) for (const t of b) n.set(t, (n.get(t) ?? 0) + 1);
    this.view.setVotes(n);
  }

  /** Tropas que sobraram entram onde os adversários votaram. */
  private placeByVote() {
    const s = this.state;
    if (!this.vote) this.startVote();
    const { ballots, bots } = this.vote!;
    for (const b of bots) ballots.set(b.id, botVote(s, this.gm, b.id));
    // Ninguém votou: vale a escolha do próximo jogador da fila.
    if (![...ballots.values()].some((b) => b.length)) {
      const n = s.players.length;
      const next = Array.from({ length: n - 1 }, (_, i) => (s.current + 1 + i) % n).find((p) => s.players[p].alive)!;
      ballots.set(next, botVote(s, this.gm, next));
    }
    const shares = shareByVotes([...ballots.values()], s.reinforcements);
    this.vote = null;
    for (const { territory, count } of shares) {
      if (this.state.phase !== 'reinforce') break;
      this.dispatch({ type: 'place', territory, count });
      this.floatText(territory, `+${count}`);
    }
    this.view.setVotes(new Map());
  }

  // ---- Cartas -------------------------------------------------------------------

  /** Cartas que esta tela pode mostrar: as de quem joga aqui, e com várias pessoas só as de quem está na vez. */
  private hand(): CardKind[] | null {
    const owner = this.objectiveOwner();
    return owner === null ? null : this.state.cards[owner];
  }

  private canPlayCards() {
    return !this.watching() && !this.vote && (this.hand() ?? []).some((c) => cardBlocker(this.state, this.gm, c) === null);
  }

  /** Separa uma carta para usar no próximo toque, ou guarda de volta. */
  private holdCard(card: CardKind | null) {
    if (card && (this.watching() || this.busy || cardBlocker(this.state, this.gm, card))) return;
    this.closeRecap();
    this.select(null);
    this.card = card;
    this.renderHud();
    this.renderHighlight();
  }

  private playCard(card: CardKind, t: number) {
    const why = cardBlocker(this.state, this.gm, card, t);
    if (why) return this.flash(`${why[0].toUpperCase()}${why.slice(1)}.`);
    this.card = null;
    this.dispatch({ type: 'card', card, territory: t });
  }

  /** A carta sorteada aparece no meio da tela e some sozinha. */
  private showCardWon(card: CardKind) {
    const el = $('card-won');
    el.innerHTML = `<small>Você conquistou e ganhou</small>${cardHtml(card, icon)}`;
    el.hidden = true;
    void el.offsetWidth;
    el.hidden = false;
    clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => { el.hidden = true; }, 2600);
  }

  private cardsHtml() {
    const s = this.state, mine = !this.watching();
    const note = s.cardPlayed && mine ? 'Você já usou uma carta nesta vez.' : mine ? 'Use uma por vez. Toque na carta e depois no território.' : 'Use na sua vez, uma de cada vez.';
    return `<p class="muted">${note}</p><div class="hand">${this.hand()!.map((c) => {
      const why = mine ? cardBlocker(s, this.gm, c) : 'espere a sua vez';
      return `<button data-card="${c}" ${why || this.vote ? 'disabled' : ''}>${cardHtml(c, icon)}</button>`;
    }).join('')}</div>
      <p class="muted">Conquiste ao menos um território na vez para ganhar uma carta. Cabem ${RULES.maxCards} na mão.</p>`;
  }

  /** Vai para o próximo passo da vez: mover ou passar. */
  private nextStep() {
    if (this.state.phase === 'attack') return this.endTurn({ type: 'endAttack' });
    this.finish();
  }

  /** Passa a vez; as tropas paradas o jogo leva para a frente. */
  private finish() {
    this.selected = this.target = this.card = null;
    this.auto();
    this.scheduleBot();
  }

  /** Faz as escolhas que faltam na vez e conta quais foram. */
  private auto() {
    const mine = !this.watching();
    let moved = 0;
    for (const action of autoTurn(this.state, this.gm)) {
      if (!this.dispatch(action)) break;
      if (action.type === 'fortify') moved += action.count;
    }
    const text = moved ? `O jogo levou ${armiesText(moved)} para a frente.` : '';
    if (!mine) return '';
    if (text) this.flash(text);
    return text;
  }

  private endTurn(action: Action = { type: 'endTurn' }) {
    this.selected = this.target = this.card = null;
    this.dispatch(action);
    this.scheduleBot();
  }

  /** Segundos desde que o tempo acabou. */
  private overdue = 0;

  /** O menu de pausa está aberto. */
  private paused = false;

  /** Tempo esgotado: a votação posiciona as tropas que faltam e o turno acaba. */
  private timeUp() {
    this.running = false;
    this.stopBlitz(true);
    this.hideDefense();
    this.handleLongPressEnd();
    const me = this.state.current;
    const human = !this.isBotTurn();
    if (!$('modal').hidden) hideModal();
    this.selected = this.target = this.card = null;
    const voted = this.state.phase === 'reinforce' && human ? this.state.reinforcements : 0;
    this.turnLog.markTimeout(voted);
    if (voted) this.placeByVote();
    const chosen = this.state.current === me ? this.auto() : '';
    if (human) this.flash(voted ? `Tempo esgotado: os adversários posicionaram ${armiesText(voted)}.` : `Tempo esgotado: a vez passou. ${chosen}`);
    this.scheduleBot();
  }

  private select(t: number | null, target: number | null = null) {
    const before = this.selected;
    this.selected = t;
    this.target = target;
    this.card = null;
    this.renderHud();
    this.renderNumbers();
    this.renderHighlight();
    if (t !== null && target !== null) this.view.reveal([t, target]);
    else if (t !== null && t !== before && DOCK.matches) this.view.approach([t, ...this.view.targets], TOUCH_GAP);
  }

  /** Desfaz a seleção que deixou de valer depois de uma ação. */
  private fixSelection() {
    const s = this.state;
    if (this.selected === null) return;
    const valid = s.phase === 'attack' ? attackTargets(s, this.gm, this.selected)
      : s.phase === 'fortify' && movableFrom(s, this.selected) > 0 ? fortifyTargets(s, this.gm, this.selected)
        : [];
    if (s.owner[this.selected] !== s.current || !valid.length || (s.phase === 'attack' && s.armies[this.selected] < 2)) this.selected = this.target = null;
    else if (this.target !== null && !valid.includes(this.target)) this.target = null;
    if (s.phase === 'fortify' && this.selected !== null) this.moveCount = Math.min(this.moveCount, movableFrom(s, this.selected));
  }

  // ---- Diálogos -------------------------------------------------------------

  private announceTurn() {
    const s = this.state;
    if (s.phase === 'over') return;
    this.starting = this.watching();
    if (this.watching()) { this.startClock(); return; }
    // Só faz sentido "passar a vez" quando há mais de um humano vivo.
    if (this.humans().filter((x) => x.alive).length < 2) { this.startClock(); return; }
    const p = s.players[s.current];
    const m = showModal(`
      <h2>${symbolSvg(p.id, hex(p.color))} Vez de ${esc(p.name)}</h2>
      <p>Rodada ${s.round}. Você recebe <b>${armiesText(s.reinforcements)}</b>.</p>
      ${s.winMode === 'objective' ? '<p class="muted">Seu objetivo é secreto: veja em "Objetivo" quando só você estiver olhando.</p>' : ''}
      <div class="buttons"><button id="go" class="primary">Jogar</button></div>`);
    const go = m.querySelector<HTMLButtonElement>('#go')!;
    go.onclick = () => { hideModal(); this.startClock(); };
    go.focus();
  }

  private humanEliminated(player: number) {
    const humansAlive = this.humans().some((p) => p.alive);
    const name = esc(this.state.players[player].name);
    if (humansAlive) {
      const m = showModal(`<h2>${name} foi eliminado</h2><div class="buttons"><button id="ok" data-back class="primary">Continuar</button></div>`);
      m.querySelector<HTMLButtonElement>('#ok')!.onclick = () => hideModal();
      return;
    }
    const m = showModal(`
      <h2>${name} foi eliminado</h2>
      <p>Você pode assistir à partida até o fim.</p>
      <div class="buttons"><button id="new">Nova partida</button><button id="watch" data-back class="primary">Assistir</button></div>`);
    m.querySelector<HTMLButtonElement>('#watch')!.onclick = () => { hideModal(); if (!this.net) this.setSpeed(BOT_SPEEDS.length - 1); };
    m.querySelector<HTMLButtonElement>('#new')!.onclick = () => { hideModal(); clearSave(); this.leave(); };
  }

  private showVictory() {
    const s = this.state;
    const w = s.players[s.winner!];
    const how = s.winMode === 'objective' && w.objective ? `Objetivo cumprido: ${esc(describeObjective(w.objective, this.gm, s.players))}` : 'Conquistou todos os territórios.';
    const reveal = s.winMode === 'objective'
      ? `<h3>Objetivos da partida</h3><ul class="reveal">${s.players.map((p) => `<li>${symbolSvg(p.id, hex(p.color))} <b>${esc(p.name)}</b>: ${esc(describeObjective(p.objective, this.gm, s.players))}</li>`).join('')}</ul>`
      : '';
    const m = showModal(`
      <h2>${symbolSvg(w.id, hex(w.color))} ${esc(w.name)} venceu!</h2>
      <p>${how}</p>
      <p class="muted">Partida encerrada na rodada ${s.round}.</p>
      ${reveal}
      <div class="buttons"><button id="see" data-back>Ver o mapa</button><button id="again" class="primary">Nova partida</button></div>`);
    m.querySelector<HTMLButtonElement>('#see')!.onclick = () => hideModal();
    m.querySelector<HTMLButtonElement>('#again')!.onclick = () => { hideModal(); this.leave(); };
  }

  /** Pausa: o relógio e os bots param enquanto o menu está aberto. */
  private openMenu() {
    // A distância o jogo não para: os outros continuam.
    this.paused = !this.net;
    const canFull = canFullscreen();
    const bots = this.leads() && this.state.players.some((p) => p.kind === 'bot');
    const m = showModal(`
      <h2>${this.net ? 'Menu' : 'Pausa'}</h2>
      <div class="menu">
        <button id="m-guide">${icon('help')}Regras do jogo</button>
        <button id="m-log">${icon('list')}Jogadas</button>
        <button id="m-fit">${icon('map')}Ver o mapa inteiro</button>
        ${bots ? `<button id="m-speed">${icon('fast')}Bots: velocidade ${BOT_SPEEDS[this.speed].label.toLowerCase()}</button>` : ''}
        ${canFull ? `<button id="m-full">${icon(isFullscreen() ? 'shrink' : 'expand')}${isFullscreen() ? 'Sair da tela cheia' : 'Tela cheia'}</button>` : ''}
        ${this.net ? `<button id="m-share">${icon('people')}Copiar link da sala</button>` : ''}
        <button id="m-new">${icon('home')}${this.net ? 'Sair da partida' : 'Nova partida'}</button>
      </div>
      <p class="muted touch-only">Segure o dedo num território: nos seus, posiciona tropas em sequência; nos outros, mostra os detalhes. Dois dedos aproximam.</p>
      <p class="muted mouse-only"><kbd>Enter</kbd> avança, <kbd>←</kbd> <kbd>→</kbd> mudam quantas tropas se movem, <kbd>Esc</kbd> desfaz a seleção, <kbd>Z</kbd> desfaz o reforço, <kbd>B</kbd> bônus, <kbd>Home</kbd> mapa inteiro. <kbd>Shift</kbd>+clique posiciona tudo ou ataca até conquistar.</p>
      <button id="m-back" data-back class="big">${icon('play')}Continuar</button>`);
    const on = (id: string, fn: () => void) => m.querySelector<HTMLButtonElement>(id)?.addEventListener('click', fn);
    const close = () => { this.paused = false; hideModal(); };
    on('#m-back', close);
    on('#m-guide', () => this.openGuide());
    on('#m-log', () => { close(); this.openSheet('log'); });
    on('#m-fit', () => { close(); this.applyInsets(); this.view.fitToScreen(); });
    on('#m-speed', () => { this.setSpeed((this.speed + 1) % BOT_SPEEDS.length); this.openMenu(); this.renderHud(); });
    on('#m-full', () => {
      close();
      void toggleFullscreen();
    });
    on('#m-share', () => {
      close();
      navigator.clipboard.writeText(roomLink(this.net!.code)).then(() => this.flash('Link copiado.'), () => this.flash('O navegador não permitiu copiar.'));
    });
    on('#m-new', () => this.confirmNewGame());
  }

  private confirmNewGame() {
    const m = showModal(`
      <h2>${this.net ? 'Sair da partida?' : 'Nova partida?'}</h2>
      <p>${!this.net ? 'A partida atual continua salva até você começar outra.' : this.net.host ? 'Sem este aparelho a partida para. Ela continua salva: use "Continuar partida" para reabrir a sala.' : 'Um bot assume o seu lugar. Dá para voltar pelo mesmo link.'}</p>
      <div class="buttons"><button id="no" data-back>Voltar</button><button id="yes" class="primary">${this.net ? 'Sair' : 'Nova partida'}</button></div>`);
    m.querySelector<HTMLButtonElement>('#no')!.onclick = () => this.openMenu();
    m.querySelector<HTMLButtonElement>('#yes')!.onclick = () => { hideModal(); this.leave(); };
  }

  // ---- Camada de bônus ------------------------------------------------

  /** Continente destacado pela legenda. */
  private focused: string | null = null;

  private toggleOverlay() {
    this.overlay = !this.overlay;
    this.focused = null;
    localStorage.setItem(OVERLAY_KEY, this.overlay ? '1' : '0');
    this.view.setBonusOverlay(this.overlay);
    this.renderToggle();
    this.renderHud();
  }

  /** Controle de zoom: menos, percentual (abre as opções prontas) e mais. */
  private renderZoom() {
    const el = $('zoom');
    const stops = [100, 150, 200, 300, 500];
    el.hidden = false;
    el.innerHTML = `<button id="z-out" aria-label="Diminuir o zoom">${icon('minus')}</button><button id="z-now" aria-label="Escolher o zoom" aria-expanded="false"></button><button id="z-in" aria-label="Aumentar o zoom">${icon('plus')}</button>
      <div id="z-menu" hidden><button data-z="globo">Globo</button>${stops.map((z) => `<button data-z="${z}">${z}%</button>`).join('')}</div>`;
    const now = $('z-now'), menu = $('z-menu');
    const show = (percent: number, globe: boolean) => {
      now.textContent = `${percent}%`;
      for (const b of menu.querySelectorAll('button')) b.setAttribute('aria-current', String(b.dataset.z === (globe ? 'globo' : String(percent))));
    };
    show(this.view.zoomPercent, false);
    this.view.onZoom = show;
    const open = (on: boolean) => { menu.hidden = !on; now.setAttribute('aria-expanded', String(on)); };
    // Passos de 10 em 10, e maiores quando já está bem perto.
    const step = (dir: 1 | -1) => {
      const z = this.view.zoomPercent, size = z + dir > 200 ? 25 : 10;
      open(false);
      this.view.setZoom(dir > 0 ? (Math.floor(z / size) + 1) * size : (Math.ceil(z / size) - 1) * size);
    };
    $('z-out').onclick = () => step(-1);
    $('z-in').onclick = () => step(1);
    now.onclick = () => open(menu.hidden !== false);
    for (const b of menu.querySelectorAll('button')) b.onclick = () => { open(false); this.view.setZoom(b.dataset.z === 'globo' ? null : Number(b.dataset.z)); };
  }

  /** De quem são os territórios em destaque nos bônus: de quem joga neste aparelho. */
  private viewer() {
    const locals = this.humans();
    return locals.length === 1 ? locals[0].id : this.state.current;
  }

  /** Botão de olho: aberto com os bônus à mostra, fechado sem eles. */
  private renderToggle() {
    const el = $('bonus-toggle');
    el.hidden = false;
    el.innerHTML = `${icon(this.overlay ? 'eye' : 'eyeClosed')}Bônus`;
    el.setAttribute('aria-checked', String(this.overlay));
    el.onclick = () => this.toggleOverlay();
    this.renderLegend();
  }

  /** Cor, valor e progresso de cada continente. Tocar destaca só ele no mapa. */
  private renderLegend() {
    const el = $('legend');
    this.view.setMine(this.viewer());
    el.hidden = !this.overlay;
    document.body.classList.toggle('bonus-on', this.overlay);
    if (!this.overlay) return;
    const s = this.state;
    const me = this.viewer();
    el.classList.toggle('focused', this.focused !== null);
    el.innerHTML = this.gm.groups.map((g) => {
      const mine = g.territories.filter((t) => s.owner[t] === me).length;
      const label = `${g.name}: bônus de ${g.bonus}, ${mine} de ${g.territories.length} territórios`;
      return `<button data-group="${esc(g.id)}" aria-pressed="${g.id === this.focused}" aria-label="${esc(label)}" style="--gc:${hex(groupColor(this.map, g.id))};color:${textOn(groupColor(this.map, g.id))}">
        <span>${esc(g.name.replace(/^América do /, 'Am. '))}</span><div><b>+${g.bonus}</b>${mine}/${g.territories.length}</div></button>`;
    }).join('');
    for (const b of el.querySelectorAll('button')) b.onclick = () => {
      this.focused = this.focused === b.dataset.group ? null : b.dataset.group!;
      this.view.focusGroup(this.focused);
      this.renderLegend();
    };
  }

  private setSpeed(speed: number) {
    this.speed = speed;
    localStorage.setItem(SPEED_KEY, String(speed));
    // A jogada que já estava esperando passa a valer na velocidade nova.
    if (!this.botTimer) return;
    clearTimeout(this.botTimer);
    this.botTimer = 0;
    this.scheduleBot();
  }

  // ---- Desenho --------------------------------------------------------------

  private render() {
    if (this.quiet) return;
    const s = this.state;
    for (let t = 0; t < this.gm.territoryCount; t++) this.view.setOwner(t, s.players[s.owner[t]].color, s.owner[t]);
    this.view.setCharged(s.charged, RULES.bigDie);
    this.renderNumbers();
    this.renderHighlight();
    this.renderTopbar();
    this.renderHud();
    this.renderSheet();
  }

  /** Movimento de tropas em escolha no painel: de onde, para onde e quantas. */
  private pendingMove(): { from: number; to: number; min: number; max: number } | null {
    const s = this.state;
    if (this.watching()) return null;
    if (s.phase === 'occupy') return s.occupy!;
    if (s.phase === 'fortify' && this.selected !== null && this.target !== null) return { from: this.selected, to: this.target, min: 1, max: movableFrom(s, this.selected) };
    return null;
  }

  /** Tropas no mapa, já como ficariam com o movimento em escolha, e as etiquetas que ajudam a decidir. */
  private renderNumbers() {
    const s = this.state, move = this.pendingMove();
    for (let t = 0; t < this.gm.territoryCount; t++) {
      const delta = !move ? 0 : t === move.from ? -this.moveCount : t === move.to ? this.moveCount : 0;
      this.view.setArmies(t, s.armies[t] + delta, delta !== 0);
    }
    if (this.vote) return;
    const tags = new Map<number, string>();
    if (move) tags.set(move.from, `−${this.moveCount}`).set(move.to, `+${this.moveCount}`);
    else if (!this.watching() && s.phase === 'attack' && this.selected !== null) {
      if (this.showOdds()) for (const t of attackTargets(s, this.gm, this.selected)) tags.set(t, `${this.odds(this.selected, t)}%`);
    } else if (!this.watching() && s.phase === 'reinforce' && !this.undo.length) for (const t of this.lost()) tags.set(t, 'perdido');
    this.view.setTags(tags);
  }

  /** A chance de vencer só aparece jogando sozinho contra bots. */
  private showOdds() {
    return !this.net && this.humans().length === 1;
  }

  private odds(from: number, to: number) {
    const s = this.state;
    const p = conquestOdds(s.armies[from], s.armies[to], attackSides(s, from), defenseSides(s, this.gm, to, s.current)) * 100;
    // Nos dados nunca há certeza: 0% e 100% só apareceriam por arredondamento.
    return Math.max(1, Math.min(99, Math.round(p)));
  }

  /** Donos de cada território quando cada pessoa terminou a última vez. */
  private lastSeen = new Map<number, number[]>();

  /** O que o jogador da vez perdeu desde a última vez dele. */
  private lost(): number[] {
    const before = this.lastSeen.get(this.state.current);
    return before ? lostSince(before, this.state.owner, this.state.current) : [];
  }

  /** Por que um território defende com o dado que defende, para quem olha. */
  private defenseText(t: number) {
    const s = this.state, by = this.watching() ? this.viewer() : s.current;
    if (s.forts[t]) return `Fortaleza: defende com d${RULES.bigDie}`;
    if (!isSupported(s, this.gm, t)) return `Sem apoio: defende com d${RULES.die}`;
    return isSieged(s, this.gm, t, by) ? `Cercado por você: defende com d${RULES.die}` : `Apoiado: defende com d${RULES.bigDie}`;
  }

  /**
   * Escudos no mapa: fortalezas sempre. O apoio, só onde muda a jogada de quem
   * está na vez: nos inimigos que ele pode atacar e, ao posicionar tropas, nos
   * próprios territórios de fronteira.
   */
  private renderShields() {
    const s = this.state, me = s.current, mine = !this.watching() && s.phase !== 'over';
    const targets = this.selected !== null && s.phase === 'attack' ? new Set(attackTargets(s, this.gm, this.selected)) : null;
    for (let t = 0; t < this.gm.territoryCount; t++) {
      const own = s.owner[t] === me, edge = this.gm.adjacency[t].some((n) => own ? s.owner[n] !== me : s.owner[n] === me);
      const show = mine && edge && (own ? s.phase === 'reinforce' || s.phase === 'fortify' : s.phase !== 'fortify' && (!targets || targets.has(t)));
      this.view.setShield(t, s.forts[t] ? 'fort' : show && defenseSides(s, this.gm, t, me) > RULES.die ? 'support' : null);
    }
  }

  private renderHighlight() {
    const s = this.state;
    this.renderShields();
    if (this.card) {
      const open = s.owner.flatMap((_, t) => (cardBlocker(s, this.gm, this.card!, t) === null ? [t] : []));
      this.view.setHighlight({ selected: -1, targets: open, target: null });
      return;
    }
    if (s.phase === 'occupy' && !this.watching()) {
      const { from, to } = s.occupy!;
      this.view.setHighlight({ selected: from, targets: [to], target: to });
      return;
    }
    let targets: number[] = [];
    if (this.selected !== null) {
      if (s.phase === 'attack') targets = attackTargets(s, this.gm, this.selected);
      if (s.phase === 'fortify') targets = fortifyTargets(s, this.gm, this.selected);
    }
    this.view.setHighlight({ selected: this.selected, targets, target: this.target });
  }

  /** Barra de domínio: quanto do mapa é de cada jogador. */
  private renderTopbar() {
    const s = this.state;
    const parts = s.players.map((p) => ({ p, n: territoriesOf(s, p.id).length })).filter((x) => x.n > 0);
    const bar = $('topbar');
    bar.innerHTML = `<button id="menu" class="round small" aria-label="Pausa">${icon('pause')}</button>
      <button id="strip" aria-label="Ver jogadores">${parts.map(({ p, n }) => `<span class="${p.id === s.current ? 'now' : ''}" style="flex-grow:${n};background:${hex(p.color)}">${n}</span>`).join('')}</button>
      <button id="help" class="round small" aria-label="Regras">${icon('help')}</button>
      <button id="frame" class="round small" aria-label="Mapa inteiro ou perto">${icon('map')}</button>`;
    bar.querySelector<HTMLButtonElement>('#frame')!.onclick = () => this.toggleFrame();
    bar.querySelector<HTMLButtonElement>('#help')!.onclick = () => this.openGuide();
    bar.querySelector<HTMLButtonElement>('#strip')!.onclick = () => this.openSheet(this.sheet === 'players' ? null : 'players');
    bar.querySelector<HTMLButtonElement>('#menu')!.onclick = () => this.openMenu();
  }

  /** Regras durante a partida: sozinho, o relógio espera. */
  private openGuide() {
    this.paused = !this.net;
    showGuide(() => { this.paused = false; }, this.gm.groups);
  }

  /** Título da barra do celular: o passo da vez, ou quem está jogando. */
  private step = '';

  /** O que está acontecendo agora, para quem joga e para quem espera, e em que passo. */
  private renderStatus() {
    const s = this.state;
    const p = s.players[s.current];
    const el = $('status');
    el.hidden = false;
    if (s.phase === 'over') { this.step = 'Fim da partida'; el.innerHTML = `<p>${symbolSvg(s.winner!, hex(s.players[s.winner!].color))}<b>${esc(s.players[s.winner!].name)}</b> venceu a partida</p>`; return; }
    const mine = !this.watching();
    const name = `<b>${mine && this.humans().length === 1 ? 'Sua vez' : esc(p.name)}</b>`;
    const text = this.vote && s.phase === 'reinforce'
      ? `Votação: onde entram as tropas de <b>${mine && this.humans().length === 1 ? 'você' : esc(p.name)}</b>?`
      : mine
        ? `${name}: ${{ reinforce: 'distribua as suas tropas', attack: 'ataque os vizinhos', occupy: 'ocupe o território', fortify: 'mova as suas tropas' }[s.phase]}`
        : `${name} está ${{ reinforce: 'distribuindo as tropas', attack: 'atacando', occupy: 'ocupando um território', fortify: 'movendo tropas' }[s.phase]}`;
    const steps: [string, boolean][] = [
      ['Distribuir', s.phase === 'reinforce'],
      ['Atacar', s.phase === 'attack' || s.phase === 'occupy'],
      ['Mover', s.phase === 'fortify'],
    ];
    const at = steps.findIndex(([, now]) => now);
    this.step = this.vote && s.phase === 'reinforce' ? 'Votação' : mine ? `${at + 1}. ${steps[at]?.[0] ?? ''}` : esc(p.name);
    const html = `<p>${symbolSvg(p.id, hex(p.color))}<span>${text}</span></p>
      <ol>${steps.map(([label], i) => `<li class="${i === at ? 'now' : i < at ? 'done' : ''}"${i === at ? ' aria-current="step"' : ''}>${i + 1}. ${label}</li>`).join('')}</ol>`;
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  /** Último passo anunciado, para o aviso grande só aparecer quando ele muda. */
  private announced = '';
  private bannerTimer = 0;

  /** Aviso grande no começo de cada passo da própria vez. */
  private showBanner() {
    const s = this.state;
    const phase = s.phase === 'occupy' ? 'attack' : s.phase;
    const key = `${s.round}/${s.current}/${phase}`;
    if (this.announced === key || this.destroyed || this.quiet) return;
    if (this.watching() || s.phase === 'over') { this.announced = key; $('banner').hidden = true; return; }
    // Espera o jogador fechar o aviso aberto (passar o aparelho, primeira partida).
    if (!$('modal').hidden) return;
    this.announced = key;
    if (phase === 'reinforce' && DOCK.matches) { this.applyInsets(); this.view.showMost(this.front(s.current)); }
    if (phase === 'reinforce' && this.openRecap()) { $('banner').hidden = true; return; }
    const texts: Record<string, [string, string]> = {
      reinforce: [`Você ganhou ${armiesText(s.reinforcements)}`, s.rested[s.current] ? `+${RULES.restBonus} por ter segurado a última vez. Toque nos seus territórios` : 'Toque nos seus territórios para distribuir'],
      attack: ['Agora ataque!', 'Toque num território seu e depois num vizinho inimigo'],
      fortify: ['Agora mova as tropas', 'Cada tropa anda só um território. Toque de onde saem e para onde vão'],
    };
    const [title, hint] = texts[phase];
    const el = $('banner');
    el.innerHTML = `<b>${title}</b><span>${hint}</span>`;
    const ms = 2600;
    el.style.animationDuration = `${ms}ms`;
    el.hidden = true;
    // Reinicia a animação.
    void el.offsetWidth;
    el.hidden = false;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => { el.hidden = true; }, ms);
  }

  /** Tudo o que muda com a fase e a seleção: bola, legenda, botões e painel. */
  private renderHud() {
    if (this.destroyed || this.quiet) return;
    const s = this.state;
    const p = s.players[s.current];
    const bot = this.watching();
    document.body.style.setProperty('--pc', hex(p.color));
    document.body.style.setProperty('--pcd', shade(p.color));
    document.body.style.setProperty('--on', textOn(p.color));

    const phases = { reinforce: { icon: 'swords', label: 'reforço' }, attack: { icon: 'swords', label: 'ataque' }, occupy: { icon: 'swords', label: 'ataque' }, fortify: { icon: 'move', label: 'mover' }, over: { icon: 'trophy', label: 'fim' } } as const;
    this.ball.update({
      player: p.id, color: p.color, troops: s.phase === 'reinforce' ? s.reinforcements : 0, phase: phases[s.phase],
      label: !bot && this.humans().length === 1 ? 'Sua vez' : p.name,
    });

    this.renderStatus();
    this.renderLegend();
    this.showBanner();
    const { caption, main } = this.hudContent();
    $('caption').innerHTML = caption;
    const canAct = !bot && s.phase !== 'over';
    const small = (id: string, name: IconName, label: string, extra = '', disabled = false, on = false, kind = '') =>
      `<button id="${id}" class="labeled ${kind} ${on ? 'on' : ''}" ${disabled ? 'disabled' : ''}><span class="round">${icon(name)}${extra}</span>${label}</button>`;
    const voters = this.vote && !this.net ? this.humans().filter((h) => h.alive && h.id !== s.current) : [];
    const hand = this.hand();
    const actions = $('actions');
    // O quanto falta do objetivo, só quando a tela é de uma pessoa.
    const goal = this.humans().length === 1 && this.objectiveOwner() !== null ? `<em class="dock-only">${Math.round(objectiveProgress(s, this.gm, this.objectiveOwner()!) * 100)}%</em>` : '';
    const hint = s.phase === 'reinforce' && canAct && !this.vote && !this.card ? `${s.reinforcements === 1 ? 'Falta' : 'Faltam'} <b>${armiesText(s.reinforcements)}</b>. ${caption}` : caption;
    actions.innerHTML = `<div id="dock"><i id="dock-time"></i>${symbolSvg(p.id, hex(p.color))}<p><b>${this.card ? `Carta: ${CARD_INFO[this.card].name}` : this.step}</b><span>${hint}</span></p><span id="dock-clock" role="timer"></span></div>
      <div class="small-actions">
        ${s.phase !== 'over' && !voters.length ? small('a-bonus', this.overlay ? 'eye' : 'eyeClosed', 'Bônus', '', false, this.overlay, 'dock-only') : ''}
        ${voters.map((h) => `<button data-voter="${h.id}" class="labeled ${this.vote!.voter === h.id ? 'on' : ''}"><span class="round">${symbolSvg(h.id, hex(h.color))}<em>${(this.vote!.ballots.get(h.id) ?? []).length}</em></span>${esc(h.name)}</button>`).join('')}
        ${canAct && !voters.length && this.undo.length ? small('a-undo', 'undo', 'Desfazer') : ''}
        ${canAct && s.phase === 'reinforce' && !this.vote ? small('a-auto', 'layers', 'Automático') : ''}
        ${canAct && !this.busy && (s.phase === 'attack' || s.phase === 'fortify') && this.stepsLeft() ? small('a-pass', 'fast', 'Encerrar', '', false, false, 'wide-only') : ''}
        ${hand?.length && s.phase !== 'over' && !voters.length ? small('a-cards', 'cards', 'Cartas', `<em>${hand.length}</em>`, this.busy, this.card !== null, this.canPlayCards() ? 'ready' : '') : ''}
        ${s.winMode === 'objective' && !voters.length ? small('a-objective', 'target', 'Objetivo', goal, this.objectiveOwner() === null) : ''}
      </div>${main}`;
    const on = (root: HTMLElement, id: string, fn: () => void) => root.querySelector<HTMLButtonElement>(id)?.addEventListener('click', fn);
    on(actions, '#a-bonus', () => this.toggleOverlay());
    on(actions, '#a-auto', () => { this.card = null; const a = botAction(this.state, this.gm, false); if (a.type === 'place') this.placeTroops(a.territory, a.count); });
    on(actions, '#a-pass', () => this.finish());
    on(actions, '#a-cards', () => (this.card ? this.holdCard(null) : this.openSheet(this.sheet === 'cards' ? null : 'cards')));
    on(actions, '#a-undo', () => this.undoPlace());
    on(actions, '#a-objective', () => this.openSheet(this.sheet === 'objective' ? null : 'objective'));
    actions.querySelectorAll<HTMLButtonElement>('[data-voter]').forEach((b) => {
      const id = Number(b.dataset.voter);
      b.onclick = () => { this.vote!.voter = this.vote!.voter === id ? null : id; this.renderHud(); };
    });
    on(actions, '#d-end-turn', () => this.nextStep());
    actions.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => { b.onclick = () => { this.setSpeed(Number(b.dataset.speed)); this.renderHud(); }; });
    on(actions, '#d-card', () => this.holdCard(null));
    on(actions, '#d-skip', () => this.skipBots());
    on(actions, '#d-new', () => this.leave());
    document.body.style.setProperty('--dock', `${actions.offsetHeight}px`);
    this.dockTime();
    this.renderPanel();
  }

  /** Ainda há passos antes de passar a vez, então vale um atalho. */
  private stepsLeft() {
    return this.state.phase === 'attack' && canFortify(this.state, this.gm);
  }

  private hudContent(): { caption: string; main: string } {
    const s = this.state;
    const big = (id: string, label: string, disabled = false) => `<button id="${id}" class="big" ${disabled ? 'disabled' : ''}>${label}</button>`;
    if (s.phase === 'over') return { caption: `${esc(s.players[s.winner!].name)} venceu a partida`, main: big('d-new', `${icon('play')}Nova partida`) };
    if (this.vote?.voter != null) return { caption: `${this.net ? 'Votação!' : `<b>${esc(s.players[this.vote.voter].name)}</b>:`} Escolha até ${MAX_VOTES} territórios de ${esc(s.players[s.current].name)}`, main: '' };
    if (this.watching() && (!this.isBotTurn() || !this.leads())) return { caption: this.feed || `Vez de ${esc(s.players[s.current].name)}`, main: '' };
    if (this.watching() && this.canSkip()) return { caption: this.feed, main: big('d-skip', `Pular${icon('fast')}`) };
    if (this.watching()) return { caption: this.feed, main: `<div class="speed" role="group" aria-label="Velocidade dos bots"><span>Bots</span><div class="segmented">${BOT_SPEEDS.map(({ label }, i) => `<button data-speed="${i}" class="${this.speed === i ? 'on' : ''}" aria-pressed="${this.speed === i}">${label}</button>`).join('')}</div></div>` };
    if (this.card) return { caption: CARD_INFO[this.card].pick, main: big('d-card', `${icon('close')}Guardar a carta`) };
    if (this.vote) return { caption: 'Votação aberta! Posicione já as suas tropas', main: '' };
    // O botão diz qual é o próximo passo.
    const next = s.phase === 'attack' && canFortify(s, this.gm) ? 'Mover tropas' : 'Passar a vez';
    const end = big('d-end-turn', `${next}${icon('next')}`);
    switch (s.phase) {
      case 'reinforce':
        return { caption: 'Toque nos seus territórios', main: big('d-wait', `${s.reinforcements === 1 ? 'Falta' : 'Faltam'} ${armiesText(s.reinforcements)}`, true) };
      case 'attack':
        return { caption: this.selected === null ? 'Toque num território seu para atacar' : `<b>${this.terr(this.selected)}</b>: escolha o alvo`, main: end };
      case 'fortify':
        return { caption: this.selected === null ? 'Mover: toque de onde saem as tropas' : `<b>${this.terr(this.selected)}</b>: escolha o destino`, main: end };
      default:
        return { caption: '', main: '' };
    }
  }

  /** Painel de baixo: batalha, ocupação e movimento de tropas. */
  private renderPanel() {
    const s = this.state;
    const el = $('panel');
    const mine = !this.watching();
    const from = s.phase === 'occupy' ? s.occupy!.from : this.selected;
    const to = s.phase === 'occupy' ? s.occupy!.to : this.target;
    const kind = !mine || from === null || to === null ? '' : s.phase === 'attack' ? 'battle' : s.phase === 'occupy' ? 'occupy' : s.phase === 'fortify' ? 'move' : '';
    const wasOpen = !el.hidden;
    el.hidden = kind === '';
    document.body.classList.toggle('panel-open', kind !== '' || this.recap);
    if (!kind) { if (wasOpen) { this.applyInsets(); this.view.restore(); } return; }
    // Só anima quando abre, não a cada rolagem.
    el.classList.toggle('enter', !wasOpen);

    if (kind === 'battle') {
      const b = this.lastBattle;
      const atkSides = attackSides(s, from!), defSides = defenseSides(s, this.gm, to!, s.current);
      const rolled = b && b.from === from && b.to === to && !this.rolling ? b : null;
      const middle = this.showOdds() ? `<b>${this.odds(from!, to!)}%</b><span>de vencer</span>` : icon('swords');
      // Quantos dados cada lado joga na próxima rolagem.
      const nAtk = Math.min(RULES.maxAttackDice, s.armies[from!] - 1), nDef = Math.min(RULES.maxDefenseDice, s.armies[to!]);
      el.innerHTML = `
        <div class="duel"><p><b>${this.terr(from!)}</b>${icon('next')}<b>${this.terr(to!)}</b><span>${armiesText(s.armies[from!])}${atkSides > 6 ? ` (d${atkSides})` : ''} contra ${s.armies[to!]}${defSides > 6 ? ` (d${defSides})` : ''}</span></p>${this.showOdds() ? `<strong>${this.odds(from!, to!)}%</strong>` : ''}</div>
        <div class="versus">${this.portrait(from!, atkSides)}<div class="odds">${middle}</div>${this.portrait(to!, defSides)}</div>
        ${this.effectsHtml(to!)}
        ${diceHtml([rolled ? lossText(rolled.atkLoss) : `Ataque: ${plural(nAtk, 'dado', 'dados')}`, rolled ? lossText(rolled.defLoss) : `Defesa: ${plural(nDef, 'dado', 'dados')}`])}
        <div class="panel-actions">
          <button id="p-close" class="round" aria-label="${this.blitzing ? 'Parar' : 'Cancelar'}" ${this.rolling && !this.blitzing ? 'disabled' : ''}>${icon(this.blitzing ? 'pause' : 'close')}</button>
          <button id="p-blitz" class="big danger" ${this.busy ? 'disabled' : ''}><span>${icon('warning')}Até o fim<small>arrisca ${armiesText(s.armies[from!] - 1)}</small></span></button>
          <button id="p-once" class="big main" ${this.busy ? 'disabled' : ''}><span>Rolar 1 vez<small>${nAtk} contra ${plural(nDef, 'dado', 'dados')}</small></span></button>
        </div>`;
      el.querySelector('.dice')!.classList.toggle('rolled', this.rolling || rolled !== null);
      el.querySelectorAll('.dice p').forEach((p, i) => p.append(this.dice.canvases[i]));
      if (!this.rolling) {
        this.dice.show(rolled ? this.sides(rolled) : [[from!, nAtk, atkSides], [to!, nDef, defSides]].map(([t, n, sides]) => (
          { color: s.players[s.owner[t]].color, dice: Array.from({ length: n }, () => ({ value: null, sides, lost: false })) })));
      }
    } else {
      const [min, max] = kind === 'occupy' ? [s.occupy!.min, s.occupy!.max] : [1, movableFrom(s, from!)];
      this.moveCount = Math.max(min, Math.min(max, this.moveCount));
      const half = Math.round((min + max) / 2);
      const quick: [string, number][] = [['Mínimo', min], ...(half > min && half < max ? [['Metade', half] as [string, number]] : []), ...(max > min ? [['Todas', max] as [string, number]] : [])];
      el.innerHTML = `
        <p class="panel-title">${kind === 'occupy' ? `<b>${this.terr(to!)}</b> é seu! Quantas tropas vão?` : 'Quantas tropas vão?'}</p>
        <div class="ends"><span>${this.terr(from!)}<b id="p-stay"></b></span>${icon('next')}<span>${this.terr(to!)}<b id="p-arrive"></b></span></div>
        <div class="slider">
          <button id="p-less" class="round small" aria-label="Menos uma">${icon('minus')}</button>
          <input id="p-range" type="range" min="${min}" max="${max}" value="${this.moveCount}" ${min === max ? 'disabled' : ''} aria-label="Quantidade de tropas" />
          <button id="p-more" class="round small" aria-label="Mais uma">${icon('plus')}</button>
        </div>
        ${quick.length > 1 ? `<div class="segmented quick">${quick.map(([label, n]) => `<button data-n="${n}">${label}</button>`).join('')}</div>` : ''}
        <div class="panel-actions">
          ${kind === 'move' ? `<button id="p-close" class="round" aria-label="Cancelar">${icon('close')}</button>` : ''}
          <button id="p-go" class="big main">${icon('move')}Mover <span id="p-count">${this.moveCount}</span></button>
        </div>`;
      const range = el.querySelector<HTMLInputElement>('#p-range')!;
      const set = (n: number) => this.changeMove(n);
      for (const b of el.querySelectorAll<HTMLButtonElement>('[data-n]')) b.onclick = () => set(Number(b.dataset.n));
      set(this.moveCount);
      range.oninput = () => set(Number(range.value));
      el.querySelector<HTMLButtonElement>('#p-less')!.onclick = () => set(this.moveCount - 1);
      el.querySelector<HTMLButtonElement>('#p-more')!.onclick = () => set(this.moveCount + 1);
      el.querySelector<HTMLButtonElement>('#p-go')!.onclick = () => {
        if (kind === 'occupy') this.occupy(this.moveCount);
        else if (this.dispatch({ type: 'fortify', from: from!, to: to!, count: this.moveCount })) this.select(null);
      };
    }
    const click = (id: string, fn: () => void) => el.querySelector<HTMLButtonElement>(id)?.addEventListener('click', fn);
    click('#p-close', () => { if (this.blitzing) { this.stopBlitz(); this.renderHud(); } else if (!this.rolling) this.select(null); });
    click('#p-once', () => void this.rollAttack(from!, to!));
    click('#p-blitz', () => void this.blitz(from!, to!));
    if (!wasOpen) this.applyInsets();
  }

  /** O que se ganha ao conquistar o alvo, além do território. */
  private effectsHtml(t: number) {
    const s = this.state, e = conquestEffects(s, this.gm, t), foe = esc(s.players[s.owner[t]].name);
    const guarded = s.forts[t] || isSupported(s, this.gm, t);
    const items = [
      guarded && (defenseSides(s, this.gm, t, s.current) > RULES.die ? `${icon('shield')}${s.forts[t] ? 'Fortaleza' : 'Apoiado'}: defende com d${RULES.bigDie}` : `${icon('swords')}Cerco: tirou o escudo`),
      e.eliminates && `${icon('trophy')}Elimina ${foe}`,
      e.closes && `${icon('plus')}Fecha ${esc(e.closes.name)}: +${e.closes.bonus} por vez`,
      e.breaks && `${icon('minus')}Tira de ${foe} os +${e.breaks.bonus} de ${esc(e.breaks.name)}`,
      e.card && `${icon('cards')}Ganha uma carta`,
    ].filter(Boolean);
    return items.length ? `<ul class="effects">${items.map((x) => `<li>${x}</li>`).join('')}</ul>` : '';
  }

  /** Muda quantas tropas o painel vai mover; o mapa acompanha. */
  private changeMove(n: number) {
    const m = this.pendingMove();
    if (!m) return;
    this.moveCount = Math.max(m.min, Math.min(m.max, n));
    const el = $('panel'), s = this.state;
    el.querySelector<HTMLInputElement>('#p-range')!.value = String(this.moveCount);
    el.querySelector('#p-count')!.textContent = String(this.moveCount);
    el.querySelector('#p-stay')!.textContent = String(s.armies[m.from] - this.moveCount);
    el.querySelector('#p-arrive')!.textContent = String(s.armies[m.to] + this.moveCount);
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-n]')) b.classList.toggle('on', Number(b.dataset.n) === this.moveCount);
    this.renderNumbers();
  }

  /** Silhueta de um território com as tropas dele, para o painel de batalha. */
  private portrait(t: number, sides: number) {
    const terr = this.map.territories[t];
    const color = this.state.players[this.state.owner[t]].color;
    const outers = terr.polys.flatMap((p) => p.outer);
    const xs = outers.filter((_, i) => i % 2 === 0), ys = outers.filter((_, i) => i % 2 === 1);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, k = Math.max(w, h);
    const path = terr.polys.flatMap((p) => [p.outer, ...p.holes]).map((r) => (this.map.pieces
      ? roundedCorners(r, 0, this.map.pieces.side * 0.45).map((c, i) => `${i ? 'L' : 'M'}${c[0].toFixed(1)} ${c[1].toFixed(1)}Q${c.slice(2).map((v) => v.toFixed(1)).join(' ')}`).join('')
      : r.reduce((d, v, i) => d + (i % 2 ? ` ${v}` : `${i ? 'L' : 'M'}${v}`), '')) + 'Z').join('');
    const size = Math.max(k * 0.26, Math.min(this.map.pieces ? this.map.pieces.radius[t] * 1.6 : k * 0.4, k * 0.4));
    return `<div class="portrait"><svg viewBox="${x0 - k * 0.03} ${y0 - k * 0.03} ${w + k * 0.06} ${h + k * 0.12}" aria-hidden="true">
        <path d="${path}" fill="${shade(color)}" fill-rule="evenodd" transform="translate(0 ${k * 0.06})"/><path d="${path}" fill="${hex(color)}" fill-rule="evenodd"/>
        <text x="${terr.label[0]}" y="${terr.label[1]}" font-size="${size}" stroke-width="${size * 0.12}">${this.state.armies[t]}</text></svg>
      <span>${esc(terr.name)}</span>${sides > 6 ? `<small>dado d${sides}</small>` : ''}</div>`;
  }

  // ---- Gavetas ----------------------------------------------------------------

  /** De quem é o objetivo que pode ser mostrado agora (null = de ninguém). */
  private objectiveOwner(): number | null {
    const humans = this.humans();
    if (humans.length === 1) return humans[0].id;
    return this.watching() ? null : this.state.current;
  }

  private openSheet(sheet: Sheet | null) {
    this.sheet = sheet;
    this.renderSheet();
  }

  private renderSheet() {
    const el = $('sheet');
    const back = $('sheet-back');
    const owner = this.objectiveOwner();
    if ((this.sheet === 'objective' && owner === null) || (this.sheet === 'cards' && !this.hand()?.length)) this.sheet = null;
    el.hidden = back.hidden = this.sheet === null;
    if (this.sheet === null) return;
    const scroll = el.dataset.kind === this.sheet ? el.querySelector('.sheet-body')?.scrollTop ?? 0 : 0;
    const titles: Record<Sheet, string> = { players: 'Jogadores', log: 'Jogadas', objective: 'Objetivo secreto', cards: 'Suas cartas' };
    const content = this.sheet === 'players' ? this.playersHtml() : this.sheet === 'log' ? this.turnLog.html(this.state) : this.sheet === 'cards' ? this.cardsHtml() : this.objectiveHtml(owner!);
    el.dataset.kind = this.sheet;
    el.innerHTML = `
      <div class="sheet-head"><h2>${titles[this.sheet]}</h2><button id="sheet-close" class="round small" aria-label="Fechar">${icon('close')}</button></div>
      <div class="sheet-body">${content}</div>`;
    el.querySelector('.sheet-body')!.scrollTop = scroll;
    el.querySelector<HTMLButtonElement>('#sheet-close')!.onclick = () => this.openSheet(null);
    back.onclick = () => this.openSheet(null);
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-card]')) b.onclick = () => { this.openSheet(null); this.holdCard(b.dataset.card as CardKind); };
  }

  private objectiveHtml(player: number) {
    const s = this.state;
    const p = s.players[player];
    const pct = Math.round(objectiveProgress(s, this.gm, p.id) * 100);
    return `<p>${symbolSvg(p.id, hex(p.color))} ${esc(p.name)}</p>
      <p class="objective">${esc(describeObjective(p.objective, this.gm, s.players))}</p>
      <div class="progress"><div style="width:${pct}%;background:${hex(p.color)}"></div></div>
      <p class="muted">${pct}% do caminho</p>`;
  }

  private playersHtml() {
    const s = this.state;
    const rows = s.players.map((p) => {
      const terr = territoriesOf(s, p.id);
      const armies = terr.reduce((a, t) => a + s.armies[t], 0);
      const groups = this.gm.groups.filter((g) => g.territories.every((t) => s.owner[t] === p.id)).map((g) => esc(g.name));
      if (!p.alive) return `<tr class="dead"><th>${symbolSvg(p.id, hex(p.color))} ${esc(p.name)}</th><td colspan="4">eliminado</td></tr>`;
      return `<tr class="${p.id === s.current ? 'now' : ''}">
        <th>${symbolSvg(p.id, hex(p.color))} ${esc(p.name)}${groups.length ? `<small>Domina ${groups.join(', ')}</small>` : ''}</th>
        <td>${terr.length}</td><td>${armies}</td><td>+${reinforcementsFor(s, this.gm, p.id)}</td><td>${s.cards[p.id].length}</td>
      </tr>`;
    }).join('');
    const noun = this.gm.groupNoun ?? 'continente';
    const bonuses = this.gm.groups.map((g) => {
      // Quem está mais perto de fechar o grupo.
      const counts = s.players.map((p) => g.territories.filter((t) => s.owner[t] === p.id).length);
      const lead = counts.indexOf(Math.max(...counts));
      return `<li><span>${esc(g.name)}</span><span class="lead">${symbolSvg(lead, hex(s.players[lead].color))} ${counts[lead]}/${g.territories.length}</span><b>+${g.bonus}</b></li>`;
    }).join('');
    return `<table class="ptable"><thead><tr><td></td><td>Terr.</td><td>Tropas</td><td>Reforço</td><td>Cartas</td></tr></thead><tbody>${rows}</tbody></table>
      <h3>Bônus por ${esc(noun)}</h3><ul class="bonus">${bonuses}</ul>`;
  }

  private flash(msg: string) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { el.hidden = true; }, 2400);
  }

  /** Só para depuração/testes. */
  get snapshot(): GameState {
    return this.state;
  }

  /** Só para depuração/testes. */
  get clock() {
    return this.left;
  }

  set clock(seconds: number) {
    this.left = seconds;
  }

  private leave() {
    this.destroy();
    this.onNewGame();
  }

  destroy() {
    this.destroyed = true;
    document.body.classList.remove('playing');
    document.body.classList.remove('panel-open', 'bonus-on');
    for (const id of ['tooltip', 'toast', 'sheet', 'sheet-back', 'panel', 'bonus-toggle', 'zoom', 'legend', 'net', 'status', 'banner', 'recap', 'card-won']) $(id).hidden = true;
    this.net?.close();
    this.ball.destroy();
    this.stopBlitz(true);
    this.hideDefense();
    this.handleLongPressEnd();
    clearInterval(this.clockTimer);
    clearTimeout(this.botTimer);
    clearTimeout(this.toastTimer);
    clearTimeout(this.bannerTimer);
    clearTimeout(this.cardTimer);
    this.view.onZoom = null;
    window.removeEventListener('keydown', this.onKey);
    setBackInGame(null);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointerdown', this.hideInfo, true);
  }
}
