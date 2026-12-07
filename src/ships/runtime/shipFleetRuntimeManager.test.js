import test from 'node:test';
import assert from 'node:assert/strict';
import { createShipFleetRuntimeManager } from './shipFleetRuntimeManager.js';
import { createShipRuntimeLocator } from './shipRuntimeLocator.js';

function setup() {
  const scene = {
    isObject3D: true,
    children: [],
    add(object) {
      if (object.parent?.remove) object.parent.remove(object);
      this.children.push(object);
      object.parent = this;
    },
    remove(object) {
      this.children = this.children.filter(item => item !== object);
      if (object.parent === this) object.parent = null;
    }
  };
  const locator = createShipRuntimeLocator();
  let creations = 0;
  let disposals = 0;
  const manager = createShipFleetRuntimeManager({
    scene,
    locator,
    createShipObject(record) {
      creations += 1;
      return { isObject3D: true, parent: null, userData: {}, name: record.name };
    },
    disposeShipObject() { disposals += 1; }
  });
  manager.initialize();
  return { scene, locator, manager, creations: () => creations, disposals: () => disposals };
}

const record = (id = 'owned-ship-1', ownerId = 'Mateus') => ({
  id, ownerId, name: 'Nave de teste', classId: 'scout', seed: 4
});

test('resolve cria uma única instância e a mantém vinculada à cena', () => {
  const { scene, manager, creations } = setup();
  const first = manager.resolve(record());
  const second = manager.resolve(record());
  assert.equal(first.object, second.object);
  assert.equal(creations(), 1);
  assert.equal(scene.children.length, 1);
  assert.equal(manager.size(), 1);
});

test('registra uma nave preexistente sem assumir seu descarte', () => {
  const { scene, manager, disposals } = setup();
  const aurora = { isObject3D: true, parent: null, userData: {} };
  manager.registerExisting({ id: 'aurora-7', ownerId: 'Mateus' }, aurora);
  assert.equal(aurora.parent, scene);
  assert.equal(manager.get('aurora-7', 'Mateus').object, aurora);
  manager.release('aurora-7', 'Mateus');
  assert.equal(disposals(), 0);
});

test('park remove a nave da cena sem apagar sua identidade ou instância', () => {
  const { scene, manager, locator } = setup();
  const entry = manager.resolve(record());
  assert.equal(manager.park('owned-ship-1', 'Mateus').ok, true);
  assert.equal(entry.object.parent, null);
  assert.equal(locator.get('owned-ship-1', 'Mateus').object, entry.object);
  assert.equal(manager.get('owned-ship-1', 'Mateus').status, 'parked');
  assert.equal(manager.deploy(record()).object, entry.object);
  assert.equal(entry.object.parent, scene);
});

test('IDs iguais de proprietários diferentes continuam isolados', () => {
  const { manager, creations } = setup();
  const first = manager.resolve(record('owned-ship-1', 'Mateus'));
  const second = manager.resolve(record('owned-ship-1', 'Alexia'));
  assert.notEqual(first.object, second.object);
  assert.equal(creations(), 2);
});

test('shutdown preserva instâncias por padrão e permite inicialização novamente', () => {
  const { scene, manager } = setup();
  const entry = manager.resolve(record());
  assert.equal(manager.shutdown(), true);
  assert.equal(entry.object.parent, scene);
  assert.throws(() => manager.resolve(record()), /não foi inicializado/);
  assert.equal(manager.initialize(), true);
  assert.equal(manager.resolve(record()).object, entry.object);
});

test('release descarta somente instâncias criadas pelo próprio gerenciador', () => {
  const { manager, disposals } = setup();
  manager.resolve(record());
  assert.deepEqual(manager.release('owned-ship-1', 'Mateus'), {
    ok: true, released: true, disposed: true
  });
  assert.equal(disposals(), 1);
});

test('recusa dependências inválidas e registros sem identidade', () => {
  assert.throws(() => createShipFleetRuntimeManager(), /cena Three.js/);
  const { manager } = setup();
  assert.throws(() => manager.resolve({ id: 'sem-proprietário' }), /identidade/);
});
