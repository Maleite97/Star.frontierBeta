import test from 'node:test';
import assert from 'node:assert/strict';
import { createRaycastCore } from './RaycastCore.js';

const validMatrixWorld = () => ({ elements: new Array(16).fill(0) });
function makeObject({ visible = true, children = [], name = null, type = null } = {}) {
  const object = { visible, children, matrixWorld: validMatrixWorld() };
  if (name) {
    object.name = name;
    object.uuid = 'uuid-' + name;
  }
  if (type) object.type = type;
  return object;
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
  const diagnostic = core.getDiagnostics()[0];
  assert.equal(diagnostic.reason, 'target-matrixWorld-unavailable');
  assert.equal(diagnostic.branch, 'characters');
  assert.equal(diagnostic.id, 'character:alexia');
  assert.equal(diagnostic.objectType, 'Object');
  assert.equal(diagnostic.matrixWorldStatus, 'missing');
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


test('Raycast Core registra identidade, tipo, visibilidade e matriz do objeto inválido', () => {
  const invalid = makeObject({ name: 'AlexiaBody', type: 'Group' });
  invalid.uuid = 'alexia-body-uuid';
  invalid.id = 1;
  invalid.userData = { characterId: 'alexia-crew', entityId: 'crew:alexia' };
  invalid.matrixWorld = { elements: [1, 2, Number.NaN] };
  const valid = makeObject({ name: 'MaxBody' });
  const logged = [];
  const core = createRaycastCore({
    raycaster: makeRaycaster(new Map([[valid, [{ distance: 2, object: valid }]]])),
    onDiagnostic: item => logged.push(item)
  });
  core.registerBranch('characters', {
    getTargets: () => [
      { id: 'character:alexia', profileId: 'alexia-crew', object: invalid },
      { id: 'character:max', profileId: 'player-primary', object: valid }
    ]
  });

  const hit = core.castFromCamera({ camera: makeCamera() });
  const diagnostic = core.getDiagnostics()[0];

  assert.equal(hit?.id, 'character:max');
  assert.equal(diagnostic.objectName, 'AlexiaBody');
  assert.equal(diagnostic.objectUuid, 'alexia-body-uuid');
  assert.equal(diagnostic.objectId, 1);
  assert.equal(diagnostic.entityId, 'crew:alexia');
  assert.equal(diagnostic.characterId, 'alexia-crew');
  assert.equal(diagnostic.objectType, 'Group');
  assert.equal(diagnostic.visible, true);
  assert.equal(diagnostic.matrixWorldStatus, 'invalid-length');
  assert.deepEqual(diagnostic.parentPath, ['AlexiaBody']);
  assert.equal(logged.length, 1);
});

test('Raycast Core identifica descendente inválido e mantém o caminho hierárquico', () => {
  const child = makeObject({ name: 'AlexiaMesh', type: 'Mesh' });
  child.matrixWorld = null;
  const root = makeObject({ name: 'AlexiaRoot', children: [child] });
  child.parent = root;
  const core = createRaycastCore({ raycaster: makeRaycaster() });
  core.registerBranch('characters', {
    getTargets: () => [{ id: 'character:alexia', object: root }]
  });

  core.castFromCamera({ camera: makeCamera() });
  const diagnostic = core.getDiagnostics()[0];

  assert.equal(diagnostic.objectName, 'AlexiaMesh');
  assert.equal(diagnostic.matrixWorldStatus, 'missing');
  assert.deepEqual(diagnostic.parentPath, ['AlexiaRoot', 'AlexiaMesh']);
});

test('Raycast Core agrega repetições sem emitir logs a cada frame', () => {
  const invalid = makeObject({ name: 'repeated-invalid' });
  invalid.matrixWorld.elements[3] = Number.NaN;
  const logged = [];
  const core = createRaycastCore({
    raycaster: makeRaycaster(),
    onDiagnostic: item => logged.push(item)
  });
  core.registerBranch('characters', {
    getTargets: () => [{ id: 'character:test', object: invalid }]
  });

  core.castFromCamera({ camera: makeCamera() });
  core.castFromCamera({ camera: makeCamera() });
  core.castFromCamera({ camera: makeCamera() });

  assert.equal(logged.length, 1);
  assert.equal(core.getDiagnostics()[0].matrixWorldStatus, 'non-finite-values');
  assert.deepEqual(core.getDiagnostics()[0].invalidMatrixElementIndices, [3]);
  assert.equal(core.getDiagnosticHistory()[0].occurrences, 3);
});

test('Raycast Core inclui identificação da câmera quando matrixWorld é inválida', () => {
  const logged = [];
  const core = createRaycastCore({
    raycaster: makeRaycaster(),
    onDiagnostic: item => logged.push(item)
  });
  const camera = {
    matrixWorld: null,
    name: 'GameplayCamera',
    type: 'PerspectiveCamera',
    uuid: 'gameplay-camera-uuid'
  };

  assert.equal(core.castFromCamera({ camera }), null);
  assert.equal(core.getDiagnostics()[0].reason, 'camera-matrixWorld-unavailable');
  assert.equal(logged[0].objectName, 'GameplayCamera');
  assert.equal(logged[0].objectUuid, 'gameplay-camera-uuid');
});

test('Raycast Core rejeita callback de diagnóstico inválido', () => {
  assert.throws(() => createRaycastCore({ onDiagnostic: true }), /onDiagnostic/);
});
