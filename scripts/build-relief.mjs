// Reprojeta o raster Natural Earth (relevo + vegetação) de equiretangular para
// Equal Earth. Gera:
//   public/maps/relief/world.webp        visão geral (metade da resolução)
//   public/maps/relief/t_<lin>_<col>.webp blocos em resolução cheia, para recortes
//   public/maps/relief/relief.json        lista de blocos e posições
import { fromFile } from 'geotiff';
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { makeProjection } from './lib/projection.mjs';

const SRC = path.resolve('data/raw/NE1_50M_SR_W/NE1_50M_SR_W/NE1_50M_SR_W.tif');
const OUT_DIR = path.resolve('public/maps/relief');
const TILE = 2048;

const tiff = await fromFile(SRC);
const image = await tiff.getImage();
const sw = image.getWidth();
const sh = image.getHeight();
console.log(`fonte ${sw}x${sh}, lendo bandas...`);
const src = await image.readRasters({ interleave: true }); // RGB intercalado

const { projection, width, height } = makeProjection();
console.log(`saída ${width}x${height}`);
const out = Buffer.alloc(width * height * 4);

// Leve ajuste de saturação/contraste para o visual "arcade".
const SAT = 1.25;
const CONTRAST = 1.08;

for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 4;
    const ll = projection.invert([x + 0.5, y + 0.5]);
    if (!ll) continue;
    // Rejeita pontos fora da elipse do mundo (invert não garante isso).
    const back = projection(ll);
    if (!back || Math.abs(back[0] - x - 0.5) > 0.5 || Math.abs(back[1] - y - 0.5) > 0.5) continue;
    const fx = ((ll[0] + 180) / 360) * sw - 0.5;
    const fy = ((90 - ll[1]) / 180) * sh - 0.5;
    const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx)));
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy)));
    const x1 = Math.min(sw - 1, x0 + 1);
    const y1 = Math.min(sh - 1, y0 + 1);
    const tx = Math.min(1, Math.max(0, fx - x0));
    const ty = Math.min(1, Math.max(0, fy - y0));
    const rgb = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const a = src[(y0 * sw + x0) * 3 + c];
      const b = src[(y0 * sw + x1) * 3 + c];
      const d = src[(y1 * sw + x0) * 3 + c];
      const e = src[(y1 * sw + x1) * 3 + c];
      rgb[c] = (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty;
    }
    const gray = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
    for (let c = 0; c < 3; c++) {
      let v = gray + (rgb[c] - gray) * SAT;
      v = (v - 128) * CONTRAST + 128;
      out[o + c] = Math.max(0, Math.min(255, Math.round(v)));
    }
    out[o + 3] = 255;
  }
  if (y % 500 === 0) console.log(`  linha ${y}/${height}`);
}

await mkdir(OUT_DIR, { recursive: true });
const raw = { raw: { width, height, channels: 4 } };
const manifest = { width, height, world: 'world.webp', tiles: [] };

await sharp(out, raw).resize(Math.round(width / 2)).webp({ quality: 82 }).toFile(path.join(OUT_DIR, 'world.webp'));
for (let ty = 0; ty * TILE < height; ty++) {
  for (let tx = 0; tx * TILE < width; tx++) {
    const left = tx * TILE, top = ty * TILE;
    const w = Math.min(TILE, width - left), h = Math.min(TILE, height - top);
    const file = `t_${ty}_${tx}.webp`;
    await sharp(out, raw).extract({ left, top, width: w, height: h }).webp({ quality: 80 }).toFile(path.join(OUT_DIR, file));
    manifest.tiles.push({ file, x: left, y: top, w, h });
  }
}
await writeFile(path.join(OUT_DIR, 'relief.json'), JSON.stringify(manifest, null, 1));
console.log(`ok ${OUT_DIR}: visão geral + ${manifest.tiles.length} blocos`);
