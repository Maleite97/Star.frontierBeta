import { createRaycastCore } from '../raycast/RaycastCore.js';
import { createCharacterRaycastBranch } from '../raycast/branches/characterRaycastBranch.js';
import { createConsoleRaycastBranch } from '../raycast/branches/consoleRaycastBranch.js';
import { createWorldRaycastBranch } from '../raycast/branches/worldRaycastBranch.js';

/**
 * Instala o Raycast Core no contexto compartilhado do Runtime.
 * A mira é consultada sob demanda; não há seleção ou troca automática de ator.
 */
export function createRaycastRuntimeSystem({
  getCharacterRuntimeManager = () => null,
  onReady = () => {}
} = {}) {
  const core = createRaycastCore();
  const consoleBranch = createConsoleRaycastBranch();
  const characterBranch = createCharacterRaycastBranch({
    getPreparedActor: profileId => getCharacterRuntimeManager()?.getPreparedActor?.(profileId) || null
  });
  const worldBranch = createWorldRaycastBranch({
    getEntityBindings: () => currentContext?.entityBindings || null
  });
  let currentContext = null;

  core.registerBranch('characters', characterBranch, { priority: 30 });
  core.registerBranch('consoles', consoleBranch, { priority: 20 });
  core.registerBranch('world', worldBranch, { priority: 0 });

  return {
    priority: 80,
    initialize(context = {}) {
      currentContext = context;
      context.raycastCore = core;
      context.raycastBranches = {
        characters: characterBranch,
        consoles: consoleBranch,
        world: worldBranch
      };
      onReady(core, context.raycastBranches, context);
    },
    update() {
      // Consultas são disparadas pela mira/entrada do jogador, não a cada frame.
    },
    shutdown() {
      core.castFromCamera({ camera: null });
      currentContext = null;
    },
    dispose() {
      consoleBranch.clear();
      core.clear();
    },
    get service() { return core; },
    get branches() {
      return { characters: characterBranch, consoles: consoleBranch, world: worldBranch };
    }
  };
}
