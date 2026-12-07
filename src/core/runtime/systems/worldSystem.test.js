import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorldRuntimeSystem } from './worldSystem.js';

test('reutiliza mundo existente e reativa serviços em cada sessão Runtime', async () => {
  const world = { scene: {} };
  let ready = false;
  let worldCreations = 0;
  let serviceInitializations = 0;
  let serviceShutdowns = 0;
  let entityRegistrations = 0;
  const system = createWorldRuntimeSystem({
    isReady: () => ready,
    async initializeWorld() {
      worldCreations += 1;
      ready = true;
      return world;
    },
    onWorldReady: () => { serviceInitializations += 1; },
    onShutdown: () => { serviceShutdowns += 1; },
    registerEntities: context => {
      entityRegistrations += 1;
      assert.equal(context.world, world);
    }
  });

  const firstContext = {};
  await system.initialize(firstContext);
  assert.equal(firstContext.world, world);
  await system.shutdown(firstContext);

  const secondContext = {};
  await system.initialize(secondContext);
  assert.equal(secondContext.world, world);
  assert.equal(worldCreations, 1);
  assert.equal(serviceInitializations, 2);
  assert.equal(serviceShutdowns, 1);
  assert.equal(entityRegistrations, 2);
});

test('falha explicitamente se o inicializador não retornar um mundo', async () => {
  const system = createWorldRuntimeSystem({
    isReady: () => false,
    initializeWorld: async () => null
  });
  await assert.rejects(() => system.initialize({}), /não retornou um contexto válido/);
});

test('valida callbacks opcionais do ciclo de vida', () => {
  assert.throws(() => createWorldRuntimeSystem({
    isReady: () => true,
    initializeWorld: async () => ({}),
    onWorldReady: true
  }), /onWorldReady precisa ser uma função/);
});
