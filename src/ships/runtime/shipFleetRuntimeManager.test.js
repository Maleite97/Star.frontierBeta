import test from 'node:test';
import assert from 'node:assert/strict';
import { createShipFleetRuntimeManager } from './shipFleetRuntimeManager.js';
import { createShipRuntimeLocator } from './shipRuntimeLocator.js';
import { createShipOwnershipManager } from '../ownership/shipOwnershipManager.js';

function setup({ add = null } = {}) {
  const scene = {
    isObject3D: true,
    children: [],
    add(object) {
      if (add) add(object);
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
      return { isObject3D: true, parent: null, userData: {}, name: record.name, design: record.design, seed: record.seed };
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
  assert.equal(first.runtimeId, second.runtimeId);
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

test('park preserva identidade e runtimeId; deploy recupera a mesma instância', () => {
  const { scene, manager, locator } = setup();
  const entry = manager.resolve(record());
  assert.equal(manager.park('owned-ship-1', 'Mateus').ok, true);
  assert.equal(entry.object.parent, null);
  assert.equal(locator.get('owned-ship-1', 'Mateus').object, entry.object);
  assert.equal(manager.get('owned-ship-1', 'Mateus').status, 'parked');
  const deployed = manager.deploy(record());
  assert.equal(deployed.object, entry.object);
  assert.equal(deployed.runtimeId, entry.runtimeId);
  assert.equal(entry.object.parent, scene);
});

test('shutdown e reinitialize preservam a instância e reanexam nave removida da cena', () => {
  const { scene, manager, locator } = setup();
  const entry = manager.resolve(record());
  assert.equal(manager.shutdown(), true);
  assert.equal(manager.isInitialized(), false);
  assert.equal(locator.get('owned-ship-1', 'Mateus').object, entry.object);
  assert.equal(manager.initialize(), true);
  scene.remove(entry.object);
  const recovered = manager.resolve(record());
  assert.equal(recovered.object, entry.object);
  assert.equal(recovered.runtimeId, entry.runtimeId);
  assert.equal(entry.object.parent, scene);
});

test('identificadores iguais de proprietários diferentes permanecem isolados', () => {
  const { manager, creations } = setup();
  const first = manager.resolve(record('owned-ship-1', 'Mateus'));
  const second = manager.resolve(record('owned-ship-1', 'Alexia'));
  assert.notEqual(first.object, second.object);
  assert.equal(creations(), 2);
});

test('registro vindo do ownership manager preserva proprietário e design', () => {
  const state = { user: 'Mateus' };
  const ownership = createShipOwnershipManager({ state });
  const created = ownership.createShip({ name: 'Exploradora', classId: 'explorer', seed: 87 }).ship;
  const { manager, creations } = setup();
  const entry = manager.resolve(created);
  assert.equal(entry.shipId, created.id);
  assert.equal(entry.ownerId, created.ownerId);
  assert.equal(entry.object.name, 'Exploradora');
  assert.equal(creations(), 1);
  state.user = 'Alexia';
  const otherOwner = ownership.getSnapshot();
  assert.equal(otherOwner.ownerId, 'Alexia');
  assert.equal(manager.get(created.id, 'Alexia'), null);
});

test('registro com espaços normaliza identidade antes de consultar o locator', () => {
  const { manager, locator } = setup();
  const entry = manager.resolve(record(' ship-1 ', ' Mateus '));
  assert.equal(entry.shipId, 'ship-1');
  assert.equal(entry.ownerId, 'Mateus');
  assert.equal(locator.get('ship-1', 'Mateus').object, entry.object);
});

test('falha ao anexar reverte registro e libera instância criada', () => {
  const { manager, locator, disposals } = setup({
    add() { throw new Error('scene add failed'); }
  });
  assert.throws(() => manager.resolve(record()), /scene add failed/);
  assert.equal(locator.get('owned-ship-1', 'Mateus'), null);
  assert.equal(manager.size(), 0);
  assert.equal(disposals(), 1);
});

test('release descarta somente instâncias criadas pelo próprio gerenciador', () => {
  const { manager, disposals } = setup();
  manager.resolve(record());
  assert.deepEqual(manager.release('owned-ship-1', 'Mateus'), {
    ok: true, released: true, disposed: true
  });
  assert.equal(disposals(), 1);
});

test('shutdown com preserveInstances false libera instâncias registradas', () => {
  const { manager, locator, disposals } = setup();
  manager.resolve(record());
  manager.shutdown({ preserveInstances: false });
  assert.equal(locator.get('owned-ship-1', 'Mateus'), null);
  assert.equal(disposals(), 1);
});

test('dispose libera instâncias próprias, preserva objetos externos e bloqueia reuso', () => {
  const { manager, locator, disposals } = setup();
  manager.resolve(record());
  const external = { isObject3D: true, parent: null, userData: {} };
  manager.registerExisting({ id: 'aurora-7', ownerId: 'Mateus' }, external);
  manager.dispose();
  assert.equal(locator.size(), 0);
  assert.equal(disposals(), 1);
  assert.equal(external.parent, null);
  assert.throws(() => manager.initialize(), /já foi descartado/);
});

test('recusa dependências inválidas e registros sem identidade', () => {
  assert.throws(() => createShipFleetRuntimeManager(), /cena Three.js/);
  const { manager } = setup();
  assert.throws(() => manager.resolve({ id: 'sem-proprietário' }), /identidade/);
});

test('release limpa instância própria mesmo se o locator perder o registro', () => {
  const { scene, manager, locator, disposals } = setup();
  const entry = manager.resolve(record());
  locator.unregister('owned-ship-1', 'Mateus');
  const result = manager.release('owned-ship-1', 'Mateus');
  assert.equal(result.ok, true);
  assert.equal(result.disposed, true);
  assert.equal(entry.object.parent, null);
  assert.equal(scene.children.length, 0);
  assert.equal(disposals(), 1);
});

test('identidades compostas com separadores não colidem no gerenciador', () => {
  const { manager, creations } = setup();
  const first = manager.resolve(record('ship', 'owner::segment'));
  const second = manager.resolve(record('segment::ship', 'owner'));
  assert.notEqual(first.object, second.object);
  assert.equal(creations(), 2);
});

test('atualiza instância procedural após alteração salva no editor', () => {
  const state = { user: 'Mateus' };
  const ownership = createShipOwnershipManager({ state });
  const initial = ownership.createShip({ name: 'Exploradora', seed: 87 }).ship;
  const { manager, creations, disposals } = setup();
  const first = manager.resolve(initial);

  const edited = ownership.updateShip(initial.id, {
    design: { hullProfile: 'broad', dimensions: { length: 90, width: 44, height: 16 } }
  }).ship;
  const refreshed = manager.resolve(edited);

  assert.notEqual(refreshed.object, first.object);
  assert.notEqual(refreshed.runtimeId, first.runtimeId);
  assert.equal(refreshed.shipId, initial.id);
  assert.equal(refreshed.ownerId, initial.ownerId);
  assert.equal(refreshed.object.design.hullProfile, 'broad');
  assert.equal(creations(), 2);
  assert.equal(disposals(), 1);
  assert.equal(manager.size(), 1);
});

test('não substitui a instância externa da Aurora ao receber outro registro de design', () => {
  const { manager, creations } = setup();
  const aurora = { isObject3D: true, parent: null, userData: {} };
  manager.registerExisting({ id: 'aurora-7', ownerId: 'Mateus' }, aurora);
  const result = manager.resolve({
    id: 'aurora-7', ownerId: 'Mateus', name: 'Aurora alterada', seed: 99, design: { palette: 'custom' }
  });
  assert.equal(result.object, aurora);
  assert.equal(creations(), 0);
});

test('registro repetido da mesma instância é idempotente e preserva propriedade Runtime', () => {
  const { manager, disposals } = setup();
  const first = manager.resolve(record());
  const second = manager.registerExisting(record(), first.object);
  assert.equal(second.object, first.object);
  assert.equal(manager.size(), 1);
  assert.equal(manager.release('owned-ship-1', 'Mateus').disposed, true);
  assert.equal(disposals(), 1);
});
