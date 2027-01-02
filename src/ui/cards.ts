// Nome, ícone e texto de cada carta, iguais em toda a interface.
import { RULES } from '../game/rules';
import type { CardKind } from '../game/types';
import type { IconName } from './icons';

export const CARD_INFO: Record<CardKind, { name: string; icon: IconName; text: string; pick: string }> = {
  troops: { name: 'Tropas', icon: 'plus', text: `+${RULES.cardTroops} tropas num território seu.`, pick: `Toque no território que recebe +${RULES.cardTroops}` },
  attack: { name: 'Ataque', icon: 'swords', text: `Um território seu ataca com d${RULES.bigDie} nesta vez.`, pick: `Toque no território que vai atacar com d${RULES.bigDie}` },
  fort: { name: 'Fortaleza', icon: 'shield', text: `Um território seu defende com d${RULES.bigDie} até ser tomado, mesmo cercado.`, pick: 'Toque no território que vira fortaleza' },
};

export const cardHtml = (kind: CardKind, icon: (name: IconName) => string) =>
  `<span class="card-art">${icon(CARD_INFO[kind].icon)}</span><span class="card-text"><b>${CARD_INFO[kind].name}</b><span>${CARD_INFO[kind].text}</span></span>`;
