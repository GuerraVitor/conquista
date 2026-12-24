// Mantém a partida igual em todos os aparelhos. O motor é determinístico (o
// sorteio faz parte do estado), então basta todos aplicarem as mesmas jogadas
// na mesma ordem. O anfitrião joga pelos bots e tem a palavra final: se um
// aparelho divergir ou perder uma mensagem, recebe o estado completo de novo.
import type { Action, GameState } from '../game/types';
import { digest, type Message, type Room } from './room';

const BEAT_MS = 4000;
/** Sem sinal por este tempo, um bot assume o lugar até a pessoa voltar. */
const AWAY_MS = 25000;
/** Espera por uma jogada que falta no meio da sequência (ela pode vir pelo outro relé). */
const GAP_MS = 1500;
const HOST_LOST_MS = 13000;

export type Sync = Extract<Message, { t: 'sync' }>;

export interface NetHooks {
  state(): GameState;
  left(): number;
  /** Aplica uma jogada recebida; falso se ela não vale no estado atual. */
  play(action: Action): boolean;
  /** Troca o estado inteiro. `left` indefinido mantém o relógio. */
  reset(state: GameState, left?: number): void;
  vote(seat: number, turn: number, ballot: number[]): void;
  status(text: string): void;
}

export const turnKey = (s: GameState) => s.round * 100 + s.current;

export class NetPlay {
  private hooks!: NetHooks;
  private pending = new Map<number, Extract<Message, { t: 'play' }>>();
  private lastSeen = new Map<string, number>();
  private strikes = 0;
  /** Convidado: aceita o próximo retrato mesmo que seja mais antigo que o seu. */
  private lost = false;
  private timer = 0;
  private gap = 0;

  constructor(private room: Room, public seats: (string | null)[], private seconds: number, private name: string, private hostId: string, private version = 0) {}

  get host() { return this.room.host; }
  get code() { return this.room.code; }
  get mySeat() { return this.seats.indexOf(this.room.id); }

  start(hooks: NetHooks) {
    this.hooks = hooks;
    const now = Date.now();
    for (const id of this.seats) if (id) this.lastSeen.set(id, now);
    this.lastSeen.set(this.hostId, now);
    this.room.onMessage = (from, m) => this.receive(from, m);
    this.room.onStatus = () => this.report();
    this.timer = window.setInterval(() => this.tick(), BEAT_MS);
    if (this.host) this.sync();
    this.report();
  }

  /** Jogada feita neste aparelho (ou `state`, quando um reforço é desfeito). */
  played(entry: { action: Action } | { state: GameState }) {
    this.room.send({ t: 'play', v: ++this.version, ...entry });
  }

  vote(ballot: number[]) {
    this.room.send({ t: 'vote', v: turnKey(this.hooks.state()), ballot });
  }

  private sync(to?: string) {
    // As jogadas guardadas eram de uma sequência que este retrato substitui.
    this.pending.clear();
    this.room.send({ t: 'sync', v: this.version, state: this.hooks.state(), seats: this.seats, seconds: this.seconds, left: this.hooks.left(), ...(to ? { to } : {}) });
  }

  /** Anfitrião: muda um jogador (entrou alguém, alguém sumiu ou voltou). */
  private setPlayer(seat: number, patch: { kind: 'human' | 'bot'; name?: string }) {
    const state = structuredClone(this.hooks.state());
    Object.assign(state.players[seat], patch);
    this.version++;
    this.hooks.reset(state);
    this.sync();
  }

  private tick() {
    const s = this.hooks.state();
    if (!this.host) {
      this.room.send({ t: 'hi', name: this.name, v: this.version });
    } else {
      this.room.send({ t: 'beat', v: this.version, h: digest(s) });
      this.seats.forEach((id, seat) => {
        const away = id !== null && id !== this.room.id && Date.now() - (this.lastSeen.get(id) ?? 0) > AWAY_MS;
        if (away && s.phase !== 'over' && s.players[seat].kind === 'human') this.setPlayer(seat, { kind: 'bot' });
      });
    }
    this.report();
  }

  private report() {
    const silent = !this.host && Date.now() - (this.lastSeen.get(this.hostId) ?? 0) > HOST_LOST_MS;
    this.hooks.status(!this.room.online ? 'Sem conexão, tentando de novo…' : silent ? 'Esperando quem criou a sala voltar…' : '');
  }

  private receive(from: string, m: Message) {
    this.lastSeen.set(from, Date.now());
    const s = this.hooks.state();
    switch (m.t) {
      case 'hi': if (this.host) this.greet(from, m.name, m.v); break;
      case 'play': {
        // Só joga quem está na vez, ou o anfitrião (bots e tempo esgotado).
        if (m.v <= this.version || (this.host && this.seats[s.current] !== from)) break;
        this.pending.set(m.v, m);
        this.drain();
        break;
      }
      case 'vote': {
        const seat = this.seats.indexOf(from);
        if (seat >= 0 && Array.isArray(m.ballot)) this.hooks.vote(seat, m.v, m.ballot);
        break;
      }
      case 'beat': {
        if (this.host || from !== this.hostId) break;
        this.strikes = m.v === this.version && m.h === digest(s) ? 0 : this.strikes + 1;
        if (this.strikes >= 2) this.ask();
        break;
      }
      case 'sync': {
        if (this.host || from !== this.hostId || (m.to && m.to !== this.room.id)) break;
        this.seats = m.seats;
        if (m.v < this.version && !this.lost && !m.to && this.version - m.v < 2) break;
        const same = m.v === this.version && digest(m.state) === digest(s) && JSON.stringify(m.state.players) === JSON.stringify(s.players);
        this.version = m.v;
        this.strikes = 0;
        this.pending.clear();
        if (!same) this.hooks.reset(m.state, this.lost ? m.left : undefined);
        this.lost = false;
        break;
      }
      case 'bye':
        this.lastSeen.set(from, 0);
        if (this.host) this.tick();
        break;
    }
    this.report();
  }

  /** Alguém deu sinal: volta ao lugar, entra no de um bot, ou assiste. */
  private greet(from: string, name: string, v: number) {
    const s = this.hooks.state();
    let seat = this.seats.indexOf(from);
    if (seat < 0 && s.phase !== 'over') {
      seat = this.seats.findIndex((id, i) => id === null && s.players[i].alive && s.players[i].kind === 'bot');
      if (seat >= 0) this.seats[seat] = from;
    }
    if (seat >= 0 && s.phase !== 'over' && s.players[seat].kind === 'bot') this.setPlayer(seat, { kind: 'human', name: uniqueName(name, s.players.filter((p) => p.id !== seat).map((p) => p.name)) });
    if (v < 0) this.sync(from);
  }

  private ask() {
    this.lost = true;
    this.strikes = 0;
    this.pending.clear();
    this.room.send({ t: 'hi', name: this.name, v: -1 });
  }

  private drain() {
    for (let m = this.pending.get(this.version + 1); m; m = this.pending.get(this.version + 1)) {
      this.pending.delete(m.v);
      this.version = m.v;
      if (m.state) this.hooks.reset(m.state);
      else if (!m.action || !this.hooks.play(m.action)) {
        // Anfitrião: mantém o próprio estado e corrige os outros.
        if (this.host) this.sync(); else this.ask();
        return;
      }
    }
    clearTimeout(this.gap);
    if (this.pending.size) this.gap = window.setTimeout(() => { if (!this.pending.size) return; if (this.host) this.sync(); else this.ask(); }, GAP_MS);
  }

  close() {
    clearInterval(this.timer);
    clearTimeout(this.gap);
    this.room.send({ t: 'bye' });
    window.setTimeout(() => this.room.close(), 800);
  }
}

export function uniqueName(name: string, taken: string[]): string {
  const base = name.trim().slice(0, 14) || 'Convidado';
  let out = base;
  for (let i = 2; taken.includes(out); i++) out = `${base} ${i}`;
  return out;
}
