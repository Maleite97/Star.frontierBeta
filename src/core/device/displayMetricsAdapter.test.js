import test from 'node:test';
import assert from 'node:assert/strict';
import { createDisplayMetricsAdapter } from './displayMetricsAdapter.js';

test('reads viewport dimensions and orientation from the WebView', () => {
  const adapter = createDisplayMetricsAdapter({ windowRef: { innerWidth: 800, innerHeight: 360, devicePixelRatio: 2.625 } });
  assert.deepEqual(adapter.getSnapshot(), { available: true, width: 800, height: 360, devicePixelRatio: 2.625, orientation: 'landscape' });
});

test('applies graphics profile caps and a safe upper render bound', () => {
  const adapter = createDisplayMetricsAdapter({ windowRef: { innerWidth: 360, innerHeight: 800, devicePixelRatio: 3 }, maxPixelRatio: 1.5 });
  assert.equal(adapter.getRenderPixelRatio({ pixelRatioCap: 0.8 }), 0.8);
  assert.equal(adapter.getRenderPixelRatio({ pixelRatioCap: 4 }), 1.5);
  assert.equal(adapter.getRenderPixelRatio({ pixelRatioCap: 0 }), 1);
});

test('falls back to visual viewport dimensions', () => {
  const adapter = createDisplayMetricsAdapter({ windowRef: { visualViewport: { width: 412, height: 915 }, devicePixelRatio: 2 } });
  assert.equal(adapter.getSnapshot().width, 412);
  assert.equal(adapter.getSnapshot().height, 915);
});

test('reports unavailable metrics after disposal', () => {
  const adapter = createDisplayMetricsAdapter({ windowRef: {} });
  adapter.dispose();
  assert.equal(adapter.disposed, true);
  assert.equal(adapter.getSnapshot().available, false);
});
