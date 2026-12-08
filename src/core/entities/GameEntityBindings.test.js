import test from 'node:test';
import assert from 'node:assert/strict';
import { EntityManager } from './EntityManager.js';
import { registerGameWorldEntities } from './GameEntityBindings.js';

function object3D(name) {
  return { name, isObject3D: true, children: [] };
}

test('registers live world objects as stable entities without serializing Three.js objects', () => {
  const manager = new EntityManager({ idFactory: () => 'generated', eventEmitter: () => {} });
  const world = {
    earthSystem: { group: object3D('earth') },
    ship: object3D('ship'),
    characterModel: { group: object3D('player') },
    stationSystem: { group: object3D('station') },
    starshipInterior: { group: object3D('interior') },
    externalElevator: { group: object3D('elevator') }
  };

  const bindings = registerGameWorldEntities(manager, world);
  assert.equal(manager.list().length, 7);
  assert.ok(manager.get('resource:ore-dilithium'), 'dilithium ore must be registered as a canonical resource entity');
  assert.equal(bindings.getObject('ship:exploration'), world.ship);
  assert.equal(bindings.getEntityId(world.characterModel.group), 'character:player');
  assert.equal(manager.get('ship:exploration').metadata.objectKind, 'THREE.Object3D');
  assert.doesNotThrow(() => JSON.stringify(manager.exportSnapshot()));
  assert.equal(JSON.stringify(manager.exportSnapshot()).includes('"children"'), false);
});

test('creates semantic relationships between registered world entities', () => {
  const manager = new EntityManager({ idFactory: () => 'generated', eventEmitter: () => {} });
  const world = {
    earthSystem: { group: object3D('earth') },
    ship: object3D('ship'),
    characterModel: { group: object3D('player') },
    stationSystem: { group: object3D('station') },
    starshipInterior: { group: object3D('interior') },
    externalElevator: { group: object3D('elevator') }
  };

  registerGameWorldEntities(manager, world);
  assert.equal(manager.relations.getFrom('character:player', 'aboard')[0].targetId, 'ship:exploration');
  assert.equal(manager.relations.getFrom('ship:exploration', 'orbits')[0].targetId, 'planet:earth');
  assert.equal(manager.relations.getFrom('station:orbital', 'orbits')[0].targetId, 'planet:earth');
  assert.equal(manager.relations.getFrom('ship:interior', 'installed-in')[0].targetId, 'ship:exploration');
  assert.equal(manager.relations.getFrom('ship:external-elevator', 'attached-to')[0].targetId, 'ship:exploration');
});

test('registration is idempotent and refreshes live object bindings', () => {
  const manager = new EntityManager({ idFactory: () => 'generated', eventEmitter: () => {} });
  const firstShip = object3D('ship-1');
  const secondShip = object3D('ship-2');

  registerGameWorldEntities(manager, { ship: firstShip });
  const bindings = registerGameWorldEntities(manager, { ship: secondShip });

  assert.equal(manager.list({ type: 'ship' }).length, 1);
  assert.equal(bindings.getObject('ship:exploration'), secondShip);
  assert.equal(manager.relations.getFrom('ship:exploration', 'orbits').length, 0);
});


test('registra o corpo físico da Alexia como tripulante separado do jogador', () => {
  const manager = new EntityManager({ idFactory: () => 'generated', eventEmitter: () => {} });
  const player = object3D('player');
  const alexia = object3D('alexia');
  const ship = object3D('ship');
  const bindings = registerGameWorldEntities(manager, {
    ship,
    characterModel: { group: player },
    alexiaCharacter: { group: alexia }
  });

  assert.equal(bindings.getEntityId(player), 'character:player');
  assert.equal(bindings.getEntityId(alexia), 'character:alexia');
  assert.notEqual(bindings.getObject('character:player'), bindings.getObject('character:alexia'));
  assert.equal(manager.relations.getFrom('character:alexia', 'aboard')[0].targetId, 'ship:exploration');
});


test('vincula objeto de personagem preparado depois do registro inicial do mundo', () => {
  const manager = new EntityManager({ idFactory: () => 'generated', eventEmitter: () => {} });
  const bindings = registerGameWorldEntities(manager, { ship: object3D('ship') });
  manager.create({ id: 'character:alexia', type: 'character', name: 'Alexia' });
  const actor = object3D('alexia-runtime-actor');

  assert.equal(bindings.getObject('character:alexia'), null);
  assert.equal(bindings.bindObject('character:alexia', actor), true);
  assert.equal(bindings.getObject('character:alexia'), actor);
  assert.equal(bindings.getEntityId(actor), 'character:alexia');
  assert.equal(bindings.unbindObject('character:alexia', {}), false);
  assert.equal(bindings.unbindObject('character:alexia', actor), true);
  assert.equal(bindings.getObject('character:alexia'), null);
  assert.equal(bindings.getEntityId(actor), null);
});

test('substitui vínculo antigo sem deixar referência reversa obsoleta', () => {
  const manager = new EntityManager({ idFactory: () => 'generated', eventEmitter: () => {} });
  manager.create({ id: 'character:alexia', type: 'character', name: 'Alexia' });
  const bindings = registerGameWorldEntities(manager);
  const first = object3D('first');
  const second = object3D('second');

  assert.equal(bindings.bindObject('character:alexia', first), true);
  assert.equal(bindings.bindObject('character:alexia', second), true);
  assert.equal(bindings.getObject('character:alexia'), second);
  assert.equal(bindings.getEntityId(first), null);
  assert.equal(bindings.getEntityId(second), 'character:alexia');
});
