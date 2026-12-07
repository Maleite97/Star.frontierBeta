import { createPositronicActivationController } from './positronic/positronicActivationController.js';

const MOVEMENT = Object.freeze({
  forward: { x: 0, y: 1 },
  backward: { x: 0, y: -1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 }
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * Runtime do corpo físico e do ciclo de ativação da Alexia.
 * A IA permanece única no Ship Computer; este sistema conecta o corpo
 * e libera suas funções de tripulante somente após a sequência positrônica.
 */
export function createAlexiaCrewRuntimeSystem({
  getActor,
  characterRuntimeManager = null,
  isPlayerControlled = () => false,
  floorY = 8.91,
  moveSpeed = 2.2,
  defaultMoveDuration = 2,
  onControllerReady = () => {}
} = {}) {
  if (typeof getActor !== 'function' || typeof isPlayerControlled !== 'function') {
    throw new TypeError('A fábrica do corpo físico da Alexia não foi fornecida.');
  }

  let actor = null;
  let ai = null;
  let moveTimeRemaining = 0;
  let activation = null;

  function stop() {
    if (!actor) return { accepted: false, reason: 'actor-unavailable', moving: false };
    moveTimeRemaining = 0;
    if (isPlayerControlled()) return { accepted: false, reason: 'player-control-active', moving: false };
    actor.core?.setMovement?.(0, 0);
    return { accepted: true, moving: false };
  }

  function move({ direction, durationSeconds = defaultMoveDuration } = {}) {
    if (!activation?.isOnline()) return { accepted: false, reason: 'alexia-offline' };
    const vector = MOVEMENT[direction];
    if (!actor || !vector) return { accepted: false, reason: 'invalid-actor-or-direction' };
    if (isPlayerControlled()) return { accepted: false, reason: 'player-control-active' };
    const duration = Number(durationSeconds);
    if (!Number.isFinite(duration) || duration <= 0) {
      return { accepted: false, reason: 'invalid-duration' };
    }

    actor.core.setMovement(vector.x, vector.y);
    const yaw = Math.atan2(-vector.x, -vector.y);
    actor.group.rotation.y = yaw;
    moveTimeRemaining = clamp(duration, 0.1, 8);
    return { accepted: true, direction, durationSeconds: moveTimeRemaining };
  }

  function getSnapshot() {
    const activationState = activation?.snapshot() || {
      state: 'offline', powered: false, consciousness: 'not-restored', branches: {}, diagnostics: null
    };
    if (!actor) {
      return { id: 'character:alexia', status: 'offline', moving: false, activation: activationState };
    }
    const state = actor.getSnapshot?.() || {};
    return {
      id: 'character:alexia',
      status: activation?.isOnline() ? 'online' : activationState.state,
      moving: activation?.isOnline() === true && moveTimeRemaining > 0,
      playerControlled: Boolean(isPlayerControlled()),
      activation: activationState,
      position: {
        x: actor.group.position.x,
        y: actor.group.position.y,
        z: actor.group.position.z
      },
      character: state
    };
  }

  const crewController = Object.freeze({
    id: 'character:alexia',
    getSnapshot,
    move,
    stop,
    powerOn: () => activation?.powerOn() || { ok: false, reason: 'activation-unavailable' },
    powerOff: () => activation?.powerOff() || { ok: false, reason: 'activation-unavailable' },
    runDiagnostics: () => activation?.runDiagnostics() || null,
    isOnline: () => activation?.isOnline() === true
  });

  function createActivationController() {
    const kernel = actor?.group?.userData?.positronicKernel;
    const branches = [
      { id: 'reasoning', required: true },
      { id: 'memory', required: true },
      { id: 'mobility', required: true },
      { id: 'communication', required: true }
    ];
    return createPositronicActivationController({
      getEnergyStatus: () => ({
        available: Boolean(kernel && typeof kernel.movementDelta === 'function'),
        source: kernel?.backend || 'unavailable'
      }),
      restoreConsciousness: () => ({
        ok: Boolean(ai && typeof ai.snapshot === 'function' &&
          typeof ai.getDatabase === 'function' && typeof ai.processMessage === 'function')
      }),
      saveConsciousness: () => ({
        ok: Boolean(ai && typeof ai.getDatabase === 'function' && ai.getDatabase())
      }),
      checkCoreIntegrity: () => ({
        ok: Boolean(actor?.group?.position && actor?.group?.rotation && actor?.core &&
          typeof actor.core.setMovement === 'function')
      }),
      checkMemoryIntegrity: () => {
        const database = ai?.getDatabase?.();
        const branches = database?.branchMemories;
        return {
          ok: Boolean(database && Array.isArray(database.messages) &&
            Array.isArray(database.knowledge) && Array.isArray(database.observations) &&
            branches && Object.values(branches).every(Array.isArray) &&
            Array.isArray(database.sharedMemories))
        };
      },
      branches,
      branchAdapters: {
        reasoning: {
          diagnose: () => ({ ok: typeof ai?.processMessage === 'function' }),
          activate: () => ({ ok: typeof ai?.processMessage === 'function' })
        },
        memory: {
          diagnose: () => ({
            ok: typeof ai?.getDatabase === 'function' &&
              typeof ai?.connectPositronicMemoryKernel === 'function' &&
              typeof ai?.recallBranchMemory === 'function'
          }),
          activate: () => {
            const connection = ai?.connectPositronicMemoryKernel?.(kernel);
            const activation = ai?.activateMemoryBranch?.();
            return {
              ok: Boolean(connection?.accepted && activation?.ok),
              reason: 'memory-kernel-connection-failed',
              backend: connection?.backend || 'unavailable'
            };
          },
          shutdown: () => ai?.deactivateMemoryBranch?.()
        },
        mobility: {
          diagnose: () => ({ ok: Boolean(actor?.group && actor?.core) }),
          activate: () => {
            const initialized = actor?.core?.snapshot?.()?.initialized;
            return initialized === false
              ? { ok: false, reason: 'character-runtime-not-prepared' }
              : { ok: true };
          },
          shutdown: () => {
            moveTimeRemaining = 0;
            if (!isPlayerControlled()) actor?.core?.setMovement?.(0, 0);
          }
        },
        communication: {
          diagnose: () => ({ ok: typeof ai?.processUtterance === 'function' }),
          activate: () => ({ ok: typeof ai?.processUtterance === 'function' })
        }
      }
    });
  }

  return {
    priority: 40,
    getController: () => crewController,
    initialize(context = {}) {
      actor = characterRuntimeManager
        ? characterRuntimeManager.prepareProfile?.('alexia-crew') || null
        : getActor();
      ai = context.shipComputerAI || null;
      if (!actor) {
        context.alexiaCrew = { id: 'character:alexia', status: 'offline', moving: false };
        return;
      }
      if (!actor.group || !actor.core ||
          typeof actor.initialize !== 'function' || typeof actor.update !== 'function') {
        throw new TypeError('O corpo físico independente da Alexia está incompleto.');
      }

      activation = createActivationController();
      context.alexiaCrew = crewController;
      try { onControllerReady(crewController); } catch { /* UI integration cannot interrupt Runtime. */ }
    },
    update(deltaSeconds) {
      if (!actor || !activation?.isOnline()) return;
      if (isPlayerControlled()) {
        moveTimeRemaining = 0;
        return;
      }
      const dt = Math.max(0, Number(deltaSeconds) || 0);
      if (moveTimeRemaining > 0) {
        const state = actor.core.snapshot();
        const movement = state.movement || { x: 0, y: 0 };
        const magnitude = Math.hypot(movement.x, movement.y);
        const movementDelta = Math.min(dt, moveTimeRemaining);
        if (magnitude > 0) {
          const displacement = actor.group.userData?.positronicKernel?.movementDelta?.(
            movement.x, movement.y, moveSpeed, movementDelta
          ) || [
            movement.x / Math.max(1, magnitude) * moveSpeed * movementDelta,
            -movement.y / Math.max(1, magnitude) * moveSpeed * movementDelta
          ];
          actor.group.position.x += displacement[0];
          actor.group.position.z += displacement[1];
        }
        moveTimeRemaining = Math.max(0, moveTimeRemaining - dt);
        if (moveTimeRemaining === 0) stop();
      }
      actor.update(dt, { position: actor.group.position, floorY });
    },
    shutdown(context = {}) {
      activation?.powerOff();
      stop();
      if (context.alexiaCrew === crewController) delete context.alexiaCrew;
      // O ator físico pertence ao Character Runtime Manager. Este sistema
      // encerra apenas movimento/ativação positrônica e nunca o descarta.
      actor = null;
      ai = null;
      activation = null;
    }
  };
}
