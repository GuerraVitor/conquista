import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { botAction } from '../game/bot';
import { applyAction, newGame } from '../game/engine';
import { nextInt } from '../game/rng';
import { IllegalAction, type Action, type GameState } from '../game/types';
import { testMap } from '../test/maps';
import { packet, unpack } from './mqtt';
import { NetPlay } from './NetPlay';
import { digest, roomLink, type Message, type Room } from './room';

const map = testMap();

describe('link da sala', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('no site usa o próprio endereço; no aplicativo, o do site público', () => {
    vi.stubGlobal('location', { origin: 'https://localhost', pathname: '/' });
    expect(roomLink('abc')).toBe('https://localhost/#sala=abc');
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true });
    expect(roomLink('abc')).toBe('https://guerravitor.github.io/conquista/#sala=abc');
  });
});

describe('pacotes MQTT', () => {
  it('junta pedaços e separa pacotes colados', () => {
    const a = packet(0x30, new Uint8Array(300).fill(7)), b = packet(0xc0, []);
    const all = new Uint8Array([...a, ...b, ...a.slice(0, 50)]);
    const { packets, rest } = unpack(all);
    expect(packets.map((p) => [p.type, p.body.length])).toEqual([[3, 300], [12, 0]]);
    expect(rest.length).toBe(50);
    expect(unpack(new Uint8Array([...rest, ...a.slice(50)])).packets[0].body).toEqual(new Uint8Array(300).fill(7));
  });
});

/** Aparelho de mentira: aplica jogadas no motor de verdade, sem tela. */
class Device {
  net: NetPlay;
  room: { id: string; host: boolean; code: string; online: boolean; onMessage: (from: string, m: Message) => void; onStatus: () => void; send: (m: Message) => void; close: () => void };
  votes: [number, number[]][] = [];

  constructor(public id: string, hub: Device[], public state: GameState, seats: (string | null)[], drop: () => boolean) {
    this.room = {
      id, host: id === 'A', code: 'x', online: true, onMessage: () => {}, onStatus: () => {}, close: () => {},
      send: (m) => { const text = JSON.stringify(m); for (const d of hub) if (d !== this && !drop()) d.room.onMessage(id, JSON.parse(text)); },
    };
    this.net = new NetPlay(this.room as unknown as Room, seats, 180, id, 'A');
    hub.push(this);
  }

  start() {
    this.net.start({
      state: () => this.state, left: () => 100, status: () => {},
      play: (a) => this.apply(a),
      reset: (s) => { this.state = structuredClone(s); },
      vote: (seat, _t, b) => { this.votes.push([seat, b]); },
    });
  }

  private apply(a: Action) {
    try { this.state = applyAction(this.state, map, a).state; return true; } catch (e) { if (e instanceof IllegalAction) return false; throw e; }
  }

  /** Joga a própria vez (o anfitrião também joga pelos bots). */
  act() {
    const s = this.state;
    if (s.phase === 'over') return;
    const bot = s.players[s.current].kind === 'bot';
    if (bot ? !this.room.host : s.current !== this.net.mySeat) return;
    const a = botAction(s, map);
    this.apply(a);
    this.net.played({ action: a });
  }
}

function table(drop = () => false) {
  const setups = ['Ana', 'Bia', 'Bot 3'].map((name, i) => ({ name, color: i, kind: i === 2 ? 'bot' as const : 'human' as const }));
  const state = newGame(map, setups, 77, { winMode: 'domination' }).state;
  const hub: Device[] = [];
  const seats = () => ['A', 'B', null];
  const a = new Device('A', hub, state, seats(), drop), b = new Device('B', hub, structuredClone(state), seats(), drop);
  a.start(); b.start();
  return { a, b, hub };
}

describe('partida a distância', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', globalThis); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('os dois aparelhos ficam iguais a cada jogada', () => {
    const { a, b } = table();
    for (let i = 0; i < 400 && a.state.phase !== 'over'; i++) {
      a.act(); b.act();
      expect(digest(b.state)).toBe(digest(a.state));
    }
    expect(a.state.round).toBeGreaterThan(2);
  });

  // Perda sorteada, uma em cada seis: em intervalos fixos ela poderia cair sempre na mesma jogada.
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])('volta a ficar igual mesmo perdendo mensagens (sorteio %i)', (seed) => {
    const dice = { rng: seed * 7919 };
    let lossy = true;
    const { a, b } = table(() => lossy && nextInt(dice, 6) === 0);
    for (let i = 0; i < 600 && a.state.phase !== 'over'; i++) { a.act(); b.act(); vi.advanceTimersByTime(700); }
    // Ninguém fica travado: a partida anda, só mais devagar.
    expect(a.state.round).toBeGreaterThan(3);
    lossy = false;
    vi.advanceTimersByTime(20000);
    expect(digest(b.state)).toBe(digest(a.state));
  });

  it('quem some vira bot, e volta ao lugar quando reaparece', () => {
    const { a, b, hub } = table();
    hub.splice(hub.indexOf(b), 1);
    b.room.send = () => {};
    vi.advanceTimersByTime(32000);
    expect(a.state.players[1].kind).toBe('bot');
    a.room.onMessage('B', { t: 'hi', name: 'Bia', v: -1 });
    expect(a.state.players[1]).toMatchObject({ kind: 'human', name: 'Bia' });
  });

  it('quem chega depois assume o lugar de um bot', () => {
    const { a, b } = table();
    a.room.onMessage('C', { t: 'hi', name: 'Ana', v: -1 });
    expect(a.net.seats).toEqual(['A', 'B', 'C']);
    expect(a.state.players[2]).toMatchObject({ kind: 'human', name: 'Ana 2' });
    expect(b.state.players[2].name).toBe('Ana 2');
  });

  it('ignora jogada de quem não está na vez', () => {
    const { a } = table();
    const other = a.state.current === 1 ? 'C' : 'B';
    const before = digest(a.state);
    a.room.onMessage(other, { t: 'play', v: 1, action: { type: 'endTurn' } });
    expect(digest(a.state)).toBe(before);
  });
});
