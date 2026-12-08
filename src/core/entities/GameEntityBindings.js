import { RESOURCE_IDS, createResourceEntityData } from '../resources/resourceCatalog.js';

/**
 * Connects live Three.js objects to serializable EntityManager records.
 * Scene objects intentionally stay outside Entity.metadata and snapshots.
 */
const WORLD_ENTITY_DEFINITIONS = [
  { id: 'planet:earth', type: 'planet', name: 'Terra', tags: ['world', 'planet', 'earth'], objectPath: 'earthSystem.group' },
  { id: 'ship:exploration', type: 'ship', name: 'Nave exploradora', tags: ['vehicle', 'player-ship'], objectPath: 'ship' },
  { id: 'character:player', type: 'character', name: 'Personagem do jogador', tags: ['actor', 'player'], objectPath: 'characterModel.group' },
  { id: 'character:alexia', type: 'character', name: 'Alexia', tags: ['actor', 'crew', 'ai-controlled'], objectPath: 'alexiaCharacter.group' },
  { id: 'station:orbital', type: 'station', name: 'Estação orbital', tags: ['structure', 'orbital'], objectPath: 'stationSystem.group' },
  { id: 'ship:interior', type: 'ship-interior', name: 'Interior da nave', tags: ['structure', 'ship-module'], objectPath: 'starshipInterior.group' },
  { id: 'ship:external-elevator', type: 'ship-module', name: 'Elevador externo', tags: ['structure', 'ship-module', 'elevator'], objectPath: 'externalElevator.group' }
];

function resolvePath(source, path) {
  return path.split('.').reduce((value, key) => value?.[key], source);
}

function ensureRelation(manager, sourceId, relation, targetId) {
  const exists = manager.relations?.getFrom?.(sourceId, relation)
    ?.some(item => item.targetId === targetId);
  if (!exists) manager.relate(sourceId, relation, targetId);
}

export function registerGameWorldEntities(manager, world = {}) {
  if (!manager || typeof manager.create !== 'function' || typeof manager.get !== 'function' ||
      typeof manager.update !== 'function' || typeof manager.relate !== 'function') {
    throw new TypeError('Um EntityManager válido é necessário para registrar o mundo.');
  }

  const liveObjects = new Map();
  const objectIds = new WeakMap();
  const registered = [];
  const register = (id, data, object = null) => {
    const entity = manager.get(id) ? manager.update(id, data) : manager.create({ id, ...data });
    registered.push(entity.id);
    if (object) {
      liveObjects.set(entity.id, object);
      objectIds.set(object, entity.id);
    }
    return entity;
  };

  for (const definition of WORLD_ENTITY_DEFINITIONS) {
    const object = resolvePath(world, definition.objectPath);
    if (!object || typeof object !== 'object') continue;
    register(definition.id, {
      type: definition.type, name: definition.name, tags: definition.tags,
      metadata: { runtimeBinding: true, objectKind: 'THREE.Object3D', objectPath: definition.objectPath }
    }, object);
  }

  // O minério é uma entidade de recurso independente, compartilhada por todos os depósitos.
  register(RESOURCE_IDS.DILITHIUM_ORE, createResourceEntityData(RESOURCE_IDS.DILITHIUM_ORE));
  const asteroidSystem = world.asteroidSystem;
  for (const asteroid of asteroidSystem?.asteroids ?? []) {
    const id = asteroid.userData?.entityId;
    if (!id) continue;
    const deposits = Object.entries(asteroid.userData.resources ?? {})
      .filter(([, deposit]) => Number(deposit?.amount) > 0)
      .map(([resourceId, deposit]) => ({ resourceId, amount: deposit.amount, purity: deposit.purity ?? null }));
    register(id, {
      type: 'asteroid', name: 'Asteroide de mineração',
      tags: ['world-object', 'asteroid', ...(deposits.length ? ['resource-bearing'] : [])],
      metadata: {
        runtimeBinding: true, objectKind: 'THREE.Mesh', objectPath: 'asteroidSystem.asteroids',
        radius: asteroid.userData.radius, deposits
      }
    }, asteroid);
    for (const deposit of deposits) ensureRelation(manager, id, 'contains-resource', deposit.resourceId);
  }

  const has = id => liveObjects.has(id);
  if (has('character:player') && has('ship:exploration')) ensureRelation(manager, 'character:player', 'aboard', 'ship:exploration');
  if (has('character:alexia') && has('ship:exploration')) ensureRelation(manager, 'character:alexia', 'aboard', 'ship:exploration');
  if (has('ship:exploration') && has('planet:earth')) ensureRelation(manager, 'ship:exploration', 'orbits', 'planet:earth');
  if (has('station:orbital') && has('planet:earth')) ensureRelation(manager, 'station:orbital', 'orbits', 'planet:earth');
  if (has('ship:interior') && has('ship:exploration')) ensureRelation(manager, 'ship:interior', 'installed-in', 'ship:exploration');
  if (has('ship:external-elevator') && has('ship:exploration')) ensureRelation(manager, 'ship:external-elevator', 'attached-to', 'ship:exploration');

  function bindObject(entityId, object) {
    if (typeof entityId !== 'string' || !manager.get(entityId) ||
        !object || typeof object !== 'object') return false;
    const previousObject = liveObjects.get(entityId);
    if (previousObject && previousObject !== object) objectIds.delete(previousObject);
    const previousId = objectIds.get(object);
    if (previousId && previousId !== entityId) liveObjects.delete(previousId);
    liveObjects.set(entityId, object);
    objectIds.set(object, entityId);
    return true;
  };

  function unbindObject(entityId, expectedObject = null) {
    const current = liveObjects.get(entityId);
    if (!current || (expectedObject && current !== expectedObject)) return false;
    liveObjects.delete(entityId);
    objectIds.delete(current);
    return true;
  }

  return Object.freeze({
    registered: [...registered],
    bindObject,
    unbindObject,
    getObject(entityId) { return liveObjects.get(entityId) ?? null; },
    getEntityId(object) { return object && typeof object === 'object' ? objectIds.get(object) ?? null : null; },
    entries() { return [...liveObjects.entries()]; }
  });
}

export { WORLD_ENTITY_DEFINITIONS };
