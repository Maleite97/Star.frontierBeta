import test from 'node:test';
import assert from 'node:assert/strict';
import { compactOsmResponse, createJauBbox, JAU_BT01 } from './fetch-jau-osm.mjs';

test('creates a bounded bbox centered on the preserved BT-01 coordinates', () => {
  const bbox = createJauBbox({ radiusMeters: 700 });
  assert.equal(JAU_BT01.latitude, -22.2964);
  assert.equal(JAU_BT01.longitude, -48.5570);
  assert.ok(bbox.south < JAU_BT01.latitude && bbox.north > JAU_BT01.latitude);
  assert.ok(bbox.west < JAU_BT01.longitude && bbox.east > JAU_BT01.longitude);
  assert.ok(bbox.north - bbox.south < 0.02);
});

test('compacts only roads and buildings and retains OSM attribution', () => {
  const asset = compactOsmResponse({ elements: [
    { type: 'way', id: 1, tags: { highway: 'residential', name: 'Rua Teste' }, geometry: [{ lat: -22.29, lon: -48.55 }, { lat: -22.291, lon: -48.551 }] },
    { type: 'way', id: 2, tags: { building: 'yes', height: '8 m', 'building:levels': '2' }, geometry: [{ lat: -22.29, lon: -48.55 }, { lat: -22.29, lon: -48.551 }, { lat: -22.291, lon: -48.551 }] },
    { type: 'way', id: 3, tags: { landuse: 'grass' }, geometry: [{ lat: 0, lon: 0 }, { lat: 1, lon: 1 }] },
    { type: 'node', id: 4, tags: { amenity: 'bench' }, lat: 0, lon: 0 }
  ] }, createJauBbox(), '2026-11-29T00:00:00.000Z');
  assert.equal(asset.featureCount, 2);
  assert.equal(asset.features[0].type, 'road');
  assert.equal(asset.features[1].type, 'building');
  assert.equal(asset.features[1].properties.height, 8);
  assert.equal(asset.features[1].properties.levels, 2);
  assert.match(asset.attribution, /OpenStreetMap contributors/);
  assert.equal(asset.license, 'ODbL-1.0');
});

test('ignores malformed geometry and clamps excessive requested radius', () => {
  const bbox = createJauBbox({ radiusMeters: 99999 });
  assert.ok(bbox.north - JAU_BT01.latitude < 0.012);
  const asset = compactOsmResponse({ elements: [
    { type: 'way', id: 1, tags: { highway: 'service' }, geometry: [{ lat: 'bad', lon: 0 }] }
  ] }, bbox);
  assert.equal(asset.featureCount, 0);
});
