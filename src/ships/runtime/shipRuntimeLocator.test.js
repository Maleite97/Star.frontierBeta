import test from 'node:test';
import assert from 'node:assert/strict';
import { createShipRuntimeLocator } from './shipRuntimeLocator.js';

function object3D() {
  return { isObject3D: true, userData: {} };
}

test('registra uma identidade persistente e atribui ID de instância Runtime', () => {
  const locator = createShipRuntimeLocator();
  const object = object3D();
  const entry = locator.register({ shipId: 'owned-ship-1', ownerId: 'Mateus' }, object);
  assert.equal(entry.shipId, 'owned-ship-1');
  assert.equal(entry.ownerId, 'Mateus');
  assert.match(entry.runtimeId, /^runtime-ship-/);
  assert.equal(object.userData.shipIdentity.shipId, 'owned-ship-1');
  assert.equal(locator.get('owned-ship-1', 'Mateus').object, object);
});

test('localiza sob demanda e não duplica a mesma instância', () => {
  const locator = createShipRuntimeLocator();
  let creations = 0;
  const record = { id: 'owned-ship-2', ownerId: 'Mateus' };
  const first = locator.locate(record, () => { creations += 1; return object3D(); });
  const second = locator.locate(record, () => { creations += 1; return object3D(); });
  assert.equal(first, second);
  assert.equal(creations, 1);
  assert.equal(locator.size(), 1);
});

test('IDs iguais de personagens diferentes apontam para instâncias distintas', () => {
  const locator = createShipRuntimeLocator();
  const a = locator.locate({ id: 'owned-ship-1', ownerId: 'Mateus' }, object3D);
  const b = locator.locate({ id: 'owned-ship-1', ownerId: 'Outro' }, object3D);
  assert.notEqual(a.runtimeId, b.runtimeId);
  assert.equal(locator.size(), 2);
});

test('recusa identidade incompleta e duplicação de objeto para a mesma nave', () => {
  const locator = createShipRuntimeLocator();
  assert.throws(() => locator.register({ shipId: 'x' }, object3D()), /Identidade/);
  locator.register({ shipId: 'x', ownerId: 'Mateus' }, object3D());
  assert.throws(() => locator.register({ shipId: 'x', ownerId: 'Mateus' }, object3D()), /Já existe/);
});

test('chaves de identidade não colidem quando IDs contêm separadores', () => {
  const locator = createShipRuntimeLocator();
  const first = locator.register({ ownerId: 'owner::segment', shipId: 'ship' }, object3D());
  const second = locator.register({ ownerId: 'owner', shipId: 'segment::ship' }, object3D());
  assert.notEqual(first.object, second.object);
  assert.equal(locator.size(), 2);
});
