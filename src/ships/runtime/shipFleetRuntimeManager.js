/**
 * Runtime lifecycle coordinator for persistent ship designs.
 *
 * Ownership and design persistence remain in shipOwnershipManager.
 * Concrete Three.js instances remain indexed by shipRuntimeLocator.
 * This module owns only runtime registration, scene attachment and release.
 */
function identityOf(record) {
  const shipId = typeof record?.id === 'string' ? record.id.trim() : '';
  const ownerId = typeof record?.ownerId === 'string' ? record.ownerId.trim() : '';
  if (!shipId || !ownerId) {
    throw new TypeError('A identidade persistente da nave está incompleta.');
  }
  return { shipId, ownerId };
}

function keyOf({ shipId, ownerId }) {
  return JSON.stringify([ownerId, shipId]);
}

function designSignature(record) {
  return JSON.stringify({
    name: record.name ?? '',
    classId: record.classId ?? 'scout',
    seed: Number(record.seed) >>> 0,
    design: record.design && typeof record.design === 'object' ? record.design : {}
  });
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
  if (typeof createShipObject !== 'function' || typeof disposeShipObject !== 'function') {
    throw new TypeError('As funções de criação e descarte de naves são obrigatórias.');
  }

  const managed = new Map();
  let initialized = false;
  let disposed = false;

  function ensureAvailable() {
    if (disposed) throw new Error('O gerenciador da frota já foi descartado.');
  }

  function attach(object) {
    if (!object?.isObject3D) {
      throw new TypeError('A instância da nave não é um objeto Three.js válido.');
    }
    if (object.parent !== scene) scene.add(object);
    if (object.parent !== scene) {
      throw new Error('A nave não foi anexada à cena do mundo.');
    }
    return object;
  }

  function registerExisting(record, object) {
    ensureAvailable();
    if (!initialized) throw new Error('O gerenciador da frota ainda não foi inicializado.');
    const identity = identityOf(record);
    if (!object?.isObject3D) {
      throw new TypeError('A nave existente precisa ser um objeto Three.js válido.');
    }

    const previous = locator.get(identity.shipId, identity.ownerId);
    const entry = locator.register(identity, object);
    try {
      attach(entry.object);
    } catch (error) {
      if (!previous) locator.unregister(identity.shipId, identity.ownerId);
      throw error;
    }
    const key = keyOf(identity);
    const current = managed.get(key);
    const sameManagedObject = current?.object === entry.object;
    managed.set(key, {
      identity,
      object: entry.object,
      owned: sameManagedObject ? current.owned : false,
      signature: sameManagedObject ? current.signature : undefined,
      status: 'deployed'
    });
    return entry;
  }

  function resolve(record) {
    ensureAvailable();
    if (!initialized) throw new Error('O gerenciador da frota ainda não foi inicializado.');
    const identity = identityOf(record);
    const key = keyOf(identity);
    const known = managed.get(key);
    let existing = locator.get(identity.shipId, identity.ownerId);

    if (existing?.object?.isObject3D) {
      const signature = designSignature(record);
      const isManagedInstance = known?.owned && known.object === existing.object;
      if (isManagedInstance && known.signature !== signature) {
        // The shipyard may have saved a new design while this runtime instance
        // was parked in the menu. Rebuild only manager-owned procedural models.
        if (existing.object.parent === scene) scene.remove(existing.object);
        locator.unregister(identity.shipId, identity.ownerId);
        try { disposeShipObject(existing.object); } catch (error) {
          console.warn('Falha ao liberar versão anterior do projeto:', error);
        }
        managed.delete(key);
        existing = null;
      } else {
        attach(existing.object);
        managed.set(key, {
          identity,
          object: existing.object,
          owned: isManagedInstance,
          signature: isManagedInstance ? known.signature : undefined,
          status: 'deployed'
        });
        return { ...existing, status: 'deployed' };
      }
    }

    // A stale locator entry must not block recovery with a valid new instance.
    if (existing) {
      locator.unregister(identity.shipId, identity.ownerId);
      if (known?.owned && known.object === existing.object) {
        if (existing.object?.parent === scene) scene.remove(existing.object);
        try { disposeShipObject(existing.object); } catch (error) {
          console.warn('Falha ao liberar instância Runtime obsoleta:', error);
        }
      }
      managed.delete(key);
    }

    let createdObject = null;
    let entry = null;
    const normalizedRecord = { ...record, id: identity.shipId, ownerId: identity.ownerId };
    try {
      entry = locator.locate(normalizedRecord, normalized => {
        createdObject = createShipObject(normalized);
        if (!createdObject?.isObject3D) {
          throw new TypeError('A fábrica da frota precisa retornar um objeto Three.js válido.');
        }
        return createdObject;
      });
      if (!entry?.object?.isObject3D) {
        throw new Error('Não foi possível criar uma instância válida para a nave.');
      }
      attach(entry.object);
    } catch (error) {
      locator.unregister(identity.shipId, identity.ownerId);
      if (createdObject) {
        try { disposeShipObject(createdObject); } catch (disposeError) {
          error.cleanupError = disposeError;
        }
      }
      throw error;
    }

    managed.set(key, {
      identity,
      object: entry.object,
      owned: true,
      signature: designSignature(normalizedRecord),
      status: 'deployed'
    });
    return { ...entry, status: 'deployed' };
  }

  function get(shipId, ownerId) {
    ensureAvailable();
    const identity = identityOf({ id: String(shipId ?? ''), ownerId: String(ownerId ?? '') });
    const entry = locator.get(identity.shipId, identity.ownerId);
    if (!entry) return null;
    const state = managed.get(keyOf(identity));
    return {
      ...entry,
      status: entry.object?.parent === scene ? 'deployed' : 'parked',
      ownedByManager: Boolean(state?.owned && state.object === entry.object)
    };
  }

  function park(shipId, ownerId) {
    ensureAvailable();
    const identity = identityOf({ id: String(shipId ?? ''), ownerId: String(ownerId ?? '') });
    const key = keyOf(identity);
    const entry = locator.get(identity.shipId, identity.ownerId);
    if (!entry) return { ok: false, reason: 'ship-not-loaded' };
    if (!entry.object?.isObject3D) return { ok: false, reason: 'ship-instance-invalid' };
    if (entry.object.parent === scene) scene.remove(entry.object);
    const current = managed.get(key) || {
      identity, object: entry.object, owned: false
    };
    managed.set(key, { ...current, status: 'parked' });
    return { ok: true, shipId: identity.shipId, status: 'parked' };
  }

  function deploy(record) {
    return { ok: true, ...resolve(record) };
  }

  function release(shipId, ownerId) {
    ensureAvailable();
    const identity = identityOf({ id: String(shipId ?? ''), ownerId: String(ownerId ?? '') });
    const key = keyOf(identity);
    const entry = locator.get(identity.shipId, identity.ownerId);
    const state = managed.get(key);
    if (!entry && !state) return { ok: false, reason: 'ship-not-loaded' };

    const object = entry?.object || state?.object;
    if (object?.parent === scene) scene.remove(object);
    if (entry) locator.unregister(identity.shipId, identity.ownerId);
    managed.delete(key);
    const shouldDispose = Boolean(state?.owned && state.object === object);
    if (shouldDispose) disposeShipObject(object);
    return { ok: true, released: true, disposed: shouldDispose };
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
      for (const { identity } of [...managed.values()]) {
        release(identity.shipId, identity.ownerId);
      }
    }
    initialized = false;
    return true;
  }

  function dispose() {
    if (disposed) return;
    const errors = [];
    for (const { identity, object, owned } of [...managed.values()]) {
      const entry = locator.get(identity.shipId, identity.ownerId);
      if (object?.parent === scene) scene.remove(object);
      if (entry?.object === object) locator.unregister(identity.shipId, identity.ownerId);
      if (owned && object) {
        try { disposeShipObject(object); } catch (error) { errors.push(error); }
      }
    }
    managed.clear();
    initialized = false;
    disposed = true;
    if (errors.length) throw new AggregateError(errors, 'Falha ao liberar uma ou mais naves da frota.');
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
