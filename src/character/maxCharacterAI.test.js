import test from 'node:test';
import assert from 'node:assert/strict';
import { createMaxCharacterAI } from './maxCharacterAI.js';

function memoryAdapter(initial = null) {
  let saved = initial;
  return {
    load: () => saved,
    save: value => { saved = structuredClone(value); },
    read: () => saved
  };
}

test('Max possui identidade e personalidade próprias, com inicialização idempotente', async () => {
  const ai = createMaxCharacterAI();
  const first = await ai.initialize();
  const second = await ai.initialize();
  assert.equal(first.ok, true);
  assert.equal(second.changed, false);
  assert.equal(ai.snapshot().id, 'max-character-core');
  assert.equal(ai.snapshot().identity.id, 'max-character');
  assert.equal(ai.snapshot().personality.traits.includes('proativo'), true);
  assert.equal(ai.snapshot().status, 'online');
});

test('memória, conhecimento e histórico do Max são persistidos em banco próprio', async () => {
  const storage = memoryAdapter();
  const ai = createMaxCharacterAI({ databaseAdapter: storage });
  await ai.initialize();
  assert.equal(ai.remember('A Aurora-7 é nossa nave.', { tags: ['nave'] }).accepted, true);
  assert.equal(ai.learn({ topic: 'Aurora-7', content: 'Nave de exploração.' }).accepted, true);
  await ai.processMessage('O que você lembra sobre a nave?');
  const saved = storage.read();
  assert.equal(saved.id, 'max-character-core');
  assert.equal(saved.memories.length, 1);
  assert.equal(saved.knowledge.length, 1);
  assert.equal(saved.messages.length, 2);

  const restored = createMaxCharacterAI({ databaseAdapter: storage });
  await restored.initialize();
  assert.equal(restored.recall('Aurora-7').length, 1);
  assert.equal(restored.getConversationHistory().length, 2);
  assert.equal(restored.getDatabase().identity.id, 'max-character');
});

test('Max processa texto e fala usando a mesma identidade e histórico', async () => {
  const ai = createMaxCharacterAI();
  await ai.initialize();
  const text = await ai.processMessage('Olá, Max');
  const voice = await ai.processUtterance('Como você está?');
  assert.equal(text.ok, true);
  assert.equal(voice.ok, true);
  assert.equal(ai.getConversationHistory().length, 4);
  assert.equal(ai.getConversationHistory()[3].source, 'max');
});


test('Max aprende uma lembrança explicitamente solicitada na conversa', async () => {
  const ai = createMaxCharacterAI();
  await ai.initialize();
  const result = await ai.processMessage('Lembre que a Aurora-7 é nossa nave de exploração.');
  assert.equal(result.intent, 'memory-save');
  assert.equal(ai.recall('Aurora-7').length, 1);
});

test('Max oferece saída de voz pelo adaptador de síntese sem acoplar a IA ao Runtime físico', async () => {
  const spoken = [];
  const ai = createMaxCharacterAI({
    speechSynthesisAdapter: {
      speakText: (value, options) => { spoken.push({ value, options }); return { ok: true }; },
      cancel() {}
    }
  });
  await ai.initialize();
  assert.equal(ai.speak('Olá, tripulação.').ok, true);
  assert.equal(spoken[0].value, 'Olá, tripulação.');
  assert.equal(spoken[0].options.lang, 'pt-BR');
  assert.equal(ai.stopSpeaking().ok, true);
});

test('mecanismo de raciocínio injetado recebe personalidade, memórias e contexto do mundo', async () => {
  let request;
  const ai = createMaxCharacterAI({
    reasoningAdapter: {
      generateResponse: async input => {
        request = input;
        return { intent: 'analysis', response: 'Análise concluída.' };
      }
    },
    getWorldSnapshot: () => ({ ship: { status: 'online' } })
  });
  await ai.initialize();
  ai.remember('A nave está em órbita.');
  const result = await ai.processMessage('Analise a situação da nave em órbita.');
  assert.equal(result.response, 'Análise concluída.');
  assert.equal(request.identity.id, 'max-character');
  assert.equal(request.memories.length, 1);
  assert.equal(request.world.ship.status, 'online');
  assert.equal(ai.snapshot().reasoning.mode, 'injected');
});

test('autonomia registra eventos do mundo e apresenta iniciativas sem mover o ator por conta própria', async () => {
  const initiatives = [];
  const ai = createMaxCharacterAI({ onInitiative: initiative => initiatives.push(initiative) });
  await ai.initialize();
  const result = ai.receiveWorldEvent({
    type: 'anomaly-detected',
    summary: 'Sensor detectou uma anomalia próxima à nave.'
  });
  assert.equal(result.accepted, true);
  assert.equal(initiatives.length, 1);
  assert.match(initiatives[0].message, /anomalia/);
  assert.equal(ai.snapshot().autonomy.enabled, true);
  assert.equal(ai.getDatabase().observations.length, 1);
});

test('ações no mundo exigem permissão e um adaptador explícito', async () => {
  let executed = 0;
  const ai = createMaxCharacterAI({
    worldAdapter: { execute: async () => { executed += 1; return { completed: true }; } }
  });
  await ai.initialize();
  assert.deepEqual(await ai.executeWorldAction({ type: 'pilot', command: 'warp' }), {
    ok: false, reason: 'permission-denied'
  });
  const result = await ai.executeWorldAction({ type: 'inspect', target: 'engineering' });
  assert.equal(result.ok, true);
  assert.equal(executed, 1);
  assert.equal(ai.getDatabase().observations.length, 1);
});

test('encerramento preserva memória e não altera o núcleo físico do personagem', async () => {
  const actor = { getSnapshot: () => ({ health: 100, mode: 'on-foot' }) };
  const storage = memoryAdapter();
  const ai = createMaxCharacterAI({ databaseAdapter: storage, getActor: () => actor });
  await ai.initialize();
  ai.remember('Primeira missão registrada.');
  assert.deepEqual(ai.snapshot().actor, { health: 100, mode: 'on-foot' });
  await ai.shutdown();
  assert.equal(ai.snapshot().status, 'offline');
  assert.equal(storage.read().memories.length, 1);
  assert.equal(actor.getSnapshot().health, 100);
});

test('Max mantém o próprio armazenamento e não lê o banco da Alexia', async () => {
  const alexiaDatabase = { id: 'ship-computer-ai', identity: { name: 'Alexia' }, memories: ['privado'] };
  const storage = memoryAdapter(alexiaDatabase);
  const ai = createMaxCharacterAI({ databaseAdapter: storage });
  await ai.initialize();
  assert.equal(ai.getDatabase().id, 'max-character-core');
  assert.notEqual(ai.getDatabase(), alexiaDatabase);
  assert.equal(ai.getDatabase().identity.id, 'max-character');
});

test('reconhecimento de fala usa uma única instância por IA e encaminha transcrição', async () => {
  let recognitionCount = 0;
  class FakeRecognition {
    constructor() { recognitionCount += 1; }
    start() {}
    stop() {}
  }
  const ai = createMaxCharacterAI({ speechRecognitionFactory: FakeRecognition });
  await ai.initialize();
  assert.equal(ai.startVoiceRecognition().started, true);
  assert.equal(ai.startVoiceRecognition().reason, 'voice-already-listening');
  assert.equal(recognitionCount, 1);
  assert.equal(ai.stopVoiceRecognition().stopped, true);
});
