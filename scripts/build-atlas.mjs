// Gera public/maps/atlas.json: todos os estados/províncias do mundo (Natural
// Earth admin-1), já projetados em Equal Earth e simplificados, com os dados
// que o gerador de mapas do navegador precisa (país, continente, área, peso
// econômico, vizinhança terrestre e vizinhos por mar).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { geoArea, geoCentroid, geoContains, geoStream } from 'd3-geo';
import { topology } from 'topojson-server';
import { neighbors } from 'topojson-client';
import { presimplify, simplify } from 'topojson-simplify';
import { makeProjection } from './lib/projection.mjs';

const EARTH_KM = 6371;
const MIN_PART_KM2 = 400;       // partes (ilhas) menores somem, exceto a maior de cada unidade
const NEAR_KM = 1500;           // busca de vizinhos por mar
const NEAR_K = 8;               // quantos vizinhos por mar guardar por unidade
const SAMPLE_KM = 20;           // espaçamento das amostras de borda
const SIMPLIFY_PX2 = 2.5;       // área mínima (px²) dos vértices mantidos

const CONTINENTS = new Set(['North America', 'South America', 'Europe', 'Africa', 'Asia', 'Oceania']);

// Grafia do Brasil para nomes de países (o NAME_PT do Natural Earth é de Portugal).
const BR_NAMES = {
  'Anguilla': 'Anguila', 'Arménia': 'Armênia', 'Benim': 'Benin', 'Chéquia': 'Tchéquia',
  'Coletividade de São Bartolomeu': 'São Bartolomeu', 'Djibouti': 'Djibuti', 'Eslovénia': 'Eslovênia',
  'Estónia': 'Estônia', 'Glaciar de Siachen': 'Geleira de Siachen', 'Iémen': 'Iêmen',
  'Ilhas Caimão': 'Ilhas Cayman', 'Ilhas Feroe': 'Ilhas Faroé', 'Irão': 'Irã', 'Letónia': 'Letônia',
  'Macedónia do Norte': 'Macedônia do Norte', 'Madagáscar': 'Madagascar', 'Malawi': 'Malaui',
  'Maurícia': 'Maurício', 'Mónaco': 'Mônaco', 'Myanmar': 'Mianmar', 'Nova Caledónia': 'Nova Caledônia',
  'Polónia': 'Polônia', 'Quénia': 'Quênia', 'República da Irlanda': 'Irlanda', 'Roménia': 'Romênia',
  'Sara Ocidental': 'Saara Ocidental', 'Turks e Caicos': 'Ilhas Turcas e Caicos', 'Vietname': 'Vietnã',
  'Territórios australianos do Oceano Índico': 'Territórios Australianos do Oceano Índico',
};
const NAME_BY_A3 = { SXM: 'Sint Maarten' };

// Nomes de partes de países separadas do território principal, por país|continente.
const PART_NAMES = { 'ESP|Africa': 'Canárias', 'PRT|Africa': 'Madeira', 'USA|Oceania': 'Havaí' };

// Regiões usadas como "continentes" quando o mapa é de um país só.
const BRAZIL_REGIONS = {
  Norte: ['AC', 'AP', 'AM', 'PA', 'RO', 'RR', 'TO'],
  Nordeste: ['AL', 'BA', 'CE', 'MA', 'PB', 'PE', 'PI', 'RN', 'SE'],
  'Centro-Oeste': ['DF', 'GO', 'MT', 'MS'],
  Sudeste: ['ES', 'MG', 'RJ', 'SP'],
  Sul: ['PR', 'RS', 'SC'],
};
const REGION_PT = {
  West: 'Oeste', Midwest: 'Meio-Oeste', South: 'Sul', Northeast: 'Nordeste',
  'Northwest China': 'Noroeste', 'Southwest China': 'Sudoeste', 'North China': 'Norte', 'Northeast China': 'Nordeste',
  'South Central China': 'Centro-Sul', 'East China': 'Leste', East: 'Leste', Central: 'Centro', North: 'Norte',
  'Western Canada': 'Oeste', 'Eastern Canada': 'Leste', 'Northern Canada': 'Norte',
  Siberian: 'Sibéria', Northwestern: 'Noroeste', Volga: 'Volga', 'Far Eastern': 'Extremo Oriente', Urals: 'Urais',
};
// Grafia do Brasil para nomes de estados/províncias.
const UNIT_BR = {
  'Nova Iorque': 'Nova York', 'Nova Jérsia': 'Nova Jersey', 'Córdova': 'Córdoba',
  'Parque Nacional do Nordeste da Gronelândia': 'Nordeste da Groenlândia',
  'Moscovo': 'Moscou', 'Oblast de Moscovo': 'Oblast de Moscou', 'Chechénia': 'Chechênia', 'Iucatão': 'Iucatã',
};

const readJson = async (f) => JSON.parse(await readFile(path.resolve('data/raw', f), 'utf8'));
const admin0 = await readJson('ne_50m_admin_0_countries.geojson');
const admin1 = await readJson('ne_10m_admin_1_states_provinces.geojson');
const cities = await readJson('ne_10m_populated_places_simple.geojson');

// ---- Países ------------------------------------------------------------------
const countries = {};
for (const f of admin0.features) {
  const p = f.properties;
  if (!CONTINENTS.has(p.CONTINENT)) continue;
  const raw = p.NAME_PT || p.NAME;
  countries[p.ADM0_A3] = {
    name: NAME_BY_A3[p.ADM0_A3] ?? BR_NAMES[raw] ?? raw,
    continent: p.CONTINENT,
    subregion: p.SUBREGION,
    gdp: Math.max(0, p.GDP_MD ?? 0),
  };
}

// ---- Unidades (estados/províncias) ------------------------------------------
const { projection, width, height } = makeProjection();
const brRegionOf = {};
for (const [region, codes] of Object.entries(BRAZIL_REGIONS)) for (const c of codes) brRegionOf[`BR-${c}`] = region;

function projectPolygon(coords) {
  const rings = [];
  let ring = null;
  const stream = projection.stream({
    point(x, y) { if (ring) ring.push([Math.round(x * 100) / 100, Math.round(y * 100) / 100]); },
    lineStart() { ring = []; },
    lineEnd() { if (ring && ring.length >= 3) { ring.push(ring[0]); rings.push(ring); } ring = null; },
    polygonStart() {},
    polygonEnd() {},
    sphere() {},
  });
  geoStream({ type: 'Polygon', coordinates: coords }, stream);
  // Na projeção (y para baixo), contornos têm área com sinal positivo e buracos negativo.
  const outers = rings.filter((r) => signedArea(r) > 0).map((r) => [r]);
  for (const hole of rings.filter((r) => signedArea(r) < 0)) {
    const host = outers.find((p) => pointInRing(hole[0], p[0])) ?? outers[0];
    if (host) host.push(hole);
  }
  return outers;
}

function signedArea(r) {
  let a = 0;
  for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return a / 2;
}

function pointInRing([x, y], r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Nome em português do Brasil. */
function unitName(p) {
  const n = rawUnitName(p);
  return (UNIT_BR[n] ?? n).replace('Gronelândia', 'Groenlândia');
}
/** Nome em português; o name_pt às vezes vem cortado ("Federal", "de Salamat"). */
function rawUnitName(p) {
  const pt = (p.name_pt || '').trim();
  const en = (p.name || '').trim();
  if (!pt) return en || countries[p.adm0_a3]?.name || '?';
  if (/^[a-zà-ú]/.test(pt)) return en || pt;
  if (en.length > pt.length && en.endsWith(` ${pt}`)) return en.replace(/^District/, 'Distrito');
  return pt;
}

const units = [];
let skipped = 0;
for (const f of admin1.features) {
  const p = f.properties;
  const country = countries[p.adm0_a3];
  if (!country || !f.geometry) { skipped++; continue; }
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const parts = polys.map((c) => ({ c, area: geoArea({ type: 'Polygon', coordinates: c }) * EARTH_KM ** 2 }));
  const maxArea = Math.max(...parts.map((x) => x.area));
  const kept = parts.filter((x) => x.area === maxArea || x.area >= MIN_PART_KM2);
  const projected = kept.flatMap((x) => projectPolygon(x.c));
  if (projected.length === 0) { skipped++; continue; }
  const lonlat = { type: 'MultiPolygon', coordinates: kept.map((x) => x.c) };
  units.push({
    id: units.length,
    name: unitName(p),
    a3: p.adm0_a3,
    area: Math.round(kept.reduce((a, x) => a + x.area, 0)),
    region: p.adm0_a3 === 'BRA' ? brRegionOf[p.iso_3166_2] ?? '' : REGION_PT[p.region] ?? p.region ?? '',
    alt: [p.name_en, p.name, p.name_alt].map((s) => (s || '').trim()).filter(Boolean),
    lonlat,
    projected: { type: 'MultiPolygon', coordinates: projected },
    centroid: geoCentroid(lonlat),
  });
}
console.log(`${units.length} unidades (${skipped} ignoradas)`);
// Nomes repetidos dentro de um país (ex.: os dois "Altai" da Rússia): a maior
// unidade fica com o nome em português; as outras usam o primeiro nome
// alternativo que as distinga (inglês, local, alternativo).
{
  const seen = new Map();
  for (const u of units) seen.set(`${u.a3}|${u.name}`, [...(seen.get(`${u.a3}|${u.name}`) ?? []), u]);
  for (const list of seen.values()) {
    if (list.length < 2) continue;
    const [, ...rest] = list.slice().sort((a, b) => b.area - a.area);
    for (let k = 0; k < 3; k++) {
      const names = rest.map((u) => u.alt[k]);
      if (names.every((n) => n && n !== list[0].name) && new Set(names).size === rest.length) { rest.forEach((u, i) => (u.name = names[i])); break; }
    }
  }
}

// ---- Topologia projetada, simplificada ---------------------------------------
let topo = topology({ units: { type: 'GeometryCollection', geometries: units.map((u) => ({ ...u.projected })) } }, 2e4);
topo = simplify(presimplify(topo), SIMPLIFY_PX2);
// (partes de uma mesma unidade que se tocam aparecem como "vizinhas de si mesmas")
const land = neighbors(topo.objects.units.geometries).map((l, i) => l.filter((n) => n !== i));

// ---- Vizinhos por mar (distância esférica entre bordas) ----------------------
function samples(u) {
  const out = [];
  for (const poly of u.lonlat.coordinates) {
    for (const ring of poly) {
      let last = null;
      for (const [lon, lat] of ring) {
        const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180;
        const v = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
        if (!last || chordKm(last, v) >= SAMPLE_KM) { out.push(v); last = v; }
      }
    }
  }
  return out;
}
function chordKm(a, b) {
  const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(dx * dx + dy * dy + dz * dz) / 2));
}
const toVec = ([lon, lat]) => {
  const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180;
  return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
};
for (const u of units) {
  u.samples = samples(u);
  u.cvec = toVec(u.centroid);
  u.radius = Math.max(0, ...u.samples.map((s) => chordKm(u.cvec, s)));
}
const near = units.map(() => []);
for (let i = 0; i < units.length; i++) {
  const A = units[i];
  const landSet = new Set(land[i]);
  for (let j = i + 1; j < units.length; j++) {
    if (landSet.has(j)) continue;
    const B = units[j];
    if (chordKm(A.cvec, B.cvec) - A.radius - B.radius > NEAR_KM) continue;
    let d = Infinity;
    for (const a of A.samples) for (const b of B.samples) { const x = chordKm(a, b); if (x < d) d = x; }
    if (d <= NEAR_KM) { near[i].push([j, Math.round(d)]); near[j].push([i, Math.round(d)]); }
  }
  if (i % 500 === 0) console.log(`  vizinhos por mar: ${i}/${units.length}`);
}
for (const list of near) list.sort((a, b) => a[1] - b[1]);
const nearFull = near.map((l) => l.slice());
// Guarda os K mais próximos, mais os 3 mais próximos do mesmo país e os 4 de
// outros países (senão um arquipélago só "vê" as próprias ilhas).
near.forEach((list, i) => {
  const same = list.filter(([n]) => units[n].a3 === units[i].a3).slice(0, 3);
  const other = list.filter(([n]) => units[n].a3 !== units[i].a3).slice(0, 4);
  const keep = new Map([...list.slice(0, NEAR_K), ...same, ...other].map(([n, d]) => [n, d]));
  near[i] = [...keep].sort((a, b) => a[1] - b[1]);
});

// ---- Continente geográfico de cada unidade -----------------------------------
// Pedaços de um país longe do território principal (ex.: Guiana Francesa)
// herdam o continente/sub-região do vizinho estrangeiro mais próximo.
const byCountry = new Map();
for (const u of units) byCountry.set(u.a3, [...(byCountry.get(u.a3) ?? []), u.id]);
for (const [a3, ids] of byCountry) {
  // Componentes do país ligados por terra ou mar a até 300 km.
  const comp = new Map();
  let c = 0;
  for (const s of ids) {
    if (comp.has(s)) continue;
    const stack = [s];
    comp.set(s, c);
    while (stack.length) {
      const x = stack.pop();
      const nb = [...land[x], ...nearFull[x].filter(([, d]) => d <= 300).map(([n]) => n)];
      for (const n of nb) if (units[n].a3 === a3 && !comp.has(n)) { comp.set(n, c); stack.push(n); }
    }
    c++;
  }
  const areaBy = new Map();
  for (const id of ids) areaBy.set(comp.get(id), (areaBy.get(comp.get(id)) ?? 0) + units[id].area);
  const main = [...areaBy].sort((a, b) => b[1] - a[1])[0][0];
  // Nome de cada parte separada: a maior unidade dela (ex.: "Alasca").
  const partName = new Map();
  for (const id of ids) {
    const k = comp.get(id);
    const cur = partName.get(k);
    if (!cur || units[id].area > cur.area) partName.set(k, units[id]);
  }
  // Continente de cada parte: o do vizinho estrangeiro mais próximo, a não ser que
  // haja um vizinho do continente de origem quase tão perto (ex.: Sardenha–Córsega).
  const home = countries[a3].continent;
  const partCont = new Map();
  for (const [k] of areaBy) {
    if (k === main) continue;
    const foreign = ids.filter((id) => comp.get(id) === k)
      .flatMap((id) => [...land[id].map((n) => [n, 0]), ...nearFull[id]])
      .filter(([n]) => units[n].a3 !== a3)
      .sort((x, y) => x[1] - y[1]);
    if (!foreign.length) continue;
    const [nearest, dist] = foreign[0];
    const homeNear = foreign.some(([n, d]) => countries[units[n].a3].continent === home && d <= dist * 1.5 + 50);
    if (!homeNear) partCont.set(k, countries[units[nearest].a3]);
  }
  for (const id of ids) {
    const u = units[id];
    const k = comp.get(id);
    u.continent = home;
    u.subregion = countries[a3].subregion;
    u.part = '';
    u.detached = k !== main;
    if (k === main) continue;
    const fc = partCont.get(k);
    if (fc) { u.continent = fc.continent; u.subregion = fc.subregion; }
    // Partes grandes no mesmo continente (ex.: Malásia peninsular) contam como principal.
    else if (areaBy.get(k) >= areaBy.get(main) * 0.25) { u.detached = false; continue; }
    u.part = PART_NAMES[`${a3}|${u.continent}`] ?? partName.get(k).name;
  }
}
// A Rússia a leste dos Urais é Ásia (Sibéria).
for (const u of units) {
  if (u.a3 === 'RUS' && u.part === '' && (u.centroid[0] > 59 || u.centroid[0] < -160)) {
    u.continent = 'Asia';
    u.subregion = 'Northern Asia';
    u.part = 'Sibéria';
  }
}

// ---- Peso econômico: PIB do país repartido pela população das cidades -------
const unitsOf = new Map();
for (const u of units) unitsOf.set(u.a3, [...(unitsOf.get(u.a3) ?? []), u]);
const cityPop = new Map(units.map((u) => [u.id, 0]));
for (const f of cities.features) {
  const p = f.properties;
  const cands = unitsOf.get(p.adm0_a3) ?? unitsOf.get(p.sov_a3);
  if (!cands) continue;
  const pt = [p.longitude, p.latitude];
  let host = cands.find((u) => geoContains(u.lonlat, pt));
  if (!host) {
    const v = toVec(pt);
    host = cands.reduce((a, b) => (chordKm(a.cvec, v) <= chordKm(b.cvec, v) ? a : b));
  }
  cityPop.set(host.id, cityPop.get(host.id) + (p.pop_max ?? 0));
}
for (const [a3, list] of unitsOf) {
  const totalPop = list.reduce((a, u) => a + cityPop.get(u.id), 0);
  const totalArea = list.reduce((a, u) => a + u.area, 0);
  for (const u of list) {
    const share = totalPop > 0 ? cityPop.get(u.id) / totalPop : u.area / totalArea;
    u.weight = Math.round(countries[a3].gdp * share);
  }
}

// ---- Saída -------------------------------------------------------------------
const out = {
  version: 1,
  width,
  height,
  countries: Object.fromEntries(Object.entries(countries).map(([a3, c]) => [a3, { name: c.name, continent: c.continent, subregion: c.subregion }])),
  units: units.map((u) => ({ name: u.name, a3: u.a3, area: u.area, weight: u.weight, region: u.region, continent: u.continent, subregion: u.subregion, part: u.part, ...(u.detached ? { detached: true } : {}) })),
  land,
  near,
  topology: topo,
};
await mkdir('public/maps', { recursive: true });
const file = path.resolve('public/maps/atlas.json');
await writeFile(file, JSON.stringify(out));
const kb = Math.round(JSON.stringify(out).length / 1024);
console.log(`ok public/maps/atlas.json: ${units.length} unidades, ${kb} KB`);
