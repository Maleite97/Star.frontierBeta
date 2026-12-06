const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));

function normalizeAgentId(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error || 'unknown-error');
}

/**
 * Central lifecycle registry for independent character AIs.
 *
 * This manager owns registration and lifecycle only. Each character keeps its
 * own provider, memory store, personality and permissions. It deliberately
 * does not create Three.js actors or own the Ship Computer AI implementation.
 */
export function createCharacterAIManager({ onStatusChange = () => {} } = {}) {
  if (typeof onStatusChange !== 'function') {
    throw new TypeError('onStatusChange precisa ser uma função.');
  }

  const agents = new Map();
  let disposed = false;

  function notify(record, previousStatus) {
    try {
      onStatusChange({
        id: record.id,
        name: record.name,
        role: record.role,
        status: record.status,
        previousStatus,
        error: record.lastError
      });
    } catch {
      // Observers and UI integrations must never interrupt an AI lifecycle.
    }
  }

  function setStatus(record, status, error = null) {
    const previousStatus = record.status;
    record.status = status;
    record.lastError = error;
    if (previousStatus !== status || error) notify(record, previousStatus);
  }

  function readProviderSnapshot(record) {
    try {
      if (typeof record.provider.getSnapshot === 'function') {
        return record.provider.getSnapshot();
      }
      if (typeof record.provider.snapshot === 'function') {
        return record.provider.snapshot();
      }
    } catch (error) {
      return { available: false, error: describeError(error) };
    }
    return null;
  }

  function describe(record) {
    const snapshot = readProviderSnapshot(record);
    let providerStatus = snapshot?.status || null;
    if (!providerStatus && typeof record.provider.getStatus === 'function') {
      try { providerStatus = record.provider.getStatus(); } catch { providerStatus = 'unknown'; }
    }
    return {
      id: record.id,
      name: record.name,
      role: record.role,
      status: record.status === 'online' && providerStatus && providerStatus !== 'online'
        ? providerStatus
        : record.status,
      providerStatus,
      metadata: clone(record.metadata),
      lastError: record.lastError,
      snapshot
    };
  }

  function getRecord(id) {
    return agents.get(normalizeAgentId(id)) || null;
  }

  function register({ id, name, role = 'companion', provider, metadata = {} } = {}) {
    if (disposed) return { accepted: false, reason: 'manager-disposed' };
    const agentId = normalizeAgentId(id);
    const agentName = typeof name === 'string' ? name.trim() : '';
    const agentRole = typeof role === 'string' ? role.trim() : '';

    if (!agentId || !agentName || !agentRole || !provider ||
        typeof provider !== 'object' || Array.isArray(provider)) {
      return { accepted: false, reason: 'invalid-agent' };
    }
    if (agents.has(agentId)) return { accepted: false, reason: 'duplicate-agent-id' };
    if (metadata == null || typeof metadata !== 'object' || Array.isArray(metadata)) {
      return { accepted: false, reason: 'invalid-metadata' };
    }

    const record = {
      id: agentId,
      name: agentName,
      role: agentRole,
      provider,
      metadata: clone(metadata),
      status: 'registered',
      lastError: null,
      initializePromise: null,
      shutdownPromise: null
    };
    agents.set(agentId, record);
    notify(record, null);
    return { accepted: true, agent: describe(record) };
  }

  async function initialize(id, context = {}) {
    if (disposed) return { accepted: false, reason: 'manager-disposed' };
    const record = getRecord(id);
    if (!record) return { accepted: false, reason: 'agent-not-found' };
    if (record.status === 'online') {
      return { accepted: true, changed: false, agent: describe(record) };
    }
    if (record.initializePromise) return record.initializePromise;
    if (record.status === 'shutting-down') {
      return { accepted: false, reason: 'agent-shutting-down' };
    }

    setStatus(record, 'initializing');
    const task = (async () => {
      try {
        const result = await record.provider.initialize?.(context);
        if (result === false || result?.ok === false || result?.accepted === false) {
          const reason = result?.reason || 'provider-initialization-rejected';
          setStatus(record, 'failed', reason);
          return { accepted: false, reason, agent: describe(record) };
        }
        setStatus(record, 'online');
        return { accepted: true, changed: true, agent: describe(record) };
      } catch (error) {
        const reason = describeError(error);
        setStatus(record, 'failed', reason);
        return { accepted: false, reason: 'provider-initialization-failed', error: reason, agent: describe(record) };
      }
    })();
    record.initializePromise = task;
    try {
      return await task;
    } finally {
      record.initializePromise = null;
    }
  }

  async function initializeAll(contextForAgent = () => ({})) {
    if (typeof contextForAgent !== 'function') {
      throw new TypeError('contextForAgent precisa ser uma função.');
    }
    const ids = [...agents.keys()];
    return Promise.all(ids.map(async id => {
      try {
        const context = await contextForAgent(describe(getRecord(id)));
        return await initialize(id, context);
      } catch (error) {
        const record = getRecord(id);
        const reason = describeError(error);
        if (record) setStatus(record, 'failed', reason);
        return { accepted: false, reason: 'agent-context-failed', error: reason, agent: record ? describe(record) : null };
      }
    }));
  }

  async function shutdown(id, context = {}) {
    const record = getRecord(id);
    if (!record) return { accepted: false, reason: 'agent-not-found' };
    if (record.shutdownPromise) return record.shutdownPromise;
    if (record.initializePromise) await record.initializePromise;
    if (record.status === 'registered' || record.status === 'offline') {
      return { accepted: true, changed: false, agent: describe(record) };
    }

    setStatus(record, 'shutting-down');
    const task = (async () => {
      try {
        await record.provider.shutdown?.(context);
        setStatus(record, 'offline');
        return { accepted: true, changed: true, agent: describe(record) };
      } catch (error) {
        const reason = describeError(error);
        setStatus(record, 'failed', reason);
        return { accepted: false, reason: 'provider-shutdown-failed', error: reason, agent: describe(record) };
      }
    })();
    record.shutdownPromise = task;
    try {
      return await task;
    } finally {
      record.shutdownPromise = null;
    }
  }

  async function shutdownAll(contextForAgent = () => ({})) {
    if (typeof contextForAgent !== 'function') {
      throw new TypeError('contextForAgent precisa ser uma função.');
    }
    return Promise.all([...agents.keys()].map(async id => {
      try {
        return await shutdown(id, await contextForAgent(describe(getRecord(id))));
      } catch (error) {
        return { accepted: false, reason: 'agent-context-failed', error: describeError(error) };
      }
    }));
  }

  async function processMessage(id, message, context = {}) {
    const record = getRecord(id);
    if (!record) return { accepted: false, reason: 'agent-not-found' };
    let providerStatus = null;
    try { providerStatus = record.provider.getStatus?.() || readProviderSnapshot(record)?.status || null; } catch { providerStatus = 'unknown'; }
    if (record.status !== 'online' || (providerStatus && providerStatus !== 'online')) {
      return { accepted: false, reason: 'agent-offline' };
    }
    if (typeof record.provider.processMessage !== 'function') {
      return { accepted: false, reason: 'messaging-not-supported' };
    }
    try {
      return {
        accepted: true,
        response: await record.provider.processMessage(message, context)
      };
    } catch (error) {
      return { accepted: false, reason: 'message-processing-failed', error: describeError(error) };
    }
  }

  function unregister(id) {
    const record = getRecord(id);
    if (!record) return { accepted: false, reason: 'agent-not-found' };
    if (record.status === 'online' || record.status === 'initializing' ||
        record.status === 'shutting-down' || record.initializePromise || record.shutdownPromise) {
      return { accepted: false, reason: 'agent-must-be-offline' };
    }
    agents.delete(record.id);
    return { accepted: true };
  }

  function get(id) {
    const record = getRecord(id);
    return record ? describe(record) : null;
  }

  function getProvider(id) {
    return getRecord(id)?.provider || null;
  }

  function list() {
    return [...agents.values()].map(describe);
  }

  async function dispose() {
    if (disposed) return [];
    const results = await shutdownAll();
    for (const record of agents.values()) {
      if (record.status !== 'online' && record.status !== 'initializing' &&
          record.status !== 'shutting-down') agents.delete(record.id);
    }
    disposed = true;
    return results;
  }

  return Object.freeze({
    register,
    initialize,
    initializeAll,
    shutdown,
    shutdownAll,
    processMessage,
    unregister,
    get,
    getProvider,
    list,
    dispose,
    get disposed() { return disposed; }
  });
}
