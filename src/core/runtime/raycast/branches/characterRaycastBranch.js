const CHARACTER_TARGETS = Object.freeze([
  { profileId: 'player-primary', entityId: 'character:player', label: 'Max' },
  { profileId: 'alexia-crew', entityId: 'character:alexia', label: 'Alexia' }
]);

/**
 * Adapta os atores preparados pelo Character Runtime Manager para o Raycast.
 * Esta ramificação apenas consulta os corpos existentes; nunca os cria ou atualiza.
 */
export function createCharacterRaycastBranch({ getPreparedActor } = {}) {
  if (typeof getPreparedActor !== 'function') {
    throw new TypeError('Character Raycast precisa consultar o Character Runtime Manager.');
  }

  return {
    getTargets() {
      return CHARACTER_TARGETS.flatMap(({ profileId, entityId, label }) => {
        const actor = getPreparedActor(profileId);
        const object = actor?.group;
        if (!object || typeof object !== 'object') return [];
        return [{
          id: entityId,
          profileId,
          label,
          object,
          // A visibilidade controla a renderização, não a existência do alvo para consultas.
          raycastWhenInvisible: true,
          metadata: { kind: 'character', profileId, label }
        }];
      });
    }
  };
}

export { CHARACTER_TARGETS };
