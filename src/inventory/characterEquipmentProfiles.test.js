import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterEquipmentProfileManager } from './characterEquipmentProfiles.js';

function makeManager(profiles) {
  const registry = new Map(profiles.map(profile => [profile.id, structuredClone(profile)]));
  let activeId = profiles[0]?.id || null;
  return {
    get: id => registry.has(id) ? structuredClone(registry.get(id)) : null,
    getActive: () => registry.has(activeId) ? structuredClone(registry.get(activeId)) : null,
    update(id, changes) {
      const current = registry.get(id);
      if (!current) return { accepted: false };
      registry.set(id, { ...current, ...changes });
      return { accepted: true, profile: structuredClone(registry.get(id)) };
    },
    select(id) { activeId = id; }
  };
}

test('each character keeps an isolated inventory and restores it on activation', () => {
  const manager = makeManager([
    { id: 'player-primary', name: 'Explorador', kind: 'player', data: {} },
    { id: 'alexia-crew', name: 'Alexia', kind: 'companion', data: {} }
  ]);
  const legacyState = {
    inventory: { items: [], overflowItems: [], capacity: 24, maxWeight: 60, equipment: {} },
    dilithiumInventoryVersion: 1,
    rawDilithiumOre: 0
  };
  const visuals = [];
  const equipment = createCharacterEquipmentProfileManager({
    manager,
    legacyState,
    applyVisual: (slot, itemId) => visuals.push([slot, itemId])
  });

  equipment.setActiveProfile(manager.get('player-primary'));
  const addedPlayer = equipment.add('ore.dilithium.raw', 5);
  assert.equal(addedPlayer.added, 5);

  equipment.setActiveProfile(manager.get('alexia-crew'));
  assert.equal(equipment.snapshot().items.some(item => item.itemId === 'ore.dilithium.raw'), false);
  const addedAlexia = equipment.add('ore.dilithium.raw', 2);
  assert.equal(addedAlexia.added, 2);

  equipment.setActiveProfile(manager.get('player-primary'));
  assert.equal(equipment.snapshot().items.find(item => item.itemId === 'ore.dilithium.raw')?.quantity, 5);
  assert.equal(legacyState.inventory.items.find(item => item.itemId === 'ore.dilithium.raw')?.quantity, 5);
  assert.equal(manager.get('alexia-crew').data.inventory.items.find(item => item.itemId === 'ore.dilithium.raw')?.quantity, 2);
  assert.ok(visuals.length > 0);
});

test('the primary profile migrates the legacy global inventory only once', () => {
  const legacyItem = { itemId: 'ore.dilithium.raw', quantity: 7 };
  const manager = makeManager([
    { id: 'player-primary', name: 'Explorador', kind: 'player', data: {} }
  ]);
  const legacyState = {
    inventory: { items: [legacyItem], overflowItems: [], capacity: 24, maxWeight: 60, equipment: {} },
    dilithiumInventoryVersion: 1,
    rawDilithiumOre: 0
  };
  const equipment = createCharacterEquipmentProfileManager({ manager, legacyState });
  equipment.initialize();

  assert.equal(equipment.snapshot().items.find(item => item.itemId === 'ore.dilithium.raw')?.quantity, 7);
  assert.equal(manager.get('player-primary').data.inventory.items.find(item => item.itemId === 'ore.dilithium.raw')?.quantity, 7);
});
