import './style.css';
import { newGame } from './game/engine';
import { makeSeed } from './game/rng';
import { toGameMap } from './game/rules';
import { MapView } from './map/MapView';
import type { MapData } from './map/types';
import { $ } from './ui/dom';
import { GameScreen, loadSave } from './ui/GameScreen';
import { showSetup } from './ui/setup';

const BASE = import.meta.env.BASE_URL;

async function start() {
  const map: MapData = await (await fetch(`${BASE}maps/world.json`)).json();
  const gm = toGameMap(map);
  let screen: GameScreen | null = null;

  const view = new MapView($('map'), {
    onTerritoryClick: (id, info) => screen?.handleClick(id, info.shift),
    onBackgroundClick: () => screen?.handleBackground(),
    onHover: (id) => screen?.handleHover(id),
  });
  await view.load(map, `${BASE}maps/relief.webp`);

  // O tooltip segue o mouse.
  window.addEventListener('pointermove', (e) => {
    const tip = $('tooltip');
    tip.style.left = `${e.clientX + 16}px`;
    tip.style.top = `${e.clientY + 16}px`;
  });

  const menu = async () => {
    screen = null;
    const saved = loadSave();
    const choice = await showSetup({ canContinue: saved?.owner?.length === gm.territoryCount });
    const state = choice === 'continue' ? saved! : newGame(gm, choice.players, makeSeed(), { winMode: choice.winMode }).state;
    screen = new GameScreen(map, gm, view, state, menu);
  };
  if (import.meta.env.DEV) {
    // Gancho de depuração para testes automatizados no navegador.
    Object.assign(window, { __dbg: { state: () => screen?.snapshot, pos: (t: number) => view.territoryScreenPos(t), adj: (t: number) => gm.adjacency[t], gm } });
  }
  await menu();
}

start().catch((err) => {
  console.error(err);
  $('turn').textContent = `erro ao carregar: ${err.message}`;
});
