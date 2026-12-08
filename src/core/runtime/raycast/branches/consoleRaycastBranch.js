/**
 * Registro de alvos de console para a mira.
 * Os consoles continuam pertencendo aos seus sistemas; esta ramificação guarda
 * somente referências visuais e metadados necessários à identificação.
 */
export function createConsoleRaycastBranch() {
  const consoles = new Map();

  function registerConsole({ id, object, metadata = null } = {}) {
    if (typeof id !== 'string' || !id.trim() || !object || typeof object !== 'object') {
      throw new TypeError('Um console precisa de ID e objeto visual válidos.');
    }
    consoles.set(id, { id, object, metadata, kind: 'console' });
    return () => {
      if (consoles.get(id)?.object !== object) return false;
      return consoles.delete(id);
    };
  }

  return {
    registerConsole,
    unregisterConsole(id) { return consoles.delete(String(id)); },
    getTargets() { return [...consoles.values()]; },
    clear() { consoles.clear(); }
  };
}
