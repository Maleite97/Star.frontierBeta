import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterAIManager } from '../../../character/characterAIManager.js';
import { createAlexiaAIProviderAdapter } from '../../../character/alexiaAIProviderAdapter.js';
import { createCharacterAIManagerRuntimeSystem } from './characterAIManagerSystem.js';
import { createMaxCharacterAI } from '../../../character/maxCharacterAI.js';
import { createCharacterActorRuntimeSystem } from './characterActorRuntimeSystem.js';

function makeAI(status = 'online') {
  return {
    snapshot: () => ({ id: 'alexia-onboard-ai', status }),
    getDatabase: () => ({ messages: [], knowledge: [] }),
    getConversationHistory: () => [],
    processMessage: () => ({ ok: true }),
    processUtterance: () => ({ ok: true }),
    startVoiceRecognition: () => ({ ok: true }),
    stopVoiceRecognition: () => ({ ok: true }),
    executeAuthorized: () => ({ ok: true }),
    bindCrewController: () => ({ accepted: true })
  };
}

test('Runtime registra Alexia depois do Ship Computer e inicializa o adaptador da mesma instância', async () => {
  const ai = makeAI();
  const manager = createCharacterAIManager();
  const provider = createAlexiaAIProviderAdapter({ getExistingAI: () => ai });
  const system = createCharacterAIManagerRuntimeSystem({ manager, alexiaProvider: provider });
  const context = { shipComputerAI: ai };
  const result = await system.initialize(context);
  assert.equal(result.accepted, true);
  assert.equal(context.characterAIManager, manager);
  assert.equal(manager.getProvider('alexia-ai'), provider);
  assert.equal(manager.get('alexia-ai').status, 'online');
});

test('falha da IA da Alexia é isolada e não lança erro de inicialização do Runtime', async () => {
  const ai = makeAI('offline');
  const manager = createCharacterAIManager();
  const provider = createAlexiaAIProviderAdapter({ getExistingAI: () => ai });
  const system = createCharacterAIManagerRuntimeSystem({ manager, alexiaProvider: provider });
  const context = { shipComputerAI: ai };
  const result = await system.initialize(context);
  assert.equal(result.accepted, true);
  assert.equal(result.degraded, true);
  assert.deepEqual(result.failed, ['alexia-ai']);
  assert.equal(manager.get('alexia-ai').status, 'failed');
  assert.equal(context.characterAIManager, manager);
});



test('Max e Alexia são registrados separadamente e permanecem online de forma independente', async () => {
  const onboardAI = makeAI('offline');
  const alexiaProvider = createAlexiaAIProviderAdapter({ getExistingAI: () => onboardAI });
  const maxProvider = createMaxCharacterAI();
  const manager = createCharacterAIManager();
  const system = createCharacterAIManagerRuntimeSystem({ manager, maxProvider, alexiaProvider });
  const context = { shipComputerAI: onboardAI };
  const result = await system.initialize(context);

  assert.equal(result.accepted, true);
  assert.equal(result.degraded, true);
  assert.deepEqual(result.online, ['max-character-core']);
  assert.deepEqual(result.failed, ['alexia-ai']);
  assert.equal(manager.get('max-character-core').status, 'online');
  assert.equal(manager.get('alexia-ai').status, 'failed');
  assert.notEqual(manager.getProvider('max-character-core'), manager.getProvider('alexia-ai'));
  assert.equal(context.maxAIProvider, maxProvider);
  const message = await manager.processMessage('max-character-core', 'Quem é você?');
  assert.equal(message.accepted, true);
  assert.match(message.response.response, /Max/);
});

test('falha do Max não impede a inicialização da Alexia', async () => {
  const onboardAI = makeAI('online');
  const alexiaProvider = createAlexiaAIProviderAdapter({ getExistingAI: () => onboardAI });
  const maxProvider = {
    initialize: () => ({ ok: false, reason: 'max-reasoning-engine-unavailable' }),
    shutdown() {},
    getStatus: () => 'offline',
    getSnapshot: () => ({ status: 'offline' })
  };
  const manager = createCharacterAIManager();
  const system = createCharacterAIManagerRuntimeSystem({ manager, maxProvider, alexiaProvider });
  const result = await system.initialize({ shipComputerAI: onboardAI });

  assert.equal(result.accepted, true);
  assert.deepEqual(result.online, ['alexia-ai']);
  assert.deepEqual(result.failed, ['max-character-core']);
  assert.equal(manager.get('alexia-ai').status, 'online');
});

test('alternar Max e Alexia como personagem controlado não reinicializa a inteligência da Alexia', async () => {
  let initializeCalls = 0;
  const ai = makeAI();
  const originalInitialize = ai.snapshot;
  const provider = createAlexiaAIProviderAdapter({ getExistingAI: () => ai });
  const manager = createCharacterAIManager();
  let maxInitializeCalls = 0;
  const maxCore = createMaxCharacterAI();
  const maxProvider = {
    ...maxCore,
    async initialize(context) {
      maxInitializeCalls += 1;
      return maxCore.initialize(context);
    }
  };
  const originalProvider = {
    ...provider,
    initialize(context) {
      initializeCalls += 1;
      return provider.initialize(context);
    }
  };
  const aiSystem = createCharacterAIManagerRuntimeSystem({
    manager,
    maxProvider,
    alexiaProvider: originalProvider
  });
  const context = { shipComputerAI: ai };
  await aiSystem.initialize(context);

  const max = { id: 'player-primary', data: {} };
  const alexia = { id: 'alexia-crew', data: {} };
  let active = max;
  const roster = {
    getActive: () => active,
    get: id => id === active.id ? active : (id === max.id ? max : alexia),
    update(id, patch) {
      const profile = id === max.id ? max : alexia;
      Object.assign(profile, patch);
      return profile;
    }
  };
  const actors = new Map([
    [max.id, { captureSession: () => null }],
    [alexia.id, { captureSession: () => null }]
  ]);
  const actorSystem = createCharacterActorRuntimeSystem({
    manager: roster,
    resolveActor: profile => actors.get(profile.id),
    documentRef: null
  });
  actorSystem.initialize();
  assert.equal(actorSystem.activate(alexia), true);
  active = alexia;
  assert.equal(actorSystem.activate(max), true);
  active = max;

  assert.equal(initializeCalls, 1);
  assert.equal(maxInitializeCalls, 1);
  assert.equal(manager.get('max-character-core').status, 'online');
  assert.equal(manager.getProvider('max-character-core'), maxProvider);
  assert.equal(manager.get('alexia-ai').status, 'online');
  assert.equal(manager.getProvider('alexia-ai'), originalProvider);
  assert.equal(ai.snapshot, originalInitialize);
});

test('encerrar e reinicializar o sistema mantém identidade do provedor', async () => {
  const ai = makeAI();
  const manager = createCharacterAIManager();
  const provider = createAlexiaAIProviderAdapter({ getExistingAI: () => ai });
  const system = createCharacterAIManagerRuntimeSystem({ manager, alexiaProvider: provider });
  const context = { shipComputerAI: ai };
  await system.initialize(context);
  await system.shutdown(context);
  assert.equal(manager.get('alexia-ai').status, 'offline');
  assert.equal(manager.getProvider('alexia-ai'), provider);
  await system.initialize(context);
  assert.equal(manager.get('alexia-ai').status, 'online');
});
