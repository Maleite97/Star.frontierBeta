import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorldRuntimeSystem } from './worldSystem.js';
import { createRuntimeBridge } from '../RuntimeBridge.js';
import { createShipFleetRuntimeManager } from '../../../ships/runtime/shipFleetRuntimeManager.js';
import { createShipRuntimeLocator } from '../../../ships/runtime/shipRuntimeLocator.js';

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

test('mantém compatibilidade com mundo já pronto sem referência retornada', async () => {
  let registrations = 0;
  let readyCallbacks = 0;
  const system = createWorldRuntimeSystem({
    isReady: () => true,
    initializeWorld: async () => { throw new Error('não deve reconstruir'); },
    onWorldReady: () => { readyCallbacks += 1; },
    registerEntities: () => { registrations += 1; }
  });
  await system.initialize({});
  assert.equal(registrations, 1);
  assert.equal(readyCallbacks, 0);
});

test('valida callbacks opcionais do ciclo de vida', () => {
  assert.throws(() => createWorldRuntimeSystem({
    isReady: () => true,
    initializeWorld: async () => ({}),
    onWorldReady: true
  }), /onWorldReady precisa ser uma função/);
});

test('Runtime shutdown e reentrada preservam a mesma nave sem duplicá-la', async () => {
  const scene = {
    isObject3D: true,
    children: [],
    add(object) {
      if (object.parent?.remove) object.parent.remove(object);
      if (!this.children.includes(object)) this.children.push(object);
      object.parent = this;
    },
    remove(object) {
      this.children = this.children.filter(item => item !== object);
      if (object.parent === this) object.parent = null;
    }
  };
  const locator = createShipRuntimeLocator();
  const fleet = createShipFleetRuntimeManager({
    scene,
    locator,
    createShipObject: () => ({ isObject3D: true, parent: null, userData: {} })
  });
  let worldReady = false;
  const world = { scene };
  const kernel = {
    status: 'stopped',
    frameCount: 0,
    elapsedSeconds: 0,
    initialize() { this.status = 'ready'; return true; },
    start() { this.status = 'running'; return true; },
    pause() { this.status = 'paused'; return true; },
    resume() { this.status = 'running'; return true; },
    stop() { this.status = 'stopped'; return true; },
    tick() { return 0; }
  };
  const bridge = createRuntimeBridge(kernel);
  bridge.registerSystem('world', createWorldRuntimeSystem({
    isReady: () => worldReady,
    initializeWorld: async () => { worldReady = true; return world; },
    onWorldReady: () => fleet.initialize(),
    onShutdown: () => fleet.shutdown({ preserveInstances: true })
  }));

  await bridge.initialize();
  const first = fleet.resolve({ id: 'aurora-7', ownerId: 'Mateus' });
  await bridge.start();
  await bridge.shutdown();
  assert.equal(fleet.isInitialized(), false);
  assert.equal(locator.size(), 1);
  assert.equal(first.object.parent, scene);

  await bridge.initialize();
  assert.equal(fleet.isInitialized(), true);
  const recovered = fleet.resolve({ id: 'aurora-7', ownerId: 'Mateus' });
  assert.equal(recovered.object, first.object);
  assert.equal(recovered.runtimeId, first.runtimeId);
  assert.equal(scene.children.length, 1);
  await bridge.shutdown();
  await bridge.dispose();
  fleet.dispose();
});
