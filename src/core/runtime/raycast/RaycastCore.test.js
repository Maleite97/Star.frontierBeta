import test from 'node:test';
import assert from 'node:assert/strict';
import { createRaycastCore } from './RaycastCore.js';

const validMatrixWorld = () => ({ elements: new Array(16).fill(0) });
function makeObject({ visible = true, children = [] } = {}) {
  return { visible, children, matrixWorld: validMatrixWorld() };
}
function makeCamera() {
  return { matrixWorld: validMatrixWorld() };
}
function makeRaycaster(hitByObject = new Map()) {
  return {
    setFromCamera(ndc, camera) { this.lastRay = { ndc, camera }; },
    intersectObject(object) { return hitByObject.get(object) || []; }
  };
}

test('Raycast Core escolhe o alvo atingido mais próximo entre ramificações', () => {
  const far = makeObject();
  const near = makeObject();
  const raycaster = makeRaycaster(new Map([
    [far, [{ distance: 8, object: far }]],
    [near, [{ distance: 2, object: near }]]
  ]));
  const core = createRaycastCore({ raycaster });
  core.registerBranch('world', { getTargets: () => [{ id: 'world:far', object: far }] });
  core.registerBranch('characters', { getTargets: () => [{ id: 'character:max', object: near }] });

  const camera = makeCamera();
  const hit = core.castFromCamera({ camera, ndc: { x: 0.2, y: -0.1 } });

  assert.equal(hit.id, 'character:max');
  assert.equal(hit.branch, 'characters');
  assert.equal(hit.distance, 2);
  assert.equal(raycaster.lastRay.camera, camera);
  assert.deepEqual(raycaster.lastRay.ndc, { x: 0.2, y: -0.1 });
  assert.equal(core.getLastHit(), hit);
});

test('Raycast Core ignora alvos desabilitados e objetos invisíveis por padrão', () => {
  const disabled = makeObject();
  const invisible = makeObject({ visible: false });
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

  assert.equal(core.castFromCamera({ camera: makeCamera() }), null);
  assert.equal(core.getLastHit(), null);
});

test('Raycast Core permite consultar objeto invisível quando a ramificação autoriza explicitamente', () => {
  const invisible = makeObject({ visible: false });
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

  const hit = core.castFromCamera({ camera: makeCamera() });

  assert.equal(hit?.id, 'character:max');
  assert.equal(hit?.object, invisible);
});

test('Raycast Core limpa o resultado quando não há câmera ou acerto', () => {
  const object = makeObject();
  const core = createRaycastCore({ raycaster: makeRaycaster(new Map([[object, []]])) });
  core.registerBranch('test', { getTargets: () => [{ id: 'target', object }] });

  assert.equal(core.castFromCamera({ camera: null }), null);
  assert.equal(core.castFromCamera({ camera: makeCamera() }), null);
  assert.equal(core.getLastHit(), null);
});

test('Raycast Core rejeita ramificações inválidas e nomes duplicados', () => {
  const core = createRaycastCore({ raycaster: makeRaycaster() });
  assert.throws(() => core.registerBranch('bad', {}), /getTargets/);
  core.registerBranch('characters', { getTargets: () => [] });
  assert.throws(() => core.registerBranch('characters', { getTargets: () => [] }), /já registrada/);
});

test('Raycast Core preserva a prioridade da ramificação em acertos à mesma distância', () => {
  const consoleObject = makeObject();
  const worldObject = makeObject();
  const raycaster = makeRaycaster(new Map([
    [consoleObject, [{ distance: 3, object: consoleObject }]],
    [worldObject, [{ distance: 3, object: worldObject }]]
  ]));
  const core = createRaycastCore({ raycaster });
  core.registerBranch('world', { getTargets: () => [{ id: 'world:ship', object: worldObject }] }, { priority: 0 });
  core.registerBranch('consoles', { getTargets: () => [{ id: 'console:bridge', object: consoleObject }] }, { priority: 20 });

  const hit = core.castFromCamera({ camera: makeCamera() });

  assert.equal(hit.id, 'console:bridge');
  assert.equal(hit.branch, 'consoles');
});

test('Raycast Core ignora grupo de personagem cujo matrixWorld ainda não está pronto e registra diagnóstico', () => {
  const invalidGroup = makeObject();
  invalidGroup.matrixWorld = null;
  const validObject = makeObject();
  const raycaster = makeRaycaster(new Map([[validObject, [{ distance: 4, object: validObject }]]]));
  const core = createRaycastCore({ raycaster });
  core.registerBranch('characters', {
    getTargets: () => [
      { id: 'character:alexia', profileId: 'alexia-crew', object: invalidGroup },
      { id: 'character:max', profileId: 'player-primary', object: validObject }
    ]
  });

  const hit = core.castFromCamera({ camera: makeCamera() });

  assert.equal(hit?.id, 'character:max');
  assert.deepEqual(core.getDiagnostics(), [{
    reason: 'target-matrixWorld-unavailable',
    branch: 'characters',
    id: 'character:alexia',
    objectType: 'Object'
  }]);
});

test('Raycast Core verifica matrixWorld dos descendentes antes de intersectar recursivamente', () => {
  const invalidChild = makeObject();
  invalidChild.matrixWorld = null;
  const root = makeObject({ children: [invalidChild] });
  const raycaster = makeRaycaster();
  let intersections = 0;
  raycaster.intersectObject = () => { intersections += 1; return []; };
  const core = createRaycastCore({ raycaster });
  core.registerBranch('characters', {
    getTargets: () => [{ id: 'character:max', object: root }]
  });

  assert.equal(core.castFromCamera({ camera: makeCamera() }), null);
  assert.equal(intersections, 0);
  assert.equal(core.getDiagnostics()[0]?.reason, 'target-matrixWorld-unavailable');
});

test('Raycast Core não chama setFromCamera quando matrixWorld da câmera é inválido', () => {
  const raycaster = makeRaycaster();
  const core = createRaycastCore({ raycaster });
  core.registerBranch('characters', { getTargets: () => [] });
  const camera = { matrixWorld: null };

  assert.equal(core.castFromCamera({ camera }), null);
  assert.equal(raycaster.lastRay, undefined);
  assert.equal(core.getDiagnostics()[0]?.reason, 'camera-matrixWorld-unavailable');
});
