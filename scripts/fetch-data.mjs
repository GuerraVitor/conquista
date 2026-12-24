// Baixa os dados brutos do Natural Earth (domínio público) para data/raw/.
import { mkdir, writeFile, access } from 'node:fs/promises';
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
  console.log(`ok  ${f.name}`);
}
