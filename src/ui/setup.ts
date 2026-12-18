// Tela de nova partida: participantes (humanos ou bots), nomes, cores e modo de vitória.
import type { PlayerSetup } from '../game/engine';
import { PLAYER_COLORS, PLAYER_COLOR_NAMES, RULES } from '../game/rules';
import type { PlayerKind, WinMode } from '../game/types';
import { esc, hex, hideModal, showModal } from './dom';

export interface SetupResult {
  players: PlayerSetup[];
  winMode: WinMode;
}

const defaultName = (kind: PlayerKind, i: number) => (kind === 'bot' ? `Bot ${i + 1}` : `Jogador ${i + 1}`);
const isDefaultName = (name: string) => /^(Bot|Jogador) \d+$/.test(name);

export function showSetup(opts: { canContinue: boolean }): Promise<SetupResult | 'continue'> {
  return new Promise((resolve) => {
    let count = 4;
    let winMode: WinMode = 'objective';
    const kinds: PlayerKind[] = Array.from({ length: RULES.maxPlayers }, (_, i) => (i === 0 ? 'human' : 'bot'));
    const names = kinds.map((k, i) => defaultName(k, i));
    const colors = PLAYER_COLORS.map((_, i) => i);

    const render = () => {
      const rows = Array.from({ length: count }, (_, i) => `
        <div class="player-row">
          <span class="chip" style="background:${hex(PLAYER_COLORS[colors[i]])}"></span>
          <input data-name="${i}" value="${esc(names[i])}" maxlength="20" />
          <select data-color="${i}">
            ${PLAYER_COLORS.map((_, ci) => `<option value="${ci}" ${ci === colors[i] ? 'selected' : ''}>${PLAYER_COLOR_NAMES[ci]}</option>`).join('')}
          </select>
          <select data-kind="${i}">
            <option value="human" ${kinds[i] === 'human' ? 'selected' : ''}>Humano</option>
            <option value="bot" ${kinds[i] === 'bot' ? 'selected' : ''}>Bot</option>
          </select>
        </div>`).join('');

      const m = showModal(`
        <h2>Nova partida</h2>
        <div class="field-row">
          <label class="field">Participantes
            <input id="count" type="number" min="2" max="${RULES.maxPlayers}" value="${count}" />
          </label>
          <label class="field">Vitória
            <select id="winmode">
              <option value="objective" ${winMode === 'objective' ? 'selected' : ''}>Objetivo secreto</option>
              <option value="domination" ${winMode === 'domination' ? 'selected' : ''}>Conquistar o mundo</option>
            </select>
          </label>
        </div>
        <p class="hint">Mapa: Mundo (48 territórios). Os humanos jogam neste computador, um de cada vez.</p>
        <div id="rows">${rows}</div>
        <p id="setup-error" class="error"></p>
        <div class="buttons">
          ${opts.canContinue ? '<button id="continue" class="secondary">Continuar partida salva</button>' : ''}
          <button id="start" class="primary">Começar</button>
        </div>`);

      m.querySelector<HTMLInputElement>('#count')!.onchange = (e) => {
        const v = Number((e.target as HTMLInputElement).value);
        count = Math.max(2, Math.min(RULES.maxPlayers, Number.isFinite(v) ? v : 4));
        render();
      };
      m.querySelector<HTMLSelectElement>('#winmode')!.onchange = (e) => {
        winMode = (e.target as HTMLSelectElement).value as WinMode;
      };
      m.querySelectorAll<HTMLInputElement>('[data-name]').forEach((el) => {
        el.oninput = () => { names[Number(el.dataset.name)] = el.value; };
      });
      m.querySelectorAll<HTMLSelectElement>('[data-kind]').forEach((el) => {
        el.onchange = () => {
          const i = Number(el.dataset.kind);
          kinds[i] = el.value as PlayerKind;
          if (isDefaultName(names[i])) names[i] = defaultName(kinds[i], i);
          render();
        };
      });
      m.querySelectorAll<HTMLSelectElement>('[data-color]').forEach((el) => {
        el.onchange = () => {
          const i = Number(el.dataset.color);
          const wanted = Number(el.value);
          // Troca de cor com quem já a usa, para nunca repetir.
          const other = colors.indexOf(wanted);
          if (other !== -1) colors[other] = colors[i];
          colors[i] = wanted;
          render();
        };
      });
      m.querySelector<HTMLButtonElement>('#continue')?.addEventListener('click', () => { hideModal(); resolve('continue'); });
      m.querySelector<HTMLButtonElement>('#start')!.onclick = () => {
        const players = Array.from({ length: count }, (_, i) => ({
          name: names[i].trim() || defaultName(kinds[i], i),
          color: PLAYER_COLORS[colors[i]],
          kind: kinds[i],
        }));
        if (new Set(players.map((p) => p.name)).size !== players.length) {
          m.querySelector('#setup-error')!.textContent = 'Os nomes precisam ser diferentes.';
          return;
        }
        hideModal();
        resolve({ players, winMode });
      };
    };
    render();
  });
}
