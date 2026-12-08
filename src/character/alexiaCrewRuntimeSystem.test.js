import test from 'node:test';
import assert from 'node:assert/strict';
import { createAlexiaCrewRuntimeSystem } from './alexiaCrewRuntimeSystem.js';

function makeActor() {
  const state = {
    movement: { x: 0, y: 0 },
    initialized: false,
    disposed: false
  };
  const actor = {
    group: {
      position: { x: 0, y: 8.91, z: 0 },
      rotation: { y: 0 },
      userData: {
        positronicKernel: {
          backend: 'javascript-fallback',
          movementDelta(x, y, speed, deltaSeconds) {
            return [x * speed * deltaSeconds, -y * speed * deltaSeconds];
          }
        }
      }
    },
    core: {
      snapshot: () => ({ movement: { ...state.movement } }),
      setMovement: (x, y) => { state.movement = { x, y }; }
    },
    get initialized() { return state.initialized; },
    get disposed() { return state.disposed; },
    initialize() { state.initialized = true; },
    update() {},
    getSnapshot() { return { movement: { ...state.movement } }; },
    dispose() { state.disposed = true; }
  };
  return actor;
}

function makeRuntimeManager(actor, onPrepare = () => {}) {
  actor.initialize?.();
  let reportedPrepared = false;
  return {
    getPreparedActor(id) {
      if (id !== 'alexia-crew') return null;
      if (!reportedPrepared) {
        onPrepare(id);
        reportedPrepared = true;
      }
      return actor;
    },
    setPreparedActorTransform(id, transform = {}) {
      if (transform.position) {
        const position = actor.group.position;
        if (typeof position.set === 'function') position.set(transform.position.x, transform.position.y, transform.position.z);
        else Object.assign(position, transform.position);
      }
      if (Number.isFinite(transform.rotationY)) actor.group.rotation.y = transform.rotationY;
      if (transform.movement) actor.core?.setMovement?.(transform.movement.x, transform.movement.y);
      return { accepted: true };
    },
    setPreparedActorMovement(id, x, y) {
      actor.core?.setMovement?.(x, y);
      return { accepted: true };
    },
    updatePreparedActor(id, dt, environment) {
      actor.update?.(dt, environment);
      return { accepted: true };
    }
  };
}

function makeAI() {
  const database = { messages: [], knowledge: [], observations: [], diagnostics: [], actions: [], branchMemories: { reasoning: [], perception: [], learning: [], planning: [], navigation: [], engineering: [], communication: [], mobility: [], diagnostics: [], security: [] }, sharedMemories: [] };
  return {
    snapshot: () => ({ status: 'online' }),
    getDatabase: () => database,
    connectPositronicMemoryKernel: () => ({ accepted: true, backend: 'javascript-fallback' }),
    activateMemoryBranch: () => ({ ok: true }),
    deactivateMemoryBranch: () => ({ ok: true }),
    recallBranchMemory: () => [],
    processMessage: () => ({ ok: true }),
    processUtterance: () => ({ ok: true }),
  };
}

test('Alexia permanece desligada até o acionamento e inicializa consciência antes das ramificações', () => {
  const actor = makeActor();
  const ai = makeAI();
  const context = { shipComputerAI: ai };
  let prepared = 0;
  const runtime = createAlexiaCrewRuntimeSystem({
    characterRuntimeManager: makeRuntimeManager(actor, id => {
      assert.equal(id, 'alexia-crew');
      prepared += 1;
    })
  });
  runtime.initialize(context);

  assert.equal(prepared, 1);
  assert.equal(actor.initialized, true);
  assert.equal(context.alexiaCrew.getSnapshot().status, 'offline');
  assert.equal(context.alexiaCrew.move({ direction: 'forward' }).reason, 'alexia-offline');

  const result = context.alexiaCrew.powerOn();
  assert.equal(result.ok, true);
  assert.equal(result.state, 'online');
  assert.equal(context.alexiaCrew.getSnapshot().status, 'online');
  assert.equal(context.alexiaCrew.getSnapshot().status, 'online');
  assert.equal(context.alexiaCrew.getSnapshot().activation.consciousness, 'restored');
});

test('comandos de movimento da tripulante têm duração limitada e podem ser interrompidos', () => {
  const actor = makeActor();
  const context = { shipComputerAI: makeAI() };
  const runtime = createAlexiaCrewRuntimeSystem({ characterRuntimeManager: makeRuntimeManager(actor), moveSpeed: 2 });
  runtime.initialize(context);
  assert.equal(context.alexiaCrew.powerOn().ok, true);

  const started = context.alexiaCrew.move({ direction: 'forward', durationSeconds: 1 });
  assert.equal(started.accepted, true);
  runtime.update(0.5);
  assert.equal(actor.group.position.z, -1);
  runtime.update(0.6);
  assert.equal(actor.group.position.z, -2);
  assert.deepEqual(actor.core.snapshot().movement, { x: 0, y: 0 });
  assert.equal(context.alexiaCrew.getSnapshot().moving, false);

  context.alexiaCrew.move({ direction: 'right', durationSeconds: 3 });
  context.alexiaCrew.stop();
  runtime.update(0.5);
  assert.equal(actor.group.position.x, 0);
});

test('desligamento encerra apenas a tripulação e preserva o ator sob propriedade do Character Runtime Manager', () => {
  const actor = makeActor();
  const ai = makeAI();
  const runtime = createAlexiaCrewRuntimeSystem({ characterRuntimeManager: makeRuntimeManager(actor) });
  const context = { shipComputerAI: ai };
  runtime.initialize(context);
  assert.equal(context.alexiaCrew.powerOn().ok, true);
  assert.equal(context.alexiaCrew.powerOff().ok, true);
  assert.equal(context.alexiaCrew.getSnapshot().status, 'offline');

  runtime.shutdown(context);
  assert.equal(actor.disposed, false);
  assert.equal('alexiaCrew' in context, false);
});

test('Runtime acessa o kernel positrônico pelo userData do grupo sem alterar o ator congelado', () => {
  const actor = makeActor();
  let kernelCalls = 0;
  actor.group.userData.positronicKernel.movementDelta = (x, y, speed, deltaSeconds) => {
    kernelCalls += 1;
    return [x * speed * deltaSeconds, -y * speed * deltaSeconds];
  };
  actor.dispose = () => {};
  Object.freeze(actor);
  const context = { shipComputerAI: makeAI() };
  const runtime = createAlexiaCrewRuntimeSystem({ characterRuntimeManager: makeRuntimeManager(actor), moveSpeed: 2 });
  runtime.initialize(context);
  assert.equal(context.alexiaCrew.powerOn().ok, true);
  context.alexiaCrew.move({ direction: 'forward', durationSeconds: 1 });
  runtime.update(0.5);
  assert.equal(kernelCalls, 1);
  assert.equal(actor.group.position.z, -1);
  runtime.shutdown(context);
});

test('a tripulante deixa de executar autonomia enquanto está sob controle do jogador', () => {
  const actor = makeActor();
  let playerControlled = true;
  let updates = 0;
  actor.update = () => { updates += 1; };
  const runtime = createAlexiaCrewRuntimeSystem({
    characterRuntimeManager: makeRuntimeManager(actor),
    isPlayerControlled: () => playerControlled
  });
  const context = { shipComputerAI: makeAI() };
  runtime.initialize(context);
  assert.equal(context.alexiaCrew.powerOn().ok, true);

  assert.equal(context.alexiaCrew.move({ direction: 'forward' }).accepted, false);
  runtime.update(1);
  assert.equal(actor.group.position.z, 0);
  assert.equal(updates, 0);

  playerControlled = false;
  assert.equal(context.alexiaCrew.move({ direction: 'forward', durationSeconds: 0.5 }).accepted, true);
  runtime.update(0.5);
  assert.equal(actor.group.position.z, -1.1);
  assert.equal(updates, 1);
});

test('assumir controle manual cancela movimento autônomo sem sobrescrever o input do jogador', () => {
  const actor = makeActor();
  let playerControlled = false;
  const runtime = createAlexiaCrewRuntimeSystem({
    characterRuntimeManager: makeRuntimeManager(actor),
    isPlayerControlled: () => playerControlled,
    moveSpeed: 2
  });
  const context = { shipComputerAI: makeAI() };
  runtime.initialize(context);
  assert.equal(context.alexiaCrew.powerOn().ok, true);

  assert.equal(context.alexiaCrew.move({ direction: 'forward', durationSeconds: 1 }).accepted, true);
  runtime.update(0.25);
  assert.equal(actor.group.position.z, -0.5);

  playerControlled = true;
  actor.core.setMovement(1, 0);
  runtime.update(0.5);
  assert.deepEqual(actor.core.snapshot().movement, { x: 1, y: 0 });
  assert.deepEqual(context.alexiaCrew.stop(), {
    accepted: false,
    reason: 'player-control-active',
    moving: false
  });
  assert.deepEqual(actor.core.snapshot().movement, { x: 1, y: 0 });

  playerControlled = false;
  runtime.update(0.5);
  assert.equal(actor.group.position.z, -0.5);
  assert.deepEqual(actor.core.snapshot().movement, { x: 1, y: 0 });
});

test('acompanhamento usa apenas operações físicas delegadas ao Character Runtime Manager', () => {
  const actor = makeActor();
  let target = { x: 0, y: 8.91, z: 3 };
  const runtime = createAlexiaCrewRuntimeSystem({
    characterRuntimeManager: makeRuntimeManager(actor),
    getFollowTarget: () => target,
    isFollowPositionBlocked: () => false,
    isFollowPositionValid: () => true,
    moveSpeed: 2
  });
  const context = { shipComputerAI: makeAI() };
  runtime.initialize(context);
  assert.equal(context.alexiaCrew.powerOn().ok, true);
  assert.equal(context.alexiaCrew.setFollowing(true).following, true);
  runtime.update(0.5);
  assert.equal(actor.group.position.z, 1);
  assert.deepEqual(actor.core.snapshot().movement, { x: 0, y: 1 });

  target = null;
  runtime.update(0.25);
  assert.deepEqual(actor.core.snapshot().movement, { x: 0, y: 0 });
  assert.equal(context.alexiaCrew.setFollowing(false).following, false);
  runtime.shutdown(context);
});

test('desativar acompanhamento não sobrescreve o movimento manual da Alexia', () => {
  const actor = makeActor();
  let playerControlled = true;
  const runtime = createAlexiaCrewRuntimeSystem({
    characterRuntimeManager: makeRuntimeManager(actor),
    isPlayerControlled: () => playerControlled
  });
  const context = { shipComputerAI: makeAI() };
  runtime.initialize(context);
  assert.equal(context.alexiaCrew.powerOn().ok, true);
  actor.core.setMovement(1, 0);

  assert.equal(context.alexiaCrew.setFollowing(false).following, false);
  assert.deepEqual(actor.core.snapshot().movement, { x: 1, y: 0 });
  runtime.shutdown(context);
});
