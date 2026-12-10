import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createRaycastRuntimeSystem } from './raycastRuntimeSystem.js';
import { createRuntimeBridge } from '../RuntimeBridge.js';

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
});

test('Raycast Runtime reconhece Max e Alexia mesmo quando seus grupos estão invisíveis', () => {
  const maxGroup = new THREE.Group();
  maxGroup.add(new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial()
  ));
  const alexiaGroup = new THREE.Group();
  alexiaGroup.position.x = 4;
  alexiaGroup.add(new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial()
  ));

  // Simula a alternância visual do personagem ativo: os dois grupos podem estar ocultos.
  maxGroup.visible = false;
  alexiaGroup.visible = false;

  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  maxGroup.updateMatrixWorld(true);
  alexiaGroup.updateMatrixWorld(true);

  const actors = new Map([
    ['player-primary', { group: maxGroup }],
    ['alexia-crew', { group: alexiaGroup }]
  ]);
  const system = createRaycastRuntimeSystem({
    getCharacterRuntimeManager: () => ({
      getPreparedActor: profileId => actors.get(profileId) || null
    })
  });

  system.initialize({ getCamera: () => camera });
  system.update(1 / 60, { getCamera: () => camera });

  assert.equal(system.service.getLastHit()?.id, 'character:player');
  assert.equal(system.service.getLastHit()?.branch, 'characters');

  // A mesma consulta reconhece Alexia sem exigir que Max seja o personagem ativo.
  camera.position.set(4, 0, 5);
  camera.lookAt(4, 0, 0);
  camera.updateMatrixWorld(true);
  system.update(1 / 60, { getCamera: () => camera });

  assert.equal(system.service.getLastHit()?.id, 'character:alexia');
  assert.equal(system.service.getLastHit()?.branch, 'characters');
  system.dispose();
});


test('Runtime prepara os personagens antes de atualizar o Raycast e fornece a câmera pelo contexto', async () => {
  const actors = new Map();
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

  const manager = {
    getPreparedActor: profileId => actors.get(profileId) || null
  };
  const raycastSystem = createRaycastRuntimeSystem({
    getCharacterRuntimeManager: () => manager
  });

  let status = 'created';
  let frameCount = 0;
  const kernel = {
    get status() { return status; },
    get frameCount() { return frameCount; },
    get elapsedSeconds() { return frameCount / 60; },
    initialize() { status = 'ready'; return true; },
    start() { status = 'running'; return true; },
    pause() { status = 'paused'; return true; },
    resume() { status = 'running'; return true; },
    stop() { status = 'stopped'; return true; },
    tick(deltaSeconds) {
      if (status !== 'running') return 0;
      frameCount += 1;
      return Math.min(deltaSeconds, 0.04);
    }
  };
  const runtime = createRuntimeBridge(kernel);

  runtime.registerSystem('character-runtime-manager', {
    priority: 25,
    initialize() {
      actors.set('player-primary', { group: maxGroup });
    }
  });
  runtime.registerSystem('raycast-core', raycastSystem);

  assert.equal(await runtime.initialize({ getCamera: () => camera }), true);
  assert.equal(runtime.start(), true);
  assert.ok(runtime.update(1 / 60) > 0);
  assert.equal(raycastSystem.service.getLastHit()?.id, 'character:player');
  assert.equal(raycastSystem.service.getLastHit()?.branch, 'characters');

  await runtime.shutdown();
  await runtime.dispose();
});


test('Raycast resolves the selected logical camera from Camera Registry', () => {
  const camera = {
    matrixWorld: { elements: new Array(16).fill(0) },
    updateWorldMatrix() { this.updated = true; }
  };
  let directCameraReads = 0;
  const registry = {
    getActiveCamera() { return camera; }
  };
  const system = createRaycastRuntimeSystem();
  system.initialize({});
  system.update(1 / 60, {
    cameraRegistry: registry,
    getCamera() { directCameraReads += 1; return null; }
  });
  assert.equal(camera.updated, undefined);
  assert.equal(directCameraReads, 0);
  assert.equal(system.service.getLastHit(), null);
  system.dispose();
});
