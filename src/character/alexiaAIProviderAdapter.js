/**
 * Adapter for the one existing Alexia intelligence owned by Ship Computer.
 * It never constructs an AI, memory database, voice engine or positronic core.
 */
export function createAlexiaAIProviderAdapter({ getExistingAI } = {}) {
  if (typeof getExistingAI !== 'function') {
    throw new TypeError('O adaptador da Alexia precisa receber o provedor existente.');
  }

  let ai = null;
  let initialized = false;

  function resolveAI(context = {}) {
    const existing = getExistingAI();
    const contextual = context.shipComputerAI;
    if (!existing || !contextual || existing !== contextual) {
      return { ok: false, reason: 'ship-computer-ai-instance-mismatch' };
    }
    const required = [
      'snapshot', 'processMessage', 'processUtterance', 'getDatabase',
      'getConversationHistory', 'startVoiceRecognition', 'stopVoiceRecognition',
      'executeAuthorized', 'bindCrewController'
    ];
    if (required.some(method => typeof existing[method] !== 'function')) {
      return { ok: false, reason: 'existing-alexia-ai-contract-incomplete' };
    }
    return { ok: true, ai: existing };
  }

  function getAI() {
    return ai || getExistingAI() || null;
  }

  function getSnapshot() {
    const current = getAI();
    if (!current) return { id: 'alexia-ai', status: 'unavailable' };
    try {
      return current.snapshot();
    } catch (error) {
      return { id: 'alexia-ai', status: 'error', error: String(error?.message || error) };
    }
  }

  return Object.freeze({
    id: 'alexia-ai',
    name: 'Alexia',
    role: 'shipboard-ai',

    initialize(context = {}) {
      const resolved = resolveAI(context);
      if (!resolved.ok) return { ok: false, reason: resolved.reason };
      const status = resolved.ai.snapshot()?.status;
      if (status !== 'online') {
        return { ok: false, reason: 'ship-computer-not-online', status: status || 'unknown' };
      }
      ai = resolved.ai;
      if (initialized) return { ok: true, changed: false, reusedExistingInstance: true };
      initialized = true;
      return { ok: true, reusedExistingInstance: true, status };
    },

    // Ship Computer owns the actual power/voice shutdown. The manager's
    // shutdown marks this provider offline; it must not power down the ship.
    shutdown() {
      initialized = false;
      return { ok: true, delegated: true, owner: 'ship-computer' };
    },

    getStatus() {
      return getSnapshot().status || 'unknown';
    },
    getSnapshot,
    getDatabase() {
      return getAI()?.getDatabase?.() ?? null;
    },
    setName(name) {
      return getAI()?.setName?.(name) ?? { accepted: false, reason: 'alexia-ai-unavailable' };
    },
    learn(entry) {
      return getAI()?.learn?.(entry) ?? { accepted: false, reason: 'alexia-ai-unavailable' };
    },
    searchKnowledge(query) {
      return getAI()?.searchKnowledge?.(query) ?? [];
    },
    connectPositronicMemoryKernel(kernel) {
      return getAI()?.connectPositronicMemoryKernel?.(kernel) ?? { accepted: false, reason: 'alexia-ai-unavailable' };
    },
    activateMemoryBranch() {
      return getAI()?.activateMemoryBranch?.() ?? { ok: false, reason: 'alexia-ai-unavailable' };
    },
    deactivateMemoryBranch() {
      return getAI()?.deactivateMemoryBranch?.() ?? { ok: false, reason: 'alexia-ai-unavailable' };
    },
    addBranchMemory(entry) {
      return getAI()?.addBranchMemory?.(entry) ?? { accepted: false, reason: 'alexia-ai-unavailable' };
    },
    shareBranchMemory(entry) {
      return getAI()?.shareBranchMemory?.(entry) ?? { accepted: false, reason: 'alexia-ai-unavailable' };
    },
    recallBranchMemory(query, options) {
      return getAI()?.recallBranchMemory?.(query, options) ?? [];
    },
    getMemoryStatus() {
      return getAI()?.getMemoryStatus?.() ?? { active: false, backend: 'unavailable', branches: [], sharedEntries: 0 };
    },
    getConversationHistory(limit) {
      return getAI()?.getConversationHistory?.(limit) ?? [];
    },
    processMessage(message, options) {
      const current = getAI();
      if (!current) return { ok: false, reason: 'alexia-ai-unavailable' };
      return current.processMessage(message, options);
    },
    processUtterance(utterance) {
      const current = getAI();
      if (!current) return { ok: false, reason: 'alexia-ai-unavailable' };
      return current.processUtterance(utterance);
    },
    startVoiceRecognition(options) {
      const current = getAI();
      if (!current) return { ok: false, started: false, reason: 'alexia-ai-unavailable' };
      return current.startVoiceRecognition(options);
    },
    stopVoiceRecognition() {
      const current = getAI();
      if (!current) return { ok: true, stopped: false };
      return current.stopVoiceRecognition();
    },
    executeAuthorized(command) {
      const current = getAI();
      if (!current) return { ok: false, reason: 'alexia-ai-unavailable' };
      return current.executeAuthorized(command);
    },
    runPatrol() {
      const current = getAI();
      if (!current) return { ok: false, reason: 'alexia-ai-unavailable' };
      return current.runPatrol();
    },
    diagnose(systemId) {
      const current = getAI();
      if (!current) return { ok: false, reason: 'alexia-ai-unavailable' };
      return current.diagnose(systemId);
    },
    bindCrewController(controller) {
      const current = getAI();
      if (!current) return { accepted: false, reason: 'alexia-ai-unavailable' };
      return current.bindCrewController(controller);
    },
    subscribe(listener) {
      const current = getAI();
      if (!current) return () => {};
      return current.subscribe?.(listener) || (() => {});
    }
  });
}
