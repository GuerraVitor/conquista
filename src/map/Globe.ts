// O mapa enrolado numa esfera, como no Google Earth. O mapa plano é desenhado
// numa textura, e uma malha leva cada ponto dela do plano para a esfera (ou de
// volta) durante a transição. A largura do mapa dá a volta inteira no globo.
import { Container, Graphics, Mesh, MeshGeometry, RenderTexture, Sprite, Texture, type Renderer } from 'pixi.js';

export const GLOBE_SEA = 0x1f5080;
const TAU = Math.PI * 2;
/** Latitude do topo e da base do mapa; o resto até os polos é mar. */
const LAT = (80 * Math.PI) / 180;
const COLS = 96, ROWS = 48;
/** Inclinação máxima ao girar. */
const MAX_TILT = 1.15;

export interface FlatCamera { x: number; y: number; s: number }

export const mix = (a: number, b: number, k: number) => {
  const at = (shift: number) => Math.round(((a >> shift) & 255) + (((b >> shift) & 255) - ((a >> shift) & 255)) * k);
  return (at(16) << 16) | (at(8) << 8) | at(0);
};

export class Globe {
  readonly view = new Container();
  /** Centro e raio na tela (px). */
  cx = 0;
  cy = 0;
  radius = 1;
  /** Ponto do globo virado para quem olha (radianos). */
  lon = 0;
  lat = 0;
  /** 0 = plano, 1 = esfera. */
  bend = 0;

  private bounds: [number, number, number, number] = [0, 0, 1, 1];
  private texture: RenderTexture | null = null;
  private geometry: MeshGeometry;
  private mesh: Mesh;
  private disc = new Graphics().circle(0, 0, 100).fill(GLOBE_SEA);
  private shade = new Sprite(shading());
  private depth = new Float32Array((COLS + 1) * (ROWS + 1));

  constructor() {
    const uvs = new Float32Array((COLS + 1) * (ROWS + 1) * 2);
    for (let r = 0, i = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) { uvs[i++] = c / COLS; uvs[i++] = r / ROWS; }
    this.geometry = new MeshGeometry({ positions: new Float32Array(uvs.length), uvs, indices: new Uint32Array(COLS * ROWS * 6) });
    this.mesh = new Mesh({ geometry: this.geometry, texture: Texture.EMPTY });
    this.shade.anchor.set(0.5);
    this.view.addChild(this.disc, this.mesh, this.shade);
  }

  setBounds(b: [number, number, number, number]) {
    this.bounds = b;
    this.texture?.destroy(true);
    this.texture = null;
  }

  /** Pixels de tela por unidade do mapa, no meio do globo. */
  get scale() { return (this.radius * TAU) / (this.bounds[2] - this.bounds[0]); }

  lonOf(x: number) { return ((x - this.bounds[0]) / (this.bounds[2] - this.bounds[0])) * TAU; }
  latOf(y: number) { return LAT * (1 - (2 * (y - this.bounds[1])) / (this.bounds[3] - this.bounds[1])); }

  lookAt(x: number, y: number) {
    this.lon = this.lonOf(x);
    this.lat = Math.max(-MAX_TILT, Math.min(MAX_TILT, this.latOf(y)));
  }

  /** Ponto do mapa que está no meio do globo. */
  center(): [number, number] {
    const [x0, y0, x1, y1] = this.bounds;
    const turn = (((this.lon % TAU) + TAU) % TAU) / TAU;
    return [x0 + turn * (x1 - x0), y0 + ((1 - this.lat / LAT) / 2) * (y1 - y0)];
  }

  /** Arrasta a superfície junto com o dedo. */
  drag(dx: number, dy: number) {
    this.lon -= dx / this.radius / Math.max(0.45, Math.cos(this.lat));
    this.lat = Math.max(-MAX_TILT, Math.min(MAX_TILT, this.lat + dy / this.radius));
  }

  /** Posição na tela de um ponto do mapa; z > 0 está do lado visível. */
  project(x: number, y: number): [number, number, number] {
    return this.sphere(this.lonOf(x) - this.lon, this.latOf(y));
  }

  private sphere(d: number, lat: number): [number, number, number] {
    const cl = Math.cos(lat), sl = Math.sin(lat), c0 = Math.cos(this.lat), s0 = Math.sin(this.lat);
    return [
      this.cx + this.radius * cl * Math.sin(d),
      this.cy - this.radius * (c0 * sl - s0 * cl * Math.cos(d)),
      s0 * sl + c0 * cl * Math.cos(d),
    ];
  }

  /** Ponto do mapa sob um ponto da tela, ou null fora do globo. */
  unproject(px: number, py: number): [number, number] | null {
    const X = (px - this.cx) / this.radius, Y = (this.cy - py) / this.radius;
    const q = X * X + Y * Y;
    if (q > 1) return null;
    const Z = Math.sqrt(1 - q), c0 = Math.cos(this.lat), s0 = Math.sin(this.lat);
    const lat = Math.asin(Math.max(-1, Math.min(1, Y * c0 + Z * s0)));
    const lon = this.lon + Math.atan2(X, Z * c0 - Y * s0);
    const [x0, y0, x1, y1] = this.bounds;
    return [x0 + ((((lon % TAU) + TAU) % TAU) / TAU) * (x1 - x0), y0 + ((1 - lat / LAT) / 2) * (y1 - y0)];
  }

  /** A textura cobre o mapa e a faixa de mar até os polos. */
  private area() {
    const [x0, y0, x1, y1] = this.bounds;
    const cap = ((y1 - y0) * (Math.PI / 2 - LAT)) / (2 * LAT);
    return { x: x0, y: y0 - cap, w: x1 - x0, h: y1 - y0 + 2 * cap };
  }

  /** Desenha o mapa plano na textura. `holder` contém só `world`, que muda de escala. */
  paint(renderer: Renderer, holder: Container, world: Container, sea: number) {
    const a = this.area();
    if (!this.texture) {
      const width = matchMedia('(pointer: coarse)').matches ? 3072 : 4096;
      this.texture = RenderTexture.create({ width, height: Math.round((width * a.h) / a.w), resolution: 1, autoGenerateMipmaps: true });
      this.texture.source.style.maxAnisotropy = 8;
      this.mesh.texture = this.texture;
    }
    const k = this.texture.width / a.w;
    world.scale.set(k);
    world.position.set(-a.x * k, -a.y * k);
    renderer.render({ container: holder, target: this.texture, clear: true, clearColor: sea });
    this.texture.source.updateMipmaps();
  }

  /** Recalcula a malha. `flat` é a câmera do mapa plano, usada na transição. */
  update(flat: FlatCamera) {
    const a = this.area(), t = this.bend, pos = this.geometry.positions, n = COLS + 1;
    for (let r = 0, i = 0; r <= ROWS; r++) {
      const y = a.y + (a.h * r) / ROWS, lat = this.latOf(y);
      for (let c = 0; c <= COLS; c++, i++) {
        const x = a.x + (a.w * c) / COLS;
        const p = this.sphere((TAU * c) / COLS - this.lon, lat);
        pos[i * 2] = p[0] + (flat.x + x * flat.s - p[0]) * (1 - t);
        pos[i * 2 + 1] = p[1] + (flat.y + y * flat.s - p[1]) * (1 - t);
        this.depth[i] = p[2];
      }
    }
    this.geometry.getBuffer('aPosition').update();
    // O lado de trás vai primeiro, para o da frente cobrir. Na esfera pronta ele nem entra.
    const index = this.geometry.indices;
    let k = 0;
    for (const front of t < 1 ? [false, true] : [true]) {
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const i = r * n + c;
        const seen = Math.max(this.depth[i], this.depth[i + 1], this.depth[i + n], this.depth[i + n + 1]) > 0;
        if (seen !== front) continue;
        index[k++] = i; index[k++] = i + 1; index[k++] = i + n;
        index[k++] = i + 1; index[k++] = i + n + 1; index[k++] = i + n;
      }
    }
    index.fill(0, k);
    this.geometry.indexBuffer.update();
    this.disc.position.set(this.cx, this.cy);
    this.disc.scale.set(this.radius / 100);
    this.shade.position.set(this.cx, this.cy);
    this.shade.scale.set(this.radius / 200);
    this.disc.alpha = this.shade.alpha = t * t * t;
  }
}

/** Luz, sombra na borda e brilho da atmosfera, para um globo de raio 200. */
function shading(): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const glow = g.createRadialGradient(256, 256, 199, 256, 256, 236);
  glow.addColorStop(0, 'rgba(140, 200, 255, 0.28)');
  glow.addColorStop(1, 'rgba(140, 200, 255, 0)');
  g.fillStyle = glow;
  g.beginPath();
  g.rect(0, 0, 512, 512);
  g.arc(256, 256, 199.5, 0, TAU, true);
  g.fill();
  g.beginPath();
  g.arc(256, 256, 200, 0, TAU);
  const rim = g.createRadialGradient(236, 232, 110, 256, 256, 200);
  rim.addColorStop(0, 'rgba(4, 14, 28, 0)');
  rim.addColorStop(1, 'rgba(4, 14, 28, 0.6)');
  g.fillStyle = rim;
  g.fill();
  const light = g.createRadialGradient(180, 165, 0, 180, 165, 190);
  light.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
  light.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = light;
  g.fill();
  return Texture.from(c);
}
