import { Application, Container, Graphics, Sprite, Text, Texture, type FederatedPointerEvent } from 'pixi.js';
import type { Link, MapData, Territory } from './types';

const FILL_ALPHA = 0.5;
const FILL_ALPHA_HOVER = 0.72;
const NEUTRAL = 0xbbbbbb;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 8;
/** Abaixo deste zoom os nomes somem (só ficam os exércitos). */
const NAMES_MIN_ZOOM = 0.55;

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

/** Cores dos continentes na camada de bônus. */
const GROUP_COLORS = [0xffb300, 0x00e5ff, 0xff4081, 0x76ff03, 0xd500f9, 0xff6d00, 0x2979ff, 0xffffff];

export interface GroupBonus {
  id: string;
  name: string;
  bonus: number;
}

export class MapView {
  private app = new Application();
  private world = new Container();
  private fills = new Map<number, Graphics>();
  private badges = new Map<number, Badge>();
  private highlightG = new Graphics();
  private badgeLayer = new Container();
  private overlay = new Container();
  private overlayLabelLayer = new Container();
  private overlayLabels: Container[] = [];
  private overlayOn = false;
  private map!: MapData;
  private dragged = false;

  constructor(private host: HTMLElement, private events: MapViewEvents = {}) {}

  async load(map: MapData, reliefUrl: string) {
    this.map = map;
    const [img] = await Promise.all([
      loadImage(reliefUrl),
      this.app.init({ resizeTo: this.host, background: 0x0a1626, antialias: true, autoDensity: true, resolution: window.devicePixelRatio }),
    ]);
    this.host.appendChild(this.app.canvas);
    this.app.stage.addChild(this.world);

    const relief = new Sprite(Texture.from(img));
    relief.width = map.width;
    relief.height = map.height;
    this.world.addChild(relief);

    const routes = new Graphics();
    for (const l of map.links) if (l.type === 'sea') this.drawRoute(routes, l);
    this.world.addChild(routes);

    for (const t of map.territories) this.world.addChild(this.makeTerritory(t));

    const borders = new Graphics();
    for (const t of map.territories) {
      for (const p of t.polys) {
        borders.poly(p.outer).stroke({ width: 1.2, color: 0x111111, alpha: 0.9 });
        for (const h of p.holes) borders.poly(h).stroke({ width: 1.2, color: 0x111111, alpha: 0.9 });
      }
    }
    this.overlay.visible = false;
    this.overlay.eventMode = 'none';
    this.overlayLabelLayer.visible = false;
    this.overlayLabelLayer.eventMode = 'none';
    this.world.addChild(borders, this.overlay, this.highlightG, this.badgeLayer, this.overlayLabelLayer);
    for (const t of map.territories) this.makeBadge(t);

    this.setupPanZoom();
    this.app.resize();
    this.fitToScreen();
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

  /** Constrói a camada com o contorno de cada continente e o valor do bônus. */
  setGroupBonuses(groups: GroupBonus[]) {
    this.overlay.removeChildren();
    this.overlayLabelLayer.removeChildren();
    this.overlayLabels = [];
    groups.forEach((g, i) => {
      const color = GROUP_COLORS[i % GROUP_COLORS.length];
      const data = this.map.groups.find((x) => x.id === g.id);
      if (!data) return;
      const line = new Graphics();
      for (const ring of data.outline) line.poly(ring).stroke({ width: 7, color: 0x000000, alpha: 0.55 });
      for (const ring of data.outline) line.poly(ring).stroke({ width: 4, color });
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
    for (const p of this.map.territories[id].polys) this.highlightG.poly(p.outer).stroke({ width, color });
  }

  /** Pequena animação de "pulso" num território (ex.: após batalha). */
  pulse(id: number) {
    const b = this.badges.get(id)!;
    const start = performance.now();
    const base = b.root.scale.x;
    const tick = () => {
      const k = (performance.now() - start) / 350;
      if (k >= 1) { this.updateBadgeScale(); this.app.ticker.remove(tick); return; }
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
    g.eventMode = 'static';
    g.cursor = 'pointer';
    g.on('pointerover', () => { g.alpha = FILL_ALPHA_HOVER; this.events.onHover?.(t.id); });
    g.on('pointerout', () => { g.alpha = FILL_ALPHA; this.events.onHover?.(null); });
    g.on('pointertap', (e: FederatedPointerEvent) => {
      if (!this.dragged) this.events.onTerritoryClick?.(t.id, { shift: e.shiftKey });
    });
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
    const showNames = s >= NAMES_MIN_ZOOM;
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
    if (l.wrap) {
      const leftFirst = x1 < x2;
      dashed(g, x1, y1, leftFirst ? 0 : this.map.width, (y1 + y2) / 2);
      dashed(g, x2, y2, leftFirst ? this.map.width : 0, (y1 + y2) / 2);
    } else {
      dashed(g, x1, y1, x2, y2);
    }
    g.stroke({ width: 3.5, color: 0xffffff, alpha: 0.9 });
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
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, old * factor));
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
    const [x, y] = this.map.territories[id].label;
    const s = this.world.scale.x;
    return [this.world.x + x * s, this.world.y + y * s];
  }

  fitToScreen() {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    const s = Math.min(width / this.map.width, height / this.map.height) * 0.98;
    this.world.scale.set(s);
    this.world.x = (width - this.map.width * s) / 2;
    this.world.y = (height - this.map.height * s) / 2;
    this.updateBadgeScale();
  }
}

function dashed(g: Graphics, x1: number, y1: number, x2: number, y2: number, dash = 12, gap = 8) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len === 0) return;
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  for (let d = 0; d < len; d += dash + gap) {
    const e = Math.min(len, d + dash);
    g.moveTo(x1 + ux * d, y1 + uy * d).lineTo(x1 + ux * e, y1 + uy * e);
  }
}
