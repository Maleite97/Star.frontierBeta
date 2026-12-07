/**
 * Runtime lifecycle coordinator for the persistent ship fleet.
 *
 * Persistent ownership/design data stays in shipOwnershipManager.
 * Three.js instances stay indexed by shipRuntimeLocator.
 * This manager coordinates creation, scene attachment, parking and release.
 */
function identityOf(record) {
  const shipId = typeof record?.id === 'string' ? record.id.trim() : '';
  const ownerId = typeof record?.ownerId === 'string' ? record.ownerId.trim() : '';
  if (!shipId || !ownerId) throw new TypeError('A identidade persistente da nave está incompleta.');
  return { shipId, ownerId };
}

function keyOf({ shipId, ownerId }) {
  return ownerId + '::' + shipId;
}

export function createShipFleetRuntimeManager({
  scene,
  locator,
  createShipObject,
  disposeShipObject = object => object?.userData?.disposeProceduralShip?.()
} = {}) {
  if (!scene?.isObject3D || typeof scene.add !== 'function' || typeof scene.remove !== 'function') {
    throw new TypeError('Uma cena Three.js válida é obrigatória para gerenciar a frota.');
  }
  if (!locator || typeof locator.get !== 'function' ||
      typeof locator.locate !== 'function' || typeof locator.register !== 'function' ||
      typeof locator.unregister !== 'function') {
    throw new TypeError('O índice de instâncias Runtime da frota é obrigatório.');
  }
  if (typeof createShipObject !== 'function') {
    throw new TypeError('A fábrica de naves da frota é obrigatória.');
  }
  if (typeof disposeShipObject !== 'function') {
    throw new TypeError('O descarte de naves precisa ser uma função.');
  }

  const managed = new Map();
  let initialized = false;
  let disposed = false;

  function ensureAvailable() {
    if (disposed) throw new Error('O gerenciador da frota já foi descartado.');
  }

  function attach(object) {
    if (!object?.isObject3D) throw new TypeError('A fábrica não retornou um objeto Three.js válido.');
    if (object.parent !== scene) scene.add(object);
    return object;
  }

  function registerExisting(record, object) {
    ensureAvailable();
    if (!initialized) throw new Error('O gerenciador da frota ainda não foi inicializado.');
    const identity = identityOf(record);
    if (!object?.isObject3D) throw new TypeError('A nave existente precisa ser um objeto Three.js válido.');
    const entry = locator.register(identity, object);
    attach(object);
    managed.set(keyOf(identity), { identity, object: entry.object, owned: false, status: 'deployed' });
    return entry;
  }

  function resolve(record) {
    ensureAvailable();
    if (!initialized) throw new Error('O gerenciador da frota ainda não foi inicializado.');
    const identity = identityOf(record);
    const key = keyOf(identity);
    const known = managed.get(key);
    const existing = locator.get(identity.shipId, identity.ownerId);

    if (existing) {
      attach(existing.object);
      managed.set(key, {
        identity,
        object: existing.object,
        owned: known?.object === existing.object ? known.owned : false,
        status: 'deployed'
      });
      return { ...existing, status: 'deployed' };
    }

    let createdObject = null;
    const entry = locator.locate(record, normalizedRecord => {
      createdObject = createShipObject(normalizedRecord);
      if (!createdObject?.isObject3D) {
        throw new TypeError('A fábrica da frota precisa retornar um objeto Three.js válido.');
      }
      return createdObject;
    });
    if (!entry?.object?.isObject3D) {
      throw new Error('Não foi possível criar uma instância válida para a nave.');
    }

    try {
      attach(entry.object);
    } catch (error) {
      locator.unregister(identity.shipId, identity.ownerId);
      if (createdObject) disposeShipObject(createdObject);
      throw error;
    }

    managed.set(key, { identity, object: entry.object, owned: true, status: 'deployed' });
    return { ...entry, status: 'deployed' };
  }

  function get(shipId, ownerId) {
    ensureAvailable();
    const entry = locator.get(shipId, ownerId);
    if (!entry) return null;
    const state = managed.get(keyOf({ shipId: String(shipId), ownerId: String(ownerId) }));
    return { ...entry, status: state?.status || (entry.object.parent === scene ? 'deployed' : 'parked') };
  }

  function park(shipId, ownerId) {
    ensureAvailable();
    const key = keyOf({ shipId: String(shipId), ownerId: String(ownerId) });
    const entry = locator.get(shipId, ownerId);
    if (!entry) return { ok: false, reason: 'ship-not-loaded' };
    if (entry.object.parent === scene) scene.remove(entry.object);
    const current = managed.get(key) || {
      identity: { shipId: String(shipId), ownerId: String(ownerId) },
      object: entry.object,
      owned: false
    };
    managed.set(key, { ...current, status: 'parked' });
    return { ok: true, shipId: String(shipId), status: 'parked' };
  }

  function deploy(record) {
    const entry = resolve(record);
    return { ok: true, ...entry };
  }

  function release(shipId, ownerId) {
    ensureAvailable();
    const identity = { shipId: String(shipId), ownerId: String(ownerId) };
    const key = keyOf(identity);
    const entry = locator.get(identity.shipId, identity.ownerId);
    if (!entry) {
      managed.delete(key);
      return { ok: false, reason: 'ship-not-loaded' };
    }
    const state = managed.get(key);
    if (entry.object.parent === scene) scene.remove(entry.object);
    locator.unregister(identity.shipId, identity.ownerId);
    if (state?.owned) disposeShipObject(entry.object);
    managed.delete(key);
    return { ok: true, released: true, disposed: Boolean(state?.owned) };
  }

  function initialize() {
    ensureAvailable();
    if (initialized) return false;
    initialized = true;
    return true;
  }

  function shutdown({ preserveInstances = true } = {}) {
    ensureAvailable();
    if (!initialized) return false;
    if (!preserveInstances) {
      for (const { identity } of [...managed.values()]) release(identity.shipId, identity.ownerId);
    }
    initialized = false;
    return true;
  }

  function dispose() {
    if (disposed) return;
    for (const { identity, owned } of [...managed.values()]) {
      const entry = locator.get(identity.shipId, identity.ownerId);
      if (entry?.object?.parent === scene) scene.remove(entry.object);
      if (entry) locator.unregister(identity.shipId, identity.ownerId);
      if (entry && owned) disposeShipObject(entry.object);
    }
    managed.clear();
    initialized = false;
    disposed = true;
  }

  return Object.freeze({
    initialize,
    registerExisting,
    resolve,
    deploy,
    get,
    park,
    release,
    shutdown,
    dispose,
    isInitialized: () => initialized,
    size: () => managed.size
  });
}
