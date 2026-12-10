import { createRaycastCore } from '../raycast/RaycastCore.js';
import { createCharacterRaycastBranch } from '../raycast/branches/characterRaycastBranch.js';

/**
 * Instala somente a ramificação de personagens.
 * O Core permanece extensível, mas consoles, mundo e interações não são
 * dependências desta etapa e não podem bloquear a inicialização da gameplay.
 */
export function createRaycastRuntimeSystem({
  getCharacterRuntimeManager = () => null,
  onReady = () => {}
} = {}) {
  const core = createRaycastCore();
  const characterBranch = createCharacterRaycastBranch({
    getPreparedActor: profileId => getCharacterRuntimeManager()?.getPreparedActor?.(profileId) || null
  });

  core.registerBranch('characters', characterBranch, { priority: 30 });

  return {
    priority: 80,
    initialize(context = {}) {
      context.raycastCore = core;
      context.raycastBranches = { characters: characterBranch };
      onReady(core, context.raycastBranches, context);
    },
    update(deltaSeconds, context = {}) {
      // A consulta central apenas identifica o alvo; não troca nem controla atores.
      const camera = context.cameraRegistry
        ? context.cameraRegistry.getActiveCamera()
        : typeof context.getCamera === 'function'
          ? context.getCamera()
          : context.camera;
      if (!camera) {
        core.castFromCamera({ camera: null });
        return;
      }
      const ndc = context.raycastNdc || { x: 0, y: 0 };
      core.castFromCamera({ camera, ndc, context, deltaSeconds });
    },
    shutdown() {
      core.castFromCamera({ camera: null });
    },
    dispose() {
      core.clear();
    },
    get service() { return core; },
    get branches() { return { characters: characterBranch }; }
  };
}
