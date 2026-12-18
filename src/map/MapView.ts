import { Application, CanvasTextMetrics, Container, Graphics, Sprite, Text, TextStyle, Texture, type FederatedPointerEvent } from 'pixi.js';
import { LANDMARK_SVG, TERRAIN_SVG, type SymbolData, type TerrainIcon } from './symbols';
import type { Link, MapData, Territory } from './types';

const FILL_ALPHA = 0.46;
const FILL_ALPHA_HOVER = 0.7;
const NEUTRAL = 0xbbbbbb;
/** Limites de zoom, relativos ao enquadramento inicial do mapa. */
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 24;
/** Espaçamento desejado (px de tela) entre símbolos de terreno. */
const SYMBOL_SPACING_PX = 22;
/** Um nome só aparece se o território tiver ao menos isto de "lado" na tela (px). */
const NAME_MIN_SIDE_PX = 30;
const BADGE_R = 11;

function ringArea(r: number[]): number {
  let s = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += (r[j] + r[i]) * (r[j + 1] - r[i + 1]);
  return Math.abs(s / 2);
}

function pointInRing(x: number, y: number, r: number[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export interface ClickInfo {
  shift: boolean;
}

export interface MapViewEvents {
  onTerritoryClick?: (id: number, info: ClickInfo) => void;
  onBackgroundClick?: () => void;
  onHover?: (id: number | null) => void;
}

export interface Highlight {
  selected: number | null;
  targets: number[];
  targetColor: number;
}

export interface MapOptions {
  /** Falso: só pré-visualização (sem cliques nem marcadores). */
  interactive?: boolean;
  /** Espaço (px) ocupado por painéis à esquerda/direita, para enquadrar o mapa no meio. */
  insetLeft?: number;
  insetRight?: number;
}

interface BaseManifest {
  width: number;
  height: number;
  world: string;
  tiles: { file: string; x: number; y: number; w: number; h: number }[];
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`falha ao carregar ${url.slice(0, 80)}`));
    img.src = url;
  });
}

/** Textura a partir de um SVG, rasterizado com `px` de largura. */
async function svgTexture(svg: string, px: number): Promise<Texture> {
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)!;
  const h = Math.round((px * Number(vb[2])) / Number(vb[1]));
  const sized = svg.replace('<svg ', `<svg width="${px}" height="${h}" `);
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`);
  return Texture.from(img);
}

interface Badge {
  root: Container;
  circle: Graphics;
  count: Text;
  /** Moeda com a renda, só em territórios especiais. */
  coin: Container | null;
  /** Indicador de dados melhorados (ex.: "A8 D10"). */
  dice: Text;
}

interface Box { x0: number; y0: number; x1: number; y1: number }
const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const box = (cx: number, cy: number, w: number, h: number): Box => ({ x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 });

/** Cores dos grupos na camada de bônus. */
const GROUP_COLORS = [0xffb300, 0x00e5ff, 0xff4081, 0x76ff03, 0xd500f9, 0xff6d00, 0x2979ff, 0xffffff, 0xffee58];

const NAME_STYLES = [11, 9.5].map((fontSize) => new TextStyle({
  fontFamily: 'system-ui, sans-serif', fontSize, fontWeight: '700', fill: 0xffffff, stroke: { color: 0x000000, width: 3 }, align: 'center', lineHeight: fontSize * 1.15,
}));

export interface GroupBonus {
  id: string;
  name: string;
  bonus: number;
}

export class MapView {
  private app = new Application();
  private world = new Container();
  /** Fundo ilustrado: visão geral + blocos em resolução cheia (recortes). */
  private base = new Container();
  private baseSprite = new Sprite();
  private tiles = new Map<string, Sprite>();
  private loadingTiles = new Set<string>();
  private manifest!: BaseManifest;
  private baseDir = '';
  /** Símbolos de terreno (montanhas, árvores, dunas), um contêiner por nível de zoom. */
  private terrain = new Container();
  private symbolData: SymbolData | null = null;
  private symbolLevels: (Container | null)[] = [];
  private terrainTex = {} as Record<TerrainIcon, Texture>;
  private landmarkTex = new Map<string, Texture>();
  /** Camada escura sobre o que fica fora do recorte. */
  private dim = new Graphics();
  private dimMask = new Graphics();
  /** Tudo o que depende do mapa atual (recriado a cada setMap). */
  private content = new Container();
  private fills = new Map<number, Graphics>();
  private badges = new Map<number, Badge>();
  private names = new Map<number, Text>();
  private highlightG = new Graphics();
  private badgeLayer = new Container();
  private nameLayer = new Container();
  private landmarkLayer = new Container();
  private landmarks: { root: Container; icon: Sprite; caption: Text; x: number; y: number }[] = [];
  private overlay = new Container();
  private overlayLabelLayer = new Container();
  private overlayLabels: { root: Container; w: number; h: number; x: number; y: number }[] = [];
  private overlayOn = false;
  private map: MapData | null = null;
  private dragged = false;
  /** Pixels do mapa por pixel de tela no enquadramento inicial (base das espessuras). */
  private unit = 1;
  private fitScale = 1;
  private interactive = true;
  private insetLeft = 0;
  private insetRight = 0;
  private sides: number[] = [];
  private layoutQueued = false;

  constructor(private host: HTMLElement, private events: MapViewEvents = {}) {}

  /** Inicializa o canvas, o fundo e os ícones (uma vez). */
  async init(baseDir: string, symbolsUrl: string) {
    this.baseDir = baseDir;
    const [manifest, symbols] = await Promise.all([
      fetch(`${baseDir}base.json`).then((r) => r.json() as Promise<BaseManifest>),
      fetch(symbolsUrl).then((r) => r.json() as Promise<SymbolData>),
    ]);
    this.manifest = manifest;
    this.symbolData = symbols;
    const [img] = await Promise.all([
      loadImage(`${baseDir}${manifest.world}`),
      this.app.init({ resizeTo: this.host, background: 0x0a1626, antialias: true, autoDensity: true, resolution: window.devicePixelRatio }),
      ...(Object.keys(TERRAIN_SVG) as TerrainIcon[]).map(async (k) => { this.terrainTex[k] = await svgTexture(TERRAIN_SVG[k], 96); }),
      ...Object.entries(LANDMARK_SVG).map(async ([k, svg]) => { this.landmarkTex.set(k, await svgTexture(svg, 128)); }),
    ]);
    this.host.appendChild(this.app.canvas);
    this.app.stage.addChild(this.world);
    this.baseSprite.texture = Texture.from(img);
    this.baseSprite.width = manifest.width;
    this.baseSprite.height = manifest.height;
    this.base.addChild(this.baseSprite);
    this.terrain.eventMode = 'none';
    this.world.addChild(this.base, this.terrain, this.dimMask, this.dim, this.content);
    this.dim.setMask({ mask: this.dimMask, inverse: true });
    this.setupPanZoom();
    this.app.resize();
    window.addEventListener('resize', () => this.queueLayout());
  }

  /** Troca o mapa exibido. */
  setMap(map: MapData, opts: MapOptions = {}) {
    this.map = map;
    this.interactive = opts.interactive ?? true;
    this.insetLeft = opts.insetLeft ?? 0;
    this.insetRight = opts.insetRight ?? 0;
    for (const c of this.content.removeChildren()) c.destroy({ children: true });
    for (const c of this.terrain.removeChildren()) c.destroy({ children: true });
    this.symbolLevels = (this.symbolData?.cells ?? []).map(() => null);
    this.fills.clear();
    this.badges.clear();
    this.names.clear();
    this.landmarks = [];
    this.highlightG = new Graphics();
    this.badgeLayer = new Container();
    this.nameLayer = new Container();
    this.landmarkLayer = new Container();
    this.overlay = new Container();
    this.overlayLabelLayer = new Container();
    this.overlayLabels = [];

    const [x0, , x1] = this.bounds();
    this.fitScale = this.computeFit();
    this.unit = Math.max(0.35, 1 / this.fitScale) / 2.4;
    this.sides = map.territories.map((t) => Math.sqrt(t.polys.reduce((a, p) => a + ringArea(p.outer), 0)));

    // Fora do recorte o mundo fica escurecido (máscara invertida: sem triangular buracos).
    const wide = (x1 - x0) > map.width * 0.85;
    this.dim.clear();
    this.dimMask.clear();
    this.dim.visible = !wide;
    if (!wide) {
      this.dim.rect(0, 0, map.width, map.height).fill({ color: 0x050b15, alpha: 0.55 });
      for (const t of map.territories) for (const p of t.polys) this.dimMask.poly(p.outer).fill(0xffffff);
    }
    void this.loadTiles();

    const routes = new Graphics();
    for (const l of map.links) if (l.type === 'sea') this.drawRoute(routes, l);
    for (const t of map.territories) this.content.addChild(this.makeTerritory(t));

    const borders = new Graphics();
    if (map.borders) {
      for (const line of map.borders) polyline(borders, line);
    } else {
      for (const t of map.territories) for (const p of t.polys) { borders.poly(p.outer); for (const hole of p.holes) borders.poly(hole); }
    }
    borders.stroke({ width: 1.3 * this.unit, color: 0x1d1408, alpha: 0.85 });
    this.overlay.visible = this.overlayOn;
    this.overlay.eventMode = 'none';
    this.overlayLabelLayer.visible = this.overlayOn;
    this.overlayLabelLayer.eventMode = 'none';
    this.badgeLayer.visible = this.interactive;
    this.nameLayer.visible = this.interactive;
    for (const l of [this.badgeLayer, this.nameLayer, this.landmarkLayer]) l.eventMode = 'none';
    this.content.addChild(borders, routes, this.overlay, this.highlightG, this.landmarkLayer, this.badgeLayer, this.nameLayer, this.overlayLabelLayer);
    for (const t of map.territories) this.makeBadge(t);
    this.makeLandmarks();
    this.fitToScreen();
  }

  /** Muda o espaço dos painéis laterais (usado ao enquadrar com Home). */
  setInsets(left: number, right: number) {
    this.insetLeft = left;
    this.insetRight = right;
  }

  private bounds(): [number, number, number, number] {
    const m = this.map!;
    return m.bounds ?? [0, 0, m.width, m.height];
  }

  private computeFit() {
    const [x0, y0, x1, y1] = this.bounds();
    const w = Math.max(200, (this.host.clientWidth || 1600) - this.insetLeft - this.insetRight);
    const h = Math.max(200, (this.host.clientHeight || 900) - 64);
    return Math.min(w / (x1 - x0), h / (y1 - y0)) * 0.98;
  }

  /**
   * Blocos em resolução cheia: nos recortes ("detail"), os que cruzam o recorte;
   * nos mapas grandes, só com zoom bem aproximado (os que estão na tela).
   */
  private tilesWanted(t: BaseManifest['tiles'][number]): boolean {
    if (!this.map) return false;
    let [a0, b0, a1, b1] = this.bounds();
    if (!this.map.detail) {
      const s = this.world.scale.x;
      if (s / this.fitScale < 2.2) return false;
      a0 = -this.world.x / s; b0 = -this.world.y / s;
      a1 = a0 + this.host.clientWidth / s; b1 = b0 + this.host.clientHeight / s;
    }
    return t.x < a1 && t.x + t.w > a0 && t.y < b1 && t.y + t.h > b0;
  }

  private async loadTiles() {
    for (const t of this.manifest.tiles) {
      const cur = this.tiles.get(t.file);
      if (cur) { cur.visible = this.tilesWanted(t); continue; }
      if (!this.tilesWanted(t) || this.loadingTiles.has(t.file)) continue;
      this.loadingTiles.add(t.file);
      try {
        const img = await loadImage(`${this.baseDir}${t.file}`);
        if (this.tiles.has(t.file)) continue;
        const s = new Sprite(Texture.from(img));
        s.position.set(t.x, t.y);
        s.width = t.w;
        s.height = t.h;
        this.base.addChild(s);
        this.tiles.set(t.file, s);
        s.visible = this.tilesWanted(t);
      } catch {
        // Sem o bloco, fica a visão geral.
      } finally {
        this.loadingTiles.delete(t.file);
      }
    }
  }

  // ---- Estilo por território -------------------------------------------------

  setOwnerColor(id: number, color: number | null) {
    this.fills.get(id)!.tint = color ?? NEUTRAL;
    this.badges.get(id)!.circle.tint = color ?? NEUTRAL;
  }

  setArmies(id: number, n: number | null) {
    const b = this.badges.get(id)!;
    b.circle.visible = b.count.visible = n !== null;
    if (n !== null) b.count.text = String(n);
  }

  /** Mostra os dados melhorados de um território (6 = sem upgrade). */
  setDice(id: number, atkSides: number, defSides: number) {
    const d = this.badges.get(id)!.dice;
    const parts = [atkSides > 6 ? `A${atkSides}` : '', defSides > 6 ? `D${defSides}` : ''].filter(Boolean);
    const text = parts.join(' ');
    if (d.text === text && d.visible === parts.length > 0) return;
    d.text = text;
    d.visible = parts.length > 0;
    this.queueLayout();
  }

  // ---- Camada de bônus -----------------------------------------------------

  /** Constrói a camada com o contorno de cada grupo e o valor do bônus. */
  setGroupBonuses(groups: GroupBonus[]) {
    if (!this.map) return;
    this.overlay.removeChildren();
    this.overlayLabelLayer.removeChildren();
    this.overlayLabels = [];
    groups.forEach((g, i) => {
      const color = GROUP_COLORS[i % GROUP_COLORS.length];
      const data = this.map!.groups.find((x) => x.id === g.id);
      if (!data) return;
      const line = new Graphics();
      for (const l of data.outline) polyline(line, l);
      line.stroke({ width: 7 * this.unit, color: 0x000000, alpha: 0.55 });
      for (const l of data.outline) polyline(line, l);
      line.stroke({ width: 4 * this.unit, color });
      this.overlay.addChild(line);

      // O rótulo fica acima do ponto central, para não cobrir o número de exércitos.
      const root = new Container();
      root.position.set(data.label[0], data.label[1]);
      root.pivot.set(0, 34);
      const text = new Text({
        text: `${g.name}  +${g.bonus}`,
        style: { fontFamily: 'system-ui, sans-serif', fontSize: 17, fontWeight: '900', fill: color, stroke: { color: 0x000000, width: 5 } },
        resolution: 3,
      });
      text.anchor.set(0.5);
      const pad = new Graphics().roundRect(-text.width / 2 - 8, -text.height / 2 - 3, text.width + 16, text.height + 6, 8).fill({ color: 0x000000, alpha: 0.55 });
      root.addChild(pad, text);
      this.overlayLabelLayer.addChild(root);
      this.overlayLabels.push({ root, w: text.width + 16, h: text.height + 6, x: data.label[0], y: data.label[1] });
    });
    this.queueLayout();
  }

  setBonusOverlay(on: boolean) {
    this.overlayOn = on;
    this.overlay.visible = on;
    this.overlayLabelLayer.visible = on;
    this.queueLayout();
  }

  setHighlight(h: Highlight) {
    const g = this.highlightG;
    g.clear();
    for (const id of h.targets) this.outline(id, h.targetColor, 4);
    if (h.selected !== null) this.outline(h.selected, 0xffffff, 5);
  }

  private outline(id: number, color: number, width: number) {
    for (const p of this.map!.territories[id].polys) this.highlightG.poly(p.outer).stroke({ width: width * this.unit, color });
  }

  /** Pequena animação de "pulso" num território (ex.: após batalha). */
  pulse(id: number) {
    const b = this.badges.get(id);
    if (!b) return;
    const start = performance.now();
    const base = 1 / this.world.scale.x;
    const tick = () => {
      const k = (performance.now() - start) / 350;
      if (k >= 1 || b.root.destroyed) { if (!b.root.destroyed) b.root.scale.set(base); this.app.ticker.remove(tick); return; }
      b.root.scale.set(base * (1 + 0.5 * Math.sin(k * Math.PI)));
    };
    this.app.ticker.add(tick);
  }

  // ---- Construção ------------------------------------------------------------

  private makeTerritory(t: Territory): Graphics {
    const g = new Graphics();
    for (const p of t.polys) {
      g.poly(p.outer).fill({ color: 0xffffff });
      for (const h of p.holes) g.poly(h).cut();
    }
    g.tint = NEUTRAL;
    g.alpha = FILL_ALPHA;
    if (this.interactive) {
      g.eventMode = 'static';
      g.cursor = 'pointer';
      g.on('pointerover', () => { g.alpha = FILL_ALPHA_HOVER; this.events.onHover?.(t.id); });
      g.on('pointerout', () => { g.alpha = FILL_ALPHA; this.events.onHover?.(null); });
      g.on('pointertap', (e: FederatedPointerEvent) => {
        if (!this.dragged) this.events.onTerritoryClick?.(t.id, { shift: e.shiftKey });
      });
    }
    this.fills.set(t.id, g);
    return g;
  }

  private makeBadge(t: Territory) {
    const root = new Container();
    root.position.set(t.label[0], t.label[1]);
    const circle = new Graphics().circle(0, 0, BADGE_R).fill(0xffffff).stroke({ width: 2, color: 0x000000 });
    circle.tint = NEUTRAL;
    const count = new Text({
      text: '',
      style: { fontFamily: 'system-ui, sans-serif', fontSize: 12, fontWeight: '800', fill: 0xffffff, stroke: { color: 0x000000, width: 3 } },
      resolution: 4,
    });
    count.anchor.set(0.5);
    const dice = new Text({
      text: '',
      style: { fontFamily: 'system-ui, sans-serif', fontSize: 10, fontWeight: '900', fill: 0xffe082, stroke: { color: 0x000000, width: 3 } },
      resolution: 4,
    });
    dice.anchor.set(0.5, 0);
    dice.y = 12;
    dice.visible = false;
    root.addChild(circle, count, dice);

    // Território especial: moeda dourada com a renda por turno.
    let coin: Container | null = null;
    if (t.income > 0) {
      coin = new Container();
      coin.position.set(15, -8);
      const disc = new Graphics().circle(0, 0, 8).fill(0xffc107).stroke({ width: 1.5, color: 0x5d4000 });
      const txt = new Text({
        text: `+${t.income}`,
        style: { fontFamily: 'system-ui, sans-serif', fontSize: 9, fontWeight: '900', fill: 0x3e2a00 },
        resolution: 4,
      });
      txt.anchor.set(0.5);
      coin.addChild(disc, txt);
      root.addChild(coin);
    }
    this.badgeLayer.addChild(root);
    this.badges.set(t.id, { root, circle, count, coin, dice });

    const name = new Text({ text: t.name, style: NAME_STYLES[0], resolution: 4 });
    name.anchor.set(0.5);
    name.visible = false;
    this.nameLayer.addChild(name);
    this.names.set(t.id, name);
  }

  /** Pontos turísticos dentro do recorte. */
  private makeLandmarks() {
    const map = this.map!;
    for (const l of this.symbolData?.landmarks ?? []) {
      const inside = map.territories.some((t) => t.polys.some((p) => pointInRing(l.x, l.y, p.outer)));
      const tex = this.landmarkTex.get(l.id);
      if (!inside || !tex) continue;
      const root = new Container();
      root.position.set(l.x, l.y);
      const icon = new Sprite(tex);
      icon.anchor.set(0.5);
      const caption = new Text({
        text: l.name,
        style: { fontFamily: 'Georgia, serif', fontSize: 10, fontStyle: 'italic', fontWeight: '700', fill: 0xfff6dc, stroke: { color: 0x2a1a08, width: 3 } },
        resolution: 4,
      });
      caption.anchor.set(0.5, 0);
      root.addChild(icon, caption);
      this.landmarkLayer.addChild(root);
      this.landmarks.push({ root, icon, caption, x: l.x, y: l.y });
    }
  }

  /** Símbolos de terreno de um nível, só os que caem no recorte. */
  private buildLevel(k: number): Container {
    const c = new Container();
    const data = this.symbolData!;
    const cell = data.cells[k];
    const L = data.levels[k];
    const [x0, y0, x1, y1] = this.bounds();
    const inB = (x: number, y: number) => x >= x0 - cell && x <= x1 + cell && y >= y0 - cell && y <= y1 + cell;
    const items: { y: number; s: Sprite }[] = [];
    const add = (tex: Texture, x: number, y: number, w: number) => {
      const s = new Sprite(tex);
      s.anchor.set(0.5, 0.92);
      s.position.set(x, y);
      s.width = w;
      s.height = (w * tex.height) / tex.width;
      items.push({ y, s });
    };
    for (let i = 0; i < L.m.length; i += 3) {
      if (!inB(L.m[i], L.m[i + 1])) continue;
      const size = L.m[i + 2];
      add(size >= 5 ? this.terrainTex.peak : this.terrainTex.mount, L.m[i], L.m[i + 1], cell * (1.05 + size * 0.06));
    }
    const trees: TerrainIcon[] = ['conifer', 'broadleaf', 'tropical'];
    const treeW = [0.55, 0.62, 0.66];
    for (let i = 0; i < L.t.length; i += 3) {
      if (!inB(L.t[i], L.t[i + 1])) continue;
      add(this.terrainTex[trees[L.t[i + 2]]], L.t[i], L.t[i + 1], cell * treeW[L.t[i + 2]]);
    }
    for (let i = 0; i < L.d.length; i += 2) {
      if (!inB(L.d[i], L.d[i + 1])) continue;
      add(this.terrainTex.dune, L.d[i], L.d[i + 1], cell * 0.8);
    }
    items.sort((a, b) => a.y - b.y);
    for (const it of items) c.addChild(it.s);
    return c;
  }

  // ---- Leiaute dependente do zoom -----------------------------------------------

  /** Agenda o reposicionamento (marcadores, nomes, símbolos) para o próximo quadro. */
  private queueLayout() {
    if (this.layoutQueued) return;
    this.layoutQueued = true;
    requestAnimationFrame(() => { this.layoutQueued = false; this.layout(); });
  }

  private layout() {
    if (!this.map) return;
    const s = this.world.scale.x;
    if (!this.map.detail) void this.loadTiles();
    this.layoutSymbols(s);
    this.layoutLandmarks(s);
    for (const l of this.overlayLabels) l.root.scale.set(1 / s);
    if (this.interactive) this.layoutBadgesAndNames(s);
  }

  private layoutSymbols(s: number) {
    const data = this.symbolData;
    if (!data) return;
    let best = 0;
    data.cells.forEach((cell, k) => {
      if (Math.abs(Math.log((cell * s) / SYMBOL_SPACING_PX)) < Math.abs(Math.log((data.cells[best] * s) / SYMBOL_SPACING_PX))) best = k;
    });
    this.symbolLevels.forEach((c, k) => { if (c) c.visible = k === best; });
    if (!this.symbolLevels[best]) {
      const c = this.buildLevel(best);
      this.symbolLevels[best] = c;
      this.terrain.addChild(c);
    }
  }

  private layoutLandmarks(s: number) {
    const rel = s / this.fitScale;
    const px = Math.max(26, Math.min(60, 26 * rel ** 0.35));
    for (const l of this.landmarks) {
      l.root.scale.set(1 / s);
      l.icon.width = l.icon.height = px;
      l.caption.y = px / 2 + 1;
      l.caption.visible = rel >= 2.5;
    }
  }

  /**
   * Marcadores sempre visíveis: os que se sobrepõem se afastam um pouco, e a
   * moeda muda de lado se estiver coberta. Os nomes cedem espaço: tentam várias
   * posições, quebra em duas linhas e fonte menor; se nada couber, somem.
   */
  private layoutBadgesAndNames(s: number) {
    const map = this.map!;
    const n = map.territories.length;
    // Posições em px de tela (relativas; o deslocamento do mundo não importa).
    const base = map.territories.map((t) => [t.label[0] * s, t.label[1] * s]);
    const pos = base.map((p) => [p[0], p[1]]);
    const MIN_D = BADGE_R * 2 + 3, MAX_OFF = 18;
    for (let it = 0; it < 6; it++) {
      let moved = false;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const dx = pos[j][0] - pos[i][0], dy = pos[j][1] - pos[i][1];
          const d = Math.hypot(dx, dy);
          if (d >= MIN_D) continue;
          const ux = d > 0.01 ? dx / d : 1, uy = d > 0.01 ? dy / d : 0;
          const push = (MIN_D - d) / 2;
          pos[i][0] -= ux * push; pos[i][1] -= uy * push;
          pos[j][0] += ux * push; pos[j][1] += uy * push;
          moved = true;
        }
      }
      for (let i = 0; i < n; i++) {
        const ox = pos[i][0] - base[i][0], oy = pos[i][1] - base[i][1];
        const o = Math.hypot(ox, oy);
        if (o > MAX_OFF) { pos[i][0] = base[i][0] + (ox / o) * MAX_OFF; pos[i][1] = base[i][1] + (oy / o) * MAX_OFF; }
      }
      if (!moved) break;
    }

    // Obstáculos fixos: marcadores, moedas, dados e rótulos de continente.
    const obstacles: Box[] = [];
    for (let i = 0; i < n; i++) obstacles.push(box(pos[i][0], pos[i][1], BADGE_R * 2 + 4, BADGE_R * 2 + 4));
    const coinR = this.overlayOn ? 13 : 8;
    for (let i = 0; i < n; i++) {
      const b = this.badges.get(i)!;
      b.root.position.set(pos[i][0] / s, pos[i][1] / s);
      b.root.scale.set(1 / s);
      if (b.dice.visible) obstacles.push(box(pos[i][0], pos[i][1] + 18, b.dice.width + 4, 14));
      if (!b.coin) continue;
      b.coin.scale.set(this.overlayOn ? 1.6 : 1);
      const off = BADGE_R + coinR - 2;
      const options = [[off, -coinR + 2], [off, coinR - 2], [-off, -coinR + 2], [-off, coinR - 2], [0, -off - 2]];
      let chosen = options[0];
      for (const o of options) {
        const cb = box(pos[i][0] + o[0], pos[i][1] + o[1], coinR * 2, coinR * 2);
        if (!obstacles.some((ob, k) => k !== i && k < n && hit(cb, ob))) { chosen = o; break; }
      }
      b.coin.position.set(chosen[0], chosen[1]);
      obstacles.push(box(pos[i][0] + chosen[0], pos[i][1] + chosen[1], coinR * 2 + 2, coinR * 2 + 2));
    }
    // Rótulos de continente (camada de bônus): também não cobrem marcadores nem moedas.
    if (this.overlayOn) {
      for (const l of this.overlayLabels) {
        const cx = l.x * s, cy = l.y * s;
        const offsets: [number, number][] = [];
        for (const dy of [-34, 34, -58, 58, -82, 82, -106, 106]) offsets.push([0, dy], [l.w / 2 + 6, dy], [-l.w / 2 - 6, dy]);
        // A primeira posição livre; se nenhuma estiver, a que cobre menos coisas.
        let chosen = offsets[0], fewest = Infinity;
        for (const o of offsets) {
          const b = box(cx + o[0], cy + o[1], l.w, l.h);
          const n = obstacles.reduce((k, ob) => k + (hit(b, ob) ? 1 : 0), 0);
          if (n < fewest) { fewest = n; chosen = o; }
          if (n === 0) break;
        }
        l.root.pivot.set(-chosen[0], -chosen[1]);
        obstacles.push(box(cx + chosen[0], cy + chosen[1], l.w, l.h));
      }
    }

    // Nomes, dos territórios maiores para os menores.
    const placed: Box[] = [];
    const order = map.territories.map((_, i) => i).sort((a, b) => this.sides[b] - this.sides[a]);
    for (const i of order) {
      const name = this.names.get(i)!;
      const t = map.territories[i];
      if (this.sides[i] * s < NAME_MIN_SIDE_PX) { name.visible = false; continue; }
      const variants: { text: string; style: number }[] = [{ text: t.name, style: 0 }];
      const split = splitName(t.name);
      if (split) variants.push({ text: split, style: 0 });
      variants.push({ text: t.name, style: 1 });
      if (split) variants.push({ text: split, style: 1 });
      const diceDown = this.badges.get(i)!.dice.visible ? 14 : 0;
      let done = false;
      for (const v of variants) {
        const m = measure(v.text, v.style);
        const w = m.w + 4, h = m.h + 2;
        const [px, py] = pos[i];
        const spots = [
          [px, py - BADGE_R - 2 - h / 2],
          [px, py + BADGE_R + 2 + diceDown + h / 2],
          [px + BADGE_R + 4 + w / 2, py],
          [px - BADGE_R - 4 - w / 2, py],
          [px, py - BADGE_R - 2 - coinR * 2 - h / 2],
        ];
        for (const [cx, cy] of spots) {
          const b = box(cx, cy, w, h);
          if (obstacles.some((o) => hit(b, o)) || placed.some((o) => hit(b, o))) continue;
          placed.push(b);
          if (name.text !== v.text) name.text = v.text;
          if (name.style !== NAME_STYLES[v.style]) name.style = NAME_STYLES[v.style];
          name.position.set(cx / s, cy / s);
          name.scale.set(1 / s);
          name.visible = true;
          done = true;
          break;
        }
        if (done) break;
      }
      if (!done) name.visible = false;
    }
  }

  /** Linha tracejada entre os pontos mais próximos de dois territórios. */
  private drawRoute(g: Graphics, l: Link) {
    if (!l.pts) return;
    const [[x1, y1], [x2, y2]] = l.pts;
    const W = this.map!.width;
    const dash = 12 * this.unit, gap = 8 * this.unit;
    if (l.wrap) {
      const leftFirst = x1 < x2;
      dashed(g, x1, y1, leftFirst ? 0 : W, (y1 + y2) / 2, dash, gap);
      dashed(g, x2, y2, leftFirst ? W : 0, (y1 + y2) / 2, dash, gap);
    } else {
      dashed(g, x1, y1, x2, y2, dash, gap);
    }
    g.stroke({ width: 5.5 * this.unit, color: 0x1d3550, alpha: 0.55 });
    if (l.wrap) {
      const leftFirst = x1 < x2;
      dashed(g, x1, y1, leftFirst ? 0 : W, (y1 + y2) / 2, dash, gap);
      dashed(g, x2, y2, leftFirst ? W : 0, (y1 + y2) / 2, dash, gap);
    } else {
      dashed(g, x1, y1, x2, y2, dash, gap);
    }
    g.stroke({ width: 3 * this.unit, color: 0xffffff, alpha: 0.95 });
  }

  // ---- Pan / zoom ------------------------------------------------------------

  private setupPanZoom() {
    const stage = this.app.stage;
    stage.eventMode = 'static';
    stage.hitArea = this.app.screen;
    let dragging = false;
    let last = { x: 0, y: 0 };
    let moved = 0;

    stage.on('pointerdown', (e: FederatedPointerEvent) => {
      dragging = true; moved = 0; this.dragged = false;
      last = { x: e.global.x, y: e.global.y };
    });
    stage.on('pointermove', (e: FederatedPointerEvent) => {
      if (!dragging) return;
      const dx = e.global.x - last.x, dy = e.global.y - last.y;
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 5) this.dragged = true;
      this.world.x += dx; this.world.y += dy;
      last = { x: e.global.x, y: e.global.y };
    });
    const end = () => { if (dragging && this.dragged) this.queueLayout(); dragging = false; };
    stage.on('pointerup', end);
    stage.on('pointerupoutside', end);
    stage.on('pointertap', (e: FederatedPointerEvent) => {
      if (!this.dragged && e.target === stage) this.events.onBackgroundClick?.();
    });

    this.app.canvas.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const factor = Math.exp(-ev.deltaY * 0.0015);
      const old = this.world.scale.x;
      const next = Math.min(this.fitScale * MAX_ZOOM, Math.max(this.fitScale * MIN_ZOOM, old * factor));
      const rect = this.app.canvas.getBoundingClientRect();
      const mx = ev.clientX - rect.left, my = ev.clientY - rect.top;
      this.world.x = mx - ((mx - this.world.x) * next) / old;
      this.world.y = my - ((my - this.world.y) * next) / old;
      this.world.scale.set(next);
      // Marcadores com tamanho constante já neste quadro; o resto no próximo.
      for (const b of this.badges.values()) b.root.scale.set(1 / next);
      for (const t of this.names.values()) t.scale.set(1 / next);
      this.queueLayout();
    }, { passive: false });
  }

  /** Posição na tela (px CSS) do marcador de um território. */
  territoryScreenPos(id: number): [number, number] {
    const b = this.badges.get(id);
    const [x, y] = b ? [b.root.x, b.root.y] : this.map!.territories[id].label;
    const s = this.world.scale.x;
    return [this.world.x + x * s, this.world.y + y * s];
  }

  fitToScreen() {
    if (!this.map) return;
    const [x0, y0, x1, y1] = this.bounds();
    const width = Math.max(200, this.host.clientWidth - this.insetLeft - this.insetRight);
    const height = Math.max(200, this.host.clientHeight - 64);
    const s = this.computeFit();
    this.fitScale = s;
    this.world.scale.set(s);
    this.world.x = this.insetLeft + (width - (x1 - x0) * s) / 2 - x0 * s;
    this.world.y = 64 + (height - (y1 - y0) * s) / 2 - y0 * s;
    for (const b of this.badges.values()) b.root.scale.set(1 / s);
    this.layout();
  }
}

/** Quebra um nome em duas linhas no espaço mais perto do meio (ou null). */
function splitName(name: string): string | null {
  const mid = name.length / 2;
  let best = -1;
  for (let i = 0; i < name.length; i++) {
    if (name[i] !== ' ' && name[i] !== '-') continue;
    if (best === -1 || Math.abs(i - mid) < Math.abs(best - mid)) best = i;
  }
  if (best <= 0) return null;
  return name[best] === '-' ? `${name.slice(0, best + 1)}\n${name.slice(best + 1)}` : `${name.slice(0, best)}\n${name.slice(best + 1)}`;
}

const measureCache = new Map<string, { w: number; h: number }>();
function measure(text: string, style: number) {
  const key = `${style}|${text}`;
  let m = measureCache.get(key);
  if (!m) {
    const r = CanvasTextMetrics.measureText(text, NAME_STYLES[style]);
    m = { w: r.width, h: r.height };
    measureCache.set(key, m);
  }
  return m;
}

/** Linha aberta a partir de coordenadas achatadas [x0, y0, x1, y1, ...]. */
function polyline(g: Graphics, pts: number[]) {
  if (pts.length < 4) return;
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
}

function dashed(g: Graphics, x1: number, y1: number, x2: number, y2: number, dash: number, gap: number) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len === 0) return;
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  for (let d = 0; d < len; d += dash + gap) {
    const e = Math.min(len, d + dash);
    g.moveTo(x1 + ux * d, y1 + uy * d).lineTo(x1 + ux * e, y1 + uy * e);
  }
}
