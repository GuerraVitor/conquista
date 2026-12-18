import { Application, Container, Graphics, Sprite, Text, Texture, type FederatedPointerEvent } from 'pixi.js';
import type { Link, MapData, Territory } from './types';

const FILL_ALPHA = 0.5;
const FILL_ALPHA_HOVER = 0.72;
const NEUTRAL = 0xbbbbbb;
/** Limites de zoom, relativos ao enquadramento inicial do mapa. */
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 24;
/** Os nomes aparecem quando um território "médio" ocupa ao menos isto na tela (px). */
const NAMES_MIN_PX = 80;

function ringArea(r: number[]): number {
  let s = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += (r[j] + r[i]) * (r[j + 1] - r[i + 1]);
  return Math.abs(s / 2);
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

interface ReliefManifest {
  width: number;
  height: number;
  world: string;
  tiles: { file: string; x: number; y: number; w: number; h: number }[];
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`falha ao carregar ${url}`));
    img.src = url;
  });
}

interface Badge {
  root: Container;
  circle: Graphics;
  count: Text;
  name: Text;
  /** Moeda com a renda, só em territórios especiais. */
  coin: Container | null;
  /** Indicador de dados melhorados (ex.: "A8 D10"). */
  dice: Text;
}

/** Cores dos grupos na camada de bônus. */
const GROUP_COLORS = [0xffb300, 0x00e5ff, 0xff4081, 0x76ff03, 0xd500f9, 0xff6d00, 0x2979ff, 0xffffff, 0xffee58];

export interface GroupBonus {
  id: string;
  name: string;
  bonus: number;
}

export class MapView {
  private app = new Application();
  private world = new Container();
  /** Relevo: visão geral + blocos em alta resolução carregados sob demanda. */
  private relief = new Container();
  /** Camada escura sobre o que fica fora do recorte. */
  private reliefMask = new Graphics();
  private reliefBase = new Sprite();
  private tiles = new Map<string, Sprite>();
  private manifest!: ReliefManifest;
  private reliefDir = '';
  /** Tudo o que depende do mapa atual (recriado a cada setMap). */
  private content = new Container();
  private fills = new Map<number, Graphics>();
  private badges = new Map<number, Badge>();
  private highlightG = new Graphics();
  private badgeLayer = new Container();
  private overlay = new Container();
  private overlayLabelLayer = new Container();
  private overlayLabels: Container[] = [];
  private overlayOn = false;
  private map: MapData | null = null;
  private dragged = false;
  /** Pixels do mapa por pixel de tela no enquadramento inicial (base das espessuras). */
  private unit = 1;
  private fitScale = 1;
  private avgTerritoryPx = 100;
  private interactive = true;
  /** Espaço (px) reservado à direita ao enquadrar (ex.: tela de nova partida). */
  private insetRight = 0;

  constructor(private host: HTMLElement, private events: MapViewEvents = {}) {}

  /** Inicializa o canvas e o relevo (uma vez). */
  async init(reliefDir: string) {
    this.reliefDir = reliefDir;
    this.manifest = await (await fetch(`${reliefDir}relief.json`)).json();
    const [img] = await Promise.all([
      loadImage(`${reliefDir}${this.manifest.world}`),
      this.app.init({ resizeTo: this.host, background: 0x0a1626, antialias: true, autoDensity: true, resolution: window.devicePixelRatio }),
    ]);
    this.host.appendChild(this.app.canvas);
    this.app.stage.addChild(this.world);
    this.reliefBase.texture = Texture.from(img);
    this.reliefBase.width = this.manifest.width;
    this.reliefBase.height = this.manifest.height;
    this.relief.addChild(this.reliefBase);
    this.world.addChild(this.relief, this.reliefMask, this.content);
    this.setupPanZoom();
    this.app.resize();
  }

  /** Troca o mapa exibido. Com `interactive` falso, serve só de pré-visualização. */
  setMap(map: MapData, interactive = true, insetRight = 0) {
    this.map = map;
    this.interactive = interactive;
    this.insetRight = insetRight;
    for (const c of this.content.removeChildren()) c.destroy({ children: true });
    this.fills.clear();
    this.badges.clear();
    this.highlightG = new Graphics();
    this.badgeLayer = new Container();
    this.overlay = new Container();
    this.overlayLabelLayer = new Container();
    this.overlayLabels = [];

    const [x0, y0, x1, y1] = this.bounds();
    const w = Math.max(200, (this.host.clientWidth || 1600) - insetRight), h = this.host.clientHeight || 900;
    this.fitScale = Math.min(w / (x1 - x0), h / (y1 - y0)) * 0.98;
    this.unit = Math.max(0.35, 1 / this.fitScale) / 2.4;
    const area = map.territories.reduce((s, t) => s + t.polys.reduce((a, p) => a + ringArea(p.outer), 0), 0);
    this.avgTerritoryPx = Math.sqrt(area / Math.max(1, map.territories.length));

    // Fora do recorte o mundo fica escurecido.
    const wide = (x1 - x0) > map.width * 0.9;
    this.reliefMask.clear();
    if (!wide) {
      this.reliefMask.rect(0, 0, map.width, map.height).fill({ color: 0x050b15, alpha: 0.6 });
      for (const t of map.territories) for (const p of t.polys) this.reliefMask.poly(p.outer).cut();
    }
    void this.loadTiles();

    const routes = new Graphics();
    for (const l of map.links) if (l.type === 'sea') this.drawRoute(routes, l);
    this.content.addChild(routes);

    for (const t of map.territories) this.content.addChild(this.makeTerritory(t));

    const borders = new Graphics();
    if (map.borders) {
      for (const line of map.borders) polyline(borders, line);
    } else {
      for (const t of map.territories) for (const p of t.polys) { borders.poly(p.outer); for (const hole of p.holes) borders.poly(hole); }
    }
    borders.stroke({ width: 1.2 * this.unit, color: 0x111111, alpha: 0.9 });
    this.overlay.visible = this.overlayOn;
    this.overlay.eventMode = 'none';
    this.overlayLabelLayer.visible = this.overlayOn;
    this.overlayLabelLayer.eventMode = 'none';
    this.badgeLayer.visible = interactive;
    this.content.addChild(borders, this.overlay, this.highlightG, this.badgeLayer, this.overlayLabelLayer);
    for (const t of map.territories) this.makeBadge(t);
    this.fitToScreen();
  }

  private bounds(): [number, number, number, number] {
    const m = this.map!;
    return m.bounds ?? [0, 0, m.width, m.height];
  }

  /** Carrega os blocos de relevo em alta resolução que cruzam o recorte (se ele for pequeno). */
  private async loadTiles() {
    const [x0, y0, x1, y1] = this.bounds();
    const small = (x1 - x0) * (y1 - y0) < this.manifest.width * this.manifest.height * 0.5;
    for (const t of this.manifest.tiles) {
      const hit = small && t.x < x1 && t.x + t.w > x0 && t.y < y1 && t.y + t.h > y0;
      const cur = this.tiles.get(t.file);
      if (cur) { cur.visible = hit; continue; }
      if (!hit) continue;
      try {
        const img = await loadImage(`${this.reliefDir}${t.file}`);
        if (this.tiles.has(t.file)) continue;
        const s = new Sprite(Texture.from(img));
        s.position.set(t.x, t.y);
        s.width = t.w;
        s.height = t.h;
        this.relief.addChild(s);
        this.tiles.set(t.file, s);
        const [a0, b0, a1, b1] = this.bounds();
        s.visible = (a1 - a0) * (b1 - b0) < this.manifest.width * this.manifest.height * 0.5 && t.x < a1 && t.x + t.w > a0 && t.y < b1 && t.y + t.h > b0;
      } catch {
        // Sem o bloco, fica a visão geral.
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
    d.text = parts.join(' ');
    d.visible = parts.length > 0;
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

      // O rótulo fica numa camada acima dos marcadores e um pouco acima do
      // ponto central, para não cobrir o número de exércitos.
      const label = new Container();
      label.position.set(data.label[0], data.label[1]);
      label.pivot.set(0, 34);
      const text = new Text({
        text: `${g.name}  +${g.bonus}`,
        style: { fontFamily: 'system-ui, sans-serif', fontSize: 17, fontWeight: '900', fill: color, stroke: { color: 0x000000, width: 5 } },
        resolution: 3,
      });
      text.anchor.set(0.5);
      const pad = new Graphics().roundRect(-text.width / 2 - 8, -text.height / 2 - 3, text.width + 16, text.height + 6, 8).fill({ color: 0x000000, alpha: 0.55 });
      label.addChild(pad, text);
      this.overlayLabelLayer.addChild(label);
      this.overlayLabels.push(label);
    });
    this.updateBadgeScale();
  }

  setBonusOverlay(on: boolean) {
    this.overlayOn = on;
    this.overlay.visible = on;
    this.overlayLabelLayer.visible = on;
    this.updateBadgeScale();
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
    const base = b.root.scale.x;
    const tick = () => {
      const k = (performance.now() - start) / 350;
      if (k >= 1 || b.root.destroyed) { if (!b.root.destroyed) this.updateBadgeScale(); this.app.ticker.remove(tick); return; }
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
    root.eventMode = 'none';
    const circle = new Graphics().circle(0, 0, 11).fill(0xffffff).stroke({ width: 2, color: 0x000000 });
    circle.tint = NEUTRAL;
    const count = new Text({
      text: '',
      style: { fontFamily: 'system-ui, sans-serif', fontSize: 12, fontWeight: '800', fill: 0xffffff, stroke: { color: 0x000000, width: 3 } },
      resolution: 4,
    });
    count.anchor.set(0.5);
    const name = new Text({
      text: t.name,
      style: { fontFamily: 'system-ui, sans-serif', fontSize: 11, fontWeight: '700', fill: 0xffffff, stroke: { color: 0x000000, width: 3 } },
      resolution: 4,
    });
    name.anchor.set(0.5, 1);
    name.y = -13;

    const dice = new Text({
      text: '',
      style: { fontFamily: 'system-ui, sans-serif', fontSize: 10, fontWeight: '900', fill: 0xffe082, stroke: { color: 0x000000, width: 3 } },
      resolution: 4,
    });
    dice.anchor.set(0.5, 0);
    dice.y = 12;
    dice.visible = false;
    root.addChild(circle, count, name, dice);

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
    this.badges.set(t.id, { root, circle, count, name, coin, dice });
  }

  /** Mantém os marcadores com tamanho constante na tela, independente do zoom. */
  private updateBadgeScale() {
    const s = this.world.scale.x;
    const showNames = this.avgTerritoryPx * s >= NAMES_MIN_PX;
    for (const b of this.badges.values()) {
      b.root.scale.set(1 / s);
      b.name.visible = showNames;
      // Com a camada de bônus ligada, as moedas ficam maiores.
      if (b.coin) {
        b.coin.scale.set(this.overlayOn ? 1.6 : 1);
        b.coin.x = this.overlayOn ? 20 : 15;
      }
    }
    for (const l of this.overlayLabels) l.scale.set(1 / s);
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
    g.stroke({ width: 3.5 * this.unit, color: 0xffffff, alpha: 0.9 });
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
    const end = () => { dragging = false; };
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
      this.updateBadgeScale();
    }, { passive: false });
  }

  /** Posição na tela (px CSS) do marcador de um território. */
  territoryScreenPos(id: number): [number, number] {
    const [x, y] = this.map!.territories[id].label;
    const s = this.world.scale.x;
    return [this.world.x + x * s, this.world.y + y * s];
  }

  fitToScreen() {
    if (!this.map) return;
    const [x0, y0, x1, y1] = this.bounds();
    const width = Math.max(200, this.host.clientWidth - this.insetRight);
    const height = this.host.clientHeight;
    const s = Math.min(width / (x1 - x0), height / (y1 - y0)) * 0.98;
    this.fitScale = s;
    this.world.scale.set(s);
    this.world.x = (width - (x1 - x0) * s) / 2 - x0 * s;
    this.world.y = (height - (y1 - y0) * s) / 2 - y0 * s;
    this.updateBadgeScale();
  }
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
