import { createCharacterAIManager } from '../../../character/characterAIManager.js';

const AGENTS = [
  { id: 'max-character-core', name: 'Max', role: 'player-ai', providerKey: 'maxProvider' },
  { id: 'alexia-ai', name: 'Alexia', role: 'shipboard-ai', providerKey: 'alexiaProvider' }
];

export function createCharacterAIManagerRuntimeSystem({
  manager = createCharacterAIManager(),
  maxProvider = null,
  alexiaProvider = null
} = {}) {
  if (!manager || typeof manager.register !== 'function' ||
      typeof manager.initialize !== 'function' || (!maxProvider && !alexiaProvider)) {
    throw new TypeError('O Runtime de IA precisa do gerenciador e de pelo menos um provedor.');
  }

  const providers = { maxProvider, alexiaProvider };
  const registeredIds = new Set();

  function availableAgents() {
    return AGENTS.filter(agent => providers[agent.providerKey]);
  }

  return {
    priority: 36,
    async initialize(context = {}) {
      context.characterAIManager = manager;
      const agents = availableAgents();

      for (const agent of agents) {
        const provider = providers[agent.providerKey];
        const existing = manager.getProvider?.(agent.id);
        if (!existing) {
          const registration = manager.register({
            id: agent.id,
            name: agent.name,
            role: agent.role,
            provider,
            metadata: {
              source: agent.id === 'alexia-ai' ? 'ship-computer' : 'max-character-runtime',
              ownsMemory: agent.id === 'max-character-core'
            }
          });
          if (!registration.accepted) {
            context.characterAIRegistrationErrors ||= {};
            context.characterAIRegistrationErrors[agent.id] = registration.reason;
            continue;
          }
        } else if (existing !== provider) {
          // Never silently replace a live character intelligence with another instance.
          context.characterAIRegistrationErrors ||= {};
          context.characterAIRegistrationErrors[agent.id] = 'provider-instance-already-registered';
          continue;
        }

        registeredIds.add(agent.id);
        context[agent.id === 'alexia-ai' ? 'alexiaAIProvider' : 'maxAIProvider'] = manager.getProvider(agent.id);
      }

      // Each agent is initialized independently. A failure in one provider cannot
      // prevent the other intelligence, Max, or the gameplay Runtime from starting.
      const results = await Promise.all(agents.map(async agent => {
        if (!registeredIds.has(agent.id)) {
          return { id: agent.id, accepted: false, reason: context.characterAIRegistrationErrors?.[agent.id] || 'registration-failed' };
        }
        try {
          const result = await manager.initialize(agent.id, {
            ...context,
            shipComputerAI: context.shipComputerAI,
            characterActor: agent.id === 'max-character-core' ? providers.maxProvider?.getActor?.() : undefined
          });
          return { id: agent.id, ...result };
        } catch (error) {
          return { id: agent.id, accepted: false, reason: String(error?.message || error) };
        }
      }));

      const online = results.filter(result => result.accepted).map(result => result.id);
      const failed = results.filter(result => !result.accepted).map(result => result.id);
      context.characterAIInitialization = { online, failed, results };
      return { accepted: true, degraded: failed.length > 0, online, failed, results };
    },
    update(deltaSeconds) {
      for (const agent of availableAgents()) {
        if (!registeredIds.has(agent.id)) continue;
        try {
          providers[agent.providerKey]?.update?.(deltaSeconds);
        } catch {
          // A character AI update fault is isolated to its own provider.
        }
      }
    },
    async shutdown(context = {}) {
      await Promise.all([...registeredIds].map(async id => {
        try { await manager.shutdown(id); } catch { /* isolate provider shutdown faults */ }
      }));
      for (const key of ['maxAIProvider', 'alexiaAIProvider', 'characterAIManager', 'characterAIInitialization']) {
        if (key in context) delete context[key];
      }
      registeredIds.clear();
    },
    getManager() {
      return manager;
    }
  };
}
