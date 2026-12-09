import test from 'node:test';
import assert from 'node:assert/strict';
import { createRaycastCore } from './RaycastCore.js';

function makeRaycaster(hitByObject = new Map()) {
  return {
    setFromCamera(ndc, camera) { this.lastRay = { ndc, camera }; },
    intersectObject(object) { return hitByObject.get(object) || []; }
  };
}

test('Raycast Core escolhe o alvo atingido mais próximo entre ramificações', () => {
  const far = { visible: true };
  const near = { visible: true };
  const raycaster = makeRaycaster(new Map([
    [far, [{ distance: 8, object: far }]],
    [near, [{ distance: 2, object: near }]]
  ]));
  const core = createRaycastCore({ raycaster });
  core.registerBranch('world', { getTargets: () => [{ id: 'world:far', object: far }] });
  core.registerBranch('characters', { getTargets: () => [{ id: 'character:max', object: near }] });

  const camera = {};
  const hit = core.castFromCamera({ camera, ndc: { x: 0.2, y: -0.1 } });

  assert.equal(hit.id, 'character:max');
  assert.equal(hit.branch, 'characters');
  assert.equal(hit.distance, 2);
  assert.equal(raycaster.lastRay.camera, camera);
  assert.deepEqual(raycaster.lastRay.ndc, { x: 0.2, y: -0.1 });
  assert.equal(core.getLastHit(), hit);
});

test('Raycast Core ignora alvos desabilitados e objetos invisíveis por padrão', () => {
  const disabled = { visible: true };
  const invisible = { visible: false };
  const raycaster = makeRaycaster(new Map([
    [disabled, [{ distance: 1, object: disabled }]],
    [invisible, [{ distance: 2, object: invisible }]]
  ]));
  const core = createRaycastCore({ raycaster });
  core.registerBranch('test', {
    getTargets: () => [
      { id: 'disabled', object: disabled, enabled: false },
      { id: 'invisible', object: invisible }
    ]
  });

  assert.equal(core.castFromCamera({ camera: {} }), null);
  assert.equal(core.getLastHit(), null);
});

test('Raycast Core permite consultar objeto invisível quando a ramificação autoriza explicitamente', () => {
  const invisible = { visible: false };
  const raycaster = makeRaycaster(new Map([
    [invisible, [{ distance: 2, object: invisible }]]
  ]));
  const core = createRaycastCore({ raycaster });
  core.registerBranch('characters', {
    getTargets: () => [{
      id: 'character:max',
      object: invisible,
      raycastWhenInvisible: true
    }]
  });

  const hit = core.castFromCamera({ camera: {} });

  assert.equal(hit?.id, 'character:max');
  assert.equal(hit?.object, invisible);
});

test('Raycast Core limpa o resultado quando não há câmera ou acerto', () => {
  const object = {};
  const core = createRaycastCore({ raycaster: makeRaycaster(new Map([[object, []]])) });
  core.registerBranch('test', { getTargets: () => [{ id: 'target', object }] });

  assert.equal(core.castFromCamera({ camera: null }), null);
  assert.equal(core.castFromCamera({ camera: {} }), null);
  assert.equal(core.getLastHit(), null);
});

test('Raycast Core rejeita ramificações inválidas e nomes duplicados', () => {
  const core = createRaycastCore({ raycaster: makeRaycaster() });
  assert.throws(() => core.registerBranch('bad', {}), /getTargets/);
  core.registerBranch('characters', { getTargets: () => [] });
  assert.throws(() => core.registerBranch('characters', { getTargets: () => [] }), /já registrada/);
});

test('Raycast Core preserva a prioridade da ramificação em acertos à mesma distância', () => {
  const consoleObject = {};
  const worldObject = {};
  const raycaster = makeRaycaster(new Map([
    [consoleObject, [{ distance: 3, object: consoleObject }]],
    [worldObject, [{ distance: 3, object: worldObject }]]
  ]));
  const core = createRaycastCore({ raycaster });
  core.registerBranch('world', { getTargets: () => [{ id: 'world:ship', object: worldObject }] }, { priority: 0 });
  core.registerBranch('consoles', { getTargets: () => [{ id: 'console:bridge', object: consoleObject }] }, { priority: 20 });

  const hit = core.castFromCamera({ camera: {} });

  assert.equal(hit.id, 'console:bridge');
  assert.equal(hit.branch, 'consoles');
});
