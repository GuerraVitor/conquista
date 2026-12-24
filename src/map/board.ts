// O tabuleiro do jogo: um mapa-múndi montado à mão, para ser justo de jogar.
//
// Critérios:
// - 48 territórios, que se dividem igual entre 2, 3, 4, 6 e 8 jogadores;
// - países muito grandes são divididos e os pequenos são juntados, para nenhum
//   território valer muito mais que outro por causa do tamanho;
// - as rotas marítimas são escolhidas: todo continente tem ao menos duas
//   entradas, e quem tem menos entradas dá um bônus menor;
// - 12 territórios especiais, metade de ataque e metade de defesa, espalhados na
//   proporção do tamanho de cada continente.
import type { SpecialKind } from '../game/types';
import type { AtlasUnit } from './atlas';

export interface BoardTerritory {
  name: string;
  group: string;
  /** Países (código) ou partes de um país ("BRA:Sul,Sudeste": região, parte ou estado). */
  from: string[];
  special?: SpecialKind;
}

export const BOARD_GROUPS: { id: string; name: string }[] = [
  { id: 'NA', name: 'América do Norte' },
  { id: 'SA', name: 'América do Sul' },
  { id: 'EU', name: 'Europa' },
  { id: 'AF', name: 'África' },
  { id: 'AS', name: 'Ásia' },
  { id: 'OC', name: 'Oceania' },
];

export const BOARD: BoardTerritory[] = [
  { name: 'Alasca', group: 'NA', from: ['USA:Alasca'] },
  { name: 'Canadá dos Ursos', group: 'NA', from: ['CAN:Yukon,Territórios do Noroeste,Colúmbia Britânica,Alberta,Saskatchewan'] },
  { name: 'Canadá do Xarope', group: 'NA', from: ['CAN', 'SPM'] },
  { name: 'Velho Oeste Americano', group: 'NA', from: ['USA:Oeste,Texas,Oklahoma'], special: 'atk' },
  { name: 'Grande Nova York', group: 'NA', from: ['USA:Nordeste,Meio-Oeste,Sul'] },
  { name: 'México do Taco', group: 'NA', from: ['MEX', 'GTM', 'BLZ', 'SLV', 'HND', 'NIC', 'CRI', 'PAN'] },
  { name: 'Caribe dos Piratas', group: 'NA', from: ['CUB', 'HTI', 'DOM', 'JAM', 'PRI', 'BHS', 'TCA', 'CYM', 'TTO', 'BRB', 'LCA', 'GRD', 'VCT', 'DMA', 'ATG'], special: 'def' },
  { name: 'Groenlândia', group: 'NA', from: ['GRL'] },

  { name: 'Colômbia do Café', group: 'SA', from: ['COL', 'VEN', 'ECU', 'GUY', 'SUR', 'FRA:Guiana Francesa'] },
  { name: 'Peru das Lhamas', group: 'SA', from: ['PER', 'BOL'] },
  { name: 'Amazônia', group: 'SA', from: ['BRA:Roraima,Pará,Acre,Amapá,Amazonas,Rondônia'], special: 'def' },
  { name: 'Nordestão', group: 'SA', from: ['BRA:Nordeste,Tocantins'] },
  { name: 'Minas do Pão de Queijo', group: 'SA', from: ['BRA:Centro-Oeste,Sudeste,Sul'] },
  { name: 'Argentina do Tango', group: 'SA', from: ['ARG', 'URY', 'PRY', 'CHL'], special: 'atk' },

  { name: 'Inglaterra do Chá', group: 'EU', from: ['GBR', 'IRL', 'ISL', 'IMN'], special: 'def' },
  { name: 'Espanhugal', group: 'EU', from: ['ESP', 'PRT', 'AND'] },
  { name: 'França do Croissant', group: 'EU', from: ['FRA', 'BEL', 'NLD', 'LUX', 'CHE', 'LIE', 'MCO'] },
  { name: 'Alemanha da Salsicha', group: 'EU', from: ['DEU', 'POL', 'CZE', 'AUT', 'SVK', 'RUS:Kaliningrado'] },
  { name: 'Suécia dos Vikings', group: 'EU', from: ['NOR', 'SWE', 'FIN', 'DNK', 'ALD'] },
  { name: 'Itália da Pizza', group: 'EU', from: ['ITA', 'GRC', 'ALB', 'MKD', 'KOS', 'SRB', 'MNE', 'BIH', 'HRV', 'SVN', 'HUN', 'MLT', 'SMR', 'VAT'] },
  { name: 'Ucrânia do Borsch', group: 'EU', from: ['UKR', 'BLR', 'MDA', 'ROU', 'BGR', 'LTU', 'LVA', 'EST', 'RUS:República Autónoma da Crimeia,Sebastopol'] },
  { name: 'Rússia do Strogonoff', group: 'EU', from: ['RUS:Noroeste,Centro,Volga'], special: 'atk' },

  { name: 'Marrocos e Argélia', group: 'AF', from: ['MAR', 'DZA', 'TUN', 'SAH'] },
  { name: 'Egito dos Faraós', group: 'AF', from: ['EGY', 'LBY', 'SDN'], special: 'def' },
  { name: 'Deserto do Saara', group: 'AF', from: ['MRT', 'MLI', 'NER', 'TCD'] },
  { name: 'Nigéria e Vizinhos', group: 'AF', from: ['CIV', 'SEN', 'GMB', 'GNB', 'GIN', 'SLE', 'LBR', 'BFA', 'GHA', 'TGO', 'BEN', 'NGA', 'CPV'] },
  { name: 'Quênia do Safári', group: 'AF', from: ['ETH', 'SDS', 'ERI', 'DJI', 'SOL', 'SOM', 'KEN', 'UGA', 'RWA', 'BDI'] },
  { name: 'Congo da Floresta', group: 'AF', from: ['COD', 'COG', 'GAB', 'GNQ', 'CMR', 'CAF', 'STP'] },
  { name: 'Moçambique e Tanzânia', group: 'AF', from: ['TZA', 'MOZ', 'ZMB', 'MWI', 'ZWE'] },
  { name: 'Grande África do Sul', group: 'AF', from: ['ZAF', 'NAM', 'BWA', 'LSO', 'SWZ', 'AGO'], special: 'atk' },
  { name: 'Madagascar', group: 'AF', from: ['MDG', 'COM'] },

  { name: 'Turquia e Arábia', group: 'AS', from: ['TUR', 'SYR', 'LBN', 'ISR', 'PSX', 'JOR', 'IRQ', 'GEO', 'ARM', 'AZE', 'CYP', 'CYN', 'SAU', 'YEM', 'OMN', 'ARE', 'QAT', 'BHR', 'KWT'] },
  { name: 'Irã do Tapete Persa', group: 'AS', from: ['IRN', 'AFG', 'PAK'] },
  { name: 'Cazaquistão e Istões', group: 'AS', from: ['KAZ', 'UZB', 'TKM', 'KGZ', 'TJK'], special: 'atk' },
  { name: 'Índia com Everest', group: 'AS', from: ['IND', 'NPL', 'BTN', 'BGD', 'LKA', 'KAS'], special: 'def' },
  { name: 'Sibéria Gelada', group: 'AS', from: ['RUS:Urais,Sibéria'] },
  { name: 'Sibéria Mais Gelada', group: 'AS', from: ['RUS:Extremo Oriente'] },
  { name: 'Mongólia', group: 'AS', from: ['MNG'] },
  { name: 'China do Panda', group: 'AS', from: ['CHN:Noroeste,Sudoeste'] },
  { name: 'China do Dragão', group: 'AS', from: ['CHN', 'HKG', 'MAC'] },
  { name: 'Coreia do Kimchi', group: 'AS', from: ['KOR', 'PRK', 'TWN'] },
  { name: 'Japão do Sushi', group: 'AS', from: ['JPN'], special: 'atk' },
  { name: 'Tailândia do Pad Thai', group: 'AS', from: ['THA', 'MMR', 'LAO', 'KHM', 'VNM', 'MYS', 'SGP', 'BRN'] },

  { name: 'Indonésia e Filipinas', group: 'OC', from: ['IDN', 'PHL', 'TLS'] },
  { name: 'Papua-Nova Guiné', group: 'OC', from: ['PNG', 'SLB', 'VUT', 'NCL', 'FJI'] },
  { name: 'Austrália do Canguru', group: 'OC', from: ['AUS:Austrália Ocidental,Território do Norte,Austrália Meridional'], special: 'def' },
  { name: 'Austrália do Coala', group: 'OC', from: ['AUS'] },
  { name: 'Nova Zelândia', group: 'OC', from: ['NZL'] },
];

/** Rotas marítimas (Espanha e Marrocos já se encostam, por Ceuta e Melilha). `wrap`: passa pela borda do mapa (Pacífico). */
export const BOARD_ROUTES: { a: string; b: string; wrap?: true }[] = [
  { a: 'Alasca', b: 'Sibéria Mais Gelada', wrap: true },
  { a: 'Nordestão', b: 'Nigéria e Vizinhos' },
  { a: 'Groenlândia', b: 'Canadá do Xarope' },
  { a: 'Groenlândia', b: 'Inglaterra do Chá' },
  { a: 'Caribe dos Piratas', b: 'Grande Nova York' },
  { a: 'Caribe dos Piratas', b: 'México do Taco' },
  { a: 'Caribe dos Piratas', b: 'Colômbia do Café' },
  { a: 'Inglaterra do Chá', b: 'França do Croissant' },
  { a: 'Inglaterra do Chá', b: 'Suécia dos Vikings' },
  { a: 'Itália da Pizza', b: 'Egito dos Faraós' },
  { a: 'Quênia do Safári', b: 'Turquia e Arábia' },
  { a: 'Madagascar', b: 'Moçambique e Tanzânia' },
  { a: 'Madagascar', b: 'Grande África do Sul' },
  { a: 'Madagascar', b: 'Índia com Everest' },
  { a: 'Madagascar', b: 'Austrália do Canguru' },
  { a: 'Japão do Sushi', b: 'Coreia do Kimchi' },
  { a: 'Japão do Sushi', b: 'Sibéria Mais Gelada' },
  { a: 'Japão do Sushi', b: 'Indonésia e Filipinas' },
  { a: 'Indonésia e Filipinas', b: 'Austrália do Canguru' },
  { a: 'Papua-Nova Guiné', b: 'Austrália do Coala' },
  { a: 'Papua-Nova Guiné', b: 'Nova Zelândia' },
  { a: 'Austrália do Coala', b: 'Nova Zelândia' },
];

/**
 * Oceanos menores: quanto cada parte do mundo anda (em pixels do atlas) para
 * ficar mais perto do resto e as peças poderem ser maiores na tela. Só a
 * posição muda; formas e áreas continuam as reais. Mudou aqui, refaça o encaixe
 * (`npm run maps:pieces -- --board`).
 */
export function boardShift(name: string): [number, number] {
  const own: Record<string, [number, number]> = {
    'Groenlândia': [170, -40],
    'Japão do Sushi': [150, 40],
    'Inglaterra do Chá': [-90, -20],
    'Austrália do Canguru': [-330, -90],
    'Austrália do Coala': [-330, -90],
    'Nova Zelândia': [-130, -290],
  };
  if (own[name]) return own[name];
  const group = BOARD.find((b) => b.name === name)?.group;
  return group === 'NA' || group === 'SA' ? [330, -140] : [0, 0];
}

/** Território do tabuleiro de uma unidade do atlas, ou -1 se ela não entra (ilhas de ultramar). */
export function boardTerritoryOf(u: AtlasUnit): number {
  // Primeiro o estado ou a região, depois a parte do país, e por fim o país
  // inteiro: o que sobra dele vai para quem cita só o código.
  const cited = (match: (x: string) => boolean) => BOARD.findIndex((t) => t.from.some((f) => {
    const [a3, list] = f.split(':');
    return list !== undefined && a3 === u.a3 && list.split(',').some(match);
  }));
  let part = cited((x) => x === u.name || (!u.detached && x === u.region));
  if (part < 0) part = cited((x) => x === u.part);
  if (part >= 0) return part;
  return u.detached ? -1 : BOARD.findIndex((t) => t.from.includes(u.a3));
}
