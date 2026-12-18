// Baixa os dados brutos do Natural Earth (domínio público) para data/raw/.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const RAW = path.resolve('data/raw');

const FILES = [
  {
    name: 'ne_50m_admin_0_countries.geojson',
    url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson',
  },
  {
    // Estados/províncias de todos os países (base dos territórios)
    name: 'ne_10m_admin_1_states_provinces.geojson',
    url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson',
  },
  {
    // Cidades com população (peso econômico de cada estado/província)
    name: 'ne_10m_populated_places_simple.geojson',
    url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places_simple.geojson',
  },
  {
    // Cordilheiras e desertos (montanhas e areia do fundo ilustrado)
    name: 'ne_10m_geography_regions_polys.geojson',
    url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_geography_regions_polys.geojson',
  },
  {
    // Relevo sombreado + cobertura vegetal, 1:50m (equiretangular): base dos biomas
    name: 'NE1_50M_SR_W.zip',
    url: 'https://naciscdn.org/naturalearth/50m/raster/NE1_50M_SR_W.zip',
    unzip: true,
  },
];

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

await mkdir(RAW, { recursive: true });
for (const f of FILES) {
  const dest = path.join(RAW, f.name);
  if (await exists(dest)) { console.log(`ok  ${f.name} (já existe)`); continue; }
  console.log(`baixando ${f.url}`);
  const res = await fetch(f.url);
  if (!res.ok) throw new Error(`${f.url}: HTTP ${res.status}`);
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  if (f.unzip) {
    const outDir = path.join(RAW, path.basename(f.name, '.zip'));
    await mkdir(outDir, { recursive: true });
    execFileSync('tar', ['-xf', dest, '-C', outDir], { stdio: 'inherit' });
  }
  console.log(`ok  ${f.name}`);
}
