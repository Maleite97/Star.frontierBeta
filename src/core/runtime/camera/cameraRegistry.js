const CAMERA_VIEWS = Object.freeze({
  'C:01': Object.freeze({ owner: 'character', mode: 'third-person', label: 'Personagem · terceira pessoa' }),
  'C:02': Object.freeze({ owner: 'character', mode: 'first-person', label: 'Personagem · primeira pessoa' }),
  'C:03': Object.freeze({ owner: 'ship', mode: 0, label: 'Nave · cabine de pilotagem' }),
  'C:04': Object.freeze({ owner: 'ship', mode: 1, label: 'Nave · câmera interna' }),
  'C:05': Object.freeze({ owner: 'ship', mode: 2, label: 'Nave · câmera externa' })
});

/**
 * Identifica a visão lógica ativa sem criar câmeras Three.js duplicadas.
 * O jogo reutiliza uma única THREE.Camera e troca seu controlador.
 */
export function createCameraRegistry({ getCamera = () => null } = {}) {
  if (typeof getCamera !== 'function') {
    throw new TypeError('Camera Registry precisa de um leitor de câmera.');
  }

  let activeId = null;
  let lastStatus = { ready: false, reason: 'camera-not-selected', id: null };

  function setActive(id) {
    if (!Object.hasOwn(CAMERA_VIEWS, id)) {
      throw new TypeError('Identificador de câmera desconhecido: ' + id);
    }
    activeId = id;
    return getStatus();
  }

  function getStatus() {
    const view = activeId ? CAMERA_VIEWS[activeId] : null;
    const camera = activeId ? getCamera() : null;
    if (!activeId) {
      lastStatus = { ready: false, reason: 'camera-not-selected', id: null };
    } else if (!camera) {
      lastStatus = { ready: false, reason: 'camera-reference-unavailable', id: activeId, view };
    } else if (!camera.matrixWorld || !camera.matrixWorld.elements) {
      lastStatus = { ready: false, reason: 'camera-matrixWorld-unavailable', id: activeId, view };
    } else {
      lastStatus = { ready: true, reason: null, id: activeId, view };
    }
    return { ...lastStatus };
  }

  function getActiveCamera({ updateWorldMatrix = true } = {}) {
    if (!activeId) return null;
    const camera = getCamera();
    if (!camera) {
      getStatus();
      return null;
    }
    if (updateWorldMatrix && typeof camera.updateWorldMatrix === 'function') {
      camera.updateWorldMatrix(true, false);
    } else if (updateWorldMatrix && typeof camera.updateMatrixWorld === 'function') {
      camera.updateMatrixWorld(true);
    }
    return getStatus().ready ? camera : null;
  }

  return {
    setActive,
    getActiveId: () => activeId,
    getActiveView: () => activeId ? { id: activeId, ...CAMERA_VIEWS[activeId] } : null,
    getActiveCamera,
    getStatus,
    list: () => Object.entries(CAMERA_VIEWS).map(([id, view]) => ({ id, ...view })),
    reset() {
      activeId = null;
      lastStatus = { ready: false, reason: 'camera-not-selected', id: null };
    }
  };
}
