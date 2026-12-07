export function createWorldRuntimeSystem({
  isReady,
  initializeWorld,
  registerEntities = () => {},
  onWorldReady = () => {},
  onShutdown = () => {},
  onStage = () => {}
}) {
  if (typeof isReady !== 'function' || typeof initializeWorld !== 'function') {
    throw new TypeError('O sistema de mundo precisa de verificadores e inicializador.');
  }
  for (const [name, callback] of Object.entries({
    registerEntities, onWorldReady, onShutdown, onStage
  })) {
    if (typeof callback !== 'function') {
      throw new TypeError(name + ' precisa ser uma função.');
    }
  }

  let initializedWorld = null;

  return {
    priority: 20,
    async initialize(context = {}) {
      onStage('inicialização do mundo Three.js');
      if (!isReady()) initializedWorld = await initializeWorld(context);
      if (!initializedWorld || typeof initializedWorld !== 'object') {
        throw new Error('A inicialização do mundo não retornou um contexto válido.');
      }
      context.world = initializedWorld;
      // Runs on every Runtime session, including when the Three.js world is reused.
      await onWorldReady(initializedWorld, context);
      registerEntities(context);
    },
    async shutdown(context = {}) {
      if (!initializedWorld) return false;
      await onShutdown(initializedWorld, context);
      return true;
    }
  };
}
