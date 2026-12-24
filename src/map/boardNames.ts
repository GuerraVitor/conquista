// Apelidos dos territórios do tabuleiro. Cada partida sorteia um por território
// (o mesmo para todos os aparelhos, porque o sorteio sai da semente da partida).
// Tom: uma ceninha engraçada com algo que todo brasileiro associa ao lugar
// ("Vulcão Estressado", "Outlet do Tio Sam"). Se só der para saber onde é olhando
// o mapa, o nome não serve. Nada de guerra, pobreza, religião, sotaque ou
// aparência de povo nenhum.
import type { MapData } from './types';

/** Chave: o nome do território em board.ts, que também entra no sorteio. */
export const NICKNAMES: Record<string, string[]> = {
  'Alasca': ['Freezer do Tio Sam', 'Salmão Congelado', 'Urso no Freezer', 'Alasca de Regata'],
  'Canadá dos Ursos': ['Alce na Pista', 'Vancouver com Chuva', 'Urso Educado', 'Hóquei Futebol Clube'],
  'Canadá do Xarope': ['Panqueca Afogada', 'Intercâmbio no Canadá', 'Niágara Molhada', 'Primo Educado dos EUA'],
  'Velho Oeste Americano': ['Faroeste com Wi-Fi', 'Vegas, Só Hoje', 'Caubói Atrasado', 'Texas do Churrascão', 'Figurante de Hollywood'],
  'Grande Nova York': ['Outlet do Tio Sam', 'Disney em 12x', 'Miami Brasileira', 'Times Square Lotada', 'Táxi Amarelo Buzinando'],
  'México do Taco': ['Vila do Chaves', 'Pimenta Até no Doce', 'Taco Caindo', 'Cancún All Inclusive', 'Mariachi Desafinado'],
  'Caribe dos Piratas': ['Pirata de Férias', 'Reggae na Jamaica', 'Lua de Mel no Carnê', 'Cruzeiro no Caribe', 'Salsa em Cuba'],
  'Groenlândia': ['Geladeira Aberta', 'Não É Verde Não', 'Iglu com Goteira', 'Gelo à Vontade'],
  'Colômbia do Café': ['Shakira no Chuveiro', 'Café Colombiano Forte', 'Arepa Queimada', 'Quadril Não Mente'],
  'Peru das Lhamas': ['Machu Picchu e Cia', 'Lhama Cuspideira', 'Ceviche nas Alturas', 'Inca sem Fôlego', 'Flauta Andina na Praça'],
  'Amazônia': ['O Acre Existe', 'Açaí sem Granola', 'Boto Conquistador', 'Tacacá no Calor', 'Mosquito de Manaus', 'Onça na Zona Franca'],
  'Nordestão': ['Oxente, My God', 'Forró Até as Seis', 'Axé o Ano Todo', 'Acarajé Quente', 'Cuscuz com Tudo', 'Rede e Água de Coco', 'Frevo na Ladeira'],
  'Minas do Pão de Queijo': ['Rio 40 Graus', 'Já Tô Chegando, Carioca', 'Mate com Biscoito Globo', 'Meu, Tô no Trânsito', 'Reunião na Faria Lima', 'Rodízio de Pizza Paulista', 'Uai, Sô', 'Bah, Tchê', 'Capivara de Curitiba', 'Pequi com Espinho'],
  'Argentina do Tango': ['Hermanos e Cia', 'Alfajor Escondido', 'Terra do Messi', 'Tango no Joelho Ruim', 'Pinguim da Patagônia'],
  'Inglaterra do Chá': ['Fila Inglesa', 'Chá das Cinco e Meia', 'Guarda-Chuva em Londres', 'Pub do Duende', 'Big Ben Atrasado'],
  'Espanhugal': ['Padaria do Manuel', 'Ora Pois, Olé', 'Bacalhau com Paella', 'Sesta Espanhola', 'Pastel de Belém Quente'],
  'França do Croissant': ['Baguete no Sovaco', 'Biquinho Francês', 'Croissant Esfarelado', 'Torre Eiffel no Chaveiro', 'Mímico Tagarela'],
  'Alemanha da Salsicha': ['Sete a Um', 'Oktoberfestão', 'Chucrute no Fusca', 'Salsicha Pontual', 'Caneco Alemão'],
  'Suécia dos Vikings': ['Viking Friorento', 'Sauna na Neve', 'Pisei no Lego', 'Martelo do Thor', 'Móvel Sueco sem Parafuso'],
  'Itália da Pizza': ['Mamma Mia!', 'Nonna Brava', 'Conversa com as Mãos', 'Torre de Pisa Torta', 'Pizza sem Ketchup', 'Gladiador de Sandália'],
  'Ucrânia do Borsch': ['Sopa de Beterraba', 'Drácula Gripado', 'Girassol Ucraniano', 'Vampiro com Alho'],
  'Rússia do Strogonoff': ['Boneca Dentro da Boneca', 'Balé no Gelo Russo', 'Strogonoff sem Batata', 'Gorro Russo no Verão'],
  'Marrocos e Argélia': ['O Clone, a Novela', 'Cuscuz Original', 'Casablanca Colorida', 'Pechincha no Marrocos'],
  'Egito dos Faraós': ['Múmia com Preguiça', 'Esfinge sem Nariz', 'Faraó de Chinelo', 'Pirâmide com Elevador'],
  'Deserto do Saara': ['Areia Até no Dente', 'Cadê a Sombra?', 'Camelo com Sede', 'Saara, Praia sem Mar'],
  'Nigéria e Vizinhos': ['Nollywood em Cartaz', 'Elefante do Marfim', 'Cacau de Gana', 'Goleada da Nigéria'],
  'Quênia do Safári': ['Leão na Pista', 'Maratona Queniana', 'Zebra na Faixa', 'Selfie no Safári'],
  'Congo da Floresta': ['Gorila do Congo', 'Camarões ao Alho', 'Selva sem GPS', 'Macaco sem Sinal'],
  'Moçambique e Tanzânia': ['Hakuna Matata', 'Girafa no Kilimanjaro', 'Hipopótamo Folgado', 'Leão do Rei Leão'],
  'Grande África do Sul': ['Vuvuzela às 6 da Manhã', 'Waka Waka na Copa', 'Suricato Fofoqueiro', 'Pinguim Sul-Africano'],
  'Madagascar': ['Eu Me Remexo Muito', 'Lêmure Dançante', 'Pinguins no Comando', 'Rei Julien e Cia'],
  'Turquia e Arábia': ['Balão da Capadócia', 'Implante Capilar Turco', 'Camelo de Ferrari', 'Sheik no Shopping', 'Kebab da Madrugada', 'Esfiha Aberta', 'Dubai com Ar Ligado'],
  'Irã do Tapete Persa': ['Tapete sem Freio', 'Gato Persa Mimado', 'Pistache a Preço de Ouro', 'Tapete Persa Voador'],
  'Cazaquistão e Istões': ['Que Istão É Esse?', 'Todos os Istões', 'Perdido nos Istões', 'Combo dos Istões'],
  'Índia com Everest': ['Bollywood Dançante', 'Buzina Liberada na Índia', 'Curry Até no Café', 'Vaca no Trânsito', 'Fila no Everest'],
  'Sibéria Gelada': ['Frio do Cão', 'Casaco com Casaco', 'Trem sem Fim da Rússia', 'Lobo Siberiano Rouco'],
  'Sibéria Mais Gelada': ['Menos 50 na Sombra', 'Vladivostok do War', 'Tigre de Cachecol', 'Mamute Descongelando'],
  'Mongólia': ['Gengis Khan a Cavalo', 'Vizinho a 200 km', 'Cavalo Mongol Cansado', 'Estepe Furada'],
  'China do Panda': ['Panda no Kung Fu', 'Panda com Preguiça', 'Bambu à Vontade', 'Yakisoba de Domingo'],
  'China do Dragão': ['Muralha sem Fim', '25 de Março, a Matriz', 'Frete Grátis da China', 'Capinha de Celular', 'Dragão no Ano-Novo'],
  'Coreia do Kimchi': ['K-pop no Karaokê', 'Maratona de Dorama', 'Kimchi Ardido', 'Skincare em 10 Passos', 'Oppa Gangnam'],
  'Japão do Sushi': ['Japão do Anime', 'Japão no Karaokê', 'Japão sem Cream Cheese', 'Japão Sempre no Horário', 'Japão do Godzilla'],
  'Tailândia do Pad Thai': ['Elefante na Selfie', 'Mochilão na Tailândia', 'Tuk-tuk Desgovernado', 'Massagem que Estala'],
  'Indonésia e Filipinas': ['Vulcão Estressado', 'Selfie em Bali', 'Dragão de Komodo Bravo', 'Coco na Cabeça em Bali'],
  'Papua-Nova Guiné': ['Paraíso sem Sinal', 'Wi-Fi de Coqueiro', 'Papua de Papo pro Ar', 'Ilha Fora do Mapa'],
  'Austrália do Canguru': ['Canguru Boxeador', 'Tudo Aqui Morde', 'Crocodilo Dundee', 'Verão no Natal'],
  'Austrália do Coala': ['Aranha no Sapato', 'Coala Soneca', 'Surfe com Tubarão', 'Procurando o Nemo'],
  'Nova Zelândia': ['Hobbit Descalço', 'Mais Ovelha que Gente', 'Kiwi sem Casca', 'Haka no Espelho'],
};

/** Número de 0 a n-1 que depende só da semente e da posição. */
function pick(seed: number, i: number, n: number): number {
  let h = Math.imul(seed ^ (i * 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) % n;
}

/** O mapa com os apelidos sorteados para uma partida. */
export function withNicknames(map: MapData, seed: number | undefined): MapData {
  if (seed === undefined) return map;
  let company = false;
  return {
    ...map,
    territories: map.territories.map((t, i) => {
      let options = [t.name, ...(NICKNAMES[t.name] ?? [])];
      // "Fulano e Cia" só uma vez por partida, para não virar cacoete.
      if (company) options = options.filter((n) => !n.endsWith(' e Cia'));
      const name = options[pick(seed, i, options.length)];
      company ||= name.endsWith(' e Cia');
      return { ...t, name };
    }),
  };
}
