import './style.css';
import { MapView } from './map/MapView';
import type { MapData } from './map/types';

const BASE = import.meta.env.BASE_URL;
const panel = document.getElementById('panel')!;
const status = document.getElementById('status')!;

async function start() {
  const map: MapData = await (await fetch(`${BASE}maps/world.json`)).json();
  const groupName = new Map(map.groups.map((g) => [g.id, g.name]));

  const view = new MapView(document.getElementById('map')!, {
    onSelect(t, neighbors) {
      if (!t) { panel.hidden = true; return; }
      const item = (n: { id: number; type: string }) =>
        `<li class="${n.type}">${map.territories[n.id].name}${n.type === 'sea' ? ' <small>(mar)</small>' : ''}</li>`;
      panel.innerHTML = `
        <h2>${t.name}</h2>
        <p class="group">${groupName.get(t.group)}</p>
        <p><strong>Área:</strong> ${t.areaKm2.toLocaleString('pt-BR')} km²</p>
        <p><strong>Países:</strong> ${t.countries.join(', ')}</p>
        <h3>Fronteiras (${neighbors.length})</h3>
        <ul>${neighbors.map(item).join('')}</ul>`;
      panel.hidden = false;
    },
  });
  await view.load(map, `${BASE}maps/relief.webp`);
  status.textContent = `${map.territories.length} territórios · ${map.links.length} fronteiras — arraste para mover, roda do mouse para zoom`;
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') view.select(null); if (e.key === 'Home') view.fitToScreen(); });
}

start().catch((err) => {
  console.error(err);
  status.textContent = `erro ao carregar: ${err.message}`;
});
