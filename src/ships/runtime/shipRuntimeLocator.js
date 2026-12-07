const runtimeKey = (ownerId, shipId) => JSON.stringify([String(ownerId), String(shipId)]);

/**
 * Runtime-side identity index. Persistent ship IDs identify designs; runtime
 * instance IDs identify the concrete Three.js object created in this session.
 * This locator does not change the active flight vehicle by itself.
 */
export function createShipRuntimeLocator() {
  const entries = new Map();
  let nextInstance = 1;

  function register({ shipId, ownerId }, object) {
    if (!shipId || !ownerId || !object?.isObject3D) {
      throw new TypeError('Identidade e objeto 3D válidos são obrigatórios.');
    }
    const key = runtimeKey(ownerId, shipId);
    const existing = entries.get(key);
    if (existing && existing.object !== object) {
      throw new Error('Já existe uma instância Runtime registrada para esta nave.');
    }
    if (existing) return existing;
    const runtimeId = `runtime-ship-${nextInstance++}`;
    const entry = Object.freeze({ shipId: String(shipId), ownerId: String(ownerId), runtimeId, object });
    object.userData ||= {};
    object.userData.shipIdentity = { shipId: entry.shipId, ownerId: entry.ownerId, runtimeId };
    entries.set(key, entry);
    return entry;
  }

  function locate(shipRecord, factory) {
    if (!shipRecord || typeof shipRecord.id !== 'string' || typeof shipRecord.ownerId !== 'string') return null;
    const key = runtimeKey(shipRecord.ownerId, shipRecord.id);
    const existing = entries.get(key);
    if (existing) return existing;
    if (typeof factory !== 'function') return null;
    const object = factory(shipRecord);
    if (!object) return null;
    return register({ shipId: shipRecord.id, ownerId: shipRecord.ownerId }, object);
  }

  function get(shipId, ownerId) {
    return entries.get(runtimeKey(ownerId, shipId)) || null;
  }

  function unregister(shipId, ownerId) {
    return entries.delete(runtimeKey(ownerId, shipId));
  }

  return Object.freeze({ register, locate, get, unregister, size: () => entries.size });
}
