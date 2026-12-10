import * as THREE from 'three';

/**
 * Núcleo compartilhado de consultas por mira.
 * O Core executa o Raycaster; cada ramificação fornece seus próprios alvos.
 * Ele não cria entidades nem decide qual ação de gameplay deve acontecer.
 */
export function createRaycastCore({ raycaster = new THREE.Raycaster() } = {}) {
  if (!raycaster || typeof raycaster.setFromCamera !== 'function' ||
      typeof raycaster.intersectObject !== 'function') {
    throw new TypeError('O Raycast Core precisa de um Raycaster compatível com Three.js.');
  }

  const branches = new Map();
  let lastHit = null;
  let lastDiagnostics = [];

  function hasValidMatrixWorld(object) {
    const elements = object?.matrixWorld?.elements;
    return elements != null && elements.length === 16 &&
      Array.from(elements).every(Number.isFinite);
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
      if (camera) lastDiagnostics.push({
        reason: 'camera-matrixWorld-unavailable',
        id: null
      });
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
          lastDiagnostics.push({
            reason: 'target-matrixWorld-unavailable',
            branch: entry.name,
            id: target.id,
            objectType: invalidObject.type || invalidObject.constructor?.name || 'unknown'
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
    listBranches() {
      return [...branches.values()]
        .map(({ name, priority }) => ({ name, priority }))
        .sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));
    },
    clear() {
      branches.clear();
      lastHit = null;
      lastDiagnostics = [];
    }
  };
}
