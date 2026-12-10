import { createCameraState } from '../camera/cameraState.js';
import { createCameraTransitionManager } from '../camera/cameraTransitionManager.js';
import { createCameraRegistry } from '../camera/cameraRegistry.js';

export function createCameraRuntimeSystem({
  getCharacterMode,
  getShipMode,
  getCharacterCameraMode,
  getCamera = () => null,
  shipController,
  characterController
} = {}) {
  if (typeof getCharacterMode !== 'function' ||
      typeof getShipMode !== 'function' ||
      typeof getCharacterCameraMode !== 'function' ||
      typeof shipController?.update !== 'function' ||
      typeof characterController?.update !== 'function') {
    throw new TypeError('O Camera Runtime precisa dos dois controladores e dos leitores de estado.');
  }

  const cameraState = createCameraState({
    shipMode: getShipMode(),
    characterMode: getCharacterCameraMode()
  });
  const transitions = createCameraTransitionManager(cameraState);
  const cameraRegistry = createCameraRegistry({ getCamera });
  let initialized = false;

  const service = {
    get state() {
      return cameraState.getSnapshot();
    },
    updateActive() {
      if (!initialized) return false;
      cameraState.setShipMode(getShipMode());
      cameraState.setCharacterMode(getCharacterCameraMode());
      const onFoot = getCharacterMode() === 'on-foot';
      const controller = onFoot ? characterController : shipController;
      const id = onFoot ? 'character' : 'ship';
      const mode = onFoot ? getCharacterCameraMode() : getShipMode();
      transitions.begin(id, mode);
      controller.update();
      const cameraId = onFoot
        ? (mode === 'first-person' ? 'C:02' : 'C:01')
        : (mode === 0 ? 'C:03' : mode === 1 ? 'C:04' : 'C:05');
      cameraRegistry.setActive(cameraId);
      cameraRegistry.getActiveCamera();
      cameraState.nextFrame();
      transitions.complete();
      return true;
    },
    reset() {
      cameraState.reset();
      cameraRegistry.reset();
    },
    get cameraRegistry() { return cameraRegistry; },
    transitions
  };

  return {
    priority: 35,
    initialize(context = {}) {
      if (initialized) return false;
      initialized = true;
      context.cameraRuntime = service;
      context.cameraRegistry = cameraRegistry;
      context.getActiveCamera = () => cameraRegistry.getActiveCamera();
      return true;
    },
    update() {
      // A atualização visual é chamada pela fase de gameplay após o movimento
      // e imediatamente antes das fases de mundo/iluminação/renderização.
    },
    shutdown(context = {}) {
      if (context.cameraRuntime === service) delete context.cameraRuntime;
      if (context.cameraRegistry === cameraRegistry) delete context.cameraRegistry;
      if (context.getActiveCamera) delete context.getActiveCamera;
      service.reset();
      initialized = false;
    },
    service,
    cameraState
  };
}
