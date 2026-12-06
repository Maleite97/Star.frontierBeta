import { createPositronicInteractionProximity } from '../character/positronic/positronicInteractionProximity.js';

export function registerGameplayActions({
  document,
  THREE,
  getElement,
  state,
  isActive,
  mine,
  getAsteroids,
  getShip,
  getAsteroidSystem,
  setAsteroids,
  save,
  updateWallet,
  shipAudio,
  characterAudio,
  toast,
  getNpcReady,
  setNpcReady
}) {
  const stationInteraction = createPositronicInteractionProximity({ hysteresis: 0.5 });

  getElement('mine-btn')?.addEventListener('click', () => {
    if (!isActive()) return;
    mine?.();
  });

  getElement('fire-btn')?.addEventListener('click', () => {
    toast('Canhões de pulso: sistema de combate em desenvolvimento.');
  });

  getElement('interact-btn')?.addEventListener('click', () => {
    if (!isActive()) return;
    const ship = getShip();
    if (!ship?.position) return;
    const snapshot = stationInteraction.update(ship.position, [{
      id: 'station-trader',
      name: 'Comerciante da estação',
      position: { x: 24, y: 3, z: -65 },
      displayRadius: 22,
      interactionRadius: 22,
      authorized: true,
      activate: () => {
        characterAudio.playInteract();
        shipAudio.playConsole();
        const bubble = getElement('npc-bubble');
        if (!getNpcReady()) {
          setNpcReady(true);
          if (bubble) {
            bubble.innerHTML = `
              <b>Comerciante da estação</b>
              <p>Posso comprar seu minério por 8 créditos a unidade. Use INTERAGIR novamente para vender.</p>
              <button id="npc-close">FECHAR</button>
            `;
            bubble.classList.remove('hidden');
            getElement('npc-close')?.addEventListener('click', () => bubble.classList.add('hidden'));
          }
          return;
        }
        if (state.cargo > 0) {
          const gain = state.cargo * 8;
          state.credits += gain;
          state.cargo = 0;
          save();
          updateWallet();
          toast(`Carga vendida: +${gain} créditos.`);
          if (bubble) {
            bubble.innerHTML = `
              <b>Comerciante</b>
              <p>Negócio fechado. Volte quando tiver mais minério.</p>
              <button id="npc-close">FECHAR</button>
            `;
            getElement('npc-close')?.addEventListener('click', () => bubble.classList.add('hidden'));
          }
        } else {
          toast('Você não tem minério para vender.');
        }
        setNpcReady(false);
      }
    }]);
    if (!snapshot.canInteract) {
      toast('Aproxime-se da estação para interagir.');
      return;
    }
    stationInteraction.activate();
  });
}
