const EXCLUDED_ENTITY_PREFIXES = ['character:', 'console:'];

/**
 * Consulta objetos já vinculados ao EntityBindings do mundo.
 * Personagens e consoles ficam nas ramificações especializadas.
 */
export function createWorldRaycastBranch({ getEntityBindings = () => null } = {}) {
  return {
    getTargets() {
      const bindings = getEntityBindings();
      const entries = bindings?.entries?.();
      if (!Array.isArray(entries)) return [];
      return entries.flatMap(([id, object]) => {
        if (typeof id !== 'string' || !object ||
            EXCLUDED_ENTITY_PREFIXES.some(prefix => id.startsWith(prefix))) return [];
        return [{ id, object, metadata: { kind: 'world-object' } }];
      });
    }
  };
}
