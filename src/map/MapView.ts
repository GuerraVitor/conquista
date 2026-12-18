import { Application, Container, Graphics, Sprite, Text, Texture, type FederatedPointerEvent } from 'pixi.js';
import type { Link, MapData, Territory } from './types';
import { buildAdjacency, type Neighbor } from './graph';

// Cor por continente (fase 1). Na fase 2 vira a cor do dono do território.
const GROUP_COLORS: Record<string, number> = {
  'North America': 0xe8a33d,
  'South America': 0x5bbf5b,
  Europe: 0x4f8fe0,
  Africa: 0xd9663f,
  Asia: 0xc9c23a,
  Oceania: 0xb065d6,
};

const FILL_ALPHA = 0.32;
const FILL_ALPHA_HOVER = 0.55;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 8;

export interface MapViewEvents {
  onSelect?: (t: Territory | null, neighbors: Neighbor[]) => void;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`falha ao carregar ${url}`));
    img.src = url;
  });
}

export class MapView {
  private app = new Application();
  private world = new Container();
  private fills = new Map<number, Graphics>();
  private highlight = new Graphics();
  private adjacency: Neighbor[][] = [];
  private selected: number | null = null;
  private map!: MapData;

  constructor(private host: HTMLElement, private events: MapViewEvents = {}) {}

  async load(map: MapData, reliefUrl: string) {
    this.map = map;
    this.adjacency = buildAdjacency(map);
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
        borders.poly(p.outer).stroke({ width: 1.2, color: 0x1b1b1b, alpha: 0.85 });
        for (const h of p.holes) borders.poly(h).stroke({ width: 1.2, color: 0x1b1b1b, alpha: 0.85 });
      }
    }
    this.world.addChild(borders, this.highlight);

    const labels = new Container();
    for (const t of map.territories) {
      const txt = new Text({
        text: t.name,
        style: { fontFamily: 'system-ui, sans-serif', fontSize: 24, fontWeight: '700', fill: 0xffffff, stroke: { color: 0x000000, width: 5 }, align: 'center' },
        resolution: 2,
      });
      txt.anchor.set(0.5);
      txt.position.set(t.label[0], t.label[1]);
      txt.eventMode = 'none';
      labels.addChild(txt);
    }
    this.world.addChild(labels);

    this.setupPanZoom();
    this.app.resize(); // garante que app.screen já tem o tamanho do container
    this.fitToScreen();
  }

  private makeTerritory(t: Territory): Graphics {
    const g = new Graphics();
    for (const p of t.polys) {
      g.poly(p.outer).fill({ color: 0xffffff });
      for (const h of p.holes) g.poly(h).cut();
    }
    g.tint = GROUP_COLORS[t.group] ?? 0xffffff;
    g.alpha = FILL_ALPHA;
    g.eventMode = 'static';
    g.cursor = 'pointer';
    g.on('pointerover', () => { g.alpha = FILL_ALPHA_HOVER; });
    g.on('pointerout', () => { g.alpha = this.selected === t.id ? FILL_ALPHA_HOVER : FILL_ALPHA; });
    g.on('pointertap', () => { if (!this.dragged) this.select(t.id); });
    this.fills.set(t.id, g);
    return g;
  }

  /** Linha tracejada entre os pontos mais próximos de dois territórios. */
  private drawRoute(g: Graphics, l: Link) {
    if (!l.pts) return;
    const [[x1, y1], [x2, y2]] = l.pts;
    if (l.wrap) {
      // Cruza a borda: desenha cada metade até a borda mais próxima.
      const leftFirst = x1 < x2;
      const edgeA = leftFirst ? 0 : this.map.width;
      const edgeB = leftFirst ? this.map.width : 0;
      dashed(g, x1, y1, edgeA, (y1 + y2) / 2);
      dashed(g, x2, y2, edgeB, (y1 + y2) / 2);
    } else {
      dashed(g, x1, y1, x2, y2);
    }
    g.stroke({ width: 3.5, color: 0xffffff, alpha: 0.9 });
  }

  select(id: number | null) {
    if (this.selected !== null) this.fills.get(this.selected)!.alpha = FILL_ALPHA;
    this.selected = id;
    this.highlight.clear();
    if (id === null) { this.events.onSelect?.(null, []); return; }
    this.fills.get(id)!.alpha = FILL_ALPHA_HOVER;
    const t = this.map.territories[id];
    const neighbors = this.adjacency[id];
    for (const n of neighbors) this.outline(this.map.territories[n.id], n.type === 'land' ? 0xffd54a : 0x5fd3ff, 2.5);
    this.outline(t, 0xffffff, 3.5);
    this.events.onSelect?.(t, neighbors);
  }

  private outline(t: Territory, color: number, width: number) {
    for (const p of t.polys) this.highlight.poly(p.outer).stroke({ width, color });
  }

  // ---- Pan / zoom ---------------------------------------------------------
  private dragged = false;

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
    // Clique no oceano limpa a seleção.
    stage.on('pointertap', (e: FederatedPointerEvent) => {
      if (!this.dragged && e.target === stage) this.select(null);
    });

    this.app.canvas.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const factor = Math.exp(-ev.deltaY * 0.0015);
      const old = this.world.scale.x;
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, old * factor));
      const rect = this.app.canvas.getBoundingClientRect();
      const mx = ev.clientX - rect.left, my = ev.clientY - rect.top;
      // Mantém o ponto sob o cursor fixo.
      this.world.x = mx - ((mx - this.world.x) * next) / old;
      this.world.y = my - ((my - this.world.y) * next) / old;
      this.world.scale.set(next);
    }, { passive: false });
  }

  fitToScreen() {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    const s = Math.min(width / this.map.width, height / this.map.height) * 0.98;
    this.world.scale.set(s);
    this.world.x = (width - this.map.width * s) / 2;
    this.world.y = (height - this.map.height * s) / 2;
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
