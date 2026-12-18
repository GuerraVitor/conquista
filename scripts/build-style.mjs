// Fundo ilustrado do mapa (estilo jogo de tabuleiro), em Equal Earth.
//
// 1. Classifica cada pixel num bioma (gelo, tundra, deserto, campo seco, campo,
//    floresta, rocha) a partir do raster Natural Earth (relevo + vegetação) e
//    dos polígonos de desertos do Natural Earth; suaviza as manchas.
// 2. Pinta cada bioma com uma cor chapada, recortada pelos MESMOS contornos
//    suavizados que o jogo desenha (src/map/smooth.ts), com mar estilizado.
// 3. Calcula a posição dos símbolos (montanhas nas cordilheiras, árvores nas
//    florestas, dunas nos desertos) em vários níveis de zoom, e dos pontos
//    turísticos.
//
// Gera:
//   public/maps/base/world.webp          visão geral (meia resolução, contornos "world")
//   public/maps/base/t_<lin>_<col>.webp  blocos em resolução cheia (contornos "detail")
//   public/maps/base/base.json           lista de blocos
//   public/maps/symbols.json             símbolos e pontos turísticos
// Requer public/maps/atlas.json (npm run maps:build).
import { fromFile } from 'geotiff';
import sharp from 'sharp';
import { feature } from 'topojson-client';
import { geoArea, geoPath, geoStream } from 'd3-geo';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { makeProjection } from './lib/projection.mjs';
import { smoothLine, smoothTopology } from '../src/map/smooth.ts';

const OUT_DIR = path.resolve('public/maps/base');
const TILE = 2048;
const DEBUG = process.env.STYLE_DEBUG === '1';

// ---- Paleta -------------------------------------------------------------------
const C = {
  NONE: 0, ICE: 1, TUNDRA: 2, DESERT: 3, DRY: 4, GRASS: 5, FOREST: 6, ROCK: 7,
};
const PALETTE = {
  [C.ICE]: [242, 246, 250],
  [C.TUNDRA]: [197, 207, 180],
  [C.DESERT]: [240, 214, 158],
  [C.DRY]: [224, 214, 150],
  [C.GRASS]: [168, 202, 118],
  [C.ROCK]: [196, 186, 166],
};
const FOREST = { taiga: [104, 148, 110], temperate: [118, 166, 94], tropical: [78, 156, 84] };
const OCEAN = [62, 112, 158];
const OCEAN_DEEP = [50, 96, 144];
const SHALLOW = [112, 168, 204];
const RIPPLE = [180, 216, 236];
const COAST = [34, 58, 82];

// ---- Pontos turísticos (id do ícone em src/map/symbols.ts) ------------------------
const LANDMARKS = [
  ['cristo', 'Cristo Redentor', -43.2105, -22.9519],
  ['iguacu', 'Cataratas do Iguaçu', -54.4367, -25.6953],
  ['machupicchu', 'Machu Picchu', -72.545, -13.1631],
  ['chichenitza', 'Chichén Itzá', -88.5678, 20.6843],
  ['liberdade', 'Estátua da Liberdade', -74.0445, 40.6892],
  ['goldengate', 'Ponte Golden Gate', -122.4783, 37.8199],
  ['eiffel', 'Torre Eiffel', 2.2945, 48.8584],
  ['bigben', 'Big Ben', -0.1246, 51.5007],
  ['coliseu', 'Coliseu', 12.4922, 41.8902],
  ['sagrada', 'Sagrada Família', 2.1744, 41.4036],
  ['acropole', 'Acrópole de Atenas', 23.7257, 37.9715],
  ['saobasilio', 'Catedral de São Basílio', 37.6231, 55.7525],
  ['piramides', 'Pirâmides de Gizé', 31.1342, 29.9792],
  ['kilimanjaro', 'Kilimanjaro', 37.3556, -3.0674],
  ['petra', 'Petra', 35.4444, 30.3285],
  ['burj', 'Burj Khalifa', 55.2744, 25.1972],
  ['tajmahal', 'Taj Mahal', 78.0421, 27.1751],
  ['muralha', 'Grande Muralha da China', 116.5704, 40.4319],
  ['angkor', 'Angkor Wat', 103.867, 13.4125],
  ['fuji', 'Monte Fuji', 138.7274, 35.3606],
  ['opera', 'Ópera de Sydney', 151.2153, -33.8568],
  ['uluru', 'Uluru', 131.0369, -25.3444],
];

/** Níveis de símbolos: tamanho da célula (px do mapa em resolução cheia). */
const CELLS = [64, 32, 16, 8];

// ---- Dados --------------------------------------------------------------------
const { projection, width: W, height: H } = makeProjection();
const N = W * H;
const atlas = JSON.parse(await readFile('public/maps/atlas.json', 'utf8'));
const regions = JSON.parse(await readFile('data/raw/ne_10m_geography_regions_polys.geojson', 'utf8'));
const admin0 = JSON.parse(await readFile('data/raw/ne_50m_admin_0_countries.geojson', 'utf8'));
console.log(`saída ${W}x${H}`);

// ---- Máscaras vetoriais (rasterizadas com o librsvg do sharp) ---------------------
const fmt = (v) => Math.round(v * 10) / 10;
const ringPath = (ring) => `M${ring.map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join('L')}Z`;

async function rasterize(paths, scale) {
  const w = Math.round(W * scale), h = Math.round(H * scale);
  const body = paths.map((d) => `<path d="${d}" fill="#fff" fill-rule="evenodd"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#000"/>${body}</svg>`;
  const { data, info } = await sharp(Buffer.from(svg), { unlimited: true, limitInputPixels: false })
    .extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  if (info.width !== w || info.height !== h) throw new Error(`máscara ${info.width}x${info.height} != ${w}x${h}`);
  return new Uint8Array(data.buffer, data.byteOffset, data.length);
}

/** Projeta um polígono lon/lat em anéis (como no build do atlas). */
function projectRings(coords) {
  const rings = [];
  let ring = null;
  const stream = projection.stream({
    point(x, y) { if (ring) ring.push([x, y]); },
    lineStart() { ring = []; },
    lineEnd() { if (ring && ring.length >= 3) { ring.push(ring[0]); rings.push(ring); } ring = null; },
    polygonStart() {}, polygonEnd() {}, sphere() {},
  });
  geoStream({ type: 'Polygon', coordinates: coords }, stream);
  return rings;
}

/** Terra no nível de detalhe: estados do atlas (suavizados) + Antártida. */
function landPaths(level) {
  const topo = smoothTopology(atlas.topology, level);
  const paths = [];
  for (const g of topo.objects.units.geometries) {
    const f = feature(topo, g);
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    paths.push(polys.flatMap((p) => p.map(ringPath)).join(''));
  }
  const ant = admin0.features.find((f) => f.properties.ADM0_A3 === 'ATA');
  const polys = ant.geometry.type === 'Polygon' ? [ant.geometry.coordinates] : ant.geometry.coordinates;
  for (const p of polys) for (const r of projectRings(p)) paths.push(ringPath(smoothLine(r, level, true)));
  return paths;
}

/** Polígonos de regiões geográficas do Natural Earth (com a orientação corrigida). */
function regionPaths(filter) {
  const gp = geoPath(projection);
  const out = [];
  for (const f of regions.features) {
    if (!filter(f.properties)) continue;
    let feat = f;
    if (geoArea(f) > 2 * Math.PI) {
      const rev = (poly) => poly.map((r) => r.slice().reverse());
      const g = f.geometry;
      feat = { ...f, geometry: { ...g, coordinates: g.type === 'Polygon' ? rev(g.coordinates) : g.coordinates.map(rev) } };
    }
    const d = gp(feat);
    if (d) out.push(d);
  }
  return out;
}

console.log('máscaras...');
const landDetail = await rasterize(landPaths('detail'), 1);
const landWorldHalf = await rasterize(landPaths('world'), 0.5);
const deserts = await rasterize(regionPaths((p) => p.FEATURECLA === 'Desert' && !['CAATINGAS', 'PUNJAB'].includes(p.NAME)), 1);
const ranges = await rasterize(regionPaths((p) => p.FEATURECLA === 'Range/mtn' && p.SCALERANK <= 5), 1);

// ---- Amostragem do raster Natural Earth ------------------------------------------
const tiff = await fromFile(path.resolve('data/raw/NE1_50M_SR_W/NE1_50M_SR_W/NE1_50M_SR_W.tif'));
const image = await tiff.getImage();
const sw = image.getWidth(), sh = image.getHeight();
console.log(`fonte ${sw}x${sh}, lendo bandas...`);
const src = await image.readRasters({ interleave: true });

const sphere = new Uint8Array(N);
const R = new Uint8Array(N), G = new Uint8Array(N), B = new Uint8Array(N);
const lat = new Int8Array(N);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const ll = projection.invert([x + 0.5, y + 0.5]);
    if (!ll) continue;
    const back = projection(ll);
    if (!back || Math.abs(back[0] - x - 0.5) > 0.5 || Math.abs(back[1] - y - 0.5) > 0.5) continue;
    sphere[i] = 1;
    lat[i] = Math.round(ll[1]);
    const fx = ((ll[0] + 180) / 360) * sw - 0.5, fy = ((90 - ll[1]) / 180) * sh - 0.5;
    const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy)));
    const x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
    const tx = Math.min(1, Math.max(0, fx - x0)), ty = Math.min(1, Math.max(0, fy - y0));
    const ch = (c) => {
      const a = src[(y0 * sw + x0) * 3 + c], b = src[(y0 * sw + x1) * 3 + c];
      const d = src[(y1 * sw + x0) * 3 + c], e = src[(y1 * sw + x1) * 3 + c];
      return (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty;
    };
    R[i] = ch(0); G[i] = ch(1); B[i] = ch(2);
  }
  if (y % 1000 === 0) console.log(`  linha ${y}/${H}`);
}

// ---- Biomas ----------------------------------------------------------------------
console.log('biomas...');
const raw = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  if (!sphere[i]) continue;
  const r = R[i], g = G[i], b = B[i];
  if (b > r + 30 && b >= g - 4) continue; // água no raster
  if (deserts[i] > 127) { raw[i] = C.DESERT; continue; }
  const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
  if (mn >= 226 && b >= r - 6) { raw[i] = C.ICE; continue; }
  const gr = g - r;
  if (gr >= 18) raw[i] = C.FOREST;
  else if (gr >= 6) raw[i] = C.GRASS;
  else if (mx - mn <= 16 && mx >= 190) raw[i] = Math.abs(lat[i]) >= 55 ? C.TUNDRA : C.ROCK;
  else raw[i] = C.DRY;
}

/** Soma em caixa (2r+1)² de um indicador 0/1, separável. Saída até 255. */
function boxCount(ind, w, h, r) {
  const tmp = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let x = -r; x < w; x++) {
      if (x + r < w) s += ind[o + x + r];
      if (x - r - 1 >= 0) s -= ind[o + x - r - 1];
      if (x >= 0) tmp[o + x] = s;
    }
  }
  const out = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y < h; y++) {
      if (y + r < h) s += tmp[(y + r) * w + x];
      if (y - r - 1 >= 0) s -= tmp[(y - r - 1) * w + x];
      if (y >= 0) out[y * w + x] = Math.min(255, s);
    }
  }
  return out;
}

/** Manchas mais limpas: cada pixel fica com o bioma mais comum ao redor (ignora água). */
function majority(cls, w, h, r) {
  const best = new Uint8Array(w * h), bestN = new Uint8Array(w * h);
  const ind = new Uint8Array(w * h);
  for (const c of [C.ICE, C.TUNDRA, C.DESERT, C.DRY, C.GRASS, C.FOREST, C.ROCK]) {
    for (let i = 0; i < w * h; i++) ind[i] = cls[i] === c ? 1 : 0;
    const cnt = boxCount(ind, w, h, r);
    for (let i = 0; i < w * h; i++) if (cnt[i] > bestN[i]) { bestN[i] = cnt[i]; best[i] = c; }
  }
  return best;
}
const cls = majority(raw, W, H, 4);
// Terra que no raster é água (contornos diferentes): o bioma vizinho mais comum, numa janela maior.
{
  const wide = majority(cls, W, H, 7);
  for (let i = 0; i < N; i++) if (!cls[i]) cls[i] = wide[i] || C.GRASS;
}

// ---- Luminância (relevo suave e rugosidade) ---------------------------------------
/** Média em caixa de um Uint8, separável. */
function boxBlur(v, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Uint8Array(w * h);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let x = -r; x < w + r; x++) {
      s += v[o + Math.max(0, Math.min(w - 1, x))];
      if (x - n >= -r) s -= v[o + Math.max(0, Math.min(w - 1, x - n))];
      if (x - r >= 0 && x - r < w) tmp[o + x - r] = s / n;
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y < h + r; y++) {
      s += tmp[Math.max(0, Math.min(h - 1, y)) * w + x];
      if (y - n >= -r) s -= tmp[Math.max(0, Math.min(h - 1, y - n)) * w + x];
      if (y - r >= 0 && y - r < h) out[(y - r) * w + x] = Math.round(s / n);
    }
  }
  return out;
}
const lum = new Uint8Array(N);
for (let i = 0; i < N; i++) lum[i] = (R[i] * 299 + G[i] * 587 + B[i] * 114) / 1000;
const lumBlur = boxBlur(lum, W, H, 10);

// ---- Cor da terra (resolução cheia) --------------------------------------------------
console.log('cores...');
const hash = (x, y) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const landRGB = new Uint8Array(N * 3);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const c = cls[i];
    let col;
    if (c === C.FOREST) {
      const a = Math.abs(lat[i]);
      col = a >= 47 ? FOREST.taiga : a < 18 ? FOREST.tropical : FOREST.temperate;
    } else col = PALETTE[c] ?? PALETTE[C.GRASS];
    // Relevo bem suave (só textura) e "grão de papel".
    const hp = Math.max(-36, Math.min(36, lum[i] - lumBlur[i])) / 36;
    const k = 1 + hp * 0.09 + (hash(x, y) - 0.5) * 0.035;
    for (let ch = 0; ch < 3; ch++) landRGB[i * 3 + ch] = Math.max(0, Math.min(255, Math.round(col[ch] * k)));
  }
}
// Bordas entre biomas um pouco esfumadas.
const landSoft = new Uint8Array(await sharp(landRGB, { raw: { width: W, height: H, channels: 3 } }).blur(1.4).raw().toBuffer());

// ---- Distância (transformada chanfrada 3-4) ------------------------------------------
/** Distância aproximada (px) até o pixel mais próximo onde `src(i)` é verdadeiro. */
function distance(w, h, isSrc, cap = 200) {
  const d = new Float32Array(w * h);
  const INF = cap * 3;
  for (let i = 0; i < w * h; i++) d[i] = isSrc(i) ? 0 : INF;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    let v = d[i];
    if (v === 0) continue;
    if (x > 0) v = Math.min(v, d[i - 1] + 3);
    if (y > 0) {
      v = Math.min(v, d[i - w] + 3);
      if (x > 0) v = Math.min(v, d[i - w - 1] + 4);
      if (x < w - 1) v = Math.min(v, d[i - w + 1] + 4);
    }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    let v = d[i];
    if (v === 0) continue;
    if (x < w - 1) v = Math.min(v, d[i + 1] + 3);
    if (y < h - 1) {
      v = Math.min(v, d[i + w] + 3);
      if (x < w - 1) v = Math.min(v, d[i + w + 1] + 4);
      if (x > 0) v = Math.min(v, d[i + w - 1] + 4);
    }
    d[i] = v;
  }
  for (let i = 0; i < w * h; i++) d[i] /= 3;
  return d;
}

/** Junta terra e mar estilizado numa imagem RGBA. */
function compose(w, h, scale, land, mask, sph) {
  const out = Buffer.alloc(w * h * 4);
  const dOcean = distance(w, h, (i) => mask[i] >= 128);
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!sph[i]) continue;
      const d = dOcean[i] / scale; // em px da resolução cheia
      let sea = lerp(OCEAN, OCEAN_DEEP, Math.min(1, Math.max(0, (d - 60) / 140)));
      const t = Math.max(0, 1 - d / 30);
      sea = lerp(sea, SHALLOW, t ** 1.5);
      for (const [at, a] of [[10, 0.45], [19, 0.3]]) {
        const k = Math.max(0, 1 - Math.abs(d - at) * scale / 1.1);
        if (k > 0) sea = lerp(sea, RIPPLE, k * a);
      }
      if (d < 2.2) sea = lerp(sea, COAST, (1 - d / 2.2) * 0.55);
      sea = sea.map((v) => v * (1 + (hash(x, y) - 0.5) * 0.025));
      const a = mask[i] / 255;
      for (let ch = 0; ch < 3; ch++) out[i * 4 + ch] = Math.max(0, Math.min(255, Math.round(land[i * 3 + ch] * a + sea[ch] * (1 - a))));
      out[i * 4 + 3] = 255;
    }
  }
  return out;
}

console.log('compondo resolução cheia...');
const full = compose(W, H, 1, landSoft, landDetail, sphere);
await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(OUT_DIR, { recursive: true });
const manifest = { width: W, height: H, world: 'world.webp', tiles: [] };
const rawFull = { raw: { width: W, height: H, channels: 4 } };
for (let ty = 0; ty * TILE < H; ty++) {
  for (let tx = 0; tx * TILE < W; tx++) {
    const left = tx * TILE, top = ty * TILE;
    const w = Math.min(TILE, W - left), h = Math.min(TILE, H - top);
    const file = `t_${ty}_${tx}.webp`;
    await sharp(full, rawFull).extract({ left, top, width: w, height: h }).webp({ quality: 84 }).toFile(path.join(OUT_DIR, file));
    manifest.tiles.push({ file, x: left, y: top, w, h });
  }
}

console.log('compondo visão geral...');
const hw = Math.round(W / 2), hh = Math.round(H / 2);
const landHalf = new Uint8Array(await sharp(landSoft, { raw: { width: W, height: H, channels: 3 } }).resize(hw, hh).raw().toBuffer());
const sphereHalf = new Uint8Array(hw * hh);
for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) sphereHalf[y * hw + x] = sphere[Math.min(H - 1, y * 2) * W + Math.min(W - 1, x * 2)];
const half = compose(hw, hh, 0.5, landHalf, landWorldHalf, sphereHalf);
await sharp(half, { raw: { width: hw, height: hh, channels: 4 } }).webp({ quality: 86 }).toFile(path.join(OUT_DIR, 'world.webp'));
await writeFile(path.join(OUT_DIR, 'base.json'), JSON.stringify(manifest, null, 1));

// ---- Símbolos -------------------------------------------------------------------
console.log('símbolos...');
// Rugosidade: quanto o relevo sombreado varia localmente (montanhas variam muito).
const hpAbs = new Uint8Array(N);
const lumFine = boxBlur(lum, W, H, 2);
for (let i = 0; i < N; i++) hpAbs[i] = Math.min(255, Math.abs(lum[i] - lumFine[i]) * 4);
const rug = boxBlur(hpAbs, W, H, 5);
// Distância até o mar dentro da terra, nos dois níveis de contorno.
const inDetail = distance(W, H, (i) => landDetail[i] < 128, 80);
const inWorld = distance(hw, hh, (i) => landWorldHalf[i] < 128, 40);
const inland = (x, y) => Math.min(inDetail[y * W + x], inWorld[Math.min(hh - 1, y >> 1) * hw + Math.min(hw - 1, x >> 1)] * 2);

if (DEBUG) {
  const hist = new Array(26).fill(0);
  for (let i = 0; i < N; i += 7) if (landDetail[i] > 127) hist[Math.min(25, rug[i] >> 3)]++;
  console.log('histograma rugosidade (passo 8):', hist.join(' '));
}
const RUG_RANGE = Number(process.env.RUG_RANGE ?? 52); // dentro de cordilheiras
const RUG_ANY = Number(process.env.RUG_ANY ?? 115); // em qualquer lugar

const levels = CELLS.map((cell, li) => {
  const m = [], t = [], d = [];
  const step = Math.max(1, cell >> 3);
  for (let gy = 0; gy * cell < H; gy++) {
    for (let gx = 0; gx * cell < W; gx++) {
      let n = 0, forest = 0, desert = 0, best = -1, bx = 0, by = 0;
      for (let y = gy * cell; y < Math.min(H, (gy + 1) * cell); y += step) {
        for (let x = gx * cell; x < Math.min(W, (gx + 1) * cell); x += step) {
          const i = y * W + x;
          if (landDetail[i] < 128) continue;
          n++;
          if (cls[i] === C.FOREST) forest++;
          if (cls[i] === C.DESERT) desert++;
          if (inland(x, y) < Math.max(cell * 0.3, 14)) continue;
          const v = rug[i];
          const ok = (ranges[i] > 127 && v >= RUG_RANGE) || v >= RUG_ANY;
          if (ok && v > best) { best = v; bx = x; by = y; }
        }
      }
      const total = Math.ceil(cell / step) ** 2;
      if (best >= 0) {
        const size = Math.max(0, Math.min(9, Math.round(((best - RUG_RANGE) / (RUG_ANY * 1.6 - RUG_RANGE)) * 9)));
        m.push(bx, by, size);
        continue;
      }
      if (n < total * 0.85) continue;
      const jx = Math.round(gx * cell + cell * (0.25 + hash(gx * 7 + li, gy) * 0.5));
      const jy = Math.round(gy * cell + cell * (0.25 + hash(gx, gy * 13 + li) * 0.5));
      if (jy >= H || jx >= W || landDetail[jy * W + jx] < 128 || inland(jx, jy) < cell * 0.3) continue;
      if (forest >= n * 0.6) {
        const a = Math.abs(lat[jy * W + jx]);
        t.push(jx, jy, a >= 47 ? 0 : a < 18 ? 2 : 1);
      } else if (desert >= n * 0.75 && (gx + gy) % 2 === 0) {
        d.push(jx, jy);
      }
    }
  }
  console.log(`  célula ${cell}: ${m.length / 3} montanhas, ${t.length / 3} árvores, ${d.length / 2} dunas`);
  return { m, t, d };
});

const landmarks = LANDMARKS.map(([id, name, lon, la]) => {
  const [x, y] = projection([lon, la]);
  return { id, name, x: Math.round(x), y: Math.round(y) };
});
const symbols = { version: 1, cells: CELLS, levels, landmarks };
await writeFile('public/maps/symbols.json', JSON.stringify(symbols));
console.log(`ok ${OUT_DIR} (${manifest.tiles.length} blocos) e public/maps/symbols.json (${Math.round(JSON.stringify(symbols).length / 1024)} KB)`);

if (DEBUG) {
  // Visão geral com os símbolos do nível 0 marcados (para calibrar).
  const img = Buffer.from(half);
  const dot = (x, y, col) => {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const px = (x >> 1) + dx, py = (y >> 1) + dy;
      if (px < 0 || py < 0 || px >= hw || py >= hh) continue;
      const o = (py * hw + px) * 4;
      img[o] = col[0]; img[o + 1] = col[1]; img[o + 2] = col[2]; img[o + 3] = 255;
    }
  };
  const L = levels[1];
  for (let k = 0; k < L.m.length; k += 3) dot(L.m[k], L.m[k + 1], [120, 60, 20]);
  for (let k = 0; k < L.t.length; k += 3) dot(L.t[k], L.t[k + 1], [0, 70, 0]);
  for (let k = 0; k < L.d.length; k += 2) dot(L.d[k], L.d[k + 1], [200, 120, 0]);
  await sharp(img, { raw: { width: hw, height: hh, channels: 4 } }).png().toFile(path.resolve(process.env.STYLE_DEBUG_OUT ?? 'style-debug.png'));
}
