import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterRosterRuntimeSystem } from './characterRosterSystem.js';

function createDocumentMock() {
  const listeners = new Map();
  return {
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
    dispatch(name, detail) { listeners.get(name)?.({ detail }); },
    has(name) { return listeners.has(name); }
  };
}

test('publishes the selected profile when the Runtime initializes', () => {
  const documentRef = createDocumentMock();
  const profile = { id: 'player-primary', name: 'Explorador', kind: 'player' };
  const published = [];
  const system = createCharacterRosterRuntimeSystem({
    manager: { getActive: () => profile, select: () => ({ accepted: true }) },
    documentRef,
    onProfileChange: value => published.push(value)
  });

  system.initialize();
  assert.equal(system.getActiveProfile().id, 'player-primary');
  assert.equal(published.length, 1);
  assert.equal(documentRef.has('starfrontier:character-selected'), true);
});

test('updates active identity when AURORA OS selects another profile', () => {
  const documentRef = createDocumentMock();
  const initial = { id: 'player-primary', name: 'Explorador', kind: 'player' };
  const alexia = { id: 'alexia-crew', name: 'Alexia', kind: 'companion' };
  const published = [];
  const system = createCharacterRosterRuntimeSystem({
    manager: { getActive: () => initial, select: () => ({ accepted: true }) },
    documentRef,
    onProfileChange: value => published.push(value)
  });

  system.initialize();
  documentRef.dispatch('starfrontier:character-selected', { profile: alexia });
  assert.equal(system.getActiveProfile().id, 'alexia-crew');
  assert.equal(published.at(-1).name, 'Alexia');
  system.dispose();
  assert.equal(documentRef.has('starfrontier:character-selected'), false);
});
