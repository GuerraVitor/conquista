// Apelidos dos territórios do tabuleiro. Cada partida sorteia um por território
// (o mesmo para todos os aparelhos, porque o sorteio sai da semente da partida).
// Tom: piada carinhosa, pensada para brasileiros. Nada de guerra, pobreza,
// religião, sotaque ou aparência de povo nenhum.
import type { MapData } from './types';

/** Chave: o nome do território em board.ts, que também entra no sorteio. */
export const NICKNAMES: Record<string, string[]> = {
  'Alasca': ['Freezer do Tio Sam', 'Terra do Salmão', 'Frio de Lascar', 'Reality de Pescador'],
  'Terra dos Ursos': ['Terra do Alce', 'Hóquei Futebol Clube', 'Vancouver com Chuva', 'Desculpa Qualquer Coisa'],
  'Xarope de Bordo': ['Panquecolândia', 'Intercâmbio da Firma', 'Niágara Molhada', 'Primo Educado dos EUA'],
  'Velho Oeste': ['Hollywoodlândia', 'Faroeste com Wi-Fi', 'Vegas, Só Hoje', 'Vale da Startup', 'Texas do Churrascão'],
  'Grande Nova York': ['Disney em 12x', 'Miami Brasileira', 'Fast-foodlândia', 'Outlet do Tio Sam', 'Times Square Lotada'],
  'Mexicão': ['Vila do Chaves', 'Tacolândia', 'Novela Mexicana', 'Pimenta Até no Doce', 'Cancún All Inclusive'],
  'Caribe dos Piratas': ['Reggae na Praia', 'Lua de Mel no Carnê', 'Cruzeiro do Rei', 'Ilha do Rum'],
  'Groenlândia': ['Não É Verde Não', 'Geladeira Aberta', 'Gelo à Vontade', 'Só Tem Gelo'],

  'Grã-Colômbia': ['Shakiralândia', 'Arepa com Café', 'Café Coado Forte', 'Metade do Mundo'],
  'Império da Lhama': ['Ceviche nas Alturas', 'Machu Picchu e Cia', 'Falta de Ar', 'Flauta na Praça'],
  'Amazônia': ['Açaí sem Granola', 'O Acre Existe', 'Reino do Tacacá', 'Calor com Chuva', 'Boto Cor-de-Rosa', 'Zona Franca'],
  'Nordestão': ['Oxente, My God', 'Capital do Forró', 'Axé o Ano Todo', 'Cuscuz com Tudo', 'Acarajé Quente', 'Rede e Água de Coco'],
  'Terra do Pão de Queijo': ['Rio 40 Graus', 'Mate com Biscoito Globo', 'Já Tô Chegando, Carioca', 'Meu, Tô no Trânsito', 'Rodízio de Pizza Paulista', 'Reunião na Faria Lima', 'Uai, Sô', 'Bah, Tchê', 'Biscoito ou Bolacha', 'Reino do Pequi'],
  'Churrasco com Tango': ['Hermanos e Cia', 'Alfajorlândia', 'Vinho com Empanada', 'Mate Até na Praia', 'Terra do Messi'],

  'Ilhas do Chá': ['Fila Organizada', 'Reino do Guarda-Chuva', 'Escola de Bruxaria', 'Pub do Duende', 'Chá das Cinco'],
  'Espanhugal': ['Padaria do Manuel', 'Bacalhau com Paella', 'Ora Pois, Olé', 'Sesta Ibérica', 'Pastel de Belém'],
  'Croissant com Waffle': ['Baguete no Sovaco', 'Biquinho Francês', 'Relógio com Chocolate', 'Torre e Tulipa', 'Queijo Caro e Cia'],
  'Salsicha com Pierogi': ['Sete a Um', 'Oktoberfestão', 'Chucrutelândia', 'Chegou no Horário', 'Fusca de Origem'],
  'Vikinglândia': ['Móveis para Montar', 'Sauna na Neve', 'Terra do Thor', 'Pisei no Lego'],
  'Pizza Grega': ['Terra da Nonna', 'Mamma Mia!', 'Churrasco Grego', 'Quebra-Pratos', 'Conversa com as Mãos'],
  'Terra do Borsch': ['Castelo do Drácula', 'Sopa de Beterraba', 'Iogurte Búlgaro', 'Girassolândia'],
  'Terra do Strogonoff': ['Batata Palha à Parte', 'Boneca Dentro da Boneca', 'Balé no Gelo', 'Chapéu de Pelo'],

  'Marrogélia': ['O Clone, a Novela', 'Cuscuz Original', 'Casablanca e Cia', 'Chá de Hortelã'],
  'Faraolândia': ['Múmia com Preguiça', 'Pirâmide de Verdade', 'Camelo Estacionado', 'Esfinge sem Nariz'],
  'Saara com Praia': ['Areia Até no Dente', 'Cadê a Sombra?', 'Protetor Fator Mil', 'Praia sem Mar'],
  'Costa do Marfinzão': ['Primos da Bahia', 'Nollywoodlândia', 'Batuque Bom', 'Arroz Jollof'],
  'Safarilândia': ['Maratona Queniana', 'Leão na Pista', 'Zebra na Faixa', 'Café da Etiópia'],
  'Congão': ['Camarões ao Alho', 'Floresta sem Fim', 'Gorila de Boa', 'Selva sem GPS'],
  'Tanzambique': ['Hakuna Matata', 'Girafa no Muro', 'Hipopótamo Folgado', 'Primo que Fala Português'],
  'Grande África do Sul': ['Vuvuzelândia', 'Waka Waka', 'Suricatolândia', 'Pinguim na Praia'],
  'Madagascar': ['Eu Me Remexo Muito', 'Lêmure Dançante', 'Pinguins no Comando', 'Baobá com Vista'],

  'Kebablândia': ['Esfiha Aberta', 'Balão da Capadócia', 'Implante Capilar', 'Homus com Tudo', 'Quibe com Limão', 'Shopping no Deserto', 'Camelo de Ferrari', 'Ar-condicionado no 16', 'Prédio Mais Alto'],
  'Tapete Persa': ['Tapete Voador', 'Gato Persa', 'Só Olhando, Obrigado', 'Pistache a Preço de Ouro'],
  'Todos os Istões': ['Combo dos Istões', 'Termina em Istão', 'Rota da Seda', 'Que Istão É Esse?'],
  'Índia com Everest': ['Caminho das Índias', 'Bollywoodlândia', 'Curry Até no Café', 'Buzina Liberada', 'Fila no Everest'],
  'Sibéria Gelada': ['Frio do Cão', 'Trem sem Fim', 'Casaco com Casaco', 'Dudinka Raiz'],
  'Sibéria Mais Gelada': ['Menos 50 na Sombra', 'Aquela Vladivostok', 'Tigre de Cachecol', 'Fim da Linha do Trem'],
  'Mongólia': ['Estepe Furada', 'Gengis Khan e Cia', 'Vaga para Cavalo', 'Vizinho a 200 km'],
  'China do Panda': ['Panda no Kung Fu', 'Muralha sem Fim', 'Pimenta que Adormece', 'Bambu à Vontade'],
  'China do Dragão': ['25 de Março, a Matriz', 'Frete Grátis', 'Preso em Curitiba', 'Capinha de Celular'],
  'Terra do Kimchi': ['K-pop no Karaokê', 'Maratona de Dorama', 'Coreografia Ensaiada', 'Chá de Bolinha', 'Skincare em 10 Passos'],
  // Sempre com "Japão" no nome, para ser achado de primeira.
  'Japão do Sushi': ['Japão do Anime', 'Japão do Karaokê', 'Japão sem Cream Cheese', 'Japão Sempre no Horário', 'Japão do Videogame'],
  'Terra do Pad Thai': ['Mochilão na Praia', 'Scooterlândia', 'Templo Lotado', 'Elefante na Selfie'],

  'Indofilipinas': ['Selfie em Bali', 'Dragão de Komodo', 'Vulcão Estressado', 'Karaokê nas Ilhas'],
  'Papua e Mil Ilhotas': ['Paraíso sem Sinal', 'Coco e Coral', 'Ave-do-Paraíso', 'Wi-Fi de Coqueiro'],
  'Terra do Canguru': ['Canguru Boxeador', 'Tudo Aqui Morde', 'Crocodilo Gente Boa', 'Verão no Natal'],
  'Terra do Coala': ['Coala Soneca', 'Procurando o Peixinho', 'Surfe em Sydney', 'Aranha no Sapato'],
  'Nova Zelândia': ['Hobbitlândia', 'Mais Ovelha que Gente', 'Kiwi, Não a Fruta', 'Vizinha da Austrália'],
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
  return {
    ...map,
    territories: map.territories.map((t, i) => {
      const options = [t.name, ...(NICKNAMES[t.name] ?? [])];
      return { ...t, name: options[pick(seed, i, options.length)] };
    }),
  };
}
