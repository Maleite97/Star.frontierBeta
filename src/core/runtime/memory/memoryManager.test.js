import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuntimeMemoryManager } from './memoryManager.js';

function harness({ quality = 'Padrão', heap = null } = {}) {
  let currentQuality = quality;
  const budgets = [];
  const earth = {
    setTerrainMemoryBudget(value) { budgets.push({ ...value }); return { surfaceApplied: true, demApplied: true }; },
    getStatus() { return { terrain: {
      regionalSurface: { activeTiles: 12, queuedTiles: 2, preparedTiles: 1, maxTiles: 48 },
      regionalDem: { cachedTiles: 30, pendingTiles: 1, maxCachedTiles: 96 }
    } }; }
  };
  const manager = createRuntimeMemoryManager({
    getRenderer: () => ({ info: { memory: { geometries: 90, textures: 24 }, render: { calls: 55, triangles: 1200 } } }),
    getScene: () => ({ traverse(callback) { callback({}); callback({ isMesh: true }); } }),
    getEarthSystem: () => earth,
    getQualityProfile: () => currentQuality,
    getPerformanceMemory: () => heap
  });
  return { manager, budgets, setQuality: value => { currentQuality = value; } };
}

test('uses the current graphics profile and reports measurable resources', () => {
  const { manager, budgets } = harness();
  const context = {};
  manager.initialize(context);
  assert.equal(context.memoryManager, manager.service);
  assert.deepEqual(budgets.at(-1), { maxTiles: 48, maxCachedTiles: 96 });
  const snapshot = manager.service.getSnapshot();
  assert.equal(snapshot.resources.geometries, 90);
  assert.equal(snapshot.resources.textures, 24);
  assert.equal(snapshot.resources.objects, 2);
  assert.equal(snapshot.terrain.activeTiles, 12);
  assert.equal(snapshot.jsHeap, null);
});

test('reduces only terrain budgets after sustained slow frames', () => {
  const { manager, budgets } = harness();
  manager.initialize({});
  for (let i = 0; i < 90; i++) manager.update(0.04);
  assert.deepEqual(budgets.at(-1), { maxTiles: 40, maxCachedTiles: 96 });
  assert.equal(manager.service.getSnapshot().adaptiveLevel, 1);
});

test('restores a budget level after sustained stable frames', () => {
  const { manager, budgets } = harness();
  manager.initialize({});
  for (let i = 0; i < 90; i++) manager.update(0.04);
  for (let i = 0; i < 300; i++) manager.update(0.016);
  assert.deepEqual(budgets.at(-1), { maxTiles: 48, maxCachedTiles: 96 });
  assert.equal(manager.service.getSnapshot().adaptiveLevel, 0);
});

test('reuses the existing Suave graphics profile', () => {
  const { manager, budgets, setQuality } = harness();
  manager.initialize({});
  setQuality('Suave');
  manager.update(0.016);
  assert.deepEqual(budgets.at(-1), { maxTiles: 32, maxCachedTiles: 96 });
  assert.equal(manager.service.getSnapshot().profile, 'Suave');
});

test('reports JavaScript heap only when WebView exposes it', () => {
  const { manager } = harness({ heap: { usedJSHeapSize: 12000000, totalJSHeapSize: 15000000, jsHeapSizeLimit: 100000000 } });
  assert.equal(manager.service.getSnapshot().jsHeap.usedBytes, 12000000);
});


test('diagnostic and terrain-budget failures never interrupt the Runtime update', () => {
  const manager = createRuntimeMemoryManager({
    getRenderer: () => { throw new Error('renderer unavailable'); },
    getScene: () => { throw new Error('scene unavailable'); },
    getEarthSystem: () => ({ setTerrainMemoryBudget() { throw new Error('terrain busy'); } }),
    getQualityProfile: () => { throw new Error('settings unavailable'); },
    getPerformanceMemory: () => { throw new Error('heap unavailable'); }
  });
  assert.doesNotThrow(() => manager.initialize({}));
  assert.doesNotThrow(() => manager.update(0.016));
  assert.equal(manager.service.getSnapshot().profile, 'Padrão');
  assert.equal(manager.service.getSnapshot().resources.objects, 0);
});
