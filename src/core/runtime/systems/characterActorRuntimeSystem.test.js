import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterActorRuntimeSystem } from './characterActorRuntimeSystem.js';

function createDocumentMock() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
    dispatch(name, detail) {
      let prevented = false;
      listeners.get(name)?.({ detail, preventDefault() { prevented = true; } });
      return !prevented;
    }
  };
}

function createManager(profiles, activeId) {
  const registry = new Map(profiles.map(profile => [profile.id, structuredClone(profile)]));
  return {
    getActive: () => structuredClone(registry.get(activeId)),
    get: id => registry.has(id) ? structuredClone(registry.get(id)) : null,
    update(id, changes) {
      const current = registry.get(id);
      if (!current) return { accepted: false };
      registry.set(id, { ...current, ...changes });
      return { accepted: true, profile: structuredClone(registry.get(id)) };
    },
    select(id) { activeId = id; }
  };
}

test('resolves and activates the persisted profile during Runtime initialization', () => {
  const profile = { id: 'player-primary', name: 'Explorador', data: {} };
  const actor = { id: 'actor-player' };
  const activated = [];
  const system = createCharacterActorRuntimeSystem({
    manager: createManager([profile], profile.id),
    resolveActor: value => value.id === profile.id ? actor : null,
    onActivate: (value, selected) => activated.push([value.id, selected.id])
  });

  assert.equal(system.initialize(), true);
  assert.equal(system.getActiveActor(), actor);
  assert.deepEqual(activated, [['actor-player', 'player-primary']]);
  system.dispose();
});

test('captures the outgoing session and restores the incoming profile session', () => {
  const first = { id: 'player-primary', name: 'Explorador', data: {} };
  const second = { id: 'alexia-crew', name: 'Alexia', data: { session: { x: 12, y: 4 } } };
  const manager = createManager([first, second], first.id);
  const actors = { [first.id]: { id: 'player' }, [second.id]: { id: 'alexia' } };
  const restored = [];
  const activated = [];
  const documentRef = createDocumentMock();
  const system = createCharacterActorRuntimeSystem({
    manager,
    documentRef,
    resolveActor: profile => actors[profile.id] || null,
    captureSession: actor => ({ actorId: actor.id, position: { x: 3, y: 8, z: -2 } }),
    restoreSession: (actor, session) => restored.push([actor.id, session]),
    onActivate: (actor, profile) => activated.push([actor.id, profile.id])
  });

  system.initialize();
  documentRef.dispatch('starfrontier:character-selected', { profile: second });
  assert.equal(system.getActiveActor().id, 'alexia');
  assert.deepEqual(restored, [['player', null], ['alexia', { x: 12, y: 4 }]]);
  assert.deepEqual(manager.get(first.id).data.session, {
    actorId: 'player',
    position: { x: 3, y: 8, z: -2 }
  });
  assert.deepEqual(activated, [['player', first.id], ['alexia', second.id]]);
  system.dispose();
});

test('does not deactivate the current actor when the requested actor is unavailable', () => {
  const first = { id: 'player-primary', name: 'Explorador', data: {} };
  const second = { id: 'missing-profile', name: 'Ausente', data: {} };
  const actor = { id: 'player' };
  let deactivations = 0;
  const system = createCharacterActorRuntimeSystem({
    manager: createManager([first, second], first.id),
    resolveActor: profile => profile.id === first.id ? actor : null,
    onDeactivate: () => { deactivations += 1; }
  });

  system.initialize();
  assert.equal(system.activate(second), false);
  assert.equal(system.getActiveActor(), actor);
  assert.equal(deactivations, 0);
  system.dispose();
});

test('removes the selection listener and persists the active session on disposal', () => {
  const profile = { id: 'player-primary', name: 'Explorador', data: {} };
  const actor = { id: 'player' };
  const documentRef = createDocumentMock();
  const manager = createManager([profile], profile.id);
  const system = createCharacterActorRuntimeSystem({
    manager,
    documentRef,
    resolveActor: () => actor,
    captureSession: () => ({ saved: true })
  });

  system.initialize();
  system.dispose();
  assert.equal(manager.get(profile.id).data.session.saved, true);
  assert.equal(documentRef.listeners.has('starfrontier:character-selected'), false);
});


test('preserva referencial e posição próprios ao alternar entre jogador na Terra e Alexia na nave', () => {
  const first = { id: 'player-primary', name: 'Explorador', data: {} };
  const second = { id: 'alexia-crew', name: 'Alexia', data: { session: { frame: 'ship', position: { x: 2, y: 8, z: -18 } } } };
  const manager = createManager([first, second], first.id);
  const actors = {
    [first.id]: { id: 'player', frame: 'world', position: { x: 120, y: 4, z: -90 } },
    [second.id]: { id: 'alexia', frame: 'ship', position: { x: 2, y: 8, z: -18 } }
  };
  const documentRef = createDocumentMock();
  const system = createCharacterActorRuntimeSystem({
    manager,
    documentRef,
    resolveActor: profile => actors[profile.id],
    captureSession: actor => ({ frame: actor.frame, position: { ...actor.position } }),
    restoreSession: (actor, session) => {
      if (!session) return;
      actor.frame = session.frame;
      actor.position = { ...session.position };
    }
  });

  system.initialize();
  documentRef.dispatch('starfrontier:character-selected', { profile: second });
  assert.equal(actors[first.id].frame, 'world');
  assert.deepEqual(manager.get(first.id).data.session.position, { x: 120, y: 4, z: -90 });
  assert.equal(actors[second.id].frame, 'ship');
  assert.deepEqual(actors[second.id].position, { x: 2, y: 8, z: -18 });

  documentRef.dispatch('starfrontier:character-selected', { profile: first });
  assert.equal(actors[first.id].frame, 'world');
  assert.deepEqual(actors[first.id].position, { x: 120, y: 4, z: -90 });
  assert.equal(actors[second.id].frame, 'ship');
  assert.deepEqual(manager.get(second.id).data.session.position, { x: 2, y: 8, z: -18 });
  system.dispose();
});


test('supports Runtime shutdown and clean reinitialization without permanently disposing actors', () => {
  const profile = { id: 'player-primary', name: 'Max', data: {} };
  const actor = { id: 'max' };
  const documentRef = createDocumentMock();
  let disposals = 0;
  const system = createCharacterActorRuntimeSystem({
    manager: createManager([profile], profile.id),
    documentRef,
    resolveActor: () => actor,
    onDispose: () => { disposals += 1; }
  });

  assert.equal(system.initialize(), true);
  assert.equal(documentRef.listeners.has('starfrontier:character-selected'), true);
  system.shutdown();
  assert.equal(system.getActiveActor(), null);
  assert.equal(documentRef.listeners.has('starfrontier:character-selected'), false);
  assert.equal(disposals, 0);

  assert.equal(system.initialize(), true);
  assert.equal(system.getActiveActor(), actor);
  assert.equal(documentRef.listeners.has('starfrontier:character-selected'), true);
  system.dispose();
  assert.equal(documentRef.listeners.has('starfrontier:character-selected'), false);
  assert.equal(disposals, 1);
});

test('cancels the selection event when the requested actor cannot be activated', () => {
  const first = { id: 'player-primary', name: 'Max', data: {} };
  const second = { id: 'alexia-crew', name: 'Alexia', data: {} };
  const documentRef = createDocumentMock();
  const manager = createManager([first, second], first.id);
  const actor = { id: 'max' };
  const system = createCharacterActorRuntimeSystem({
    manager,
    documentRef,
    resolveActor: profile => profile.id === first.id ? actor : null
  });
  system.initialize();
  const accepted = documentRef.dispatch('starfrontier:character-selected', { profile: second });
  assert.equal(accepted, false);
  assert.equal(system.getActiveActor(), actor);
  system.dispose();
});
