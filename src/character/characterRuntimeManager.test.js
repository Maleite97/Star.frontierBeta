import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterRuntimeManager } from './characterRuntimeManager.js';

function createDocumentMock() {
  const listeners = new Map();
  const events = [];
  return {
    listeners,
    events,
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
    dispatch(name, detail) {
      events.push({ name, detail });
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
      return { accepted: true };
    },
    select(id) { activeId = id; }
  };
}

test('prepara o ator físico antes de ativar o perfil selecionado', () => {
  const profile = { id: 'alexia-crew', name: 'Alexia', data: {} };
  let initialized = false;
  const actor = {
    id: 'alexia',
    initialize() { initialized = true; },
    core: { snapshot: () => ({ initialized }) }
  };
  const activated = [];
  const runtime = createCharacterRuntimeManager({
    manager: createManager([profile], profile.id),
    resolveActor: () => actor,
    onActivate: value => activated.push(value.id)
  });

  assert.equal(runtime.initialize(), true);
  assert.equal(initialized, true);
  assert.deepEqual(activated, ['alexia']);
  assert.equal(runtime.getSnapshot().status, 'ready');
  runtime.shutdown();
});

test('bloqueia a inicialização da gameplay quando o ator não fica pronto', () => {
  const profile = { id: 'alexia-crew', name: 'Alexia', data: {} };
  const documentRef = createDocumentMock();
  const runtime = createCharacterRuntimeManager({
    manager: createManager([profile], profile.id),
    resolveActor: () => ({ id: 'alexia' }),
    prepareActor: () => false,
    documentRef
  });

  assert.throws(() => runtime.initialize(), /Não foi possível preparar o corpo físico/);
  assert.equal(documentRef.listeners.has('starfrontier:character-selected'), false);
  assert.equal(runtime.getActiveActor(), null);
});

test('prepara um perfil inativo sem ativá-lo e restaura sua sessão sob autoridade do Runtime', () => {
  const calls = [];
  const profiles = [
    { id: 'max', name: 'Max', data: {} },
    { id: 'alexia-crew', name: 'Alexia', data: { session: { marker: 'saved-session' } } }
  ];
  const manager = {
    getActive: () => profiles[0],
    get: id => profiles.find(profile => profile.id === id) || null,
    update() {},
    on() {},
    updateListener() {}
  };
  const actors = new Map(profiles.map(profile => [profile.id, {
    initialize() { calls.push(['initialize', profile.id]); },
    core: { snapshot: () => ({ initialized: true }) }
  }]));
  const runtime = createCharacterRuntimeManager({
    manager,
    resolveActor: profile => actors.get(profile.id),
    restoreSession: (actor, session, profile) => calls.push(['restore', profile.id, session?.marker || null])
  });
  runtime.initialize();
  const alexia = runtime.prepareProfile('alexia-crew');
  assert.equal(alexia, actors.get('alexia-crew'));
  assert.equal(runtime.getSnapshot().activeProfileId, 'max');
  assert.deepEqual(calls, [
    ['initialize', 'max'],
    ['restore', 'max', null],
    ['initialize', 'alexia-crew'],
    ['restore', 'alexia-crew', 'saved-session']
  ]);
  assert.equal(runtime.prepareProfile('alexia-crew'), alexia);
  assert.equal(calls.filter(call => call[0] === 'initialize' && call[1] === 'alexia-crew').length, 1);
  runtime.shutdown();
});

test('remove o listener no shutdown e aceita uma nova sessão do Runtime', () => {
  const profile = { id: 'player-primary', name: 'Max', data: {} };
  const actor = { id: 'max' };
  const documentRef = createDocumentMock();
  const runtime = createCharacterRuntimeManager({
    manager: createManager([profile], profile.id),
    resolveActor: () => actor,
    documentRef
  });

  assert.equal(runtime.initialize(), true);
  assert.equal(documentRef.listeners.has('starfrontier:character-selected'), true);
  assert.equal(runtime.shutdown(), true);
  assert.equal(documentRef.listeners.has('starfrontier:character-selected'), false);
  assert.equal(runtime.getSnapshot().status, 'stopped');

  assert.equal(runtime.initialize(), true);
  assert.equal(documentRef.listeners.has('starfrontier:character-selected'), true);
  runtime.shutdown();
});

test('não desativa o ator atual quando o próximo perfil não pode ser preparado', () => {
  const first = { id: 'player-primary', name: 'Max', data: {} };
  const second = { id: 'alexia-crew', name: 'Alexia', data: {} };
  const manager = createManager([first, second], first.id);
  const actor = { id: 'max' };
  const documentRef = createDocumentMock();
  const runtime = createCharacterRuntimeManager({
    manager,
    documentRef,
    resolveActor: profile => profile.id === first.id ? actor : null
  });

  runtime.initialize();
  assert.equal(documentRef.dispatch('starfrontier:character-selected', { profile: second }), false);
  assert.equal(runtime.getActiveActor(), actor);
  assert.equal(runtime.getActiveProfile().id, first.id);
  runtime.shutdown();
});


test('persiste a sessão do personagem anterior e restaura a sessão do próximo', () => {
  const first = { id: 'player-primary', name: 'Max', data: {} };
  const second = { id: 'alexia-crew', name: 'Alexia', data: { session: { position: { x: 4, y: 2, z: -8 } } } };
  const manager = createManager([first, second], first.id);
  const actors = { [first.id]: { id: 'max' }, [second.id]: { id: 'alexia' } };
  const documentRef = createDocumentMock();
  const restored = [];
  const runtime = createCharacterRuntimeManager({
    manager,
    documentRef,
    resolveActor: profile => actors[profile.id],
    captureSession: actor => ({ actorId: actor.id, saved: true }),
    restoreSession: (actor, session) => restored.push([actor.id, session])
  });

  runtime.initialize();
  assert.equal(documentRef.dispatch('starfrontier:character-selected', { profile: second }), true);
  assert.deepEqual(manager.get(first.id).data.session, { actorId: 'max', saved: true });
  assert.deepEqual(restored, [
    ['max', null],
    ['alexia', { position: { x: 4, y: 2, z: -8 } }]
  ]);
  runtime.shutdown();
  assert.deepEqual(manager.get(second.id).data.session, { actorId: 'alexia', saved: true });
});

test('centraliza atualização e transformação física dos atores preparados e libera no dispose final', () => {
  const profile = { id: 'alexia-crew', name: 'Alexia', data: {} };
  const position = {
    x: 0, y: 0, z: 0,
    set(x, y, z) { this.x = x; this.y = y; this.z = z; }
  };
  const actor = {
    group: { position, rotation: { y: 0 } },
    core: {
      movement: null,
      snapshot: () => ({ initialized: true }),
      setMovement(x, y) { this.movement = { x, y }; }
    },
    initialize() {},
    update(delta, environment) { this.lastUpdate = { delta, environment }; }
  };
  let disposed = 0;
  let actorDisposed = 0;
  actor.dispose = () => { actorDisposed += 1; };
  const runtime = createCharacterRuntimeManager({
    manager: createManager([profile], profile.id),
    resolveActor: () => actor,
    onDispose: () => { disposed += 1; }
  });

  runtime.initialize();
  assert.equal(runtime.setPreparedActorTransform(profile.id, {
    position: { x: 3, y: 4, z: 5 },
    rotationY: 1.25,
    movement: { x: 0, y: 1 }
  }).accepted, true);
  assert.deepEqual({ x: position.x, y: position.y, z: position.z }, { x: 3, y: 4, z: 5 });
  assert.equal(actor.group.rotation.y, 1.25);
  assert.deepEqual(actor.core.movement, { x: 0, y: 1 });
  assert.equal(runtime.updatePreparedActor(profile.id, 0.25, { floorY: 8.91 }).accepted, true);
  assert.equal(actor.lastUpdate.delta, 0.25);
  assert.equal(runtime.dispose(), true);
  assert.equal(actorDisposed, 1);
  assert.equal(disposed, 1);
});

test('descarta o ator quando a preparação física falha', () => {
  const profile = { id: 'alexia-crew', name: 'Alexia', data: {} };
  let actorDisposed = 0;
  const actor = {
    initialize() {},
    dispose() { actorDisposed += 1; }
  };
  const runtime = createCharacterRuntimeManager({
    manager: createManager([profile], profile.id),
    resolveActor: () => actor,
    prepareActor: () => false
  });

  assert.throws(() => runtime.initialize(), /Não foi possível preparar o corpo físico/);
  assert.equal(actorDisposed, 1);
  assert.equal(runtime.getPreparedActor(profile.id), null);
});

test('prepara Max e Alexia no mesmo nascimento antes de ativar o perfil escolhido', () => {
  const profiles = [
    { id: 'alexia-crew', name: 'Alexia', data: {} },
    { id: 'player-primary', name: 'Max', data: {} }
  ];
  const registry = new Map(profiles.map(profile => [profile.id, profile]));
  const manager = {
    list: () => [...registry.values()],
    getActive: () => registry.get('alexia-crew'),
    get: id => registry.get(id) || null,
    update(id, changes) {
      const current = registry.get(id);
      if (!current) return { accepted: false };
      registry.set(id, { ...current, ...changes });
      return { accepted: true };
    }
  };
  const prepared = [];
  const activated = [];
  const actors = new Map(profiles.map(profile => [profile.id, {
    id: profile.id,
    initialize() { prepared.push(profile.id); },
    core: { snapshot: () => ({ initialized: true }) }
  }]));
  const documentRef = createDocumentMock();
  const runtime = createCharacterRuntimeManager({
    manager,
    documentRef,
    resolveActor: profile => actors.get(profile.id),
    onActivate: actor => activated.push(actor.id)
  });

  assert.equal(runtime.initialize(), true);
  assert.deepEqual(prepared, ['player-primary', 'alexia-crew']);
  assert.equal(runtime.getPreparedActor('player-primary'), actors.get('player-primary'));
  assert.equal(runtime.getPreparedActor('alexia-crew'), actors.get('alexia-crew'));
  assert.deepEqual(activated, ['alexia-crew']);
  const birthEvent = documentRef.events.find(event => event.name === 'starfrontier:characters-born');
  assert.deepEqual(birthEvent.detail.profileIds, ['player-primary', 'alexia-crew']);
  runtime.shutdown();
});
