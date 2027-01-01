// Jogar a distância: a sala de espera de quem cria e a entrada de quem recebe o link.
import { PLAYER_COLORS, RULES } from '../game/rules';
import { uniqueName, type Sync } from '../net/NetPlay';
import { newCode, Room, roomLink, type Lobby } from '../net/room';
import { $, esc, hex, plural } from './dom';
import { showGuide } from './guide';
import { icon } from './icons';
import type { SetupResult } from './setup';
import { symbolSvg } from './symbols';

const NAME_KEY = 'conquista.name';
export const savedName = () => localStorage.getItem(NAME_KEY) ?? '';

export interface Hosted { room: Room; seats: (string | null)[]; name: string; setup: SetupResult }

/** Cria a sala e espera os convidados. Resolve com null se a pessoa voltar. */
export async function hostLobby(setup: SetupResult): Promise<Hosted | null> {
  const el = $('setup');
  const code = newCode();
  const room = await Room.open(code, true);
  let name = savedName();
  const guests: { id: string; name: string; seen: number }[] = [];
  return new Promise((resolve) => {
    const total = () => Math.max(setup.players.length, guests.length + 1);
    const names = () => {
      const out = [uniqueName(name || 'Anfitrião', [])];
      for (const g of guests) out.push(uniqueName(g.name, out));
      while (out.length < total()) out.push(uniqueName(`Bot ${out.length + 1}`, out));
      return out;
    };
    const lobby = (): Lobby => ({ seats: names().map((n, i) => ({ name: n, id: i === 0 ? room.id : guests[i - 1]?.id ?? null })) });
    const list = () => {
      const { seats } = lobby();
      el.querySelector('#seats')!.innerHTML = seatList(seats, setup.players.map((p) => p.color));
      el.querySelector('#lobby-status')!.textContent = !room.online ? 'Conectando…'
        : guests.length ? `${plural(guests.length, 'pessoa entrou', 'pessoas entraram')}. Os outros lugares ficam com bots.` : 'Esperando alguém abrir o link…';
      el.querySelector<HTMLButtonElement>('#go')!.disabled = !room.online || guests.length === 0;
      room.send({ t: 'lobby', lobby: { seats } });
    };
    el.hidden = false;
    el.innerHTML = `
      <div class="home lobby">
        <h1>Sala aberta</h1>
        <label>Seu nome<input id="my-name" maxlength="14" value="${esc(name)}" placeholder="Anfitrião" autocomplete="off" /></label>
        <button id="share" class="big">${icon('people')}Convidar</button>
        <input id="link" readonly value="${roomLink(code)}" aria-label="Link da sala" />
        <ul id="seats" class="seats"></ul>
        <p id="lobby-status" class="muted" role="status"></p>
        <button id="go" class="big start" disabled>${icon('play')}Começar</button>
        <p class="muted">Deixe o jogo aberto neste aparelho: a partida depende dele.</p>
        <button id="back" data-back>Voltar</button>
      </div>`;
    const timer = window.setInterval(() => {
      const now = Date.now();
      for (let i = guests.length - 1; i >= 0; i--) if (now - guests[i].seen > 20000) guests.splice(i, 1);
      list();
    }, 4000);
    const done = (r: Hosted | null) => { clearInterval(timer); room.onMessage = () => {}; el.hidden = true; el.innerHTML = ''; resolve(r); };
    room.onStatus = list;
    room.onMessage = (from, m) => {
      const g = guests.find((x) => x.id === from);
      if (m.t === 'bye' && g) guests.splice(guests.indexOf(g), 1);
      if (m.t === 'hi') {
        if (g) { g.name = m.name; g.seen = Date.now(); }
        else if (guests.length < RULES.maxPlayers - 1) guests.push({ id: from, name: m.name, seen: Date.now() });
      }
      if (m.t === 'bye' || m.t === 'hi') list();
    };
    const input = el.querySelector<HTMLInputElement>('#my-name')!;
    input.oninput = () => { name = input.value; localStorage.setItem(NAME_KEY, name); list(); };
    const link = el.querySelector<HTMLInputElement>('#link')!;
    link.onclick = () => link.select();
    el.querySelector<HTMLButtonElement>('#share')!.onclick = async () => {
      const url = roomLink(code);
      try {
        if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: 'Conquista', text: 'Vem jogar Conquista comigo!', url }); return; }
        await navigator.clipboard.writeText(url);
        el.querySelector('#lobby-status')!.textContent = 'Link copiado. Cole numa conversa.';
      } catch (err) {
        // Fechar a janela de compartilhar não é erro.
        if (!(err instanceof DOMException && err.name === 'AbortError')) link.select();
      }
    };
    el.querySelector<HTMLButtonElement>('#back')!.onclick = () => { room.send({ t: 'bye' }); window.setTimeout(() => room.close(), 800); done(null); };
    el.querySelector<HTMLButtonElement>('#go')!.onclick = () => {
      const { seats } = lobby();
      const free = freeColors(setup.players.map((p) => p.color));
      const players = seats.map((s, i) => ({ name: s.name, kind: s.id ? 'human' as const : 'bot' as const, color: setup.players[i]?.color ?? free.shift()! }));
      done({ room, seats: seats.map((s) => s.id), name: seats[0].name, setup: { ...setup, players } });
    };
    list();
  });
}

/** Entrada de quem recebeu o link. Resolve quando a partida começa, ou null se desistir. */
export async function joinLobby(code: string): Promise<{ room: Room; sync: Sync; hostId: string; name: string } | null> {
  const el = $('setup');
  const room = await Room.open(code, false);
  return new Promise((resolve) => {
    let entered = false, name = savedName(), timer = 0;
    el.hidden = false;
    el.innerHTML = `
      <div class="home lobby">
        <h1>Conquista</h1>
        <p>Você foi convidado para uma partida.</p>
        <label>Seu nome<input id="my-name" maxlength="14" value="${esc(name)}" placeholder="Convidado" autocomplete="off" /></label>
        <button id="enter" class="big start">${icon('play')}Entrar</button>
        <ul id="seats" class="seats"></ul>
        <p id="lobby-status" class="muted" role="status"></p>
        <button id="rules">Como jogar</button>
        <button id="back" data-back>Jogar sozinho</button>
      </div>`;
    const status = el.querySelector('#lobby-status')!;
    const done = (r: { room: Room; sync: Sync; hostId: string; name: string } | null) => { clearInterval(timer); room.onMessage = () => {}; el.hidden = true; el.innerHTML = ''; resolve(r); };
    room.onMessage = (from, m) => {
      if (!entered) return;
      if (m.t === 'lobby') {
        el.querySelector('#seats')!.innerHTML = seatList(m.lobby.seats, []);
        status.textContent = m.lobby.seats.some((s) => s.id === room.id) ? 'Você entrou! Esperando a partida começar…' : 'Entrando…';
      } else if (m.t === 'sync' && (!m.to || m.to === room.id)) done({ room, sync: m, hostId: from, name });
      else if (m.t === 'bye') status.textContent = 'A sala foi fechada por quem a criou.';
    };
    const enter = () => {
      if (entered) return;
      entered = true;
      name = el.querySelector<HTMLInputElement>('#my-name')!.value.trim() || 'Convidado';
      localStorage.setItem(NAME_KEY, name);
      el.querySelector<HTMLButtonElement>('#enter')!.disabled = true;
      status.textContent = 'Procurando a sala…';
      const hi = () => room.send({ t: 'hi', name, v: -1 });
      hi();
      timer = window.setInterval(hi, 4000);
    };
    el.querySelector<HTMLButtonElement>('#rules')!.onclick = () => showGuide(() => {});
    el.querySelector<HTMLButtonElement>('#enter')!.onclick = enter;
    el.querySelector<HTMLInputElement>('#my-name')!.onkeydown = (e) => { if (e.key === 'Enter') enter(); };
    el.querySelector<HTMLButtonElement>('#back')!.onclick = () => { room.send({ t: 'bye' }); window.setTimeout(() => room.close(), 800); done(null); };
  });
}

function freeColors(used: number[]) {
  return PLAYER_COLORS.filter((c) => !used.includes(c));
}

const seatList = (seats: Lobby['seats'], colors: number[]) =>
  seats.map((s, i) => `<li>${symbolSvg(i, hex(colors[i] ?? PLAYER_COLORS[i]))}<span>${esc(s.name)}</span>${s.id ? '' : '<small>bot</small>'}</li>`).join('');
