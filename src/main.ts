import './style.css';
import { newGame } from './game/engine';
import { makeSeed } from './game/rng';
import { toGameMap } from './game/rules';
import type { Atlas } from './map/atlas';
import { generateMap, type MapConfig } from './map/generate';
import { MapView } from './map/MapView';
import type { MapData } from './map/types';
import { $ } from './ui/dom';
import { GameScreen, loadSave } from './ui/GameScreen';
import { showSetup } from './ui/setup';

const BASE = import.meta.env.BASE_URL;
/** Largura reservada ao card da tela de nova partida. */
const SETUP_INSET = 560;

async function start() {
  $('turn').textContent = 'Carregando o atlas…';
  const [atlas] = await Promise.all([
    fetch(`${BASE}maps/atlas.json`).then((r) => r.json() as Promise<Atlas>),
  ]);
  let screen: GameScreen | null = null;

  const view = new MapView($('map'), {
    onTerritoryClick: (id, info) => screen?.handleClick(id, info.shift),
    onBackgroundClick: () => screen?.handleBackground(),
    onHover: (id) => screen?.handleHover(id),
  });
  await view.init(`${BASE}maps/base/`, `${BASE}maps/symbols.json`);

  // Mapas gerados ficam em cache: a pré-visualização e a partida usam o mesmo.
  const cache = new Map<string, MapData>();
  const mapFor = (config: MapConfig) => {
    const key = JSON.stringify(config);
    if (!cache.has(key)) cache.set(key, generateMap(atlas, config));
    return cache.get(key)!;
  };

  // O tooltip segue o mouse.
  window.addEventListener('pointermove', (e) => {
    const tip = $('tooltip');
    tip.style.left = `${e.clientX + 16}px`;
    tip.style.top = `${e.clientY + 16}px`;
  });

  const menu = async () => {
    screen = null;
    $('players').hidden = true;
    $('log').hidden = true;
    $('hint').hidden = true;
    $('actions').innerHTML = '';
    $('turn').textContent = 'Nova partida';
    const saved = loadSave();
    const choice = await showSetup({
      atlas,
      canContinue: saved !== null,
      onPreview: (config) => view.setMap(mapFor(config), { interactive: false, insetRight: SETUP_INSET }),
    });
    const config = choice === 'continue' ? saved!.config : choice.config;
    const map = mapFor(config);
    const gm = toGameMap(map);
    const state = choice === 'continue' ? saved!.state : newGame(gm, choice.players, makeSeed(), { winMode: choice.winMode }).state;
    const turnSeconds = choice === 'continue' ? saved!.turnSeconds ?? 0 : choice.turnSeconds;
    view.setMap(map);
    screen = new GameScreen(config, map, gm, view, state, menu, turnSeconds);
    if (import.meta.env.DEV) {
      // Gancho de depuração para testes automatizados no navegador.
      Object.assign(window, { __dbg: { state: () => screen?.snapshot, pos: (t: number) => view.territoryScreenPos(t), adj: (t: number) => gm.adjacency[t], gm, map, view } });
    }
  };
  await menu();
}

start().catch((err) => {
  console.error(err);
  $('turn').textContent = `erro ao carregar: ${err.message}`;
});
