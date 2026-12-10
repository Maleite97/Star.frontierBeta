import * as THREE from 'three';

/**
 * Núcleo compartilhado de consultas por mira.
 * O Core executa o Raycaster; cada ramificação fornece seus próprios alvos.
 * Ele não cria entidades nem decide qual ação de gameplay deve acontecer.
 */
export function createRaycastCore({
  raycaster = new THREE.Raycaster(),
  onDiagnostic = null,
  maxDiagnosticHistory = 100
} = {}) {
  if (!raycaster || typeof raycaster.setFromCamera !== 'function' ||
      typeof raycaster.intersectObject !== 'function') {
    throw new TypeError('O Raycast Core precisa de um Raycaster compatível com Three.js.');
  }

  if (onDiagnostic !== null && typeof onDiagnostic !== 'function') {
    throw new TypeError('onDiagnostic deve ser uma função ou null.');
  }

  const branches = new Map();
  let lastHit = null;
  let lastDiagnostics = [];
  const diagnosticHistory = new Map();
  const historyLimit = Number.isInteger(maxDiagnosticHistory)
    ? Math.max(1, maxDiagnosticHistory)
    : 100;

  function inspectMatrixWorld(object) {
    const elements = object?.matrixWorld?.elements;
    if (elements == null) {
      return { valid: false, status: 'missing', elementCount: 0, invalidElementIndices: [] };
    }
    if (elements.length !== 16) {
      return {
        valid: false,
        status: 'invalid-length',
        elementCount: Number.isFinite(elements.length) ? elements.length : null,
        invalidElementIndices: []
      };
    }
    const invalidElementIndices = [];
    for (let index = 0; index < 16; index += 1) {
      if (!Number.isFinite(elements[index])) invalidElementIndices.push(index);
    }
    return {
      valid: invalidElementIndices.length === 0,
      status: invalidElementIndices.length ? 'non-finite-values' : 'valid',
      elementCount: 16,
      invalidElementIndices
    };
  }

  function hasValidMatrixWorld(object) {
    return inspectMatrixWorld(object).valid;
  }

  function describeObject(object) {
    const matrix = inspectMatrixWorld(object);
    const path = [];
    let current = object;
    const visited = new Set();
    while (current && !visited.has(current) && path.length < 12) {
      visited.add(current);
      path.unshift(current.name || current.type || current.constructor?.name || 'Object');
      current = current.parent;
    }
    return {
      objectType: object?.type || object?.constructor?.name || 'unknown',
      objectName: object?.name || null,
      objectUuid: object?.uuid || null,
      objectId: object?.id ?? null,
      entityId: object?.userData?.entityId ?? null,
      characterId: object?.userData?.characterId ?? null,
      visible: typeof object?.visible === 'boolean' ? object.visible : null,
      parentPath: path,
      matrixWorldStatus: matrix.status,
      matrixWorldElementCount: matrix.elementCount,
      invalidMatrixElementIndices: matrix.invalidElementIndices
    };
  }

  function recordDiagnostic(details) {
    const signature = [
      details.reason,
      details.branch || 'camera',
      details.id || 'no-target-id',
      details.objectUuid || details.objectName || details.objectType || 'unknown'
    ].join('|');
    const existing = diagnosticHistory.get(signature);
    const diagnostic = {
      ...details,
      occurrences: (existing?.occurrences || 0) + 1,
      firstSeenAt: existing?.firstSeenAt || new Date().toISOString(),
      lastSeenAt: new Date().toISOString()
    };
    diagnosticHistory.set(signature, diagnostic);
    while (diagnosticHistory.size > historyLimit) {
      diagnosticHistory.delete(diagnosticHistory.keys().next().value);
    }
    lastDiagnostics.push({ ...diagnostic });

    if (!existing) {
      if (onDiagnostic) {
        try { onDiagnostic({ ...diagnostic }); }
        catch (error) { console.warn('[RaycastCore] O callback de diagnóstico falhou:', error); }
      } else {
        console.warn('[RaycastCore] matrixWorld inválida; alvo ignorado nesta consulta:', diagnostic);
      }
    }
    return diagnostic;
  }

  // O Raycaster também lê matrixWorld dos descendentes ao intersectar recursivamente.
  // Validar só o grupo raiz não protege contra filhos ainda não inicializados.
  function findInvalidMatrixWorld(root) {
    const pending = [root];
    const visited = new Set();
    while (pending.length) {
      const object = pending.pop();
      if (!object || typeof object !== 'object') return object ?? null;
      if (visited.has(object)) continue;
      visited.add(object);
      if (!hasValidMatrixWorld(object)) return object;
      if (Array.isArray(object.children)) {
        for (const child of object.children) pending.push(child);
      }
    }
    return null;
  }

  function registerBranch(name, branch, { priority = 0 } = {}) {
    if (typeof name !== 'string' || !name.trim()) {
      throw new TypeError('A ramificação do Raycast precisa de um nome válido.');
    }
    if (!branch || typeof branch.getTargets !== 'function') {
      throw new TypeError('A ramificação precisa implementar getTargets(context).');
    }
    if (branches.has(name)) throw new Error('Ramificação de Raycast já registrada: ' + name);

    const entry = { name, branch, priority: Number.isFinite(priority) ? priority : 0 };
    branches.set(name, entry);
    return () => {
      if (branches.get(name) !== entry) return false;
      return branches.delete(name);
    };
  }

  function castFromCamera({ camera, ndc = { x: 0, y: 0 }, context = {} } = {}) {
    lastDiagnostics = [];
    if (!camera || !hasValidMatrixWorld(camera) ||
        !Number.isFinite(ndc?.x) || !Number.isFinite(ndc?.y)) {
      lastHit = null;
      if (camera) {
        recordDiagnostic({
          reason: 'camera-matrixWorld-unavailable',
          branch: 'camera',
          id: camera.userData?.entityId || camera.name || 'active-camera',
          ...describeObject(camera)
        });
      }
      return null;
    }

    raycaster.setFromCamera({ x: ndc.x, y: ndc.y }, camera);
    let closest = null;

    const orderedBranches = [...branches.values()]
      .sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));

    for (const entry of orderedBranches) {
      const targets = entry.branch.getTargets(context);
      if (!Array.isArray(targets)) continue;

      for (const target of targets) {
        if (!target || typeof target.id !== 'string' || !target.object ||
            target.enabled === false ||
            (target.object.visible === false && target.raycastWhenInvisible !== true)) continue;

        const invalidObject = findInvalidMatrixWorld(target.object);
        if (invalidObject) {
          recordDiagnostic({
            reason: 'target-matrixWorld-unavailable',
            branch: entry.name,
            id: target.id,
            profileId: target.profileId || null,
            ...describeObject(invalidObject)
          });
          continue;
        }

        const intersections = raycaster.intersectObject(target.object, true) || [];
        for (const intersection of intersections) {
          if (!Number.isFinite(intersection?.distance) || intersection.distance < 0) continue;
          // Keep the earlier (higher-priority) branch when two targets share the same hit distance.
          if (closest && intersection.distance >= closest.distance) continue;

          closest = {
            id: target.id,
            branch: entry.name,
            target,
            object: target.object,
            hitObject: intersection.object || target.object,
            distance: intersection.distance,
            point: intersection.point || null,
            face: intersection.face || null,
            uv: intersection.uv || null,
            profileId: target.profileId || null,
            metadata: target.metadata || null
          };
        }
      }
    }

    lastHit = closest;
    return closest;
  }

  return {
    registerBranch,
    castFromCamera,
    getLastHit() { return lastHit; },
    getDiagnostics() { return lastDiagnostics.map(item => ({ ...item })); },
    getDiagnosticHistory() {
      return [...diagnosticHistory.values()].map(item => ({ ...item }));
    },
    listBranches() {
      return [...branches.values()]
        .map(({ name, priority }) => ({ name, priority }))
        .sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));
    },
    clear() {
      branches.clear();
      lastHit = null;
      lastDiagnostics = [];
      diagnosticHistory.clear();
    }
  };
}
