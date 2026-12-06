import test from 'node:test';
import assert from 'node:assert/strict';
import { createBootManager } from './bootManager.js';

test('boot progress advances only after real stage completion', async () => {
  const snapshots = [];
  const boot = createBootManager({ onChange: value => snapshots.push(value) });
  let release;
  boot.registerStage('device', { weight: 2, run: async () => 'device-ready' });
  boot.registerStage('runtime', { weight: 3, run: () => new Promise(resolve => { release = resolve; }) });

  const pending = boot.run();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(boot.getSnapshot().status, 'running');
  assert.equal(boot.getSnapshot().progress, 40);
  assert.equal(boot.getSnapshot().currentStage, 'runtime');

  release('runtime-ready');
  const result = await pending;
  assert.equal(boot.getSnapshot().status, 'ready');
  assert.equal(boot.getSnapshot().progress, 100);
  assert.equal(result.device, 'device-ready');
  assert.equal(result.runtime, 'runtime-ready');
  assert.ok(snapshots.length >= 5);
});

test('optional stage failure is isolated and later stages continue', async () => {
  const boot = createBootManager();
  boot.registerStage('diagnostics', {
    required: false,
    run: () => { throw new Error('diagnostics unavailable'); }
  });
  boot.registerStage('menu', { run: () => 'ready' });

  const result = await boot.run();
  assert.equal(boot.getSnapshot().status, 'ready');
  assert.equal(boot.getSnapshot().progress, 100);
  assert.equal(result.diagnostics.skipped, true);
  assert.equal(result.menu, 'ready');
});

test('required stage failure stops boot without reporting completion', async () => {
  const boot = createBootManager();
  boot.registerStage('runtime', { run: () => { throw new Error('runtime failed'); } });
  boot.registerStage('menu', { run: () => 'must-not-run' });

  await assert.rejects(boot.run(), /runtime failed/);
  assert.equal(boot.getSnapshot().status, 'failed');
  assert.equal(boot.getSnapshot().progress, 0);
  assert.equal(boot.getResult('menu'), undefined);
});

test('stage definitions are validated and immutable after boot starts', async () => {
  const boot = createBootManager();
  assert.throws(() => boot.registerStage('bad', { run: () => {}, weight: 0 }), /peso/);
  boot.registerStage('one', { run: () => true });
  await boot.run();
  assert.throws(() => boot.registerStage('two', { run: () => true }), /antes do boot/);
  await assert.rejects(boot.run(), /já foi iniciado/);
});
