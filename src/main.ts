import '@fontsource/barlow-semi-condensed/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-800.css';
import './style.css';
import { newGame } from './game/engine';
import type { GameMap, GameState } from './game/types';
import { makeSeed } from './game/rng';
import { PLAYER_COLORS, toGameMap } from './game/rules';
import type { Atlas } from './map/atlas';
import { generateMap, type MapConfig } from './map/generate';
import { withNicknames } from './map/boardNames';
import { loadPieces } from './map/loadPieces';
import { MapView } from './map/MapView';
import { applyPieces } from './map/pieces';
import { BOARD_SCOPE } from './map/readyMaps';
import type { MapData } from './map/types';
import { NetPlay } from './net/NetPlay';
import { codeFromUrl, Room } from './net/room';
import { setUrl, setupBack } from './ui/back';
import { $ } from './ui/dom';
import { setupFullscreenButton } from './ui/fullscreen';
import { GameScreen, loadSave } from './ui/GameScreen';
import { hostLobby, joinLobby, savedName } from './ui/lobby';
import { MAX_TURN_SECONDS, showSetup } from './ui/setup';

const BASE = import.meta.env.BASE_URL;

async function start() {
  setupFullscreenButton();
  setupBack();
  // As fontes precisam estar prontas antes de o canvas desenhar os textos.
  const fonts = Promise.all([600, 700, 800].map((w) => document.fonts.load(`${w} 14px "Barlow Semi Condensed"`))).catch(() => undefined);
  let screen: GameScreen | null = null;
  const view = new MapView($('map'), {
    onTerritoryClick: (id, info, x, y) => screen?.handleClick(id, info.shift, x, y),
    onBackgroundClick: () => screen?.handleBackground(),
    onHover: (id, x, y) => screen?.showInfo(id, x, y),
    onLongPress: (id, x, y) => screen?.handleLongPress(id, x, y),
    onLongPressEnd: () => screen?.handleLongPressEnd(),
  });
  const [atlas] = await Promise.all([
    fetch(`${BASE}maps/atlas.json`).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<Atlas>;
    }),
    view.init(),
    fonts,
  ]);
  $('loading').hidden = true;

  // Mapas gerados ficam em cache: a pré-visualização e a partida usam o mesmo.
  const cache = new Map<string, Promise<MapData>>();
  const mapFor = (config: MapConfig) => {
    const key = JSON.stringify(config);
    let map = cache.get(key);
    if (!map) {
      const plain = generateMap(atlas, config);
      // Sem encaixe de peças possível, o mapa fica com as formas reais.
      map = loadPieces(plain).catch(() => null).then((set) => (set ? applyPieces(plain, set) : plain));
      cache.set(key, map);
    }
    return map;
  };

  /** Mapa ao fundo da tela inicial, uma cor por continente. */
  const preview = (map: MapData) => {
    view.setInsets({ top: 0, right: 0, bottom: 0, left: 0 });
    view.setMap(map, { interactive: false });
    map.groups.forEach((g, i) => { for (const t of g.territories) view.setPreviewColor(t, PLAYER_COLORS[i % PLAYER_COLORS.length]); });
    view.fitForPlay(map.territories.map((t) => t.id));
  };

  const menu = async () => {
    screen = null;
    const saved = loadSave();
    let wanted = '';
    const choice = await showSetup({
      atlas,
      canContinue: saved !== null,
      onPreview: async (config) => {
        wanted = JSON.stringify(config);
        const map = await mapFor(config);
        // Só mostra se ainda for o mapa escolhido.
        if (wanted === JSON.stringify(config)) preview(map);
      },
    });
    wanted = '';
    if (choice === 'continue') {
      const { config, state, turnSeconds, room } = saved!;
      const seconds = Math.min(turnSeconds || MAX_TURN_SECONDS, MAX_TURN_SECONDS);
      // Reabre a mesma sala: os convidados voltam pelo link que já têm.
      const net = room ? await reopen(room.code, room.seats, seconds) : null;
      await play(config, () => state, seconds, net);
      return;
    }
    if (!choice.online) {
      await play(choice.config, (gm) => newGame(gm, choice.players, makeSeed(), { winMode: choice.winMode }).state, choice.turnSeconds, null);
      return;
    }
    const hosted = await hostLobby(choice);
    if (!hosted) { await menu(); return; }
    const { room, seats, name, setup } = hosted;
    await play(setup.config, (gm) => newGame(gm, setup.players, makeSeed(), { winMode: setup.winMode }).state, setup.turnSeconds, new NetPlay(room, seats, setup.turnSeconds, name, room.id));
  };

  const reopen = async (code: string, seats: (string | null)[], seconds: number) => {
    const room = await Room.open(code, true);
    // Versão bem à frente, para os convidados aceitarem o estado salvo.
    return new NetPlay(room, seats, seconds, savedName(), room.id, Math.floor(Date.now() / 1000));
  };

  /** Quem chega pelo link de uma sala. */
  const join = async (code: string) => {
    preview(await mapFor({ scope: BOARD_SCOPE, size: 'medium' }));
    const joined = await joinLobby(code);
    if (!joined) { leaveRoom(); await menu(); return; }
    const { room, sync, hostId, name } = joined;
    await play({ scope: BOARD_SCOPE, size: 'medium' }, () => sync.state, sync.seconds, new NetPlay(room, sync.seats, sync.seconds, name, hostId, sync.v), sync.left);
  };

  const leaveRoom = () => setUrl(location.pathname + location.search);

  const play = async (config: MapConfig, makeState: (gm: GameMap) => GameState, turnSeconds: number, net: NetPlay | null, left?: number) => {
    // Mapas incomuns levam alguns segundos para encaixar as peças.
    const slow = window.setTimeout(() => { $('loading').textContent = 'Encaixando as peças do mapa…'; $('loading').hidden = false; }, 150);
    const plain = await mapFor(config);
    clearTimeout(slow);
    $('loading').hidden = true;
    const gm = toGameMap(plain);
    const state = makeState(gm);
    const map = withNicknames(plain, state.seed);
    view.setMap(map);
    screen = new GameScreen(config, map, gm, view, state, () => { if (net && !net.host) leaveRoom(); void menu(); }, turnSeconds, net);
    if (left !== undefined) screen.clock = left;
    if (import.meta.env.DEV) {
      // Gancho de depuração para testes automatizados no navegador.
      Object.assign(window, { __dbg: { state: () => screen?.snapshot, screen: () => screen, pos: (t: number) => view.territoryScreenPos(t), adj: (t: number) => gm.adjacency[t], gm, map, view } });
    }
  };
  // Colar outro link de sala na mesma aba só muda o final do endereço.
  window.addEventListener('hashchange', () => { if (codeFromUrl()) location.reload(); });
  const code = codeFromUrl();
  if (code) await join(code);
  else await menu();
}

start().catch((err) => {
  console.error(err);
  $('loading').hidden = false;
  $('loading').textContent = 'Não foi possível carregar o mapa. Verifique a conexão e recarregue a página.';
});
