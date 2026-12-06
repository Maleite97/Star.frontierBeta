import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeviceManager } from './deviceManager.js';

test('device manager reports WebView capabilities with explicit sources', async () => {
  const manager = createDeviceManager({
    navigatorRef: { hardwareConcurrency: 8, deviceMemory: 6 },
    windowRef: {
      innerWidth: 800,
      innerHeight: 360,
      devicePixelRatio: 2,
      screen: { orientation: { type: 'landscape-primary' } }
    },
    getRenderer: () => null,
    getBattery: async () => ({ level: 0.75, charging: true })
  });

  const snapshot = await manager.getSnapshot();
  assert.deepEqual(snapshot.logicalCores, { value: 8, source: 'navigator.hardwareConcurrency', available: true });
  assert.deepEqual(snapshot.memoryGiBEstimate, { value: 6, source: 'navigator.deviceMemory', available: true });
  assert.deepEqual(snapshot.viewport.value, { width: 800, height: 360 });
  assert.equal(snapshot.devicePixelRatio.value, 2);
  assert.equal(snapshot.orientation.value, 'landscape-primary');
  assert.deepEqual(snapshot.physicalDpi, { value: null, source: 'unavailable', available: false });
  assert.deepEqual(snapshot.battery.value, { level: 0.75, charging: true });
});

test('unavailable and rejected browser APIs remain non-fatal and explicit', async () => {
  const manager = createDeviceManager({
    navigatorRef: {},
    windowRef: {},
    getRenderer: () => null,
    getBattery: async () => { throw new Error('permission denied'); }
  });

  const snapshot = await manager.getSnapshot();
  assert.equal(snapshot.logicalCores.available, false);
  assert.equal(snapshot.memoryGiBEstimate.available, false);
  assert.equal(snapshot.viewport.available, false);
  assert.equal(snapshot.gpu.available, false);
  assert.equal(snapshot.battery.available, false);
  assert.equal(snapshot.orientation.available, false);
});

test('device manager does not return snapshots after disposal', async () => {
  const manager = createDeviceManager({ navigatorRef: {}, windowRef: {} });
  manager.dispose();
  assert.equal(manager.disposed, true);
  await assert.rejects(manager.getSnapshot(), /encerrado/);
});
