import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createRaycastRuntimeSystem } from './raycastRuntimeSystem.js';

test('Raycast Runtime inicia de forma independente com somente a ramificação de personagens', () => {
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
  const context = {};

  system.initialize(context);

  assert.equal(context.raycastCore, system.service);
  assert.equal(readyCore, system.service);
  assert.equal(readyBranches, context.raycastBranches);
  assert.deepEqual(system.service.listBranches().map(branch => branch.name), ['characters']);
  assert.deepEqual(Object.keys(context.raycastBranches), ['characters']);
  assert.deepEqual(context.raycastBranches.characters.getTargets().map(target => target.id), [
    'character:player', 'character:alexia'
  ]);

  // A ausência de câmera ou de qualquer ramificação futura não impede o ciclo do sistema.
  assert.equal(system.update(1 / 60, {}), undefined);
  assert.equal(system.service.getLastHit(), null);

  system.shutdown();
  system.dispose();
  assert.deepEqual(system.service.listBranches(), []);
});

test('Raycast Runtime atualiza o alvo observado pela mira central sem depender de outras ramificações', () => {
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

  // A mesma consulta também deve reconhecer Alexia, sem depender de quem está ativo.
  camera.position.set(4, 0, 5);
  camera.lookAt(4, 0, 0);
  camera.updateMatrixWorld(true);
  system.update(1 / 60, { getCamera: () => camera });

  assert.equal(system.service.getLastHit()?.id, 'character:alexia');
  assert.equal(system.service.getLastHit()?.branch, 'characters');
  system.dispose();
});
