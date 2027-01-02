// Sala para jogar a distância, sem servidor próprio. As mensagens passam por
// relés públicos de MQTT, cifradas com uma chave que só existe no link da sala.
// Dois relés ao mesmo tempo: se um cair, a partida segue pelo outro.
import type { Action, GameState } from '../game/types';
import { Relay } from './mqtt';

const RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const ID_KEY = 'conquista.netId';

export interface Lobby { seats: { id: string | null; name: string }[] }

export type Message =
  /** Presença; `v` é a versão do estado que o participante tem. */
  | { t: 'hi'; name: string; v: number }
  /** Anfitrião: quem está na sala antes de começar. */
  | { t: 'lobby'; lobby: Lobby }
  /** Anfitrião: retrato completo da partida (início, retorno ou correção). */
  | { t: 'sync'; v: number; state: GameState; seats: (string | null)[]; seconds: number; left: number; to?: string }
  /** Anfitrião: conferência periódica do estado. */
  | { t: 'beat'; v: number; h: number }
  /** Uma jogada, ou um estado inteiro quando um reforço é desfeito. */
  | { t: 'play'; v: number; action?: Action; state?: GameState }
  | { t: 'vote'; v: number; ballot: number[] }
  | { t: 'bye' };

/** Resumo do estado, para descobrir se dois aparelhos divergiram. */
export function digest(state: GameState): number {
  const s = JSON.stringify([state.rng, state.owner, state.armies, state.cards, state.cardPlayed, state.charged, state.forts, state.rested, state.phase, state.current, state.round, state.reinforcements]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export const newCode = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12)))).replace(/\+/g, '-').replace(/\//g, '_');
/** Endereço público do jogo: no aplicativo, a página roda num endereço interno que só existe no aparelho. */
const SITE = 'https://guerravitor.github.io/conquista/';
type Native = { Capacitor?: { isNativePlatform?: () => boolean } };
const inApp = () => (globalThis as Native).Capacitor?.isNativePlatform?.() === true;
export const roomLink = (code: string) => `${inApp() ? SITE : `${location.origin}${location.pathname}`}#sala=${code}`;
export const codeFromUrl = () => /^#sala=([\w-]{16})$/.exec(location.hash)?.[1] ?? null;

/** Identidade deste aparelho: permite voltar para o mesmo lugar depois de recarregar. */
export function deviceId(): string {
  let id = localStorage.getItem(ID_KEY);
  if (!id) localStorage.setItem(ID_KEY, (id = newCode()));
  return id;
}

export class Room {
  readonly id = deviceId();
  onMessage: (from: string, m: Message) => void = () => {};
  onStatus: () => void = () => {};
  private relays: Relay[] = [];
  private seen = new Set<string>();
  private chain = Promise.resolve();

  private constructor(readonly code: string, readonly host: boolean, private key: CryptoKey) {}

  static async open(code: string, host: boolean): Promise<Room> {
    const sha = (s: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    const topic = Array.from(new Uint8Array(await sha(`topico ${code}`)).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
    const key = await crypto.subtle.importKey('raw', await sha(`chave ${code}`), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const room = new Room(code, host, key);
    room.relays = RELAYS.map((url) => new Relay(url, `conquista/${topic}`, (d) => room.receive(d), () => room.onStatus()));
    return room;
  }

  get online() {
    return this.relays.some((r) => r.ready);
  }

  send(m: Message) {
    const plain = new TextEncoder().encode(JSON.stringify({ i: newCode(), f: this.id, m }));
    // Em fila, para as mensagens saírem na ordem em que foram criadas.
    this.chain = this.chain.then(async () => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, plain));
      const out = new Uint8Array(12 + data.length);
      out.set(iv);
      out.set(data, 12);
      for (const r of this.relays) r.send(out);
    });
  }

  private inbox = Promise.resolve();

  private receive(data: Uint8Array) {
    this.inbox = this.inbox.then(async () => {
      try {
        const bytes = new Uint8Array(data);
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, this.key, bytes.slice(12));
        const { i, f, m } = JSON.parse(new TextDecoder().decode(plain)) as { i: string; f: string; m: Message };
        // A mesma mensagem chega por cada relé.
        if (f === this.id || this.seen.has(i)) return;
        this.seen.add(i);
        if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value!);
        this.onMessage(f, m);
      } catch (err) {
        console.warn('mensagem da sala ignorada', err);
      }
    });
  }

  close() {
    for (const r of this.relays) r.close();
  }
}
