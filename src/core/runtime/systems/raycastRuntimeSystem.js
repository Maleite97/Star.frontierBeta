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
  const diagnosticsApi = Object.freeze({
    latest: () => core.getDiagnostics(),
    history: () => core.getDiagnosticHistory()
  });
  const characterBranch = createCharacterRaycastBranch({
    getPreparedActor: profileId => getCharacterRuntimeManager()?.getPreparedActor?.(profileId) || null
  });

  core.registerBranch('characters', characterBranch, { priority: 30 });

  return {
    priority: 80,
    initialize(context = {}) {
      context.raycastCore = core;
      context.raycastBranches = { characters: characterBranch };
      // Acesso de diagnóstico para inspeção remota no WebView/Android.
      globalThis.__starFrontierRaycastDiagnostics = diagnosticsApi;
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
      if (globalThis.__starFrontierRaycastDiagnostics === diagnosticsApi) {
        delete globalThis.__starFrontierRaycastDiagnostics;
      }
      core.clear();
    },
    get service() { return core; },
    get branches() { return { characters: characterBranch }; }
  };
}
