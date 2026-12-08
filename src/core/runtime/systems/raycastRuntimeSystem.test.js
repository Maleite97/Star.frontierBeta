import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createRaycastRuntimeSystem } from './raycastRuntimeSystem.js';

test('Raycast Runtime publica o Core e suas ramificações no contexto', () => {
  const maxGroup = {};
  const alexiaGroup = {};
  const actors = new Map([
    ['player-primary', { group: maxGroup }],
    ['alexia-crew', { group: alexiaGroup }]
  ]);
  let readyCore = null;
  let readyBranches = null;
  const system = createRaycastRuntimeSystem({
    getCharacterRuntimeManager: () => ({
      getPreparedActor: profileId => actors.get(profileId) || null
    }),
    onReady: (core, branches) => {
      readyCore = core;
      readyBranches = branches;
    }
  });
  const context = { entityBindings: { entries: () => [['planet:earth', {}]] } };

  system.initialize(context);

  assert.equal(context.raycastCore, system.service);
  assert.equal(readyCore, system.service);
  assert.equal(readyBranches, context.raycastBranches);
  assert.deepEqual(system.service.listBranches().map(branch => branch.name), [
    'characters', 'consoles', 'world'
  ]);
  assert.deepEqual(context.raycastBranches.characters.getTargets().map(target => target.id), [
    'character:player', 'character:alexia'
  ]);
  assert.deepEqual(context.raycastBranches.world.getTargets().map(target => target.id), [
    'planet:earth'
  ]);

  system.shutdown();
  system.dispose();
  assert.deepEqual(system.service.listBranches(), []);
});

test('Raycast Runtime atualiza o alvo observado pela mira central da câmera', () => {
  const maxGroup = new THREE.Group();
  maxGroup.add(new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial()
  ));
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.z = 5;
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  maxGroup.updateMatrixWorld(true);

  const system = createRaycastRuntimeSystem({
    getCharacterRuntimeManager: () => ({
      getPreparedActor: profileId => profileId === 'player-primary' ? { group: maxGroup } : null
    })
  });
  system.initialize({ getCamera: () => camera });
  system.update(1 / 60, { getCamera: () => camera });

  assert.equal(system.service.getLastHit()?.id, 'character:player');
  assert.equal(system.service.getLastHit()?.branch, 'characters');
  system.dispose();
});
