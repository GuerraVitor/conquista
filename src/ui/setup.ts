// Tela de nova partida: número de participantes, nomes e cores.
import type { PlayerSetup } from '../game/engine';
import { PLAYER_COLORS, PLAYER_COLOR_NAMES, RULES } from '../game/rules';
import { esc, hex, hideModal, showModal } from './dom';

export interface SetupResult {
  players: PlayerSetup[];
}

export function showSetup(opts: { canContinue: boolean }): Promise<SetupResult | 'continue'> {
  return new Promise((resolve) => {
    let count = 3;
    const names = Array.from({ length: RULES.maxPlayers }, (_, i) => `Jogador ${i + 1}`);
    const colors = PLAYER_COLORS.map((_, i) => i);

    const render = () => {
      const rows = Array.from({ length: count }, (_, i) => `
        <div class="player-row">
          <span class="chip" style="background:${hex(PLAYER_COLORS[colors[i]])}"></span>
          <input data-name="${i}" value="${esc(names[i])}" maxlength="20" />
          <select data-color="${i}">
            ${PLAYER_COLORS.map((_, ci) => `<option value="${ci}" ${ci === colors[i] ? 'selected' : ''}>${PLAYER_COLOR_NAMES[ci]}</option>`).join('')}
          </select>
          <select disabled title="Bots chegam na fase 3"><option>Humano</option></select>
        </div>`).join('');

      const m = showModal(`
        <h2>Nova partida</h2>
        <label class="field">Participantes
          <input id="count" type="number" min="2" max="${RULES.maxPlayers}" value="${count}" />
        </label>
        <p class="hint">Mapa: Mundo (48 territórios). Todos jogam neste computador, um de cada vez.</p>
        <div id="rows">${rows}</div>
        <p id="setup-error" class="error"></p>
        <div class="buttons">
          ${opts.canContinue ? '<button id="continue" class="secondary">Continuar partida salva</button>' : ''}
          <button id="start" class="primary">Começar</button>
        </div>`);

      m.querySelector<HTMLInputElement>('#count')!.onchange = (e) => {
        const v = Number((e.target as HTMLInputElement).value);
        count = Math.max(2, Math.min(RULES.maxPlayers, Number.isFinite(v) ? v : 3));
        render();
      };
      m.querySelectorAll<HTMLInputElement>('[data-name]').forEach((el) => {
        el.oninput = () => { names[Number(el.dataset.name)] = el.value; };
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
          name: names[i].trim() || `Jogador ${i + 1}`,
          color: PLAYER_COLORS[colors[i]],
          kind: 'human' as const,
        }));
        if (new Set(players.map((p) => p.name)).size !== players.length) {
          m.querySelector('#setup-error')!.textContent = 'Os nomes precisam ser diferentes.';
          return;
        }
        hideModal();
        resolve({ players });
      };
    };
    render();
  });
}
