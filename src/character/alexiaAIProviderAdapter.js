/**
 * Adapter for the one existing Alexia intelligence owned by Ship Computer.
 * It never constructs an AI, memory database, voice engine or positronic core.
 */
export function createAlexiaAIProviderAdapter({ getExistingAI, getCrewController = () => null } = {}) {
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
      'executeAuthorized'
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

  // A ponte de comandos vive no subsistema de personagens. O Ship Computer
  // recebe apenas o resultado da conversa e nunca retém o ator/controlador físico.
  function dispatchCrewCommand(result) {
    const command = result?.crewCommand;
    if (!command) return result;
    const { crewCommand, ...base } = result;
    const controller = getCrewController?.();
    if (!controller) {
      return { ...base, ok: false, intent: 'crew-unavailable', response: 'Meu corpo físico ainda não está conectado ao Runtime.' };
    }

    if (command.action === 'status') {
      const crew = controller.getSnapshot?.();
      if (!crew || crew.status !== 'online') {
        return { ...base, ok: false, intent: 'crew-unavailable', crew, response: 'Meu corpo físico está offline no momento.' };
      }
      const position = crew.position || {};
      const coordinates = ['x', 'y', 'z'].every(axis => Number.isFinite(position[axis]))
        ? `posição local X ${position.x.toFixed(1)}, Y ${position.y.toFixed(1)}, Z ${position.z.toFixed(1)}`
        : 'posição local indisponível';
      const character = crew.character || {};
      const details = [];
      if (Number.isFinite(character.health)) details.push(`integridade ${Math.round(character.health)}%`);
      if (Number.isFinite(character.stamina)) details.push(`reserva física ${Math.round(character.stamina)}%`);
      if (character.mode === 'ship-control') details.push('em console de pilotagem');
      else if (character.mode === 'on-foot') details.push('em modo a pé');
      if (typeof character.grounded === 'boolean') details.push(character.grounded ? 'estável no solo' : 'fora do solo');
      const control = crew.playerControlled ? 'sob controle manual do jogador' : 'sob controle autônomo';
      return { ...base, ok: true, intent: 'crew-status', crew, response: `Estou online e ${control}. ${coordinates}. ${details.join('; ') || 'Estado físico disponível no relatório'}.` };
    }

    if (command.action === 'stop') {
      const action = controller.stop?.();
      return {
        ...base,
        ok: action?.accepted === true || action?.reason === 'player-control-active',
        intent: action?.reason === 'player-control-active' ? 'crew-stop-paused' : 'crew-stop',
        result: action,
        response: action?.reason === 'player-control-active'
          ? 'Estou sob controle manual neste momento. Não vou disputar os comandos de movimento.'
          : action?.accepted ? 'Movimento interrompido. Estou parada.' : 'Não consegui interromper o movimento.'
      };
    }

    if (command.action === 'move') {
      const action = controller.move?.({
        direction: command.direction,
        durationSeconds: command.durationSeconds
      });
      if (action?.accepted) {
        return { ...base, ok: true, intent: 'crew-move', result: action, response: 'Iniciando deslocamento curto conforme solicitado.' };
      }
      if (action?.reason === 'player-control-active') {
        return { ...base, ok: true, intent: 'crew-move-paused', result: action, response: 'Estou sob controle manual neste momento. Não vou disputar os comandos de movimento.' };
      }
      return { ...base, ok: false, intent: 'crew-move-rejected', result: action, response: 'Não consegui iniciar esse deslocamento.' };
    }

    return { ...base, ok: false, intent: 'crew-command-unsupported', response: 'Esse comando de tripulação não está disponível.' };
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
      return dispatchCrewCommand(current.processMessage(message, options));
    },
    processUtterance(utterance) {
      const current = getAI();
      if (!current) return { ok: false, reason: 'alexia-ai-unavailable' };
      return dispatchCrewCommand(current.processUtterance(utterance));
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
    subscribe(listener) {
      const current = getAI();
      if (!current) return () => {};
      return current.subscribe?.(listener) || (() => {});
    }
  });
}
