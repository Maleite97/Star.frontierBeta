/**
 * Owns the frame-level gameplay sequence. Domain behavior stays in its
 * dedicated modules; this system defines their deterministic update order.
 */
const REQUIRED_PHASES = [
  'updateEnvironment',
  'updateCharacterMode',
  'updateLanding',
  'updateWorld',
  'render',
  'updateHud'
];

export function createGameplayRuntimeSystem(dependencies = {}) {
  const {
    isActive = () => true,
    isRendererReady = () => true
  } = dependencies;

  for (const name of REQUIRED_PHASES) {
    if (typeof dependencies[name] !== 'function') {
      throw new TypeError('A fase de gameplay "' + name + '" precisa ser uma função.');
    }
  }
  if (typeof isActive !== 'function' || typeof isRendererReady !== 'function') {
    throw new TypeError('Os verificadores de estado da gameplay precisam ser funções.');
  }

  return {
    priority: 40,
    update(deltaSeconds, context = {}) {
      if (!isActive(context) || !isRendererReady(context)) return false;

      const runDiagnosticPhase = (phase, callback) => {
        try {
          return callback(deltaSeconds, context);
        } catch (error) {
          if (error && typeof error === 'object') error.runtimePhase = phase;
          console.error('[SF gameplay phase failed]', phase, error?.stack || error);
          throw error;
        }
      };
      runDiagnosticPhase('updateEnvironment', dependencies.updateEnvironment);
      runDiagnosticPhase('updateCharacterMode', dependencies.updateCharacterMode);
      runDiagnosticPhase('updateLanding', dependencies.updateLanding);
      runDiagnosticPhase('updateWorld', dependencies.updateWorld);
      runDiagnosticPhase('render', dependencies.render);
      runDiagnosticPhase('updateHud', dependencies.updateHud);
      return true;
    }
  };
}
