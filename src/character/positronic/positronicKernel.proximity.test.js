import test from 'node:test';
import assert from 'node:assert/strict';
import { createPositronicKernel } from './positronicKernel.js';

test('kernel calcula distância espacial e valida raio no fallback', () => {
  const kernel = createPositronicKernel();
  assert.equal(kernel.distanceSquared({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 }), 25);
  assert.equal(kernel.withinRadius({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 }, 5), true);
  assert.equal(kernel.withinRadius({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 }, 4.99), false);
  assert.equal(kernel.distanceSquared({ x: NaN, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }), null);
  assert.equal(kernel.withinRadius({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, -1), false);
});

test('kernel utiliza as exportações C++/WASM quando disponíveis', () => {
  const calls = [];
  const module = {
    _positronic_distance_squared: (...args) => { calls.push(['distance', ...args]); return 9; },
    _positronic_within_radius: (...args) => { calls.push(['radius', ...args]); return 1; }
  };
  const kernel = createPositronicKernel(module);
  const a = { x: 1, y: 2, z: 3 }, b = { x: 4, y: 5, z: 6 };
  assert.equal(kernel.distanceSquared(a, b), 9);
  assert.equal(kernel.withinRadius(a, b, 3), true);
  assert.equal(calls.length, 2);
});
