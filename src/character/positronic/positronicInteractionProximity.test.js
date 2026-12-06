import test from 'node:test';
import assert from 'node:assert/strict';
import { createPositronicInteractionProximity } from './positronicInteractionProximity.js';

test('selects nearest console in interaction range and keeps authorization separate', () => {
  let opened = 0;
  const proximity = createPositronicInteractionProximity();
  const snapshot = proximity.update({ x: 0, y: 0, z: 0 }, [{
    id: 'engineering-console',
    name: 'Console de Engenharia',
    position: { x: 2, y: 0, z: 0 },
    interactionRadius: 3.5,
    authorized: false,
    activate: () => { opened += 1; }
  }]);
  assert.equal(snapshot.target.id, 'engineering-console');
  assert.equal(snapshot.target.inInteractionRange, true);
  assert.equal(snapshot.target.canInteract, false);
  assert.deepEqual(proximity.activate(), { ok: false, reason: 'interaction-not-authorized-or-out-of-range' });
  assert.equal(opened, 0);
});

test('activates only an authorized target within range', () => {
  let opened = 0;
  const proximity = createPositronicInteractionProximity();
  proximity.update({ x: 0, y: 0, z: 0 }, [{
    id: 'refinery-console',
    position: { x: 1, y: 0, z: 0 },
    interactionRadius: 3,
    authorized: true,
    activate: () => { opened += 1; return 'opened'; }
  }]);
  assert.deepEqual(proximity.activate(), { ok: true, targetId: 'refinery-console', result: 'opened' });
  assert.equal(opened, 1);
});

test('uses hysteresis only for the previously selected target', () => {
  const proximity = createPositronicInteractionProximity({ hysteresis: 0.4 });
  const candidate = {
    id: 'pilot-console',
    position: { x: 3.7, y: 0, z: 0 },
    interactionRadius: 3.5,
    authorized: true
  };
  assert.equal(proximity.update({ x: 0, y: 0, z: 0 }, [candidate]).target, null);
  candidate.position.x = 3.4;
  proximity.update({ x: 0, y: 0, z: 0 }, [candidate]);
  candidate.position.x = 3.8;
  assert.equal(proximity.update({ x: 0, y: 0, z: 0 }, [candidate]).target.inInteractionRange, true);
});

test('ignores invalid positions and clears target when disabled', () => {
  const proximity = createPositronicInteractionProximity();
  const invalid = proximity.update({ x: NaN, y: 0, z: 0 }, [{
    id: 'bad', position: { x: 0, y: 0, z: 0 }, authorized: true
  }]);
  assert.equal(invalid.target, null);
  const disabled = proximity.update({ x: 0, y: 0, z: 0 }, [], { enabled: false });
  assert.equal(disabled.canInteract, false);
});

test('rejects invalid hysteresis', () => {
  assert.throws(() => createPositronicInteractionProximity({ hysteresis: -1 }), RangeError);
});

test('accepts the C++ positronic kernel after asynchronous initialization', () => {
  let calls = 0;
  const proximity = createPositronicInteractionProximity();
  assert.equal(proximity.setKernel({
    distanceSquared: () => { calls += 1; return 4; }
  }), true);
  const snapshot = proximity.update({ x: 0, y: 0, z: 0 }, [{
    id: 'pilot-console',
    position: { x: 2, y: 0, z: 0 },
    interactionRadius: 3,
    authorized: true
  }]);
  assert.equal(snapshot.canInteract, true);
  assert.equal(calls, 1);
});
