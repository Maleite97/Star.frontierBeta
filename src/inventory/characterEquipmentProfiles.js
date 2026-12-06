import { createCharacterEquipmentSystem } from './characterEquipment.js';
import { itemDatabase } from '../items/itemDatabase.js';

const SLOTS = Object.freeze(['head', 'torso', 'hands', 'legs', 'feet', 'back', 'weapon']);
const EMPTY_INVENTORY = Object.freeze({
  items: [],
  overflowItems: [],
  capacity: 24,
  maxWeight: 60,
  equipment: {}
});

function clone(value) {
  if (value == null) return value;
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

/**
 * Keeps the existing inventory implementation, but gives every character
 * profile its own saved inventory/equipment state. legacyState.inventory is
 * maintained as an alias to the currently active profile for existing systems.
 */
export function createCharacterEquipmentProfileManager({
  manager,
  legacyState,
  applyVisual = () => {},
  onChange = () => {},
  createSystem = createCharacterEquipmentSystem
} = {}) {
  if (!manager || typeof manager.get !== 'function' || typeof manager.update !== 'function' ||
      !legacyState || typeof legacyState !== 'object' || typeof createSystem !== 'function') {
    throw new TypeError('O gerenciador de equipamento por personagem precisa do roster e do estado legado.');
  }

  const entries = new Map();
  let activeProfileId = null;
  let activeEntry = null;

  function exposeLegacyState(gameState) {
    legacyState.inventory = gameState.inventory;
    legacyState.dilithiumInventoryVersion = gameState.dilithiumInventoryVersion;
    legacyState.rawDilithiumOre = gameState.rawDilithiumOre;
  }

  function persist(profile, gameState) {
    const current = manager.get(profile.id) || profile;
    const data = current.data && typeof current.data === 'object' ? current.data : {};
    manager.update(profile.id, {
      data: {
        ...data,
        inventory: clone(gameState.inventory),
        dilithiumInventoryVersion: gameState.dilithiumInventoryVersion,
        rawDilithiumOre: gameState.rawDilithiumOre
      }
    });
    if (activeProfileId === profile.id) exposeLegacyState(gameState);
  }

  function createEntry(profile) {
    const data = profile.data && typeof profile.data === 'object' ? profile.data : {};
    const isPrimary = profile.id === 'player-primary';
    const gameState = {
      inventory: clone(data.inventory ?? (isPrimary ? legacyState.inventory : null) ?? EMPTY_INVENTORY),
      dilithiumInventoryVersion: Number.isFinite(data.dilithiumInventoryVersion)
        ? data.dilithiumInventoryVersion
        : (isPrimary ? Number(legacyState.dilithiumInventoryVersion) || 0 : 1),
      rawDilithiumOre: Number.isFinite(data.rawDilithiumOre)
        ? data.rawDilithiumOre
        : (isPrimary ? Number(legacyState.rawDilithiumOre) || 0 : 0)
    };
    const entry = { profileId: profile.id, gameState, system: null, initialized: false, initializing: false };
    entry.system = createSystem(gameState, {
      applyVisual,
      onChange(snapshot) {
        persist(profile, gameState);
        if (activeProfileId === profile.id) {
          onChange(snapshot, {
            reason: entry.initializing ? 'initialize' : 'change',
            profile: manager.get(profile.id) || profile
          });
        }
      }
    });
    entries.set(profile.id, entry);
    return entry;
  }

  function getEntry(profile) {
    return entries.get(profile.id) || createEntry(manager.get(profile.id) || profile);
  }

  function syncVisuals(entry) {
    for (const slot of SLOTS) {
      const item = entry.system.equippedItem(slot);
      const definition = item ? itemDatabase.get(item.itemId) : null;
      applyVisual(slot, definition?.attributes?.visualId || item?.itemId || null, item);
    }
  }

  function setActiveProfile(profile) {
    if (!profile || typeof profile.id !== 'string' || !profile.id) return false;
    const currentProfile = manager.get(profile.id) || profile;
    const entry = getEntry(currentProfile);
    const changed = activeProfileId !== currentProfile.id || activeEntry !== entry;
    activeProfileId = currentProfile.id;
    activeEntry = entry;
    exposeLegacyState(entry.gameState);

    if (!entry.initialized) {
      entry.initializing = true;
      try {
        entry.system.initialize();
        entry.initialized = true;
      } finally {
        entry.initializing = false;
      }
    } else {
      syncVisuals(entry);
      onChange(entry.system.snapshot(), { reason: changed ? 'activate' : 'refresh', profile: currentProfile });
    }
    return true;
  }

  function ensureActive() {
    if (activeEntry) return activeEntry;
    const profile = manager.getActive?.();
    if (!profile) return null;
    setActiveProfile(profile);
    return activeEntry;
  }

  function initialize() {
    const entry = ensureActive();
    return entry ? entry.system.initialize() : null;
  }

  function call(method, fallback, ...args) {
    const entry = ensureActive();
    return entry && typeof entry.system[method] === 'function'
      ? entry.system[method](...args)
      : fallback;
  }

  return Object.freeze({
    initialize,
    setActiveProfile,
    getActiveProfileId: () => activeProfileId,
    snapshot: () => call('snapshot', { items: [], overflowItems: [], capacity: 0, maxWeight: 0, usedWeight: 0, equipment: {} }),
    equip: (...args) => call('equip', { ok: false, reason: 'Inventário indisponível.' }, ...args),
    unequip: (...args) => call('unequip', { ok: false, reason: 'Inventário indisponível.' }, ...args),
    toggleSlot: (...args) => call('toggleSlot', { ok: false, reason: 'Inventário indisponível.' }, ...args),
    add: (...args) => call('add', { ok: false, reason: 'Inventário indisponível.', added: 0 }, ...args),
    moveOverflowToInventory: (...args) => call('moveOverflowToInventory', { ok: false, reason: 'Inventário indisponível.' }, ...args),
    removeInstance: (...args) => call('removeInstance', { ok: false, reason: 'Inventário indisponível.' }, ...args),
    restoreInstance: (...args) => call('restoreInstance', { ok: false, reason: 'Inventário indisponível.' }, ...args),
    equippedItem: (...args) => call('equippedItem', null, ...args),
    getOverflowItems: (...args) => call('getOverflowItems', [], ...args)
  });
}
