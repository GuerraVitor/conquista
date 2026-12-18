// Formato de public/maps/atlas.json (gerado por scripts/build-atlas.mjs).
import type { Topology, GeometryCollection } from 'topojson-specification';

export interface AtlasUnit {
  /** Nome do estado/província (pt quando disponível). */
  name: string;
  /** Código do país (ADM0_A3 do Natural Earth). */
  a3: string;
  /** Área em km². */
  area: number;
  /** Peso econômico (PIB do país repartido pela população das cidades). */
  weight: number;
  /** Região dentro do país (ex.: "Nordeste"), quando houver. */
  region: string;
  continent: string;
  subregion: string;
  /** Nome da parte do país separada do território principal (ex.: "Alasca"); '' no principal. */
  part: string;
  /** Fica longe do território principal do país (ultramar, Alasca, Havaí...). */
  detached?: boolean;
}

export interface AtlasCountry {
  name: string;
  continent: string;
  subregion: string;
}

export interface Atlas {
  version: number;
  width: number;
  height: number;
  countries: Record<string, AtlasCountry>;
  units: AtlasUnit[];
  /** Vizinhos por terra de cada unidade. */
  land: number[][];
  /** Vizinhos mais próximos por mar: [unidade, distância em km]. */
  near: [number, number][][];
  topology: Topology<{ units: GeometryCollection }>;
}

export const CONTINENT_NAMES: Record<string, string> = {
  'North America': 'América do Norte',
  'South America': 'América do Sul',
  Europe: 'Europa',
  Africa: 'África',
  Asia: 'Ásia',
  Oceania: 'Oceania',
};

export const SUBREGION_NAMES: Record<string, string> = {
  'Northern America': 'América do Norte', 'Central America': 'América Central', Caribbean: 'Caribe',
  'South America': 'América do Sul',
  'Western Europe': 'Europa Ocidental', 'Northern Europe': 'Europa do Norte',
  'Southern Europe': 'Europa Meridional', 'Eastern Europe': 'Europa Oriental',
  'Western Africa': 'África Ocidental', 'Middle Africa': 'África Central',
  'Eastern Africa': 'África Oriental', 'Northern Africa': 'Norte da África',
  'Southern Africa': 'África Austral', 'Western Asia': 'Oriente Médio',
  'Central Asia': 'Ásia Central', 'Northern Asia': 'Sibéria', 'South-Eastern Asia': 'Sudeste Asiático',
  'Southern Asia': 'Sul da Ásia', 'Eastern Asia': 'Leste Asiático',
  'Australia and New Zealand': 'Australásia',
  Melanesia: 'Melanésia', Micronesia: 'Micronésia', Polynesia: 'Polinésia',
};
