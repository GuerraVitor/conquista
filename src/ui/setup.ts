// Tela inicial: um botão grande de jogar, com o mapa e os adversários à mão. O
// resto (recorte, tamanho, nomes, cores, vitória e tempo) fica em "Opções".
import type { PlayerSetup } from '../game/engine';
import { PLAYER_COLORS, PLAYER_COLOR_NAMES, RULES } from '../game/rules';
import type { PlayerKind, WinMode } from '../game/types';
import { CONTINENT_NAMES, type Atlas } from '../map/atlas';
import { SIZE_LABELS, targetCount, type MapConfig, type MapScope, type MapSize } from '../map/generate';
import { BOARD_SCOPE, OTHER_MAPS, READY_SCOPES } from '../map/readyMaps';
import { $, esc, hex, plural } from './dom';
import { showGuide } from './guide';
import { icon } from './icons';
import { symbolSvg } from './symbols';

export interface SetupResult {
  players: PlayerSetup[];
  winMode: WinMode;
  config: MapConfig;
  /** Tempo por turno em segundos. */
  turnSeconds: number;
  /** Abrir uma sala para jogar a distância. */
  online: boolean;
}

const TURN_KEY = 'conquista.turnSeconds';
/** Toda vez de um humano tem limite de tempo; este é o máximo e o padrão. */
export const MAX_TURN_SECONDS = 180;
const TURN_OPTIONS: [number, string][] = [[60, '1 min'], [90, '1 min 30 s'], [120, '2 min'], [MAX_TURN_SECONDS, '3 min']];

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
const SCOPE_LABELS: Record<Exclude<ScopeKind, 'board'>, string> = {
  world: 'Mundo',
  continents: 'Continentes',
  countries: 'Países',
  regions: 'Um país',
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
    if (OTHER_MAPS && c?.scope?.kind && c.size) return c;
  } catch { /* padrão */ }
  return { scope: BOARD_SCOPE, size: 'medium' };
}

/** Botões lado a lado, com um escolhido. */
function segmented<T extends string>(name: string, options: [T, string][], value: T) {
  return `<div class="segmented">${options.map(([v, l]) => `<button data-${name}="${v}" class="${v === value ? 'on' : ''}" aria-pressed="${v === value}">${l}</button>`).join('')}</div>`;
}

export function showSetup(opts: SetupOptions): Promise<SetupResult | 'continue'> {
  const { atlas } = opts;
  const catalog = countryCatalog(atlas);
  const el = $('setup');
  return new Promise((resolve) => {
    let count = 4;
    let winMode: WinMode = 'objective';
    let turnSeconds = Number(localStorage.getItem(TURN_KEY));
    if (!TURN_OPTIONS.some(([v]) => v === turnSeconds)) turnSeconds = MAX_TURN_SECONDS;
    const kinds: PlayerKind[] = Array.from({ length: RULES.maxPlayers }, (_, i) => (i === 0 ? 'human' : 'bot'));
    const names = kinds.map((k, i) => defaultName(k, i));
    const colors = PLAYER_COLORS.map((_, i) => i);
    /** Jogador com a paleta de cores aberta. */
    let palette: number | null = null;

    // Estado do mapa: guardamos a escolha de cada tipo de recorte separadamente.
    const saved = loadConfig();
    let kind: ScopeKind = saved.scope.kind;
    let size: MapSize = saved.size;
    let continents = saved.scope.kind === 'continents' ? saved.scope.ids : ['South America'];
    let countries = saved.scope.kind === 'countries' ? saved.scope.a3s : ['BRA', 'ARG', 'URY', 'PRY', 'CHL'];
    let country = saved.scope.kind === 'regions' ? saved.scope.a3 : 'BRA';
    let regions = saved.scope.kind === 'regions' ? saved.scope.regions ?? [] : [];
    let filter = '';
    let view: 'home' | 'options' = 'home';
    let error = '';

    const scope = (): MapScope => {
      switch (kind) {
        case 'board':
        case 'world': return { kind };
        case 'continents': return { kind, ids: continents };
        case 'countries': return { kind, a3s: countries };
        case 'regions': return regions.length ? { kind, a3: country, regions } : { kind, a3: country };
      }
    };
    const config = (): MapConfig => ({ scope: scope(), size });
    const scopeEmpty = () => (kind === 'continents' && continents.length === 0) || (kind === 'countries' && countries.length === 0);

    /** Nome curto do recorte escolhido. */
    const mapName = () => {
      const byId = (id: string) => catalog.all.find((c) => c.a3 === id)?.name ?? id;
      switch (kind) {
        case 'board':
        case 'world': return 'Mundo';
        case 'continents': return continents.length > 2 ? `${continents.length} continentes` : continents.map((c) => CONTINENT_NAMES[c]).join(' e ') || 'Nenhum continente';
        case 'countries': return countries.length > 2 ? `${countries.length} países` : countries.map(byId).join(' e ') || 'Nenhum país';
        case 'regions': return regions.length === 1 ? regions[0] : byId(country);
      }
    };
    /** Troca para o recorte anterior ou seguinte da lista de mapas prontos. */
    const stepMap = (d: number) => {
      const now = JSON.stringify(scope());
      const i = READY_SCOPES.findIndex((x) => JSON.stringify(x) === now);
      const next = READY_SCOPES[(Math.max(i, d > 0 ? -1 : 0) + d + READY_SCOPES.length) % READY_SCOPES.length];
      kind = next.kind;
      if (next.kind === 'continents') continents = next.ids;
      if (next.kind === 'countries') countries = next.a3s;
      if (next.kind === 'regions') { country = next.a3; regions = []; }
    };

    let previewTimer = 0;
    const preview = () => {
      clearTimeout(previewTimer);
      if (scopeEmpty()) return;
      previewTimer = window.setTimeout(() => opts.onPreview(config()), 250);
    };
    // Girar o celular ou redimensionar a janela muda o espaço da pré-visualização.
    window.addEventListener('resize', preview);

    const check = (attr: string, value: string, label: string, on: boolean) =>
      `<label class="check"><input type="checkbox" data-${attr}="${esc(value)}" ${on ? 'checked' : ''}/><span>${esc(label)}</span></label>`;

    const scopeControls = () => {
      switch (kind) {
        case 'world':
          return '';
        case 'continents':
          return `<div class="checks">${Object.entries(CONTINENT_NAMES).map(([id, name]) => check('cont', id, name, continents.includes(id))).join('')}</div>`;
        case 'countries': {
          const f = filter.trim().toLowerCase();
          const shown = catalog.all.filter((c) => !f || c.name.toLowerCase().includes(f) || countries.includes(c.a3));
          return `
            <input id="cfilter" type="search" placeholder="Buscar país" aria-label="Buscar país" value="${esc(filter)}" />
            <div class="checks scroll">${shown.map((c) => check('country', c.a3, c.name, countries.includes(c.a3))).join('')}</div>
            <p class="muted">${countries.length} ${countries.length === 1 ? 'país escolhido' : 'países escolhidos'}</p>`;
        }
        case 'regions': {
          const c = catalog.splittable.find((x) => x.a3 === country);
          return `
            <select id="country" aria-label="País">${catalog.splittable.map((x) => `<option value="${x.a3}" ${x.a3 === country ? 'selected' : ''}>${esc(x.name)} (${x.units})</option>`).join('')}</select>
            ${c && c.regions.length > 1 ? `<div class="checks">${c.regions.map((r) => check('region', r, r, regions.length === 0 || regions.includes(r))).join('')}</div>` : ''}`;
        }
      }
    };

    const playerRow = (i: number) => `
      <div class="player-row">
        <button class="swatch" data-palette="${i}" aria-label="Cor: ${PLAYER_COLOR_NAMES[colors[i]]}">${symbolSvg(i, hex(PLAYER_COLORS[colors[i]]))}</button>
        <input data-name="${i}" value="${esc(names[i])}" maxlength="20" aria-label="Nome" />
        <button class="kind" data-kind="${i}">${kinds[i] === 'human' ? 'Pessoa' : 'Bot'}</button>
      </div>
      ${palette === i ? `<div class="palette">${PLAYER_COLORS.map((c, ci) => `<button class="swatch ${ci === colors[i] ? 'on' : ''}" data-color="${ci}" aria-label="${PLAYER_COLOR_NAMES[ci]}">${symbolSvg(i, hex(c))}</button>`).join('')}</div>` : ''}`;

    const close = (result: SetupResult | 'continue') => {
      clearTimeout(previewTimer);
      window.removeEventListener('resize', preview);
      el.hidden = true;
      el.innerHTML = '';
      resolve(result);
    };

    const crew = () => {
      const humans = kinds.slice(0, count).filter((k) => k === 'human').length, bots = count - humans;
      if (humans === 1) return `Você contra ${plural(bots, 'bot', 'bots')}`;
      if (humans === 0) return `${count} bots, você assiste`;
      return bots ? `${humans} pessoas e ${plural(bots, 'bot', 'bots')}` : `${humans} pessoas`;
    };

    const homeHtml = (n: number) => `
      <div class="home">
        <h1>Conquista</h1>
        ${OTHER_MAPS ? `<div class="choice">
          <button id="map-prev" class="round" aria-label="Mapa anterior">${icon('left')}</button>
          <div><strong>${esc(mapName())}</strong><span>${n ? plural(n, 'território', 'territórios') : 'Escolha em Opções'}</span></div>
          <button id="map-next" class="round" aria-label="Próximo mapa">${icon('right')}</button>
        </div>` : ''}
        <div class="choice">
          <button id="less" class="round" ${count <= 2 ? 'disabled' : ''} aria-label="Menos um jogador">${icon('minus')}</button>
          <div><span>${crew()}</span><div class="crew">${Array.from({ length: count }, (_, i) => symbolSvg(i, hex(PLAYER_COLORS[colors[i]]))).join('')}</div></div>
          <button id="more" class="round" ${count >= RULES.maxPlayers ? 'disabled' : ''} aria-label="Mais um jogador">${icon('plus')}</button>
        </div>
        <button id="start" class="play" ${error ? 'disabled' : ''} aria-label="Jogar">${icon('play')}</button>
        <p class="play-label ${error ? 'error' : ''}" role="status">${error || 'Jogar'}</p>
        <div class="home-foot">
          ${opts.canContinue ? `<button id="continue" class="resume">${icon('undo')}Continuar partida</button>` : ''}
          <button id="friends" ${error ? 'disabled' : ''}>${icon('people')}Com amigos</button>
          <button id="rules">${icon('help')}Regras</button>
          <button id="options">${icon('gear')}Opções</button>
        </div>
      </div>`;

    const optionsHtml = (n: number) => `
      <div class="options">
        <div class="options-head"><h2>Opções</h2></div>
        <div class="setup-body">
          ${OTHER_MAPS ? `<section>
            <h3>Mapa</h3>
            ${segmented('scope', Object.entries(SCOPE_LABELS) as [ScopeKind, string][], kind)}
            ${scopeControls()}
            ${segmented('size', Object.entries(SIZE_LABELS) as [MapSize, string][], size)}
            <p class="muted">${n ? `${n} territórios` : 'Nenhum território'}</p>
          </section>` : ''}
          <section>
            <h3>Jogadores</h3>
            ${Array.from({ length: count }, (_, i) => playerRow(i)).join('')}
            <p class="muted">Toque em "Bot" para trocar por uma pessoa. As pessoas jogam neste aparelho, uma de cada vez.</p>
          </section>
          <section>
            <h3>Vitória</h3>
            ${segmented('win', [['objective', 'Objetivo secreto'], ['domination', 'Conquistar tudo']], winMode)}
          </section>
          <section>
            <h3>Tempo por vez</h3>
            ${segmented('time', TURN_OPTIONS.map(([v, l]) => [String(v), l] as [string, string]), String(turnSeconds))}
          </section>
        </div>
        <div class="options-foot">
          ${error ? `<p class="error" role="alert">${error}</p>` : ''}
          <button id="done" data-back class="big">Pronto</button>
        </div>
      </div>`;

    const render = () => {
      const n = scopeEmpty() ? 0 : targetCount(atlas, config());
      const used = names.slice(0, count).map((name, i) => name.trim() || defaultName(kinds[i], i));
      error = scopeEmpty() ? 'Escolha pelo menos um item do mapa'
        : n < count * MIN_TERRITORIES_PER_PLAYER ? `Mapa pequeno para ${count} jogadores`
          : new Set(used).size !== count ? 'Há nomes repetidos' : '';
      const bodyScroll = el.querySelector('.setup-body')?.scrollTop ?? 0;
      const listScroll = el.querySelector('.scroll')?.scrollTop ?? 0;
      el.hidden = false;
      el.innerHTML = view === 'home' ? homeHtml(n) : optionsHtml(n);
      const body = el.querySelector('.setup-body');
      if (body) body.scrollTop = bodyScroll;
      const list = el.querySelector('.scroll');
      if (list) list.scrollTop = listScroll;
      bind();
    };

    const update = (withPreview = false) => { render(); if (withPreview) preview(); };

    const bind = () => {
      const each = <T extends HTMLElement>(sel: string, fn: (item: T) => void) => el.querySelectorAll<T>(sel).forEach(fn);
      const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));

      each<HTMLButtonElement>('[data-scope]', (b) => { b.onclick = () => { kind = b.dataset.scope as ScopeKind; update(true); }; });
      each<HTMLButtonElement>('[data-size]', (b) => { b.onclick = () => { size = b.dataset.size as MapSize; update(true); }; });
      each<HTMLButtonElement>('[data-win]', (b) => { b.onclick = () => { winMode = b.dataset.win as WinMode; update(); }; });
      each<HTMLInputElement>('[data-cont]', (c) => { c.onchange = () => { continents = toggle(continents, c.dataset.cont!, c.checked); update(true); }; });
      each<HTMLInputElement>('[data-country]', (c) => { c.onchange = () => { countries = toggle(countries, c.dataset.country!, c.checked); update(true); }; });
      each<HTMLInputElement>('[data-region]', (c) => {
        c.onchange = () => {
          const all = catalog.splittable.find((x) => x.a3 === country)!.regions;
          const next = toggle(regions.length ? regions : all, c.dataset.region!, c.checked);
          // Ao menos uma região fica marcada.
          if (next.length === 0) { c.checked = true; return; }
          regions = next.length === all.length ? [] : next;
          update(true);
        };
      });
      const cfilter = el.querySelector<HTMLInputElement>('#cfilter');
      if (cfilter) {
        cfilter.oninput = () => {
          filter = cfilter.value;
          update();
          const again = el.querySelector<HTMLInputElement>('#cfilter')!;
          again.focus();
          again.setSelectionRange(filter.length, filter.length);
        };
      }
      const csel = el.querySelector<HTMLSelectElement>('#country');
      if (csel) csel.onchange = () => { country = csel.value; regions = []; update(true); };

      const click = (id: string, fn: () => void) => el.querySelector<HTMLButtonElement>(id)?.addEventListener('click', fn);
      click('#less', () => { count--; palette = null; update(); });
      click('#more', () => { count++; update(); });
      click('#map-prev', () => { stepMap(-1); update(true); });
      click('#map-next', () => { stepMap(1); update(true); });
      click('#rules', () => showGuide(() => {}));
      click('#options', () => { view = 'options'; update(); });
      click('#done', () => { view = 'home'; palette = null; update(); });
      each<HTMLButtonElement>('[data-time]', (b) => {
        b.onclick = () => { turnSeconds = Number(b.dataset.time); localStorage.setItem(TURN_KEY, String(turnSeconds)); update(); };
      });
      each<HTMLInputElement>('[data-name]', (input) => { input.oninput = () => { names[Number(input.dataset.name)] = input.value; }; });
      each<HTMLButtonElement>('[data-kind]', (b) => {
        b.onclick = () => {
          const i = Number(b.dataset.kind);
          kinds[i] = kinds[i] === 'human' ? 'bot' : 'human';
          if (isDefaultName(names[i])) names[i] = defaultName(kinds[i], i);
          update();
        };
      });
      each<HTMLButtonElement>('[data-palette]', (b) => {
        b.onclick = () => { const i = Number(b.dataset.palette); palette = palette === i ? null : i; update(); };
      });
      each<HTMLButtonElement>('[data-color]', (b) => {
        b.onclick = () => {
          const wanted = Number(b.dataset.color);
          // Troca de cor com quem já a usa, para nunca repetir.
          const other = colors.indexOf(wanted);
          if (other !== -1) colors[other] = colors[palette!];
          colors[palette!] = wanted;
          palette = null;
          update();
        };
      });
      click('#continue', () => close('continue'));
      const begin = (online: boolean) => {
        const players = Array.from({ length: count }, (_, i) => ({
          name: names[i].trim() || defaultName(kinds[i], i),
          color: PLAYER_COLORS[colors[i]],
          kind: kinds[i],
        }));
        localStorage.setItem(CONFIG_KEY, JSON.stringify(config()));
        close({ players, winMode, config: config(), turnSeconds, online });
      };
      click('#start', () => begin(false));
      click('#friends', () => begin(true));
    };
    render();
    preview();
  });
}
