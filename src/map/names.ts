// Nomes divertidos para territórios que juntam vários países ou estados.
// Um país sozinho (ou só com vizinhos minúsculos) mantém o nome de verdade.

/** Fração da área que os "outros" precisam ter para o território ganhar apelido. */
const MIN_OTHERS = 0.12;
/** Um país só conta como parte da mistura se ocupar ao menos esta fração. */
const MIN_PARTNER = 0.03;

/** [país principal, países que precisam estar juntos, apelido]. Vale a primeira linha que servir. */
const NICKNAMES: [string, string[], string][] = [
  // África
  ['República Democrática do Congo', ['Angola'], 'Congão'],
  ['República do Congo', ['Gabão'], 'Congabão'],
  ['África do Sul', ['Namíbia'], 'Grande África do Sul'],
  ['Namíbia', ['Botsuana'], 'Namibotsuana'],
  ['Mali', ['Níger'], 'Saara com Praia'],
  ['Mali', ['Mauritânia'], 'Malitânia'],
  ['Níger', ['Nigéria'], 'Níger ao Quadrado'],
  ['Níger', ['Burkina Faso'], 'Nigerkina'],
  ['Nigéria', ['Benin'], 'Nigeriona'],
  ['Benin', ['Togo'], 'Benintogo'],
  ['Burkina Faso', ['Gana'], 'Burkigana'],
  ['Costa do Marfim', [], 'Costa do Marfinzão'],
  ['Guiné', ['Senegal'], 'Guinegal'],
  ['Guiné-Bissau', ['Gâmbia'], 'Guinâmbia'],
  ['Argélia', ['Líbia'], 'Saara Inteirinho'],
  ['Argélia', ['Marrocos'], 'Marrogélia'],
  ['Marrocos', [], 'Praia do Camelo'],
  ['Sudão', ['Egito'], 'Faraolândia'],
  ['Chade', ['Camarões'], 'Chadão'],
  ['República Centro-Africana', ['Camarões'], 'Camarões ao Centro'],
  ['Etiópia', ['Tanzânia'], 'Safarilândia'],
  ['Etiópia', ['Eritreia'], 'Etiópia com Praia'],
  ['Somalilândia', ['Eritreia'], 'Chifrinho da África'],
  ['Eritreia', ['Djibuti'], 'Eritrebuti'],
  ['Sudão do Sul', ['Quênia'], 'Terra dos Leões'],
  ['Sudão do Sul', ['Uganda'], 'Nascente do Nilo'],
  ['Quênia', ['Somália'], 'Quenália'],
  ['Uganda', ['Ruanda'], 'Uganduanda'],
  ['Burundi', ['Ruanda'], 'Ruandundi'],
  ['Tanzânia', ['Moçambique'], 'Tanzambique'],
  ['Tanzânia', ['Zâmbia'], 'Tanzâmbia'],
  ['Moçambique', ['Zimbábue'], 'Moçambábue'],
  ['Zâmbia', ['Malaui'], 'Zamalaui'],
  ['Angola', ['Gabão'], 'Angolão'],
  // Europa
  ['Rússia', ['Ucrânia'], 'Terra do Strogonoff'],
  ['Rússia', ['Polônia'], 'Strogonoff com Pierogi'],
  ['Polônia', ['Bielorrússia'], 'Terra do Pierogi'],
  ['Ucrânia', [], 'Terra do Borsch'],
  ['Suécia', ['Noruega'], 'Vikinglândia'],
  ['Suécia', ['Dinamarca'], 'Suécia com Lego'],
  ['Finlândia', ['Noruega'], 'Terra do Papai Noel'],
  ['Reino Unido', ['Irlanda'], 'Ilhas do Chá'],
  ['França', ['Alemanha'], 'Croissalsicha'],
  ['França', ['Áustria'], 'França com Fondue'],
  ['Alemanha', ['Países Baixos'], 'Salsicha com Queijo'],
  ['Espanha', ['Portugal'], 'Espanhugal'],
  ['Itália', ['Grécia'], 'Pizza Grega'],
  ['Itália', ['Croácia'], 'Itália dos Dois Lados'],
  ['Grécia', [], 'Grecião'],
  ['Hungria', ['Eslováquia'], 'Hungroslováquia'],
  ['Romênia', [], 'Terra do Drácula'],
  ['Sérvia', [], 'Balcão dos Bálcãs'],
  ['Croácia', [], 'Croácia dos Dálmatas'],
  ['Áustria', [], 'Terra da Valsa'],
  ['Países Baixos', ['Bélgica'], 'Waffle com Queijo'],
  ['Lituânia', ['Letônia'], 'Trio do Báltico'],
  // Ásia
  ['Arábia Saudita', ['Turquia'], 'Mil e Uma Noites'],
  ['Arábia Saudita', ['Iêmen'], 'Arabiona'],
  ['Iêmen', ['Omã'], 'Iemomã'],
  ['Omã', ['Emirados Árabes Unidos'], 'Omãzão'],
  ['Turquia', ['Iraque'], 'Kebablândia'],
  ['Turquia', ['Geórgia'], 'Turquiazona'],
  ['Iraque', ['Síria'], 'Terra do Homus'],
  ['Síria', ['Jordânia'], 'Terra do Homus'],
  ['Azerbaijão', ['Geórgia'], 'Trio do Cáucaso'],
  ['Cazaquistão', ['Uzbequistão'], 'Todos os Istões'],
  ['Turquemenistão', ['Quirguistão'], 'Combo dos Istões'],
  ['Turquemenistão', ['Uzbequistão'], 'Dupla de Istões'],
  ['Quirguistão', ['Tajiquistão'], 'Istões da Montanha'],
  ['Paquistão', ['Afeganistão'], 'Mais Dois Istões'],
  ['Irã', ['Paquistão'], 'Tapete Persa'],
  ['Índia', ['Irã'], 'Índia Tamanho Família'],
  ['Índia', ['Nepal'], 'Índia com Everest'],
  ['Nepal', ['Bangladesh'], 'Everestão'],
  ['China', ['Mongólia'], 'Reino do Hashi'],
  ['Japão', ['Coreia do Sul'], 'Sushi com Kimchi'],
  ['Coreia do Norte', ['Coreia do Sul'], 'Coreia em Dobro'],
  ['Mianmar', ['Tailândia'], 'Terra do Pad Thai'],
  ['Tailândia', ['Malásia'], 'Tailalásia'],
  ['Vietnã', ['Laos'], 'Vietnãzão'],
  ['Indonésia', ['Mianmar'], 'Indonésia GG'],
  ['Indonésia', ['Filipinas'], 'Indofilipinas'],
  // Américas
  ['Canadá', ['Estados Unidos'], 'Canadasca'],
  ['México', ['Guatemala'], 'Mexicão'],
  ['Nicarágua', ['Honduras'], 'Ponte das Américas'],
  ['Guatemala', [], 'Guatemalona'],
  ['Cuba', ['República Dominicana'], 'Caribe dos Piratas'],
  ['Cuba', ['Jamaica'], 'Cubamaica'],
  ['República Dominicana', ['Haiti'], 'Ilha do Tesouro'],
  ['Trinidad e Tobago', [], 'Trinidad e sua Turma'],
  ['Brasil', ['Argentina'], 'Brasilzão'],
  ['Colômbia', ['Venezuela'], 'Grã-Colômbia'],
  ['Colômbia', ['Equador'], 'Colombiador'],
  ['Venezuela', ['Guiana'], 'Salto Angel e Cia'],
  ['Guiana', ['Suriname'], 'Trio das Guianas'],
  ['Peru', ['Bolívia'], 'Império da Lhama'],
  ['Peru', ['Chile'], 'Peru Apimentado'],
  ['Bolívia', ['Paraguai'], 'Boliguai'],
  // Oceania
  ['Papua-Nova Guiné', [], 'Papua e Mil Ilhotas'],
  ['Nova Caledônia', [], 'Ilhas do Coqueiro'],
  // A ilha é um país só, dividido: fica com o nome dela.
  ['Chipre', [], 'Chipre'],
];

/**
 * Apelidos genéricos, para as misturas que não estão na tabela. O primeiro só
 * vale para estados: "Grande" + país é slogan de disputa territorial de verdade
 * em vários lugares.
 */
const PATTERNS: ((n: string) => string)[] = [
  (n) => `Grande ${n}`,
  (n) => `${n} e Cia`,
  (n) => `Super ${n}`,
  (n) => `${n} e Agregados`,
  (n) => `Mega ${n}`,
  (n) => `${n} e Vizinhança`,
];

const pattern = (name: string, patterns = PATTERNS) => {
  // Nome que já é longo ou tem "e" não ganha outro "e" no fim.
  if (name.length > 18 || name.includes(' e ')) return `Super ${name}`;
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return patterns[h % patterns.length](name);
};

/** Apelido de um território liderado por `lead`; `shares` traz a fração da área de cada país. */
export function countryNickname(lead: string, shares: [string, number][]): string {
  const others = shares.filter(([n]) => n !== lead);
  if (others.reduce((s, [, f]) => s + f, 0) < MIN_OTHERS) return lead;
  const present = new Set(others.filter(([, f]) => f >= MIN_PARTNER).map(([n]) => n));
  const hit = NICKNAMES.find(([l, need]) => l === lead && need.every((n) => present.has(n)));
  return hit ? hit[2] : pattern(lead, PATTERNS.slice(1));
}

/** Apelido de um território feito de vários estados; `share` é a fração do maior deles. */
export function regionNickname(name: string, share: number): string {
  return share < 0.6 ? pattern(name) : name;
}

/** Grupos sem nome próprio, batizados pela posição no mapa. */
export const DIRECTION_NAMES = ['Lestão', 'Sudestão', 'Sulzão', 'Sudoestão', 'Oestão', 'Noroestão', 'Nortão', 'Nordestão'];
export const CENTER_NAME = 'Miolo';
