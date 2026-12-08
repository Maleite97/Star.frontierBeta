import { createCharacterRuntimeManager } from '../../../character/characterRuntimeManager.js';

/**
 * Adaptador legado para manter compatibilidade com os pontos de integração e
 * testes existentes. A propriedade do ciclo de vida agora pertence ao
 * CharacterRuntimeManager, fora da camada genérica de registro do Runtime.
 */
export function createCharacterActorRuntimeSystem(options = {}) {
  return createCharacterRuntimeManager(options);
}
