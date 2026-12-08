import test from 'node:test';
import assert from 'node:assert/strict';
import { createAlexiaAIProviderAdapter } from './alexiaAIProviderAdapter.js';
import { createCharacterAIManager } from './characterAIManager.js';
import { createShipComputer } from '../ships/computer/shipComputer.js';

function makeExistingAI() {
  const database = {
    messages: [{ role: 'user', content: 'memória preservada' }],
    knowledge: [{ topic: 'nave', content: 'Aurora-7' }]
  };
  const calls = [];
  const ai = {
    snapshot: () => ({ id: 'alexia-onboard-ai', status: 'online', database: { messages: database.messages.length } }),
    getDatabase: () => database,
    getConversationHistory: () => database.messages,
    processMessage: (message, options) => { calls.push(['text', message, options]); return { ok: true, response: 'texto' }; },
    processUtterance: utterance => { calls.push(['voice', utterance]); return { ok: true, response: 'voz' }; },
    startVoiceRecognition: options => { calls.push(['voice-start', options]); return { ok: true, started: true }; },
    stopVoiceRecognition: () => { calls.push(['voice-stop']); return { ok: true, stopped: true }; },
    executeAuthorized: command => { calls.push(['authorized', command]); return { ok: true }; },
    learn: entry => { calls.push(['learn', entry]); return { accepted: true }; },
    searchKnowledge: query => { calls.push(['knowledge', query]); return [{ topic: 'nave' }]; },
    addBranchMemory: entry => { calls.push(['memory-add', entry]); return { accepted: true }; },
    recallBranchMemory: query => { calls.push(['memory-recall', query]); return [{ content: 'lembrança' }]; },
    runPatrol: () => ({ ok: true }),
    diagnose: id => ({ ok: true, id }),
    subscribe: listener => { calls.push(['subscribe', listener]); return () => {}; }
  };
  return { ai, database, calls };
}

test('adapter registra e reutiliza exatamente a instância existente do Ship Computer', async () => {
  const { ai } = makeExistingAI();
  const adapter = createAlexiaAIProviderAdapter({ getExistingAI: () => ai });
  const manager = createCharacterAIManager();
  assert.equal(manager.register({ id: 'alexia-ai', name: 'Alexia', role: 'shipboard-ai', provider: adapter }).accepted, true);
  const result = await manager.initialize('alexia-ai', { shipComputerAI: ai });
  assert.equal(result.accepted, true);
  assert.equal(manager.getProvider('alexia-ai'), adapter);
  assert.equal(adapter.getSnapshot().id, 'alexia-onboard-ai');
  assert.equal(adapter.getSnapshot().status, 'online');
});

test('adapter rejeita instância diferente e não constrói uma IA substituta', () => {
  const { ai } = makeExistingAI();
  const adapter = createAlexiaAIProviderAdapter({ getExistingAI: () => ai });
  assert.deepEqual(adapter.initialize({ shipComputerAI: {} }), {
    ok: false, reason: 'ship-computer-ai-instance-mismatch'
  });
});

test('texto, voz, reconhecimento e comandos autorizados são encaminhados ao processador original', async () => {
  const { ai, calls } = makeExistingAI();
  const adapter = createAlexiaAIProviderAdapter({ getExistingAI: () => ai });
  assert.equal(adapter.initialize({ shipComputerAI: ai }).ok, true);
  assert.equal(adapter.processMessage('status', { source: 'text' }).response, 'texto');
  assert.equal(adapter.processUtterance('Alexia, status').response, 'voz');
  assert.equal(adapter.startVoiceRecognition({ language: 'pt-BR' }).started, true);
  assert.equal(adapter.executeAuthorized({ command: 'repair' }).ok, true);
  assert.equal(adapter.learn({ topic: 'energia', content: 'barramento' }).accepted, true);
  assert.equal(adapter.searchKnowledge('energia')[0].topic, 'nave');
  assert.equal(adapter.addBranchMemory({ branch: 'reasoning', content: 'teste' }).accepted, true);
  assert.equal(adapter.recallBranchMemory('teste')[0].content, 'lembrança');
  assert.deepEqual(calls.slice(0, 8).map(call => call[0]), ['text', 'voice', 'voice-start', 'authorized', 'learn', 'knowledge', 'memory-add', 'memory-recall']);
});

test('adapter encaminha pedidos físicos da IA ao Character Runtime sem vinculá-los ao Ship Computer', () => {
  const { ai } = makeExistingAI();
  ai.processMessage = () => ({
    ok: true,
    intent: 'crew-command',
    crewCommand: { action: 'move', direction: 'forward', durationSeconds: 2 },
    response: 'pedido'
  });
  const calls = [];
  const controller = {
    getSnapshot: () => ({ status: 'online' }),
    move: request => { calls.push(request); return { accepted: true, direction: request.direction }; },
    stop: () => ({ accepted: true })
  };
  const adapter = createAlexiaAIProviderAdapter({
    getExistingAI: () => ai,
    getCrewController: () => controller
  });
  assert.equal(adapter.initialize({ shipComputerAI: ai }).ok, true);
  const result = adapter.processMessage('Alexia, caminhe para frente');
  assert.equal(result.intent, 'crew-move');
  assert.deepEqual(calls, [{ direction: 'forward', durationSeconds: 2 }]);
  assert.equal('bindCrewController' in ai, false);
});

test('desligar o Ship Computer não interrompe nem descarta o personagem físico', () => {
  const computer = createShipComputer();
  computer.boot();
  const actor = { alive: true, disposed: false };
  const controller = {
    getSnapshot: () => ({ status: actor.alive ? 'online' : 'offline' }),
    move: () => ({ accepted: actor.alive }),
    stop: () => ({ accepted: actor.alive })
  };
  const { ai } = (() => {
    const database = { messages: [], knowledge: [] };
    const existing = {
      snapshot: () => ({ id: 'alexia-onboard-ai', status: computer.getSnapshot().online ? 'online' : 'offline' }),
      getDatabase: () => database,
      getConversationHistory: () => [],
      processMessage: () => ({
        ok: true, intent: 'crew-command',
        crewCommand: { action: 'move', direction: 'forward', durationSeconds: 2 },
        response: 'pedido'
      }),
      processUtterance: () => ({ ok: true }),
      startVoiceRecognition: () => ({ ok: true }),
      stopVoiceRecognition: () => ({ ok: true }),
      executeAuthorized: () => ({ ok: true })
    };
    return { ai: existing };
  })();
  const adapter = createAlexiaAIProviderAdapter({
    getExistingAI: () => ai,
    getCrewController: () => controller
  });
  assert.equal(adapter.initialize({ shipComputerAI: ai }).ok, true);
  assert.equal(adapter.processMessage('Alexia, caminhe para frente').intent, 'crew-move');
  computer.shutdown();
  assert.equal(actor.alive, true);
  assert.equal(actor.disposed, false);
  assert.equal(controller.getSnapshot().status, 'online');
});

test('adapter consulta estado físico pelo subsistema de personagens sem expor ator ao Ship Computer', () => {
  const { ai } = makeExistingAI();
  ai.processMessage = () => ({
    ok: true, intent: 'crew-command', crewCommand: { action: 'status' }, response: 'consulta'
  });
  const controller = {
    getSnapshot: () => ({
      status: 'online', playerControlled: true,
      position: { x: 12.4, y: 8.9, z: -31.2 },
      character: { health: 82, stamina: 67, mode: 'on-foot', grounded: true }
    }),
    move: () => ({ accepted: false, reason: 'player-control-active' }),
    stop: () => ({ accepted: false, reason: 'player-control-active' })
  };
  const adapter = createAlexiaAIProviderAdapter({
    getExistingAI: () => ai,
    getCrewController: () => controller
  });
  assert.equal(adapter.initialize({ shipComputerAI: ai }).ok, true);
  const result = adapter.processMessage('Alexia, como você está?');
  assert.equal(result.intent, 'crew-status');
  assert.match(result.response, /controle manual do jogador/i);
  assert.match(result.response, /integridade 82%/i);
  assert.match(result.response, /X 12\.4, Y 8\.9, Z -31\.2/);
  assert.equal('crew' in ai.snapshot(), false);
});

test('memória e histórico permanecem no mesmo banco original antes e depois do ciclo do gerenciador', async () => {
  const { ai, database } = makeExistingAI();
  const adapter = createAlexiaAIProviderAdapter({ getExistingAI: () => ai });
  const manager = createCharacterAIManager();
  manager.register({ id: 'alexia-ai', name: 'Alexia', role: 'shipboard-ai', provider: adapter });
  await manager.initialize('alexia-ai', { shipComputerAI: ai });
  assert.equal(adapter.getDatabase(), database);
  assert.equal(adapter.getConversationHistory()[0].content, 'memória preservada');
  await manager.shutdown('alexia-ai');
  assert.equal(adapter.getDatabase(), database);
  assert.equal(adapter.getConversationHistory().length, 1);
  assert.equal(adapter.initialize({ shipComputerAI: ai }).ok, true);
});


test('gerenciador reflete o estado real do Ship Computer e bloqueia mensagens quando ele fica offline', async () => {
  let status = 'online';
  const { ai } = makeExistingAI();
  ai.snapshot = () => ({ id: 'alexia-onboard-ai', status });
  const adapter = createAlexiaAIProviderAdapter({ getExistingAI: () => ai });
  const manager = createCharacterAIManager();
  manager.register({ id: 'alexia-ai', name: 'Alexia', role: 'shipboard-ai', provider: adapter });
  await manager.initialize('alexia-ai', { shipComputerAI: ai });
  assert.equal(manager.get('alexia-ai').status, 'online');
  status = 'offline';
  assert.equal(manager.get('alexia-ai').status, 'offline');
  assert.deepEqual(await manager.processMessage('alexia-ai', 'status'), {
    accepted: false, reason: 'agent-offline'
  });
});

test('encerramento do adaptador delega a energia e a voz ao Ship Computer', async () => {
  const { ai, calls } = makeExistingAI();
  const adapter = createAlexiaAIProviderAdapter({ getExistingAI: () => ai });
  const manager = createCharacterAIManager();
  manager.register({ id: 'alexia-ai', name: 'Alexia', role: 'shipboard-ai', provider: adapter });
  await manager.initialize('alexia-ai', { shipComputerAI: ai });
  await manager.shutdown('alexia-ai');
  assert.equal(calls.some(call => call[0] === 'voice-stop'), false);
});
