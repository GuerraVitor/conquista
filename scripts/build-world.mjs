// Gera public/maps/world.json: territórios do mapa-múndi a partir dos países do
// Natural Earth, juntando os menores até chegar ao número alvo de territórios.
//
// Uso: node scripts/build-world.mjs [alvo=48]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { geoArea, geoCentroid, geoDistance, geoPath, geoStream } from 'd3-geo';
import { topology } from 'topojson-server';
import { merge, neighbors } from 'topojson-client';
import { makeProjection } from './lib/projection.mjs';

const TARGET = Number(process.argv[2] ?? 48);
const EARTH_KM = 6371;
const MIN_PART_KM2 = 2500;      // partes de país menores que isso somem (ilhotas)
const SEARCH_KM = 1500;         // distância máxima para juntar ilhas a algo
const SEA_ROUTE_KM = 500;       // distância máxima para uma rota marítima
const SAMPLE_KM = 25;           // espaçamento das amostras de borda

const GROUP_NAMES = {
  'North America': 'América do Norte',
  'South America': 'América do Sul',
  Europe: 'Europa',
  Africa: 'África',
  Asia: 'Ásia',
  Oceania: 'Oceania',
};

// Nomes para pedaços de países que ficam separados do território principal.
const FRAGMENT_NAMES = [
  { a3: 'USA', test: ([lon, lat]) => lon < -130 && lat > 50, name: 'Alasca' },
  { a3: 'FRA', test: ([lon, lat]) => lon < -40 && lat < 10, name: 'Guiana Francesa' },
  { a3: 'IDN', test: ([lon]) => lon > 130, name: 'Papua Ocidental' },
  { a3: 'FRA', test: ([lon, lat]) => lon > 50 && lon < 60 && lat < -15, name: 'Reunião' },
];

// Nomes que o Natural Earth repete para países diferentes (por código ADM0_A3).
const NAME_BY_A3 = { SXM: 'Sint Maarten' };

// O NAME_PT do Natural Earth usa a grafia de Portugal; aqui vai a do Brasil.
const BR_NAMES = {
  'Anguilla': 'Anguila',
  'Arménia': 'Armênia',
  'Benim': 'Benin',
  'Chéquia': 'Tchéquia',
  'Coletividade de São Bartolomeu': 'São Bartolomeu',
  'Djibouti': 'Djibuti',
  'Eslovénia': 'Eslovênia',
  'Estónia': 'Estônia',
  'Glaciar de Siachen': 'Geleira de Siachen',
  'Iémen': 'Iêmen',
  'Ilhas Caimão': 'Ilhas Cayman',
  'Ilhas Feroe': 'Ilhas Faroé',
  'Irão': 'Irã',
  'Letónia': 'Letônia',
  'Macedónia do Norte': 'Macedônia do Norte',
  'Madagáscar': 'Madagascar',
  'Malawi': 'Malaui',
  'Maurícia': 'Maurício',
  'Mónaco': 'Mônaco',
  'Myanmar': 'Mianmar',
  'Nova Caledónia': 'Nova Caledônia',
  'Polónia': 'Polônia',
  'Quénia': 'Quênia',
  'República da Irlanda': 'Irlanda',
  'Roménia': 'Romênia',
  'Sara Ocidental': 'Saara Ocidental',
  'Territórios australianos do Oceano Índico': 'Territórios Australianos do Oceano Índico',
  'Turks e Caicos': 'Ilhas Turcas e Caicos',
  'Vietname': 'Vietnã',
};
const brName = (name) => BR_NAMES[name] ?? name;

const fragmentName = (p) => FRAGMENT_NAMES.find((f) => f.a3 === p.a3 && f.test(p.centroid))?.name;

const raw = JSON.parse(await readFile('data/raw/ne_50m_admin_0_countries.geojson', 'utf8'));

// 1) Explode países em partes (polígonos) ------------------------------------
const parts = [];
for (const f of raw.features) {
  const p = f.properties;
  if (!GROUP_NAMES[p.CONTINENT]) continue; // fora: Antártida, ilhas oceânicas
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const items = polys.map((coords) => {
    const geom = { type: 'Polygon', coordinates: coords };
    return { geom, area: geoArea(geom) * EARTH_KM ** 2 };
  });
  const mainArea = Math.max(...items.map((i) => i.area));
  for (const it of items) {
    const isMain = it.area === mainArea;
    if (!isMain && it.area < MIN_PART_KM2) continue;
    parts.push({
      id: parts.length,
      a3: p.ADM0_A3,
      name: NAME_BY_A3[p.ADM0_A3] ?? brName(p.NAME_PT || p.NAME),
      continent: p.CONTINENT,
      subregion: p.SUBREGION,
      isMain,
      area: it.area,
      geom: it.geom,
      centroid: geoCentroid(it.geom),
    });
  }
}
console.log(`${parts.length} partes`);

// 2) Topologia e vizinhança terrestre ---------------------------------------
const fc = {
  type: 'FeatureCollection',
  features: parts.map((p) => ({ type: 'Feature', id: p.id, geometry: p.geom, properties: {} })),
};
const topo = topology({ parts: fc }, 1e6);
const geoms = topo.objects.parts.geometries;
const landNb = neighbors(geoms); // índice -> índices

// 3) Amostras de borda e distâncias entre partes ---------------------------
function samplePoints(geom) {
  const out = [];
  for (const ring of geom.coordinates) {
    let last = null;
    for (const pt of ring) {
      if (!last || geoDistance(last, pt) * EARTH_KM >= SAMPLE_KM) { out.push(pt); last = pt; }
    }
  }
  return out;
}
for (const p of parts) {
  p.samples = samplePoints(p.geom);
  p.radius = Math.max(0, ...p.samples.map((s) => geoDistance(p.centroid, s) * EARTH_KM));
}

const pairKey = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);
const partDist = new Map(); // "a,b" -> { d, pa, pb }
for (let i = 0; i < parts.length; i++) {
  for (let j = i + 1; j < parts.length; j++) {
    const A = parts[i], B = parts[j];
    const lb = geoDistance(A.centroid, B.centroid) * EARTH_KM - A.radius - B.radius;
    if (lb > SEARCH_KM) continue;
    let best = { d: Infinity };
    for (const sa of A.samples) {
      for (const sb of B.samples) {
        const d = geoDistance(sa, sb) * EARTH_KM;
        if (d < best.d) best = { d, pa: sa, pb: sb };
      }
    }
    if (best.d <= SEARCH_KM) partDist.set(pairKey(i, j), best);
  }
}
console.log(`${partDist.size} pares próximos`);

// 4) Grupo (continente) de cada parte ---------------------------------------
// Partes não principais (ex.: Guiana Francesa) herdam o continente da parte
// principal de outro país mais próxima.
for (const p of parts) {
  p.group = p.continent;
  if (p.isMain) continue;
  let best = null;
  for (const q of parts) {
    if (!q.isMain || q.a3 === p.a3) continue;
    const e = landNb[p.id].includes(q.id) ? { d: 0 } : partDist.get(pairKey(p.id, q.id));
    if (e && (!best || e.d < best.d)) best = { d: e.d, group: q.continent };
  }
  if (best) p.group = best.group;
}

// 5) Unidades e fusão gulosa --------------------------------------------------
const units = new Map();
for (const p of parts) {
  units.set(p.id, {
    id: p.id,
    parts: [p.id],
    area: p.area,
    group: p.group,
    a3: p.a3,
    subregion: p.subregion,
    land: new Set(landNb[p.id]),
    sea: new Map(), // unitId -> distância
  });
}
for (const [k, v] of partDist) {
  const [a, b] = k.split(',').map(Number);
  if (units.get(a).land.has(b)) continue;
  units.get(a).sea.set(b, v.d);
  units.get(b).sea.set(a, v.d);
}

function mergeInto(target, src) {
  target.parts.push(...src.parts);
  if (src.area > target.area) { target.a3 = src.a3; target.subregion = src.subregion; }
  target.area += src.area;
  for (const n of src.land) if (n !== target.id) { target.land.add(n); const u = units.get(n); u.land.delete(src.id); u.land.add(target.id); }
  for (const [n, d] of src.sea) {
    if (n === target.id) continue;
    const u = units.get(n);
    u.sea.delete(src.id);
    const cur = target.sea.get(n);
    if (cur === undefined || d < cur) { target.sea.set(n, d); u.sea.set(target.id, Math.min(d, u.sea.get(target.id) ?? Infinity)); }
  }
  target.land.delete(src.id);
  target.sea.delete(src.id);
  for (const n of target.land) { target.sea.delete(n); units.get(n).sea.delete(target.id); }
  units.delete(src.id);
}

function removeUnit(u) {
  for (const n of u.land) units.get(n).land.delete(u.id);
  for (const n of u.sea.keys()) units.get(n).sea.delete(u.id);
  units.delete(u.id);
}

// Primeiro, pedaços do mesmo país e continente se reúnem (ex.: ilhas do Canadá),
// exceto fragmentos com nome próprio (Alasca...).
for (let changed = true; changed; ) {
  changed = false;
  for (const u of units.values()) {
    const ps = u.parts.map((i) => parts[i]);
    if (ps.some((p) => p.isMain || fragmentName(p))) continue;
    const near = [...u.land].map((n) => [n, 0]).concat([...u.sea]);
    const best = near
      .map(([n, d]) => ({ v: units.get(n), d }))
      .filter(({ v }) => v.a3 === u.a3 && v.group === u.group)
      .sort((x, y) => x.d - y.d)[0];
    if (best) { mergeInto(best.v, u); changed = true; break; }
  }
}

// Cota de territórios por continente: proporcional a sqrt(área × nº de países),
// para que nem continentes grandes e vazios nem os fragmentados dominem.
const quota = new Map();
{
  const stats = new Map();
  for (const p of parts) {
    const s = stats.get(p.group) ?? { area: 0, countries: new Set() };
    s.area += p.area;
    s.countries.add(p.a3);
    stats.set(p.group, s);
  }
  const weights = [...stats].map(([g, s]) => [g, Math.sqrt(s.area * s.countries.size)]);
  const total = weights.reduce((a, [, w]) => a + w, 0);
  const raw = weights.map(([g, w]) => ({ g, exact: (w / total) * TARGET }));
  for (const r of raw) quota.set(r.g, Math.max(2, Math.floor(r.exact)));
  let left = TARGET - [...quota.values()].reduce((a, b) => a + b, 0);
  raw.sort((a, b) => (b.exact % 1) - (a.exact % 1));
  for (const r of raw) if (left-- > 0) quota.set(r.g, quota.get(r.g) + 1);
  console.log('cotas:', Object.fromEntries(quota));
}
const countIn = (g) => { let n = 0; for (const u of units.values()) if (u.group === g) n++; return n; };

while (units.size > TARGET) {
  // Continente mais acima da cota.
  let worstGroup = null, worstRatio = -Infinity;
  for (const g of quota.keys()) {
    const r = countIn(g) / quota.get(g);
    if (r > worstRatio) { worstRatio = r; worstGroup = g; }
  }
  let smallest = null;
  for (const u of units.values()) if (u.group === worstGroup && (!smallest || u.area < smallest.area)) smallest = u;
  const cands = [];
  for (const n of smallest.land) cands.push({ u: units.get(n), land: true, d: 0 });
  for (const [n, d] of smallest.sea) cands.push({ u: units.get(n), land: false, d });
  if (cands.length === 0) { removeUnit(smallest); continue; }
  const score = (c) =>
    (c.u.a3 === smallest.a3 ? 0 : 1e9) +
    (c.u.group === smallest.group ? 0 : 1e8) +
    (c.u.subregion === smallest.subregion ? 0 : 1e7) +
    (c.land ? 0 : 1e6 + c.d * 1e2) +
    c.u.area / 1e3;
  cands.sort((x, y) => score(x) - score(y));
  mergeInto(cands[0].u, smallest);
}
console.log(`${units.size} territórios`);

// 6) Geometria projetada ----------------------------------------------------
const { projection, width, height } = makeProjection();
const path2d = geoPath(projection);

function projectRings(geometry) {
  const rings = [];
  let ring = null;
  const stream = projection.stream({
    point(x, y) { if (ring) { const n = ring.length; if (n < 2 || Math.hypot(ring[n - 2] - x, ring[n - 1] - y) >= 0.75) ring.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10); } },
    lineStart() { ring = []; },
    lineEnd() { if (ring && ring.length >= 6) rings.push(ring); ring = null; },
    polygonStart() {},
    polygonEnd() {},
    sphere() {},
  });
  // O stream da projeção já recorta a geometria no antimeridiano.
  geoStream(geometry, stream);
  return rings;
}

function ringArea(r) {
  let s = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += (r[j] + r[i]) * (r[j + 1] - r[i + 1]);
  return Math.abs(s / 2);
}
function pointInRing(x, y, r) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function toPolys(rings) {
  const sorted = rings.map((r) => ({ r, a: ringArea(r) })).sort((p, q) => q.a - p.a);
  const polys = [];
  for (const { r } of sorted) {
    const host = polys.find((p) => pointInRing(r[0], r[1], p.outer));
    if (host) host.holes.push(r);
    else polys.push({ outer: r, holes: [] });
  }
  return polys;
}

const territories = [];
const unitToTerritory = new Map();
for (const u of units.values()) {
  const memberParts = u.parts.map((i) => parts[i]);
  const geometry = merge(topo, u.parts.map((i) => geoms[i]));
  const polys = toPolys(projectRings(geometry));
  if (polys.length === 0) continue;
  // Países do território, do maior para o menor (somando todas as partes de cada um).
  const byCountry = new Map();
  for (const p of memberParts) {
    const c = byCountry.get(p.a3) ?? { name: p.name, area: 0, parts: [] };
    c.area += p.area;
    c.parts.push(p);
    byCountry.set(p.a3, c);
  }
  // País presente só por um fragmento (ex.: Alasca, Guiana Francesa) leva o nome do fragmento.
  for (const c of byCountry.values()) {
    if (c.parts.some((p) => p.isMain)) continue;
    const biggestPart = c.parts.reduce((a, b) => (b.area > a.area ? b : a));
    c.name = fragmentName(biggestPart) ?? `${c.name} (ilhas)`;
  }
  const ranked = [...byCountry.values()].sort((a, b) => b.area - a.area);
  const countries = ranked.map((c) => c.name);
  // Nome do território: o maior país.
  const name = ranked[0].name;
  // Rótulo: centróide do maior polígono.
  const largestPoly = geometry.coordinates
    .map((c) => ({ type: 'Polygon', coordinates: c }))
    .reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a));
  const label = path2d.centroid(largestPoly).map((v) => Math.round(v));
  const id = territories.length;
  unitToTerritory.set(u.id, id);
  territories.push({ id, name, group: u.group, countries, areaKm2: Math.round(u.area), label, polys });
}

const dupNames = territories.map((t) => t.name).filter((n, i, all) => all.indexOf(n) !== i);
if (dupNames.length) console.warn(`aviso: nomes repetidos: ${dupNames.join(', ')}`);

// 7) Ligações (terra e mar) ---------------------------------------------------
const links = [];
const linkSet = new Set();
function addLink(a, b, type, pts) {
  const k = pairKey(a, b);
  if (a === b || linkSet.has(k)) return;
  linkSet.add(k);
  const link = { a, b, type };
  if (pts) {
    const pa = projection(pts[0]).map((v) => Math.round(v));
    const pb = projection(pts[1]).map((v) => Math.round(v));
    link.pts = [pa, pb];
    if (Math.abs(pa[0] - pb[0]) > width / 2) link.wrap = true;
  }
  links.push(link);
}
const partUnit = new Map();
for (const u of units.values()) for (const p of u.parts) partUnit.set(p, u.id);
for (let i = 0; i < parts.length; i++) {
  const ti = unitToTerritory.get(partUnit.get(i));
  if (ti === undefined) continue;
  for (const j of landNb[i]) {
    const tj = unitToTerritory.get(partUnit.get(j));
    if (tj !== undefined && ti !== tj) addLink(ti, tj, 'land');
  }
}
// Mar: menor distância entre partes de territórios diferentes.
const seaBest = new Map();
for (const [k, v] of partDist) {
  const [i, j] = k.split(',').map(Number);
  const ti = unitToTerritory.get(partUnit.get(i));
  const tj = unitToTerritory.get(partUnit.get(j));
  if (ti === undefined || tj === undefined || ti === tj) continue;
  const tk = pairKey(ti, tj);
  const cur = seaBest.get(tk);
  if (!cur || v.d < cur.d) seaBest.set(tk, { ...v, ti, tj, i });
}
const seaSorted = [...seaBest.values()].sort((a, b) => a.d - b.d);
for (const s of seaSorted) {
  if (s.d > SEA_ROUTE_KM) break;
  // pa pertence à parte i
  const ti = unitToTerritory.get(partUnit.get(s.i));
  const other = ti === s.ti ? s.tj : s.ti;
  addLink(ti, other, 'sea', [s.pa, s.pb]);
}

// Garante que o grafo é conexo, ligando componentes pela rota mais curta.
function components() {
  const adj = territories.map(() => []);
  for (const l of links) { adj[l.a].push(l.b); adj[l.b].push(l.a); }
  const comp = new Array(territories.length).fill(-1);
  let c = 0;
  for (let s = 0; s < territories.length; s++) {
    if (comp[s] !== -1) continue;
    const stack = [s]; comp[s] = c;
    while (stack.length) { const x = stack.pop(); for (const y of adj[x]) if (comp[y] === -1) { comp[y] = c; stack.push(y); } }
    c++;
  }
  return { comp, count: c };
}
for (;;) {
  const { comp, count } = components();
  if (count <= 1) break;
  const bridge = seaSorted.find((s) => comp[s.ti] !== comp[s.tj]);
  if (!bridge) { console.warn('aviso: grafo desconexo e sem rota possível'); break; }
  const ti = unitToTerritory.get(partUnit.get(bridge.i));
  addLink(ti, ti === bridge.ti ? bridge.tj : bridge.ti, 'sea', [bridge.pa, bridge.pb]);
}

// 8) Grupos ------------------------------------------------------------------
const groups = Object.entries(GROUP_NAMES)
  .map(([id, name]) => ({ id, name, territories: territories.filter((t) => t.group === id).map((t) => t.id) }))
  .filter((g) => g.territories.length > 0);

// Contorno externo e posição do rótulo de cada grupo (camada "Mostrar bônus").
const territoryUnit = new Map([...unitToTerritory].map(([u, t]) => [t, u]));
for (const g of groups) {
  const partIds = g.territories.flatMap((t) => units.get(territoryUnit.get(t)).parts);
  const geometry = merge(topo, partIds.map((i) => geoms[i]));
  g.outline = toPolys(projectRings(geometry)).map((p) => p.outer);
  const largest = geometry.coordinates
    .map((c) => ({ type: 'Polygon', coordinates: c }))
    .reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a));
  g.label = path2d.centroid(largest).map((v) => Math.round(v));
}

// 9) Territórios especiais ----------------------------------------------------
// Polos econômicos: os territórios de maior PIB de cada continente (~25% do
// total, ao menos 1 por continente). A renda (1 a 3 moedas por turno) segue o
// ranking global de PIB entre os escolhidos.
const SPECIAL_SHARE = 0.25;
const gdpOf = new Map(raw.features.map((f) => [f.properties.ADM0_A3, Math.max(0, f.properties.GDP_MD ?? 0)]));
for (const t of territories) {
  const u = units.get(territoryUnit.get(t.id));
  const a3s = new Set(u.parts.map((i) => parts[i]).filter((p) => p.isMain).map((p) => p.a3));
  t.gdp = [...a3s].reduce((sum, a3) => sum + (gdpOf.get(a3) ?? 0), 0);
  t.income = 0;
}
const specials = [];
for (const g of groups) {
  const want = Math.max(1, Math.round(g.territories.length * SPECIAL_SHARE));
  const ranked = g.territories.map((i) => territories[i]).sort((a, b) => b.gdp - a.gdp);
  specials.push(...ranked.slice(0, want));
}
specials.sort((a, b) => b.gdp - a.gdp);
specials.forEach((t, i) => { t.income = i < specials.length / 3 ? 3 : i < (2 * specials.length) / 3 ? 2 : 1; });
for (const t of territories) delete t.gdp;
console.log(`especiais: ${specials.map((t) => `${t.name} +${t.income}`).join(', ')}`);

const out = { version: 1, width, height, groups, territories, links };
await mkdir('public/maps', { recursive: true });
await writeFile(path.resolve('public/maps/world.json'), JSON.stringify(out));
console.log(`ok public/maps/world.json: ${territories.length} territórios, ${links.length} ligações (${links.filter((l) => l.type === 'sea').length} marítimas)`);
for (const g of groups) console.log(`  ${g.name}: ${g.territories.map((i) => territories[i].name).join(', ')}`);
