import test from 'node:test';
import assert from 'node:assert/strict';
import { EntityManager } from '../core/entities/EntityManager.js';
import { registerGameWorldEntities } from '../core/entities/GameEntityBindings.js';
import { createCharacterIdentityRuntimeSystem } from './characterIdentityRuntimeSystem.js';

function makeThree() {
  class Sprite {
    constructor(material) {
      this.material = material;
      this.position = { set: (...values) => { this.position.values = values; } };
      this.scale = { set: (...values) => { this.scale.values = values; } };
      this.userData = {};
    }
  }
  class CanvasTexture {
    constructor(canvas) { this.canvas = canvas; this.needsUpdate = false; }
    dispose() { this.disposed = true; }
  }
  class SpriteMaterial {
    constructor(options) { Object.assign(this, options); }
    dispose() { this.disposed = true; }
  }
  return { Sprite, CanvasTexture, SpriteMaterial, SRGBColorSpace: 'srgb' };
}

function makeDocument() {
  const listeners = new Map();
  return {
    createElement() {
      const context = {
        clearRect() {}, beginPath() {}, roundRect() {}, fill() {}, stroke() {},
        moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {}, fillText() {}
      };
      return { width: 0, height: 0, getContext: () => context };
    },
    addEventListener(name, fn) { listeners.set(name, fn); },
    removeEventListener(name) { listeners.delete(name); },
    dispatchEvent(event) { listeners.get(event.type)?.(event); },
    listeners
  };
}

function makeActor() {
  return {
    group: {
      userData: {},
      children: [],
      add(child) { this.children.push(child); child.parent = this; },
      remove(child) { this.children = this.children.filter(item => item !== child); child.parent = null; }
    }
  };
}

function makeCharacterManager(profiles, activeId) {
  return {
    list: () => profiles.map(profile => structuredClone(profile)),
    getActiveId: () => activeId
  };
}

test('registra entidades com IDs estáveis e núcleos/memórias isolados', () => {
  const entities = new EntityManager();
  entities.create({ id: 'planet:earth', type: 'planet', name: 'Terra' });
  entities.create({ id: 'ship:exploration', type: 'ship', name: 'Aurora-7' });
  const profiles = [
    { id: 'player-primary', name: 'Explorador', kind: 'player', data: {} },
    { id: 'alexia-crew', name: 'Alexia', kind: 'companion', data: {
      identity: 'alexia-ai', runtimeRole: 'shipboard-ai',
      memoryBranchIds: ['episodic', 'semantic', 'interaction']
    } }
  ];
  const actors = { 'player-primary': makeActor(), 'alexia-crew': makeActor() };
  const system = createCharacterIdentityRuntimeSystem({
    entityManager: entities,
    characterManager: makeCharacterManager(profiles, 'player-primary'),
    getPreparedActor: profileId => actors[profileId],
    three: makeThree(),
    documentRef: makeDocument()
  });

  assert.equal(system.initialize(), true);
  const player = entities.get('character:player');
  const alexia = entities.get('character:alexia');
  assert.equal(player.metadata.core.id, 'character-core:player-primary');
  assert.equal(player.metadata.memory.scope, 'private');
  assert.equal(alexia.metadata.core.id, 'alexia-ai');
  assert.equal(alexia.metadata.core.type, 'positronic');
  assert.deepEqual(alexia.metadata.memory.branchIds, ['episodic', 'semantic', 'interaction']);
  assert.equal(actors['player-primary'].group.userData.entityId, 'character:player');
  assert.equal(actors['alexia-crew'].group.children.length, 1);
  assert.equal(actors['alexia-crew'].group.children[0].userData.coreId, 'alexia-ai');
  system.dispose();
});

test('atualiza a sessão e a relação de localização sem trocar o ID da entidade', () => {
  const entities = new EntityManager();
  entities.create({ id: 'planet:earth', type: 'planet', name: 'Terra' });
  entities.create({ id: 'ship:exploration', type: 'ship', name: 'Aurora-7' });
  const profile = { id: 'alexia-crew', name: 'Alexia', kind: 'companion', data: {
    identity: 'alexia-ai', runtimeRole: 'shipboard-ai',
    session: { inWorldFrame: true }
  } };
  const actor = makeActor();
  const system = createCharacterIdentityRuntimeSystem({
    entityManager: entities,
    characterManager: makeCharacterManager([profile], profile.id),
    getPreparedActor: () => actor,
    three: makeThree(),
    documentRef: makeDocument()
  });

  system.initialize();
  assert.equal(entities.get('character:alexia').metadata.session.frame, 'world');
  assert.equal(entities.relations.getFrom('character:alexia', 'located-in')[0].targetId, 'planet:earth');
  system.dispose();
});

test('troca o nome da plaqueta quando o perfil é atualizado e remove recursos ao encerrar', () => {
  const entities = new EntityManager();
  const profile = { id: 'player-primary', name: 'Explorador', kind: 'player', data: {} };
  let current = profile;
  const actor = makeActor();
  const documentRef = makeDocument();
  const system = createCharacterIdentityRuntimeSystem({
    entityManager: entities,
    characterManager: {
      list: () => [current],
      getActiveId: () => current.id
    },
    getPreparedActor: () => actor,
    three: makeThree(),
    documentRef
  });

  system.initialize();
  current = { ...profile, name: 'Capitão' };
  system.syncAll();
  assert.equal(entities.get('character:player').name, 'Capitão');
  assert.equal(actor.group.children.length, 1);
  system.dispose();
  assert.equal(actor.group.children.length, 0);
  assert.equal(documentRef.listeners.has('starfrontier:character-selected'), false);
});


test('a entidade ativa acompanha o evento mesmo antes do gerenciador confirmar o novo ID', () => {
  const entities = new EntityManager();
  const profiles = [
    { id: 'player-primary', name: 'Explorador', kind: 'player', data: {} },
    { id: 'alexia-crew', name: 'Alexia', kind: 'companion', data: { identity: 'alexia-ai', runtimeRole: 'shipboard-ai' } }
  ];
  let activeId = 'player-primary';
  const documentRef = makeDocument();
  const system = createCharacterIdentityRuntimeSystem({
    entityManager: entities,
    characterManager: {
      list: () => profiles,
      getActiveId: () => activeId
    },
    getPreparedActor: () => null,
    three: makeThree(),
    documentRef
  });

  system.initialize();
  documentRef.listeners.get('starfrontier:character-selected')({
    detail: { profile: profiles[1], previous: profiles[0] }
  });
  assert.equal(entities.get('character:player').status, 'inactive');
  assert.equal(entities.get('character:alexia').status, 'active');
  system.dispose();
});


test('lista as onze ramificações positrônicas e acompanha criação e remoção de perfis', () => {
  const entities = new EntityManager();
  entities.create({ id: 'planet:earth', type: 'planet', name: 'Terra' });
  entities.create({ id: 'ship:exploration', type: 'ship', name: 'Aurora-7' });
  const profiles = [
    { id: 'alexia-crew', name: 'Alexia', kind: 'companion', data: { identity: 'alexia-ai', runtimeRole: 'shipboard-ai' } }
  ];
  const actors = { 'alexia-crew': makeActor() };
  const documentRef = makeDocument();
  const system = createCharacterIdentityRuntimeSystem({
    entityManager: entities,
    characterManager: {
      list: () => profiles.map(profile => structuredClone(profile)),
      getActiveId: () => 'alexia-crew'
    },
    getPreparedActor: profileId => actors[profileId] || null,
    three: makeThree(),
    documentRef
  });

  system.initialize();
  assert.equal(entities.get('character:alexia').metadata.memory.branchIds.length, 11);
  profiles.push({ id: 'character-new', name: 'Novo', kind: 'player', data: {} });
  documentRef.listeners.get('starfrontier:character-roster-updated')?.({});
  assert.equal(entities.has('character:character-new'), true);
  assert.equal(entities.get('character:character-new').metadata.runtimeBinding, false);
  assert.equal(actors['character-new'], undefined);
  actors['character-new'] = makeActor();
  documentRef.dispatchEvent({ type: 'starfrontier:character-actor-prepared' });
  assert.equal(actors['character-new'].group.children.length, 1);
  profiles.splice(1, 1);
  documentRef.listeners.get('starfrontier:character-roster-updated')?.({});
  assert.equal(entities.has('character:character-new'), false);
  assert.equal(actors['character-new'].group.children.length, 0);
  system.dispose();
});


test('vincula o corpo preparado ao registro compartilhado mesmo quando ele nasce depois do mundo', () => {
  const entities = new EntityManager();
  const entityBindings = registerGameWorldEntities(entities, {
    earthSystem: { group: {} },
    ship: {}
  });
  const profile = { id: 'alexia-crew', name: 'Alexia', kind: 'companion', data: {
    identity: 'alexia-ai', runtimeRole: 'shipboard-ai'
  } };
  const actor = makeActor();
  const system = createCharacterIdentityRuntimeSystem({
    entityManager: entities,
    characterManager: makeCharacterManager([profile], profile.id),
    getPreparedActor: () => actor,
    three: makeThree(),
    documentRef: makeDocument()
  });

  assert.equal(entityBindings.getObject('character:alexia'), null);
  system.initialize({ entityBindings });
  assert.equal(entityBindings.getObject('character:alexia'), actor.group);
  assert.equal(entityBindings.getEntityId(actor.group), 'character:alexia');
  assert.equal(entities.get('character:alexia').metadata.runtimeBinding, true);
  system.dispose();
  assert.equal(entityBindings.getObject('character:alexia'), null);
});
