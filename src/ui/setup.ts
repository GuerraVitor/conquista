// Tela de nova partida: mapa (recorte e tamanho), participantes (humanos ou
// bots), nomes, cores e modo de vitória.
import type { PlayerSetup } from '../game/engine';
import { PLAYER_COLORS, PLAYER_COLOR_NAMES, RULES } from '../game/rules';
import type { PlayerKind, WinMode } from '../game/types';
import { CONTINENT_NAMES, type Atlas } from '../map/atlas';
import { SIZE_LABELS, targetCount, type MapConfig, type MapScope, type MapSize } from '../map/generate';
import { esc, hex, hideModal, showModal } from './dom';

export interface SetupResult {
  players: PlayerSetup[];
  winMode: WinMode;
  config: MapConfig;
  /** Tempo por turno em segundos (0 = sem limite). */
  turnSeconds: number;
}

const TURN_KEY = 'conquista.turnSeconds';
const TURN_OPTIONS: [number, string][] = [[0, 'Sem limite'], [60, '1 min'], [90, '1 min 30 s'], [120, '2 min'], [180, '3 min'], [300, '5 min']];

export interface SetupOptions {
  atlas: Atlas;
  canContinue: boolean;
  /** Chamado quando a configuração do mapa muda, para pré-visualizar. */
  onPreview: (config: MapConfig) => void;
}

const CONFIG_KEY = 'conquista.mapConfig';
const defaultName = (kind: PlayerKind, i: number) => (kind === 'bot' ? `Bot ${i + 1}` : `Jogador ${i + 1}`);
const isDefaultName = (name: string) => /^(Bot|Jogador) \d+$/.test(name);
/** Cada jogador precisa de pelo menos esta quantidade de territórios no começo. */
const MIN_TERRITORIES_PER_PLAYER = 2;

type ScopeKind = MapScope['kind'];
const SCOPE_LABELS: Record<ScopeKind, string> = {
  world: 'Mundo inteiro',
  continents: 'Continentes',
  countries: 'Países',
  regions: 'Um país (por estados)',
};

/** Países com estados suficientes para um mapa próprio, e as regiões de cada um. */
function countryCatalog(atlas: Atlas) {
  const units = new Map<string, number>();
  const regions = new Map<string, Set<string>>();
  for (const u of atlas.units) {
    if (u.detached) continue;
    units.set(u.a3, (units.get(u.a3) ?? 0) + 1);
    if (u.region) regions.set(u.a3, (regions.get(u.a3) ?? new Set()).add(u.region));
  }
  const all = Object.entries(atlas.countries)
    .map(([a3, c]) => ({ a3, name: c.name, units: units.get(a3) ?? 0, regions: [...(regions.get(a3) ?? [])].sort() }))
    .filter((c) => c.units > 0)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt'));
  return { all, splittable: all.filter((c) => c.units >= 6) };
}

function loadConfig(): MapConfig {
  try {
    const c = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? '') as MapConfig;
    if (c?.scope?.kind && c.size) return c;
  } catch { /* padrão */ }
  return { scope: { kind: 'world' }, size: 'medium' };
}

export function showSetup(opts: SetupOptions): Promise<SetupResult | 'continue'> {
  const { atlas } = opts;
  const catalog = countryCatalog(atlas);
  return new Promise((resolve) => {
    let count = 4;
    let winMode: WinMode = 'objective';
    let turnSeconds = Number(localStorage.getItem(TURN_KEY) ?? 0) || 0;
    const kinds: PlayerKind[] = Array.from({ length: RULES.maxPlayers }, (_, i) => (i === 0 ? 'human' : 'bot'));
    const names = kinds.map((k, i) => defaultName(k, i));
    const colors = PLAYER_COLORS.map((_, i) => i);

    // Estado do mapa: guardamos a escolha de cada tipo de recorte separadamente.
    const saved = loadConfig();
    let kind: ScopeKind = saved.scope.kind;
    let size: MapSize = saved.size;
    let continents = saved.scope.kind === 'continents' ? saved.scope.ids : ['South America'];
    let countries = saved.scope.kind === 'countries' ? saved.scope.a3s : ['BRA', 'ARG', 'URY', 'PRY', 'CHL'];
    let country = saved.scope.kind === 'regions' ? saved.scope.a3 : 'BRA';
    let regions = saved.scope.kind === 'regions' ? saved.scope.regions ?? [] : [];
    let filter = '';

    const scope = (): MapScope => {
      switch (kind) {
        case 'world': return { kind };
        case 'continents': return { kind, ids: continents };
        case 'countries': return { kind, a3s: countries };
        case 'regions': return regions.length ? { kind, a3: country, regions } : { kind, a3: country };
      }
    };
    const config = (): MapConfig => ({ scope: scope(), size });
    const scopeEmpty = () => (kind === 'continents' && continents.length === 0) || (kind === 'countries' && countries.length === 0);

    let previewTimer = 0;
    const preview = () => {
      clearTimeout(previewTimer);
      if (scopeEmpty()) return;
      previewTimer = window.setTimeout(() => opts.onPreview(config()), 250);
    };

    const scopeControls = () => {
      switch (kind) {
        case 'world':
          return '';
        case 'continents':
          return `<div class="checks">${Object.entries(CONTINENT_NAMES).map(([id, name]) => `
            <label><input type="checkbox" data-cont="${id}" ${continents.includes(id) ? 'checked' : ''}/> ${name}</label>`).join('')}</div>`;
        case 'countries': {
          const f = filter.trim().toLowerCase();
          const shown = catalog.all.filter((c) => !f || c.name.toLowerCase().includes(f) || countries.includes(c.a3));
          return `
            <input id="cfilter" placeholder="Buscar país…" value="${esc(filter)}" />
            <div class="checks scroll">${shown.map((c) => `
              <label><input type="checkbox" data-country="${c.a3}" ${countries.includes(c.a3) ? 'checked' : ''}/> ${esc(c.name)}</label>`).join('')}</div>
            <small>${countries.length} selecionado(s)</small>`;
        }
        case 'regions': {
          const c = catalog.splittable.find((x) => x.a3 === country);
          const regionChecks = c && c.regions.length > 1
            ? `<div class="checks">${c.regions.map((r) => `
                <label><input type="checkbox" data-region="${esc(r)}" ${regions.length === 0 || regions.includes(r) ? 'checked' : ''}/> ${esc(r)}</label>`).join('')}</div>`
            : '';
          return `
            <select id="country">${catalog.splittable.map((x) => `<option value="${x.a3}" ${x.a3 === country ? 'selected' : ''}>${esc(x.name)} (${x.units})</option>`).join('')}</select>
            ${regionChecks}`;
        }
      }
    };

    const render = () => {
      const n = scopeEmpty() ? 0 : targetCount(atlas, config());
      const tooSmall = n < count * MIN_TERRITORIES_PER_PLAYER;
      const rows = Array.from({ length: count }, (_, i) => `
        <div class="player-row">
          <span class="chip" style="background:${hex(PLAYER_COLORS[colors[i]])}"></span>
          <input data-name="${i}" value="${esc(names[i])}" maxlength="20" />
          <select data-color="${i}">
            ${PLAYER_COLORS.map((_, ci) => `<option value="${ci}" ${ci === colors[i] ? 'selected' : ''}>${PLAYER_COLOR_NAMES[ci]}</option>`).join('')}
          </select>
          <select data-kind="${i}">
            <option value="human" ${kinds[i] === 'human' ? 'selected' : ''}>Humano</option>
            <option value="bot" ${kinds[i] === 'bot' ? 'selected' : ''}>Bot</option>
          </select>
        </div>`).join('');

      const m = showModal(`
        <h2>Nova partida</h2>
        <h3>Mapa</h3>
        <div class="field-row">
          <label class="field">Recorte
            <select id="scope">${(Object.keys(SCOPE_LABELS) as ScopeKind[]).map((k) => `<option value="${k}" ${k === kind ? 'selected' : ''}>${SCOPE_LABELS[k]}</option>`).join('')}</select>
          </label>
          <label class="field">Tamanho
            <select id="size">${(Object.keys(SIZE_LABELS) as MapSize[]).map((s) => `<option value="${s}" ${s === size ? 'selected' : ''}>${SIZE_LABELS[s]}</option>`).join('')}</select>
          </label>
          <div class="field"><span>Territórios</span><b class="big">${n || '—'}</b></div>
        </div>
        <div id="scope-controls">${scopeControls()}</div>
        <h3>Participantes</h3>
        <div class="field-row">
          <label class="field">Quantos
            <input id="count" type="number" min="2" max="${RULES.maxPlayers}" value="${count}" />
          </label>
          <label class="field">Vitória
            <select id="winmode">
              <option value="objective" ${winMode === 'objective' ? 'selected' : ''}>Objetivo secreto</option>
              <option value="domination" ${winMode === 'domination' ? 'selected' : ''}>Conquistar tudo</option>
            </select>
          </label>
          <label class="field">Tempo por turno
            <select id="turnsec">${TURN_OPTIONS.map(([v, l]) => `<option value="${v}" ${v === turnSeconds ? 'selected' : ''}>${l}</option>`).join('')}</select>
          </label>
        </div>
        <div id="rows">${rows}</div>
        <p class="hint">Os humanos jogam neste computador, um de cada vez. O mapa ao fundo mostra o recorte escolhido.</p>
        <p id="setup-error" class="error">${scopeEmpty() ? 'Escolha pelo menos um item do recorte.' : tooSmall ? `Mapa pequeno demais para ${count} jogadores: aumente o tamanho ou o recorte.` : ''}</p>
        <div class="buttons">
          ${opts.canContinue ? '<button id="continue" class="secondary">Continuar partida salva</button>' : ''}
          <button id="start" class="primary" ${scopeEmpty() || tooSmall ? 'disabled' : ''}>Começar</button>
        </div>`);
      m.classList.add('side');
      m.querySelector('.card')!.classList.add('setup');

      const rerender = (withPreview: boolean) => {
        const scroll = m.querySelector('.scroll')?.scrollTop ?? 0;
        render();
        const el = document.querySelector('#modal .scroll');
        if (el) el.scrollTop = scroll;
        if (withPreview) preview();
      };

      m.querySelector<HTMLSelectElement>('#scope')!.onchange = (e) => { kind = (e.target as HTMLSelectElement).value as ScopeKind; rerender(true); };
      m.querySelector<HTMLSelectElement>('#size')!.onchange = (e) => { size = (e.target as HTMLSelectElement).value as MapSize; rerender(true); };
      m.querySelectorAll<HTMLInputElement>('[data-cont]').forEach((el) => {
        el.onchange = () => {
          continents = el.checked ? [...continents, el.dataset.cont!] : continents.filter((c) => c !== el.dataset.cont);
          rerender(true);
        };
      });
      m.querySelectorAll<HTMLInputElement>('[data-country]').forEach((el) => {
        el.onchange = () => {
          countries = el.checked ? [...countries, el.dataset.country!] : countries.filter((c) => c !== el.dataset.country);
          rerender(true);
        };
      });
      const cfilter = m.querySelector<HTMLInputElement>('#cfilter');
      if (cfilter) {
        cfilter.oninput = () => {
          filter = cfilter.value;
          rerender(false);
          const again = document.querySelector<HTMLInputElement>('#cfilter')!;
          again.focus();
          again.setSelectionRange(filter.length, filter.length);
        };
      }
      const csel = m.querySelector<HTMLSelectElement>('#country');
      if (csel) csel.onchange = () => { country = csel.value; regions = []; rerender(true); };
      m.querySelectorAll<HTMLInputElement>('[data-region]').forEach((el) => {
        el.onchange = () => {
          const all = catalog.splittable.find((x) => x.a3 === country)!.regions;
          const current = regions.length ? regions : all;
          const next = el.checked ? [...current, el.dataset.region!] : current.filter((r) => r !== el.dataset.region);
          regions = next.length === all.length ? [] : next;
          if (next.length === 0) { el.checked = true; return; }
          rerender(true);
        };
      });

      m.querySelector<HTMLInputElement>('#count')!.onchange = (e) => {
        const v = Number((e.target as HTMLInputElement).value);
        count = Math.max(2, Math.min(RULES.maxPlayers, Number.isFinite(v) ? v : 4));
        rerender(false);
      };
      m.querySelector<HTMLSelectElement>('#winmode')!.onchange = (e) => {
        winMode = (e.target as HTMLSelectElement).value as WinMode;
      };
      m.querySelector<HTMLSelectElement>('#turnsec')!.onchange = (e) => {
        turnSeconds = Number((e.target as HTMLSelectElement).value);
        localStorage.setItem(TURN_KEY, String(turnSeconds));
      };
      m.querySelectorAll<HTMLInputElement>('[data-name]').forEach((el) => {
        el.oninput = () => { names[Number(el.dataset.name)] = el.value; };
      });
      m.querySelectorAll<HTMLSelectElement>('[data-kind]').forEach((el) => {
        el.onchange = () => {
          const i = Number(el.dataset.kind);
          kinds[i] = el.value as PlayerKind;
          if (isDefaultName(names[i])) names[i] = defaultName(kinds[i], i);
          rerender(false);
        };
      });
      m.querySelectorAll<HTMLSelectElement>('[data-color]').forEach((el) => {
        el.onchange = () => {
          const i = Number(el.dataset.color);
          const wanted = Number(el.value);
          // Troca de cor com quem já a usa, para nunca repetir.
          const other = colors.indexOf(wanted);
          if (other !== -1) colors[other] = colors[i];
          colors[i] = wanted;
          rerender(false);
        };
      });
      m.querySelector<HTMLButtonElement>('#continue')?.addEventListener('click', () => { clearTimeout(previewTimer); hideModal(); resolve('continue'); });
      m.querySelector<HTMLButtonElement>('#start')!.onclick = () => {
        const players = Array.from({ length: count }, (_, i) => ({
          name: names[i].trim() || defaultName(kinds[i], i),
          color: PLAYER_COLORS[colors[i]],
          kind: kinds[i],
        }));
        if (new Set(players.map((p) => p.name)).size !== players.length) {
          m.querySelector('#setup-error')!.textContent = 'Os nomes precisam ser diferentes.';
          return;
        }
        clearTimeout(previewTimer);
        localStorage.setItem(CONFIG_KEY, JSON.stringify(config()));
        hideModal();
        resolve({ players, winMode, config: config(), turnSeconds });
      };
    };
    render();
    preview();
  });
}
