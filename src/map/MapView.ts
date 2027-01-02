// Desenho do mapa (PixiJS): peças na cor do dono, com o número de tropas e o
// símbolo do jogador no meio, sobre uma placa por continente. Se o recorte não
// tiver peças (map.pieces), as formas reais são desenhadas do mesmo jeito.
//
// Toque e mouse são tratados direto no canvas (um dedo arrasta, dois dão zoom),
// e o desenho só acontece quando algo muda, para poupar a bateria do celular.
import { textOn } from '../ui/dom';
import { Application, CanvasTextMetrics, Container, Graphics, Text, TextStyle } from 'pixi.js';
import { SYMBOL_DROP, SYMBOLS } from '../ui/symbols';
import { Globe, GLOBE_SEA, mix } from './Globe';
import { pointInRing, ringArea, roundedCorners } from './pieces';
import type { Link, MapData, Poly, Territory } from './types';

const SEA = 0x12283f;
const PLATE = 0x24486a;
const NIGHT = 0x0b1a2b;
const ROUTE = 0x9fc1dd;
const GOLD = 0xffc93c;
const GOLD_INK = 0x4a3300;
/** Cor do contorno de cada continente quando os bônus estão ligados. */
const GROUP_COLORS = [0xf5c518, 0x43b047, 0x3f78e0, 0xf07832, 0x9a55e0, 0x12b5a6, 0xe0559a, 0x8c9aa8];
/** Cor do continente no modo de bônus, a mesma no mapa e na legenda. */
export const groupColor = (map: MapData, id: string) => GROUP_COLORS[Math.max(0, map.groups.findIndex((g) => g.id === id)) % GROUP_COLORS.length];
/** Espada e escudo num quadrado de -1 a 1. */
type GlyphKind = 'atk' | 'def';
const GLYPHS: Record<GlyphKind, number[][]> = {
  // Na diagonal: em pé, pequena, a espada pareceria um ponto de exclamação.
  atk: [[0, -1.2, 0.22, -0.9, 0.22, 0.24, -0.22, 0.24, -0.22, -0.9], [-0.66, 0.22, 0.66, 0.22, 0.66, 0.52, -0.66, 0.52], [-0.17, 0.5, 0.17, 0.5, 0.17, 1.1, -0.17, 1.1]]
    .map((p) => p.map((_, i) => (i % 2 ? p[i - 1] + p[i] : p[i] - p[i + 1]) * Math.SQRT1_2)),
  def: [[0, -0.95, 0.8, -0.66, 0.8, 0.1, 0.5, 0.62, 0, 1, -0.5, 0.62, -0.8, 0.1, -0.8, -0.66]],
};
const glyph = (g: Graphics, kind: GlyphKind, x: number, y: number, size: number, color: number) => {
  for (const p of GLYPHS[kind]) g.poly(p.map((v, i) => v * size + (i % 2 ? y : x))).fill(color);
};
const NEUTRAL = 0x5d7a94;
/** Opacidade dos territórios fora da jogada quando há um selecionado. */
const FADED = 0.42;
const FONT = '"Barlow Semi Condensed", system-ui, sans-serif';

/** Limites de zoom, relativos ao mapa inteiro na tela. */
const MIN_ZOOM = 0.9;
/** Zoom máximo, em relação ao enquadramento inicial (100%). */
const MAX_ZOOM = 8;
/** Menor globo, em relação ao maior. */
const MIN_GLOBE = 0.5;
/** Quanto cada "dente" da roda do mouse (100 px) muda o zoom: cerca de 6%. */
const WHEEL_STEP = 0.0006;
/** Um nome só aparece se o território tiver ao menos isto de "lado" na tela (px). */
const NAME_MIN_SIDE_PX = 56;
/** Raio do marcador nas suas próprias unidades; na tela, varia entre os limites abaixo. */
const R0 = 16;
/** No computador, que se lê de mais longe, os textos do mapa são maiores. */
const TEXT = matchMedia('(hover: hover) and (pointer: fine)').matches && screen.width >= 900 ? 1.3 : 1;
const MIN_BADGE_PX = 7.5 * TEXT;
const MAX_BADGE_PX = 25 * TEXT;
/** Distância (px) em que um toque perto do marcador conta como toque no território. */
const TOUCH_SLOP = 24;
const MOUSE_SLOP = 12;
const LONG_PRESS_MS = 380;

export interface ClickInfo {
  shift: boolean;
}

export interface MapViewEvents {
  onTerritoryClick?: (id: number, info: ClickInfo, x: number, y: number) => void;
  onBackgroundClick?: () => void;
  /** Mouse sobre um território (posição em px da janela). */
  onHover?: (id: number | null, x: number, y: number) => void;
  /** Toque longo: equivalente ao "passar o mouse" no celular. */
  onLongPress?: (id: number, x: number, y: number) => void;
  /** O dedo do toque longo saiu da tela. */
  onLongPressEnd?: () => void;
}

export interface Highlight {
  selected: number | null;
  targets: number[];
  /** Alvo já escolhido: ganha uma seta a partir do selecionado. */
  target?: number | null;
}

export interface MapOptions {
  /** Falso: só pré-visualização (sem cliques nem marcadores). */
  interactive?: boolean;
}

/** Espaço (px) ocupado pela interface em cada borda. */
export interface Insets { top: number; right: number; bottom: number; left: number }

export interface GroupBonus {
  id: string;
  name: string;
  bonus: number;
}

/** Por que um território defende com o dado maior. */
export type Shield = 'support' | 'fort' | null;

interface Badge {
  root: Container;
  symbol: Graphics;
  count: Text;
  /** Escudo de quem defende com o dado maior. */
  medal: Graphics;
  shield: Shield;
  /** Placa da carta de ataque. */
  dice: Container;
  /** Etiqueta ao lado do número (votos, chance, tropas que se movem). */
  tag: Container;
  tagPlate: Graphics;
  tagText: string;
  votes: Text;
  color: number;
  /** Número do símbolo do dono. */
  shape: number;
  /** Raio no mapa, antes dos limites de tamanho na tela. */
  size: number;
  /** Raio atual na tela (px). */
  px: number;
  /** Aumento momentâneo da animação de pulso. */
  pop: number;
  /** Aumento enquanto mostra uma prévia. */
  grow: number;
}

interface Camera { x: number; y: number; s: number }
interface Box { x0: number; y0: number; x1: number; y1: number }
const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const box = (cx: number, cy: number, w: number, h: number): Box => ({ x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 });

const NAME_STYLES = [13, 11].map((size) => Math.round(size * TEXT)).map((fontSize) => new TextStyle({
  fontFamily: FONT, fontSize, fontWeight: '600', fill: 0xffffff, stroke: { color: NIGHT, width: 3, join: 'round' }, align: 'center', lineHeight: fontSize * 1.05,
}));

function ringBox(r: number[]): Box {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (let i = 0; i < r.length; i += 2) {
    b.x0 = Math.min(b.x0, r[i]); b.x1 = Math.max(b.x1, r[i]);
    b.y0 = Math.min(b.y0, r[i + 1]); b.y1 = Math.max(b.y1, r[i + 1]);
  }
  return b;
}

/** Tom mais escuro da cor do dono: lateral da peça e símbolo sob o número. */
function darker(color: number, k = 0.66): number {
  const c = (shift: number) => Math.round(((color >> shift) & 255) * k);
  return (c(16) << 16) | (c(8) << 8) | c(0);
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export class MapView {
  private app = new Application();
  private world = new Container();
  /** Topo de cada peça e a lateral escura por baixo, que dá o relevo. */
  private fills: Graphics[] = [];
  private lips: Graphics[] = [];
  private badges: Badge[] = [];
  private names: Text[] = [];
  private shapes: { territory: number; poly: Poly; box: Box }[] = [];
  /** Medida base do desenho em pixels do mapa: vãos, cantos e contornos saem dela. */
  private unit = 1;
  private highlightG = new Graphics();
  private arrowG = new Graphics();
  private badgeLayer = new Container();
  private nameLayer = new Container();
  private overlayLabelLayer = new Container();
  /** Contornos ligados com os bônus: um por continente. */
  private halo = new Graphics();
  private mineG = new Graphics();
  private mine = -1;
  private overlayLabels: { id: string; root: Container; w: number; h: number; x: number; y: number }[] = [];
  private overlayOn = false;
  /** Continente destacado pela legenda de bônus. */
  private focus: Set<number> | null = null;
  private focusId: string | null = null;
  private map: MapData | null = null;
  private fitScale = 1;
  private interactive = true;
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private sides: number[] = [];
  private highlight: Highlight = { selected: null, targets: [] };
  private arrow: { from: number; to: number; until: number } | null = null;
  /** Câmera antes e depois do último `reveal`, para voltar ao fechar o painel. */
  private beforeReveal: { from: Camera; to: Camera } | null = null;
  private frame = 0;
  /** O mapa vira um globo ao afastar bastante, e volta ao aproximar. */
  private globe = new Globe();
  private round = false;
  private morphing = false;
  /** Zoom no globo, na mesma escala do mapa plano: um continua o outro. */
  private globeS = 1;
  /** Zoom para onde a câmera está deslizando. */
  private goal: { x: number; y: number; s: number } | null = null;
  private gliding = 0;
  /** Avisa a cada mudança de zoom: percentual e se está no globo. */
  onZoom: ((percent: number, globe: boolean) => void) | null = null;
  private zoomShown = '';
  /** Guarda o mapa plano enquanto ele é só a textura do globo. */
  private holder = new Container();
  private flat: Camera = { x: 0, y: 0, s: 1 };
  private paintDue = false;
  private layoutTimer = 0;

  constructor(private host: HTMLElement, private events: MapViewEvents = {}) {}

  async init() {
    await this.app.init({
      width: this.host.clientWidth, height: this.host.clientHeight, background: SEA, antialias: true,
      autoDensity: true, resolution: Math.min(window.devicePixelRatio || 1, 2), autoStart: false,
    });
    this.app.ticker.stop();
    // Os cliques são resolvidos aqui, sem o sistema de eventos do Pixi.
    this.app.stage.eventMode = 'none';
    this.host.appendChild(this.app.canvas);
    this.app.canvas.style.touchAction = 'none';
    this.app.stage.addChild(this.world);
    this.setupPointers();
    new ResizeObserver(() => {
      this.app.renderer.resize(this.host.clientWidth, this.host.clientHeight);
      this.app.render();
    }).observe(this.host);
  }

  /** Troca o mapa exibido. */
  setMap(map: MapData, opts: MapOptions = {}) {
    this.unroll();
    this.map = map;
    this.interactive = opts.interactive ?? true;
    for (const c of this.world.removeChildren()) c.destroy({ children: true });
    this.fills = [];
    this.lips = [];
    this.badges = [];
    this.names = [];
    this.overlayLabels = [];
    this.highlight = { selected: null, targets: [] };
    this.arrow = null;
    this.focus = null;
    this.focusId = null;
    this.beforeReveal = null;
    this.highlightG = new Graphics();
    this.arrowG = new Graphics();
    this.badgeLayer = new Container();
    this.nameLayer = new Container();
    this.overlayLabelLayer = new Container();
    this.overlayLabelLayer.visible = this.overlayOn && this.interactive;
    this.badgeLayer.visible = this.nameLayer.visible = this.interactive;
    this.shapes = map.territories.flatMap((t) => t.polys.map((poly) => ({ territory: t.id, poly, box: ringBox(poly.outer) })));
    this.sides = map.territories.map((t) => Math.sqrt(t.polys.reduce((a, p) => a + ringArea(p.outer), 0)));

    this.unit = 0.148 * Math.sqrt(this.sides.reduce((a, x) => a + x * x, 0) / map.territories.length);

    this.halo = this.makeHalo();
    this.mineG = new Graphics();
    this.halo.visible = this.overlayOn && this.interactive;
    this.world.addChild(this.makeRoutes(), this.makePlates(), this.halo);
    for (const t of map.territories) this.makeTerritory(t);
    // Todas as laterais antes dos topos, para nenhuma cobrir a peça vizinha.
    this.world.addChild(...this.lips, ...this.fills, this.makeDivides(), this.mineG);
    this.world.addChild(this.highlightG, this.nameLayer, this.badgeLayer, this.overlayLabelLayer, this.arrowG);
    for (const t of map.territories) this.makeBadge(t);
    this.globe.setBounds(this.bounds());
    this.fitToScreen();
  }

  // ---- Globo --------------------------------------------------------------------

  /** Zoom abaixo do qual o mapa vira globo. Num celular em pé, antes de o mapa ficar minúsculo. */
  private globeBelow() {
    const [, y0, , y1] = this.bounds();
    return this.fitScale * clamp((this.freeArea().h / (y1 - y0) / this.fitScale) * 0.6, MIN_ZOOM, 1.7);
  }

  /** Escala do enquadramento inicial, que é o 100%. */
  private baseScale() {
    const [, y0, , y1] = this.bounds();
    const cover = Math.min((this.freeArea().h * 0.96) / (y1 - y0), this.fitScale * 3.2);
    return cover < this.fitScale * 1.25 ? this.fitScale : cover;
  }

  private get level() { return this.round ? this.globeS : this.world.scale.x; }

  private clampZoom(s: number) {
    return clamp(s, this.globeBelow() * MIN_GLOBE, this.baseScale() * MAX_ZOOM);
  }

  /** Vai suavemente até um percentual de zoom (null = globo). */
  setZoom(percent: number | null) {
    const f = this.freeArea();
    this.zoomSoon(f.x + f.w / 2, f.y + f.h / 2, percent === null ? this.globeBelow() * 0.99 : (this.baseScale() * percent) / 100);
  }

  get zoomPercent() { return Math.round((this.level / this.baseScale()) * 100); }

  private zoomSoon(x: number, y: number, s: number) {
    if (this.morphing) return;
    this.goal = { x, y, s: this.clampZoom(s) };
    if (this.gliding) return;
    const step = () => {
      this.gliding = 0;
      const g = this.goal;
      if (!g || this.morphing) { this.goal = null; return; }
      const ratio = g.s / this.level, done = Math.abs(ratio - 1) < 0.003;
      this.zoomAt(g.x, g.y, done ? ratio : ratio ** 0.22, g.s);
      if (done || this.morphing) { this.goal = null; this.queueLayout(); } else this.gliding = requestAnimationFrame(step);
    };
    this.gliding = requestAnimationFrame(step);
  }

  private placeGlobe() {
    const f = this.freeArea();
    this.globe.cx = f.x + f.w / 2;
    this.globe.cy = f.y + f.h / 2;
    this.globe.radius = Math.min(f.w, f.h) * 0.47 * Math.min(1, this.globeS / this.globeBelow());
  }

  private enterGlobe(level: number) {
    const f = this.freeArea(), { x, y, s } = this.camera();
    this.flat = { x, y, s };
    this.beforeReveal = null;
    this.globeS = clamp(level, this.globeBelow() * MIN_GLOBE, this.globeBelow() * 0.99);
    this.round = true;
    this.globe.lookAt((f.x + f.w / 2 - x) / s, (f.y + f.h / 2 - y) / s);
    // Um pouco para o norte, onde está a maior parte dos territórios.
    this.globe.lat = this.globe.lat * 0.5 + 0.22;
    this.globe.bend = 0;
    this.holder.addChild(this.world);
    this.nameLayer.visible = false;
    this.app.stage.addChild(this.globe.view, this.badgeLayer, this.overlayLabelLayer);
    this.drawHighlight();
    this.morph(1);
  }

  /** Desenrola o globo, com o ponto que estava no meio ainda no meio. */
  private exitGlobe(level: number) {
    const f = this.freeArea(), [x, y] = this.globe.center();
    const s = Math.max(this.globeBelow() * 1.01, this.clampZoom(level));
    const [x0, y0, x1, y1] = this.bounds(), cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    this.flat = { x: clamp(cx - x * s, cx - x1 * s, cx - x0 * s), y: clamp(cy - y * s, cy - y1 * s, cy - y0 * s), s };
    this.morph(0);
  }

  private morph(to: 0 | 1) {
    this.morphing = true;
    this.badgeLayer.visible = this.overlayLabelLayer.visible = false;
    const quick = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.animate(quick ? 1 : 650, (k) => {
      if (!this.round) return;
      const e = k * k * (3 - 2 * k);
      this.globe.bend = to ? e : 1 - e;
      if (k < 1) return;
      this.morphing = false;
      if (to) { this.badgeLayer.visible = true; this.overlayLabelLayer.visible = this.overlayOn; } else { this.unroll(); this.layout(); }
    });
  }

  /** Volta ao mapa plano na hora, na câmera `flat`. */
  private unroll() {
    this.goal = null;
    if (!this.round) return;
    this.round = this.morphing = false;
    this.globe.view.removeFromParent();
    this.app.stage.addChild(this.world);
    this.world.scale.set(this.flat.s);
    this.world.position.set(this.flat.x, this.flat.y);
    this.world.addChild(this.nameLayer, this.badgeLayer, this.overlayLabelLayer, this.arrowG);
    this.nameLayer.visible = this.badgeLayer.visible = this.interactive;
    this.overlayLabelLayer.visible = this.overlayOn && this.interactive;
    this.badges.forEach((b, id) => { const [x, y] = this.map!.territories[id].label; b.root.position.set(x, y); b.root.visible = true; });
    const labelled = this.focusId;
    for (const l of this.overlayLabels) { l.root.position.set(l.x, l.y); l.root.visible = !labelled || l.id === labelled; }
  }

  /** Um quadro do globo: textura (se o mapa mudou), malha e marcadores. */
  private drawGlobe() {
    this.placeGlobe();
    if (this.paintDue || this.morphing) this.globe.paint(this.app.renderer, this.holder, this.world, mix(SEA, GLOBE_SEA, this.globe.bend ** 5));
    this.paintDue = false;
    this.globe.update(this.flat);
    if (this.morphing) return;
    const s = this.globe.scale;
    this.badges.forEach((b, id) => {
      const [lx, ly] = this.map!.territories[id].label, [x, y, z] = this.globe.project(lx, ly);
      b.root.visible = z > 0.12;
      if (!b.root.visible) return;
      b.px = clamp(b.size * s * 0.8, MIN_BADGE_PX + 1.5, MAX_BADGE_PX) * (0.6 + 0.4 * z);
      b.root.position.set(x, y);
      b.root.scale.set((b.px / R0) * b.pop * b.grow);
    });
    for (const l of this.overlayLabels) {
      const [x, y, z] = this.globe.project(l.x, l.y);
      l.root.visible = z > 0.3 && (!this.focusId || l.id === this.focusId);
      l.root.position.set(x, y - 28);
      l.root.scale.set(1);
    }
  }

  /** Gira o globo até um ponto do mapa ficar no meio. */
  private spinTo(x: number, y: number) {
    const g = this.globe, lon = g.lon, lat = g.lat;
    g.lookAt(x, y);
    const turn = Math.atan2(Math.sin(g.lon - lon), Math.cos(g.lon - lon)), tilt = g.lat - lat;
    this.animate(350, (k) => {
      const e = 1 - (1 - k) ** 3;
      g.lon = lon + turn * e;
      g.lat = lat + tilt * e;
    });
  }

  private pan(dx: number, dy: number) {
    if (this.morphing) return;
    if (this.round) { this.globe.drag(dx, dy); this.schedule(); return; }
    this.world.x += dx;
    this.world.y += dy;
  }

  private camera(): Camera {
    return { x: this.world.x, y: this.world.y, s: this.world.scale.x };
  }

  /** Unidades do mapa em um pixel da tela. */
  private get px() { return 1 / (this.round ? this.globe.scale : this.world.scale.x); }

  setInsets(insets: Insets) {
    this.insets = insets;
    if (this.round) this.schedule();
  }

  // ---- Estado dos territórios --------------------------------------------------

  setOwner(id: number, color: number, shape: number) {
    const b = this.badges[id];
    if (b.color === color && b.shape === shape) return;
    b.color = color;
    b.shape = shape;
    this.paint(id);
    this.drawSymbol(b);
    if (this.overlayOn) this.drawMine();
    this.requestRender();
  }

  /** De quem são os territórios destacados no modo de bônus. */
  setMine(player: number) {
    if (this.mine === player) return;
    this.mine = player;
    if (this.overlayOn) { this.badges.forEach((_, id) => this.paint(id)); this.drawMine(); this.requestRender(); }
  }

  /** Contorno branco nos territórios de quem olha. */
  private drawMine() {
    const g = this.mineG.clear();
    if (!this.overlayOn || !this.interactive) return;
    let any = false;
    this.badges.forEach((b, id) => {
      if (b.shape !== this.mine) return;
      any = true;
      for (const p of this.map!.territories[id].polys) this.trace(g, p.outer, 1);
    });
    if (any) g.stroke({ width: this.unit * 0.24, color: 0xffffff, join: 'round' });
  }

  /** Com os bônus ligados, os seus territórios ficam na sua cor e os outros na do continente. */
  private paint(id: number) {
    const b = this.badges[id];
    const color = this.overlayOn && this.interactive && b.shape !== this.mine ? mix(groupColor(this.map!, this.map!.territories[id].group), NIGHT, 0.38) : b.color;
    this.fills[id].tint = color;
    this.lips[id].tint = darker(color);
  }

  /** Cores da pré-visualização, em que os territórios ainda não têm dono. */
  setPreviewColor(id: number, color: number) {
    this.fills[id].tint = color;
    this.lips[id].tint = darker(color);
    this.requestRender();
  }

  /** `preview`: número de uma jogada ainda não confirmada, em dourado. */
  setArmies(id: number, n: number, preview = false) {
    const b = this.badges[id];
    const text = String(n), fill = preview ? GOLD : 0xffffff;
    if (b.count.text === text && b.count.style.fill === fill) return;
    b.count.style.fill = fill;
    // A prévia cresce, para ser vista mesmo com o mapa pequeno.
    b.grow = preview ? 1.35 : 1;
    if (!this.round) b.root.scale.set((b.px / R0 / this.world.scale.x) * b.pop * b.grow);
    b.count.text = text;
    b.count.style.fontSize = text.length > 2 ? 15 : text.length > 1 ? 20 : 24;
    this.requestRender();
  }

  /** Escudo de quem defende com o dado maior: claro pelo apoio, dourado na fortaleza. */
  setShield(id: number, kind: Shield) {
    const b = this.badges[id];
    if (b.shield === kind) return;
    b.shield = kind;
    b.medal.visible = kind !== null;
    b.medal.clear();
    if (kind) {
      b.medal.circle(0, 0, 13).fill(kind === 'fort' ? GOLD : 0xffffff).stroke({ width: 2, color: NIGHT });
      glyph(b.medal, 'def', 0, 0, 8.6, kind === 'fort' ? GOLD_INK : NIGHT);
    }
    this.queueLayout();
  }

  /** Placa do território que ataca com o dado maior nesta vez (null = nenhum). */
  setCharged(id: number | null, sides: number) {
    this.badges.forEach((b, t) => {
      const on = t === id;
      if (b.dice.visible === on) return;
      b.dice.visible = on;
      for (const c of b.dice.removeChildren()) c.destroy();
      if (!on) return;
      const text = this.text(`d${sides}`, 15, '800', GOLD_INK), width = text.width + 24, plate = new Graphics();
      plate.roundRect(-width / 2, 0, width, 19, 7).fill(GOLD).stroke({ width: 2, color: NIGHT });
      glyph(plate, 'atk', -width / 2 + 10, 9.5, 6.5, GOLD_INK);
      text.anchor.set(0, 0.5);
      text.position.set(-width / 2 + 17, 9.5);
      b.dice.addChild(plate, text);
    });
    this.queueLayout();
  }

  /** Votos em cada território durante a votação (vazio = sem votação). */
  setVotes(votes: Map<number, number>) {
    this.setTags(new Map([...votes].filter(([, n]) => n > 0).map(([t, n]) => [t, `+${n}`])));
  }

  /** Etiqueta branca ao lado do número: votos, chance de vencer, tropas que saem ou entram. */
  setTags(tags: Map<number, string>) {
    let changed = false;
    this.badges.forEach((b, id) => {
      const text = tags.get(id) ?? '';
      if (b.tagText === text) return;
      changed = true;
      b.tagText = text;
      b.tag.visible = text !== '';
      if (!text) return;
      b.votes.text = text;
      const w = Math.max(28, b.votes.width + 14);
      b.tagPlate.clear().roundRect(-w / 2, -14, w, 28, 14).fill(0xffffff).stroke({ width: 2, color: NIGHT });
      // Cresce para a esquerda, sem cobrir o número de tropas.
      b.tag.x = -R0 * 1.25 - (w - 28) / 2;
    });
    if (changed) this.requestRender();
  }

  // ---- Destaques -----------------------------------------------------------------

  get targets() { return this.highlight.targets; }

  setHighlight(h: Highlight) {
    this.highlight = h;
    this.drawHighlight();
    this.requestRender();
  }

  private drawHighlight() {
    const { selected, targets, target } = this.highlight;
    const lit = new Set(targets);
    const on = (id: number) => (selected === null ? !this.focus || this.focus.has(id) : id === selected || lit.has(id));
    this.fills.forEach((f, id) => { f.alpha = this.lips[id].alpha = on(id) ? 1 : FADED; });
    this.badges.forEach((b, id) => { b.root.alpha = on(id) ? 1 : 0.6; });
    const g = this.highlightG.clear();
    if (selected === null) return;
    const px = this.px;
    const outline = (id: number, width: number, alpha: number) => {
      for (const p of this.map!.territories[id].polys) this.trace(g, p.outer, 1);
      g.stroke({ width: width * px, color: 0xffffff, alpha, join: 'round' });
    };
    for (const id of targets) if (id !== target) outline(id, 1.6, 0.75);
    if (target != null) outline(target, 3, 1);
    // -1: escolhe só entre os alvos, sem origem (usar uma carta).
    if (selected >= 0) outline(selected, 3, 1);
    if (target != null) this.drawArrow(g, selected, target);
  }

  /** Seta entre os marcadores de dois territórios. */
  private drawArrow(g: Graphics, from: number, to: number) {
    const px = this.px;
    const [ax, ay] = this.map!.territories[from].label, [bx, by] = this.map!.territories[to].label;
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy);
    const pad = (Math.max(this.badges[from].px, this.badges[to].px) * 1.15 + 3) * px;
    // Marcadores colados: a seta não caberia. Alasca–Sibéria: cruzaria o mapa todo.
    if (len < pad * 2.3 || Math.abs(dx) > this.map!.width / 2) return;
    const ux = dx / len, uy = dy / len;
    const x1 = ax + ux * pad, y1 = ay + uy * pad, x2 = bx - ux * pad, y2 = by - uy * pad;
    const head = Math.min(12 * px, (len - 2 * pad) * 0.6);
    const draw = (width: number, color: number, grow: number) => {
      const hx = x2 - ux * head, hy = y2 - uy * head;
      g.moveTo(x1, y1).lineTo(hx, hy).stroke({ width, color, cap: 'round' });
      const w = head * 0.6 + grow;
      g.poly([x2 + ux * grow * 1.6, y2 + uy * grow * 1.6, hx - ux * grow - uy * w, hy - uy * grow + ux * w, hx - ux * grow + uy * w, hy - uy * grow - ux * w]).fill(color);
    };
    draw(9 * px, NIGHT, 2 * px);
    draw(5 * px, 0xffffff, 0);
  }

  /** Mostra por um instante de onde veio um ataque. */
  showAttack(from: number, to: number) {
    const arrow = { from, to, until: performance.now() + 700 };
    this.arrow = arrow;
    this.animate(720, () => {
      if (this.arrow !== arrow) return;
      this.arrowG.clear();
      if (performance.now() >= arrow.until) this.arrow = null;
      else this.drawArrow(this.arrowG, from, to);
    });
  }

  /** Pequeno "pulso" no marcador de um território. */
  pulse(id: number) {
    const b = this.badges[id];
    this.animate(350, (k) => {
      b.pop = 1 + 0.4 * Math.sin(k * Math.PI);
      if (!this.round) b.root.scale.set((b.px / R0 / this.world.scale.x) * b.pop * b.grow);
    });
  }

  private animate(ms: number, step: (k: number) => void) {
    const start = performance.now();
    const layer = this.badgeLayer;
    const tick = () => {
      // O mapa foi trocado no meio da animação.
      if (this.badgeLayer !== layer) return;
      const k = Math.min(1, (performance.now() - start) / ms);
      step(k);
      this.requestRender();
      if (k < 1) requestAnimationFrame(tick);
    };
    tick();
  }

  // ---- Camada de bônus -------------------------------------------------------------

  /** `short`: só o valor, para telas baixas (o nome fica na legenda). */
  setGroupBonuses(groups: GroupBonus[], short = false) {
    if (!this.map) return;
    for (const c of this.overlayLabelLayer.removeChildren()) c.destroy({ children: true });
    this.overlayLabels = [];
    for (const g of groups) {
      const data = this.map.groups.find((x) => x.id === g.id);
      if (!data) continue;
      const root = new Container();
      root.position.set(data.label[0], data.label[1]);
      const color = groupColor(this.map, g.id);
      const text = this.text(short ? `+${g.bonus}` : `${g.name}  +${g.bonus}`, 16, '800', textOn(color) === '#ffffff' ? 0xffffff : NIGHT);
      text.anchor.set(0.5);
      const w = text.width + 18, h = text.height + 6;
      root.addChild(new Graphics().roundRect(-w / 2, -h / 2, w, h, h / 2).fill(color).stroke({ width: 2.5, color: NIGHT }), text);
      this.overlayLabelLayer.addChild(root);
      this.overlayLabels.push({ id: g.id, root, w, h, x: data.label[0], y: data.label[1] });
    }
    this.queueLayout();
  }

  setBonusOverlay(on: boolean) {
    this.overlayOn = on;
    this.overlayLabelLayer.visible = this.halo.visible = on;
    this.focus = null;
    this.focusId = null;
    for (const l of this.overlayLabels) l.root.visible = true;
    this.badges.forEach((b, id) => { this.paint(id); this.drawSymbol(b); });
    this.drawMine();
    this.layout();
  }

  /** Destaca um continente (null = todos). A escala não muda: a câmera só desliza se ele estiver fora da tela. */
  focusGroup(id: string | null) {
    const ids = this.map?.groups.find((g) => g.id === id)?.territories;
    this.focus = ids ? new Set(ids) : null;
    this.focusId = ids ? id : null;
    for (const l of this.overlayLabels) l.root.visible = !ids || l.id === id;
    this.drawHighlight();
    this.requestRender();
    if (!ids || this.morphing) return;
    if (this.round) {
      const at = this.overlayLabels.find((l) => l.id === id);
      if (at) this.spinTo(at.x, at.y);
      return;
    }
    const boxes = this.shapes.filter((x) => this.focus!.has(x.territory)).map((x) => x.box);
    const x0 = Math.min(...boxes.map((b) => b.x0)), x1 = Math.max(...boxes.map((b) => b.x1));
    const f = this.freeArea();
    const s = this.world.scale.x;
    if (x0 * s + this.world.x >= f.x && x1 * s + this.world.x <= f.x + f.w) return;
    this.glide({ x: f.x + f.w / 2 - ((x0 + x1) / 2) * s, y: this.world.y, s });
  }

  // ---- Construção --------------------------------------------------------------------

  private text(text: string, fontSize: number, fontWeight: '600' | '700' | '800', fill: number, halo = false) {
    return new Text({
      text,
      style: { fontFamily: FONT, fontSize, fontWeight, fill, ...(halo ? { stroke: { color: NIGHT, width: 3, join: 'round' as const } } : {}) },
      resolution: this.textResolution(),
    });
  }

  private textResolution() {
    return clamp((window.devicePixelRatio || 1) * 1.5, 2, 4);
  }

  /** Contorno de um anel: recuado e de cantos macios nas peças, como veio nas formas reais. */
  private trace(g: Graphics, ring: number[], inset: number, dy = 0) {
    const u = this.unit;
    if (!this.map!.pieces) {
      g.poly(dy ? ring.map((v, i) => (i % 2 ? v + dy * u : v)) : ring);
      return;
    }
    const corners = roundedCorners(ring, inset * 0.075 * u, 0.3 * u, dy * u);
    corners.forEach(([ax, ay, vx, vy, bx, by], i) => {
      if (i) g.lineTo(ax, ay);
      else g.moveTo(ax, ay);
      g.quadraticCurveTo(vx, vy, bx, by);
    });
    g.closePath();
  }

  /** Placa sob cada continente: une as peças dele e as separa do mar. */
  private makePlates(): Graphics {
    const g = new Graphics();
    for (const t of this.map!.territories) {
      for (const p of t.polys) {
        g.poly(p.outer).fill(PLATE).stroke({ width: this.unit * (this.map!.pieces ? 0.62 : 0.25), color: PLATE, join: 'round' });
      }
    }
    return g;
  }

  /** Contorno colorido de cada continente, visível nas bordas das peças. */
  private makeHalo(): Graphics {
    const g = new Graphics();
    this.map!.groups.forEach((group, i) => {
      const color = GROUP_COLORS[i % GROUP_COLORS.length];
      for (const t of group.territories) for (const p of this.map!.territories[t].polys) {
        g.poly(p.outer).fill(color).stroke({ width: this.unit * 0.85, color, join: 'round' });
      }
    });
    return g;
  }

  /** Rotas marítimas pontilhadas, por baixo das peças. */
  private makeRoutes(): Graphics {
    const g = new Graphics(), u = this.unit;
    for (const l of this.map!.links) if (l.pts) this.route(g, l, u);
    g.stroke({ width: 0.14 * u, color: ROUTE, cap: 'round' });
    return g;
  }

  private route(g: Graphics, l: Link, u: number) {
    const [[x1, y1], [x2, y2]] = l.pts!;
    const [bx0, , bx1] = this.bounds(), dash = 0.02 * u, gap = 0.34 * u;
    if (l.wrap) {
      const leftFirst = x1 < x2;
      dashed(g, x1, y1, leftFirst ? bx0 : bx1, (y1 + y2) / 2, dash, gap);
      dashed(g, x2, y2, leftFirst ? bx1 : bx0, (y1 + y2) / 2, dash, gap);
    } else {
      dashed(g, x1, y1, x2, y2, dash, gap);
    }
  }

  private makeTerritory(t: Territory) {
    const shape = (dy: number) => {
      const g = new Graphics();
      for (const p of t.polys) {
        this.trace(g, p.outer, 1, dy);
        g.fill(0xffffff);
        for (const h of p.holes) { this.trace(g, h, 1, dy); g.cut(); }
      }
      // Formas reais não têm vão entre vizinhos: um traço fino separa um do outro.
      if (!dy && !this.map!.pieces) { for (const p of t.polys) g.poly(p.outer); g.stroke({ width: this.unit * 0.07, color: NIGHT, alpha: 0.7, join: 'round' }); }
      return g;
    };
    this.lips[t.id] = shape(0.17);
    this.fills[t.id] = shape(0);
    this.lips[t.id].tint = darker(NEUTRAL);
    this.fills[t.id].tint = NEUTRAL;
  }

  /** Faixa escura onde continentes diferentes se encostam. */
  private makeDivides(): Graphics {
    const g = new Graphics();
    for (const line of this.map!.divides) polyline(g, line);
    g.stroke({ width: this.unit * 0.24, color: NIGHT, cap: 'round', join: 'round' });
    return g;
  }

  private makeBadge(t: Territory) {
    const root = new Container();
    root.position.set(t.label[0], t.label[1]);
    const symbol = new Graphics();
    const count = this.text('', 24, '800', 0xffffff);
    count.anchor.set(0.5);
    const dice = new Container();
    dice.y = R0 * 0.95;
    dice.visible = false;
    root.addChild(symbol, count, dice);

    const medal = new Graphics();
    medal.position.set(R0 * 1.25, -R0);
    medal.visible = false;
    root.addChild(medal);
    const ballot = new Container(), tagPlate = new Graphics();
    const votes = this.text('', 17, '800', NIGHT);
    votes.anchor.set(0.5);
    ballot.addChild(tagPlate, votes);
    ballot.position.set(-R0 * 1.25, -R0);
    ballot.visible = false;
    root.addChild(ballot);
    this.badgeLayer.addChild(root);
    const room = this.map!.pieces ? this.map!.pieces.radius[t.id] * 0.8 : this.sides[t.id] * 0.24;
    const badge: Badge = { root, symbol, count, medal, shield: null, dice, tag: ballot, tagPlate, tagText: '', votes, color: NEUTRAL, shape: 0, size: Math.min(room, this.unit * 1.15), px: R0, pop: 1, grow: 1 };
    this.badges[t.id] = badge;
    this.drawSymbol(badge);

    const name = new Text({ text: t.name, style: NAME_STYLES[0], resolution: this.textResolution() });
    name.anchor.set(0.5);
    name.visible = false;
    this.nameLayer.addChild(name);
    this.names[t.id] = name;
  }

  private drawSymbol(b: Badge) {
    const i = b.shape % SYMBOLS.length;
    b.symbol.clear().poly(SYMBOLS[i].map((v) => v * R0));
    if (this.overlayOn && this.interactive) b.symbol.stroke({ width: 7, color: NIGHT, join: 'round' }).poly(SYMBOLS[i].map((v) => v * R0)).fill(darker(b.color)).stroke({ width: 3, color: 0xffffff, join: 'round' });
    else b.symbol.fill(darker(b.color));
    b.count.y = SYMBOL_DROP[i] * R0;
  }

  // ---- Leiaute dependente do zoom --------------------------------------------------------

  private requestRender() {
    this.paintDue = true;
    this.schedule();
  }

  private tellZoom() {
    if (!this.onZoom || !this.map) return;
    const key = `${this.zoomPercent}/${this.round}`;
    if (key === this.zoomShown) return;
    this.zoomShown = key;
    this.onZoom(this.zoomPercent, this.round);
  }

  /** Novo quadro sem redesenhar a textura do globo. */
  private schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; if (this.round) this.drawGlobe(); this.app.render(); this.tellZoom(); });
  }

  /** Reposiciona marcadores e nomes quando o gesto dá uma pausa. */
  private queueLayout(delay = 0) {
    clearTimeout(this.layoutTimer);
    this.layoutTimer = window.setTimeout(() => this.layout(), delay);
  }

  /** Mantém marcadores e textos num tamanho legível durante o zoom (barato, a cada quadro). */
  private rescale() {
    if (this.round) return;
    const s = this.world.scale.x;
    for (const b of this.badges) {
      b.px = clamp(b.size * s, MIN_BADGE_PX, MAX_BADGE_PX);
      b.root.scale.set((b.px / R0 / s) * b.grow);
    }
    for (const n of this.names) n.scale.set(1 / s);
    for (const l of this.overlayLabels) l.root.scale.set(1 / s);
  }

  private layout() {
    if (!this.map) return;
    this.rescale();
    if (this.interactive && !this.round) this.layoutNames(this.world.scale.x);
    this.drawHighlight();
    this.requestRender();
  }

  /**
   * Os nomes cedem espaço aos marcadores: tentam várias posições, quebra em
   * duas linhas e fonte menor; se nada couber, somem.
   */
  private layoutNames(s: number) {
    const map = this.map!;
    // Posições em px de tela (relativas; o deslocamento do mundo não importa).
    const pos = map.territories.map((t) => [t.label[0] * s, t.label[1] * s]);
    const obstacles: Box[] = this.badges.map((b, i) => box(pos[i][0], pos[i][1], b.px * 2.2, b.px * 2.1));
    this.badges.forEach((b, i) => {
      const k = b.px / R0, [x, y] = pos[i];
      if (b.dice.visible) obstacles.push(box(x, y + (R0 * 0.95 + 10) * k, 62 * k, 20 * k));
      if (b.medal.visible) obstacles.push(box(x + b.medal.x * k, y + b.medal.y * k, 28 * k, 28 * k));
    });
    if (this.overlayOn) {
      for (const l of this.overlayLabels) {
        if (!l.root.visible) continue;
        const cx = l.x * s, cy = l.y * s;
        const offsets: [number, number][] = [];
        for (const dy of [0, -30, 30, -54, 54, -78, 78, -102, 102]) offsets.push([0, dy], [l.w / 2 + 6, dy], [-l.w / 2 - 6, dy]);
        // A primeira posição livre; se nenhuma estiver, a que cobre menos coisas.
        let chosen = offsets[0], fewest = Infinity;
        for (const o of offsets) {
          const b = box(cx + o[0], cy + o[1], l.w, l.h);
          const covered = obstacles.reduce((c, ob) => c + (hit(b, ob) ? 1 : 0), 0);
          if (covered < fewest) { fewest = covered; chosen = o; }
          if (covered === 0) break;
        }
        l.root.position.set((cx + chosen[0]) / s, (cy + chosen[1]) / s);
        obstacles.push(box(cx + chosen[0], cy + chosen[1], l.w, l.h));
      }
    }

    // Nomes, dos territórios maiores para os menores.
    const placed: Box[] = [];
    // O Japão é pequeno, mas é dos primeiros que se procura: o nome entra sempre que couber.
    const always = (i: number) => map.territories[i].name.startsWith('Japão');
    const order = map.territories.map((_, i) => i).sort((a, b) => Number(always(b)) - Number(always(a)) || this.sides[b] - this.sides[a]);
    for (const i of order) {
      const name = this.names[i];
      name.visible = false;
      const side = this.sides[i] * s;
      if (side < NAME_MIN_SIDE_PX && !always(i)) continue;
      const full = map.territories[i].name;
      const split = splitName(full);
      const variants = [0, 1].flatMap((style) => (split ? [{ text: full, style }, { text: split, style }] : [{ text: full, style }]));
      const R = this.badges[i].px * 1.05;
      const diceDown = this.badges[i].dice.visible ? (18 * R) / R0 : 0;
      const [px, py] = pos[i];
      place: for (const v of variants) {
        const m = measure(v.text, v.style);
        // A medida inclui a folga do contorno branco, que pode encostar no marcador.
        const w = m.w, h = m.h - 3;
        // Um nome muito mais largo que o território confundiria com o vizinho.
        if (w > side * 1.5 && !always(i)) continue;
        for (const [cx, cy] of [
          [px, py + R + 2 + diceDown + h / 2],
          [px, py - R - 2 - h / 2],
          [px + R + 4 + w / 2, py],
          [px - R - 4 - w / 2, py],
        ]) {
          const b = box(cx, cy, w, h);
          if (obstacles.some((o) => hit(b, o)) || placed.some((o) => hit(b, o))) continue;
          // Sobre a peça de outro, o nome pareceria ser dela.
          const over = [-0.4, -0.2, 0, 0.2, 0.4].filter((k) => this.shapeAt((cx + w * k) / s, cy / s, i)).length;
          if (over >= 3) continue;
          placed.push(b);
          if (name.text !== v.text) name.text = v.text;
          if (name.style !== NAME_STYLES[v.style]) name.style = NAME_STYLES[v.style];
          name.position.set(cx / s, cy / s);
          name.visible = true;
          break place;
        }
      }
    }
  }

  /** Há outra peça, que não `except`, neste ponto do mapa? */
  private shapeAt(x: number, y: number, except: number): boolean {
    return this.shapes.some(({ territory, poly, box: b }) => territory !== except && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && pointInRing(x, y, poly.outer));
  }

  // ---- Câmera ------------------------------------------------------------------------------

  private bounds(): [number, number, number, number] {
    const m = this.map!;
    return m.bounds ?? [0, 0, m.width, m.height];
  }

  /** Retângulo livre da tela, entre as barras e painéis. */
  private freeArea() {
    const { top, right, bottom, left } = this.insets;
    return {
      x: left, y: top,
      w: Math.max(120, this.host.clientWidth - left - right),
      h: Math.max(120, this.host.clientHeight - top - bottom),
    };
  }

  /** O centro da área livre nunca sai do mapa. */
  private clampCamera() {
    const [x0, y0, x1, y1] = this.bounds();
    const f = this.freeArea();
    const s = this.world.scale.x;
    const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    this.world.x = clamp(this.world.x, cx - x1 * s, cx - x0 * s);
    this.world.y = clamp(this.world.y, cy - y1 * s, cy - y0 * s);
  }

  private centerOn(x: number, y: number, s: number) {
    this.unroll();
    const f = this.freeArea();
    this.world.scale.set(s);
    this.world.position.set(f.x + f.w / 2 - x * s, f.y + f.h / 2 - y * s);
    this.clampCamera();
    this.layout();
  }

  /** O mapa inteiro na área livre. */
  fitToScreen() {
    if (!this.map) return;
    this.unroll();
    const [x0, y0, x1, y1] = this.bounds();
    const f = this.freeArea();
    this.fitScale = Math.min(f.w / (x1 - x0), f.h / (y1 - y0)) * 0.97;
    this.centerOn((x0 + x1) / 2, (y0 + y1) / 2, this.fitScale);
  }

  /**
   * Enquadramento inicial da partida. Num celular em pé o mapa-múndi inteiro
   * ficaria minúsculo, então aproxima até ocupar a altura, onde houver mais
   * territórios de `ids`.
   */
  fitForPlay(ids: number[]) {
    this.fitToScreen();
    if (!this.map || !ids.length) return;
    const [, y0, , y1] = this.bounds();
    const f = this.freeArea();
    const cover = this.baseScale();
    if (cover === this.fitScale) return;
    const xs = ids.map((id) => this.map!.territories[id].label[0]);
    const reach = f.w / cover / 2;
    const best = xs.map((x) => xs.filter((o) => Math.abs(o - x) < reach)).reduce((a, b) => (b.length > a.length ? b : a));
    this.centerOn(best.reduce((a, x) => a + x, 0) / best.length, (y0 + y1) / 2, cover);
  }

  /** Desfaz o último `reveal`, se a câmera não foi mexida depois dele. */
  restore() {
    const back = this.beforeReveal;
    this.beforeReveal = null;
    if (this.round || !back || Math.hypot(this.world.x - back.to.x, this.world.y - back.to.y) > 2 || Math.abs(this.world.scale.x / back.to.s - 1) > 0.01) return;
    this.glide(back.from);
  }

  /** Se um dos territórios estiver fora da área livre, desliza a câmera até caberem. */
  reveal(ids: number[]) {
    if (this.morphing) return;
    if (this.round) {
      const spots = ids.map((id) => this.map!.territories[id].label);
      if (spots.every(([x, y]) => this.globe.project(x, y)[2] > 0.6)) return;
      // O meio pelo lado mais curto: Alasca e Sibéria são vizinhos no globo.
      const w = this.bounds()[2] - this.bounds()[0], [ax, ay] = spots[0], [bx, by] = spots[spots.length - 1];
      const dx = bx - ax - w * Math.round((bx - ax) / w);
      this.spinTo(ax + dx / 2, (ay + by) / 2);
      return;
    }
    const f = this.freeArea(), pad = 36;
    const at = ids.map((id) => this.territoryScreenPos(id));
    if (at.every(([x, y]) => x > f.x + pad && x < f.x + f.w - pad && y > f.y + pad && y < f.y + f.h - pad)) return;
    const xs = ids.map((id) => this.badges[id].root.x), ys = ids.map((id) => this.badges[id].root.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    // Alasca–Sibéria: não cabem juntos, então a câmera fica onde está.
    if (x1 - x0 > this.map!.width / 2) return;
    const from = { x: this.world.x, y: this.world.y, s: this.world.scale.x };
    const s = Math.max(this.fitScale * MIN_ZOOM, Math.min(from.s, (f.w - pad * 2) / Math.max(1, x1 - x0), (f.h - pad * 2) / Math.max(1, y1 - y0)));
    const to = { x: f.x + f.w / 2 - ((x0 + x1) / 2) * s, y: f.y + f.h / 2 - ((y0 + y1) / 2) * s };
    this.glide({ ...to, s }, (end) => { this.beforeReveal = { from: this.beforeReveal?.from ?? from, to: end }; });
  }

  /** Posição da câmera com um ponto do mapa no centro da área livre. */
  private centered(x: number, y: number, s: number): Camera {
    const f = this.freeArea();
    return { x: f.x + f.w / 2 - x * s, y: f.y + f.h / 2 - y * s, s };
  }

  /** O mapa inteiro já está à vista. */
  get whole() { return !this.round && this.world.scale.x <= this.fitScale * 1.05; }

  /** Desliza até o mapa inteiro. */
  showWhole() {
    if (!this.map || this.morphing) return;
    if (this.round) { this.fitToScreen(); return; }
    const [x0, y0, x1, y1] = this.bounds(), f = this.freeArea();
    this.fitScale = Math.min(f.w / (x1 - x0), f.h / (y1 - y0)) * 0.97;
    this.beforeReveal = null;
    this.glide(this.centered((x0 + x1) / 2, (y0 + y1) / 2, this.fitScale));
  }

  /** Desliza até onde há mais territórios de `ids`, sem mexer se a maioria já aparece. */
  showMost(ids: number[], force = false) {
    if (!this.map || !ids.length || this.morphing) return;
    if (this.round) { if (force) this.fitForPlay(ids); return; }
    const f = this.freeArea(), s = this.baseScale();
    const seen = ids.filter((id) => { const [x, y] = this.territoryScreenPos(id); return x > f.x && x < f.x + f.w && y > f.y && y < f.y + f.h; });
    if (!force && seen.length >= ids.length * 0.6) return;
    const xs = ids.map((id) => this.map!.territories[id].label[0]), reach = f.w / s / 2;
    const best = xs.map((x) => xs.filter((o) => Math.abs(o - x) < reach)).reduce((a, b) => (b.length > a.length ? b : a));
    const [, y0, , y1] = this.bounds();
    this.beforeReveal = null;
    this.glide(this.centered(best.reduce((a, x) => a + x, 0) / best.length, (y0 + y1) / 2, s));
  }

  /** Aproxima até os marcadores de `ids` ficarem a pelo menos `gap` px um do outro, se todos couberem. */
  approach(ids: number[], gap: number) {
    if (this.morphing || this.round || ids.length < 2) return;
    const at = ids.map((id) => this.map!.territories[id].label), from = this.camera(), f = this.freeArea(), pad = 40;
    const near = Math.min(...at.flatMap(([x, y], i) => at.slice(i + 1).map(([u, v]) => Math.hypot(x - u, y - v))));
    const xs = at.map((p) => p[0]), ys = at.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (x1 - x0 > this.map!.width / 2) return;
    const fit = Math.min((f.w - pad * 2) / Math.max(1, x1 - x0), (f.h - pad * 2) / Math.max(1, y1 - y0), this.baseScale() * MAX_ZOOM);
    const s = Math.max(this.fitScale, Math.min(Math.max(from.s, gap / near), fit));
    const seen = ids.every((id) => { const [x, y] = this.territoryScreenPos(id); return x > f.x + 20 && x < f.x + f.w - 20 && y > f.y + 20 && y < f.y + f.h - 20; });
    if (seen && s <= from.s * 1.05) return;
    const to = this.centered((x0 + x1) / 2, (y0 + y1) / 2, s), [, top, , bottom] = this.bounds();
    // Perto da borda do mapa, não deixa metade da tela só com mar.
    const low = f.y + f.h - 24 - bottom * s, high = f.y + 24 - top * s;
    if (low <= high) to.y = clamp(to.y, low, high);
    this.glide(to, (end) => { this.beforeReveal = { from: this.beforeReveal?.from ?? from, to: end }; });
  }

  /** A animação de câmera em andamento: uma nova cancela a anterior. */
  private glideId = 0;

  /** Leva a câmera a uma posição com uma animação curta. */
  private glide(to: Camera, done?: (end: Camera) => void) {
    const turn = ++this.glideId;
    const from = { x: this.world.x, y: this.world.y, s: this.world.scale.x };
    this.animate(240, (k) => {
      if (turn !== this.glideId) return;
      const e = 1 - (1 - k) ** 3;
      this.world.scale.set(from.s + (to.s - from.s) * e);
      this.world.position.set(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e);
      if (k < 1) this.rescale();
      else { this.clampCamera(); this.layout(); done?.({ x: this.world.x, y: this.world.y, s: this.world.scale.x }); }
    });
  }

  /** Muda o zoom na hora. `level` é o destino, se a mudança atravessar do plano para o globo ou de volta. */
  private zoomAt(x: number, y: number, factor: number, level = this.level * factor) {
    if (this.morphing) return;
    if (this.round) {
      this.globeS = Math.max(this.globeBelow() * MIN_GLOBE, this.globeS * factor);
      if (this.globeS >= this.globeBelow()) this.exitGlobe(level);
      else this.schedule();
      return;
    }
    const old = this.world.scale.x;
    if (factor < 1 && this.interactive && old * factor < this.globeBelow()) { this.enterGlobe(level); return; }
    const next = clamp(old * factor, this.fitScale * MIN_ZOOM, this.baseScale() * MAX_ZOOM);
    this.world.x = x - ((x - this.world.x) * next) / old;
    this.world.y = y - ((y - this.world.y) * next) / old;
    this.world.scale.set(next);
    this.clampCamera();
    this.rescale();
    this.requestRender();
  }

  // ---- Toque e mouse --------------------------------------------------------------------------

  /** Território num ponto do canvas: marcador, depois forma, depois marcador próximo. */
  private hitTest(x: number, y: number, slop: number): number | null {
    if (!this.map) return null;
    if (this.morphing) return null;
    const s = this.world.scale.x;
    const at = this.round ? this.globe.unproject(x, y) : [(x - this.world.x) / s, (y - this.world.y) / s];
    let near = -1, nearD = Infinity, inside = false;
    this.badges.forEach((b, id) => {
      if (!b.root.visible) return;
      const [bx, by] = this.territoryScreenPos(id), d = Math.hypot(bx - x, by - y);
      if (d < nearD) { nearD = d; near = id; inside = d <= b.px; }
    });
    if (inside) return near;
    if (!at) return null;
    const [mx, my] = at;
    for (const { territory, poly, box: b } of this.shapes) {
      if (mx < b.x0 || mx > b.x1 || my < b.y0 || my > b.y1) continue;
      if (pointInRing(mx, my, poly.outer) && !poly.holes.some((h) => pointInRing(mx, my, h))) return territory;
    }
    return nearD <= slop ? near : null;
  }

  /** Com um território escolhido, o dedo perto do marcador de um alvo vale para o alvo, e não para a peça vizinha. */
  private preferTarget(id: number | null, x: number, y: number): number | null {
    const { selected, targets } = this.highlight;
    if (selected === null || id === selected || (id !== null && targets.includes(id))) return id;
    const far = (t: number) => { const [a, b] = this.territoryScreenPos(t); return Math.hypot(a - x, b - y); };
    const best = targets.reduce<number | null>((a, t) => (a === null || far(t) < far(a) ? t : a), null);
    return best !== null && far(best) <= 34 && (id === null || far(best) < far(id)) ? best : id;
  }

  private setupPointers() {
    const canvas = this.app.canvas;
    const pointers = new Map<number, { x: number; y: number }>();
    let moved = 0;
    /** O gesto atual não é um toque simples (arrastou, usou dois dedos ou foi longo). */
    let consumed = false;
    let pressTimer = 0;
    let longPressed = false;
    let hovered: number | null = null;
    const local = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const p = local(e);
      // O dedo interrompe a câmera automática.
      this.glideId++;
      if (pointers.size === 0) { moved = 0; consumed = false; } else consumed = true;
      this.goal = null;
      pointers.set(e.pointerId, p);
      canvas.setPointerCapture(e.pointerId);
      clearTimeout(pressTimer);
      if (e.pointerType === 'mouse' || consumed || !this.interactive) return;
      pressTimer = window.setTimeout(() => {
        const id = this.hitTest(p.x, p.y, TOUCH_SLOP);
        if (id === null) return;
        consumed = longPressed = true;
        this.events.onLongPress?.(id, e.clientX, e.clientY);
      }, LONG_PRESS_MS);
    });

    canvas.addEventListener('pointermove', (e) => {
      const p = local(e);
      const last = pointers.get(e.pointerId);
      if (!last) {
        if (e.pointerType !== 'mouse' || !this.interactive) return;
        const id = this.hitTest(p.x, p.y, 0);
        if (id !== null || hovered !== null) this.events.onHover?.(id, e.clientX, e.clientY);
        hovered = id;
        canvas.style.cursor = id === null ? 'grab' : 'pointer';
        return;
      }
      const dx = p.x - last.x, dy = p.y - last.y;
      pointers.set(e.pointerId, p);
      if (longPressed) return;
      const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        // Pinça: zoom no meio dos dedos, que também arrasta.
        const before = Math.hypot(last.x - other.x, last.y - other.y);
        const after = Math.hypot(p.x - other.x, p.y - other.y);
        this.pan(dx / 2, dy / 2);
        if (before > 0) this.zoomAt((p.x + other.x) / 2, (p.y + other.y) / 2, after / before);
        return;
      }
      moved += Math.abs(dx) + Math.abs(dy);
      // Um dedo sempre treme um pouco: só vira arrasto depois de uma folga.
      if (!consumed && moved < (e.pointerType === 'mouse' ? 5 : 10)) return;
      consumed = true;
      clearTimeout(pressTimer);
      this.pan(dx, dy);
      if (this.round) return;
      this.clampCamera();
      this.requestRender();
    });

    const end = (e: PointerEvent, cancelled: boolean) => {
      if (!pointers.delete(e.pointerId)) return;
      clearTimeout(pressTimer);
      if (longPressed) { longPressed = false; this.events.onLongPressEnd?.(); }
      if (pointers.size > 0) return;
      if (consumed) { this.queueLayout(); return; }
      if (cancelled || !this.interactive) return;
      const p = local(e);
      const mouse = e.pointerType === 'mouse', hit = this.hitTest(p.x, p.y, mouse ? MOUSE_SLOP : TOUCH_SLOP);
      const id = mouse ? hit : this.preferTarget(hit, p.x, p.y);
      if (id === null) this.events.onBackgroundClick?.();
      else this.events.onTerritoryClick?.(id, { shift: e.shiftKey }, e.clientX, e.clientY);
    };
    canvas.addEventListener('pointerup', (e) => end(e, false));
    canvas.addEventListener('pointercancel', (e) => end(e, true));
    canvas.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      hovered = null;
      this.events.onHover?.(null, 0, 0);
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = local(e);
      // Pinça no touchpad chega como roda com Ctrl, em passos bem menores.
      const delta = clamp(e.deltaY * (e.deltaMode === 1 ? 33 : 1), -150, 150);
      this.zoomSoon(p.x, p.y, (this.goal?.s ?? this.level) * Math.exp(-delta * (e.ctrlKey ? 0.008 : WHEEL_STEP)));
    }, { passive: false });
  }

  /** Posição na tela (px CSS) do marcador de um território. */
  territoryScreenPos(id: number): [number, number] {
    const [x, y] = this.map!.territories[id].label;
    if (this.round) { const p = this.globe.project(x, y); return [p[0], p[1]]; }
    const s = this.world.scale.x;
    return [this.world.x + x * s, this.world.y + y * s];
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
