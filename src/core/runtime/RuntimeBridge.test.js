import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuntimeBridge } from './RuntimeBridge.js';

function createFakeKernel(maximumDeltaSeconds = 0.04) {
  let status = 'created';
  let frameCount = 0;
  let elapsedSeconds = 0;
  return {
    get status() { return status; },
    get frameCount() { return frameCount; },
    get elapsedSeconds() { return elapsedSeconds; },
    initialize() {
      if (status !== 'created' && status !== 'stopped') return false;
      status = 'ready';
      frameCount = 0;
      elapsedSeconds = 0;
      return true;
    },
    start() { if (status !== 'ready') return false; status = 'running'; return true; },
    pause() { if (status !== 'running') return false; status = 'paused'; return true; },
    resume() { if (status !== 'paused') return false; status = 'running'; return true; },
    stop() { status = 'stopped'; return true; },
    tick(deltaSeconds) {
      if (status !== 'running' || !Number.isFinite(deltaSeconds) || deltaSeconds < 0) return 0;
      const safeDelta = Math.min(deltaSeconds, maximumDeltaSeconds);
      frameCount += 1;
      elapsedSeconds += safeDelta;
      return safeDelta;
    },
    dispose() { status = 'disposed'; }
  };
}

test('RuntimeBridge rejects an incomplete kernel contract before registering systems', () => {
  assert.throws(
    () => createRuntimeBridge({ initialize() {}, tick() {} }),
    /contrato completo/
  );
});

test('RuntimeBridge initializes systems by priority and updates them in order', async () => {
  const kernel = createFakeKernel();
  const bridge = createRuntimeBridge(kernel);
  const calls = [];

  bridge.registerSystem('visuals', {
    priority: 20,
    initialize: () => calls.push('visuals:init'),
    update: dt => calls.push('visuals:update:' + dt.toFixed(2)),
    shutdown: () => calls.push('visuals:stop')
  });
  bridge.registerSystem('simulation', {
    priority: 10,
    initialize: () => calls.push('simulation:init'),
    update: dt => calls.push('simulation:update:' + dt.toFixed(2)),
    shutdown: () => calls.push('simulation:stop')
  });

  assert.equal(await bridge.initialize({ session: 'test' }), true);
  assert.equal(bridge.start(), true);
  assert.equal(bridge.update(0.2), 0.04);
  await bridge.shutdown();

  assert.deepEqual(calls, [
    'simulation:init',
    'visuals:init',
    'simulation:update:0.04',
    'visuals:update:0.04',
    'visuals:stop',
    'simulation:stop'
  ]);
  assert.equal(kernel.status, 'stopped');
});

test('RuntimeBridge does not update while paused', async () => {
  const bridge = createRuntimeBridge(createFakeKernel());
  let updates = 0;
  bridge.registerSystem('counter', { update: () => updates++ });
  await bridge.initialize();
  bridge.start();
  bridge.pause();

  assert.equal(bridge.update(0.016), 0);
  assert.equal(updates, 0);
  assert.equal(bridge.resume(), true);
  assert.equal(bridge.update(0.016), 0.016);
  assert.equal(updates, 1);
});

test('RuntimeBridge shuts down the system whose initialization partially fails', async () => {
  const bridge = createRuntimeBridge(createFakeKernel());
  const calls = [];
  bridge.registerSystem('first', {
    initialize: () => calls.push('first:init'),
    shutdown: () => calls.push('first:stop')
  });
  bridge.registerSystem('partial', {
    initialize: () => {
      calls.push('partial:init');
      throw new Error('partial failure');
    },
    shutdown: () => calls.push('partial:stop')
  });

  await assert.rejects(() => bridge.initialize(), /partial failure/);
  assert.deepEqual(calls, [
    'first:init',
    'partial:init',
    'partial:stop',
    'first:stop'
  ]);
  assert.equal(bridge.status, 'stopped');
});

test('RuntimeBridge stops scheduling frames when a system update throws', async () => {
  const bridge = createRuntimeBridge(createFakeKernel());
  const callbacks = new Map();
  let nextId = 1;
  const requestFrame = callback => {
    const id = nextId++;
    callbacks.set(id, callback);
    return id;
  };
  const cancelFrame = id => callbacks.delete(id);

  bridge.registerSystem('unstable-system', {
    update: () => { throw new Error('frame failure'); }
  });
  await bridge.initialize();
  bridge.start();
  bridge.startFrameLoop({ requestFrame, cancelFrame, now: () => 0 });

  const [id, callback] = [...callbacks.entries()][0];
  callbacks.delete(id);
  assert.throws(() => callback(16), /frame failure/);
  assert.equal(callbacks.size, 0);
  assert.equal(bridge.status, 'error');
  assert.match(bridge.lastError.message, /frame failure/);
  assert.equal(bridge.stopFrameLoop(), true);
  await bridge.shutdown();
  assert.equal(bridge.status, 'stopped');
  assert.equal(bridge.lastError, null);
});

test('RuntimeBridge recovers from an update failure only after controlled shutdown and reinitialization', async () => {
  const bridge = createRuntimeBridge(createFakeKernel());
  let shouldFail = true;
  let updates = 0;
  bridge.registerSystem('recoverable-system', {
    update: () => {
      if (shouldFail) throw new Error('temporary frame failure');
      updates += 1;
    }
  });

  await bridge.initialize();
  bridge.start();
  assert.throws(() => bridge.update(0.016), /temporary frame failure/);
  assert.equal(bridge.status, 'error');
  assert.equal(bridge.update(0.016), 0);

  await bridge.shutdown();
  assert.equal(bridge.status, 'stopped');
  assert.equal(await bridge.initialize(), true);
  assert.equal(bridge.start(), true);

  shouldFail = false;
  assert.equal(bridge.update(0.016), 0.016);
  assert.equal(updates, 1);
  assert.equal(bridge.status, 'running');
  await bridge.shutdown();
});

test('RuntimeBridge rejects duplicate names and registration after initialization', async () => {
  const bridge = createRuntimeBridge(createFakeKernel());
  bridge.registerSystem('world');
  assert.throws(() => bridge.registerSystem('world'), /já registrado/);
  await bridge.initialize();
  assert.throws(() => bridge.registerSystem('late-system'), /antes da inicialização/);
});

test('RuntimeBridge shuts down already initialized systems if initialization fails', async () => {
  const bridge = createRuntimeBridge(createFakeKernel());
  const calls = [];
  bridge.registerSystem('first', { initialize: () => calls.push('first:init'), shutdown: () => calls.push('first:stop') });
  bridge.registerSystem('second', { initialize: () => { throw new Error('failure'); } });

  await assert.rejects(() => bridge.initialize(), /failure/);
  assert.deepEqual(calls, ['first:init', 'first:stop']);
  assert.equal(bridge.status, 'stopped');
});


test('RuntimeBridge owns the animation-frame clock and resumes it after pause', async () => {
  const bridge = createRuntimeBridge(createFakeKernel());
  const callbacks = new Map();
  let nextId = 1;
  let now = 1000;
  const updates = [];
  const requestFrame = callback => {
    const id = nextId++;
    callbacks.set(id, callback);
    return id;
  };
  const cancelFrame = id => callbacks.delete(id);
  const fireFrame = timestamp => {
    const entry = [...callbacks.entries()][0];
    assert.ok(entry, 'an animation frame should be scheduled');
    callbacks.delete(entry[0]);
    entry[1](timestamp);
  };

  bridge.registerSystem('clock-test', { update: dt => updates.push(dt) });
  await bridge.initialize();
  bridge.start();
  assert.equal(bridge.startFrameLoop({ requestFrame, cancelFrame, now: () => now }), true);

  fireFrame(1016);
  assert.equal(updates.length, 1);
  assert.ok(Math.abs(updates[0] - 0.016) < 1e-9);

  bridge.pause();
  assert.equal(callbacks.size, 0);
  now = 5000;
  bridge.resume();
  fireFrame(5016);
  assert.equal(updates.length, 2);
  assert.ok(Math.abs(updates[1] - 0.016) < 1e-9);

  await bridge.shutdown();
  assert.equal(callbacks.size, 0);
});


test('RuntimeBridge invokes browser animation APIs with the global receiver', async () => {
  const bridge = createRuntimeBridge(createFakeKernel());
  const callbacks = new Map();
  let nextId = 1;
  const requestFrame = function (callback) {
    assert.equal(this, globalThis);
    const id = nextId++;
    callbacks.set(id, callback);
    return id;
  };
  const cancelFrame = function (id) {
    assert.equal(this, globalThis);
    callbacks.delete(id);
  };

  await bridge.initialize();
  bridge.start();
  bridge.startFrameLoop({ requestFrame, cancelFrame, now: () => 0 });
  assert.equal(callbacks.size, 1);
  bridge.pause();
  assert.equal(callbacks.size, 0);
  await bridge.shutdown();
});

test('RuntimeBridge disposes systems in reverse registration order after shutdown', async () => {
  const bridge = createRuntimeBridge(createFakeKernel());
  const calls = [];
  bridge.registerSystem('first', {
    initialize: () => calls.push('first:init'),
    shutdown: () => calls.push('first:stop'),
    dispose: () => calls.push('first:dispose')
  });
  bridge.registerSystem('second', {
    initialize: () => calls.push('second:init'),
    shutdown: () => calls.push('second:stop'),
    dispose: () => calls.push('second:dispose')
  });

  await bridge.initialize();
  await bridge.dispose();

  assert.deepEqual(calls, [
    'first:init',
    'second:init',
    'second:stop',
    'first:stop',
    'second:dispose',
    'first:dispose'
  ]);
  assert.equal(bridge.status, 'disposed');
});


test('RuntimeBridge reports the exact system and priority when initialization fails', async () => {
  const stages = [];
  const bridge = createRuntimeBridge(createFakeKernel(), {
    onSystemStage: stage => stages.push({ name: stage.name, priority: stage.priority })
  });
  const original = new Error("Cannot read properties of null (reading 'matrixWorld')");
  bridge.registerSystem('ship-computer', { priority: 30, initialize: () => {} });
  bridge.registerSystem('world-transform', { priority: 36, initialize: () => { throw original; } });

  await assert.rejects(() => bridge.initialize(), error => {
    assert.match(error.message, /world-transform/);
    assert.match(error.message, /prioridade 36/);
    assert.match(error.message, /matrixWorld/);
    assert.equal(error.cause, original);
    return true;
  });
  assert.deepEqual(stages, [
    { name: 'ship-computer', priority: 30 },
    { name: 'world-transform', priority: 36 }
  ]);
});


test('the first gameplay frame is scheduled only after the caller activates gameplay', async () => {
  const bridge = createRuntimeBridge(createFakeKernel());
  const callbacks = new Map();
  let nextId = 1;
  let active = false;
  let updates = 0;
  const requestFrame = callback => {
    const id = nextId++;
    callbacks.set(id, callback);
    return id;
  };
  const cancelFrame = id => callbacks.delete(id);
  const fireFrame = timestamp => {
    const entry = [...callbacks.entries()][0];
    assert.ok(entry, 'an animation frame should be scheduled');
    callbacks.delete(entry[0]);
    entry[1](timestamp);
  };

  bridge.registerSystem('gameplay-readiness', {
    update() {
      assert.equal(active, true, 'Runtime systems must not update before gameplay activation');
      updates += 1;
    }
  });

  await bridge.initialize();
  assert.equal(bridge.start(), true);
  assert.equal(callbacks.size, 0);

  active = true;
  assert.equal(bridge.startFrameLoop({ requestFrame, cancelFrame, now: () => 0 }), true);
  fireFrame(16);

  assert.equal(updates, 1);
  await bridge.shutdown();
  assert.equal(callbacks.size, 0);
});
