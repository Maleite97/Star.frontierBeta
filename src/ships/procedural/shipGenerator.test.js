import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createProceduralShip, getProceduralShipProfiles } from './shipGenerator.js';

test('creates a ship group with stable metadata and a bounded mesh count', () => {
  const ship = createProceduralShip({ THREE, seed: 42, classId: 'escort' });
  assert.equal(ship.isGroup, true);
  assert.equal(ship.userData.proceduralShip.classId, 'escort');
  assert.equal(ship.userData.proceduralShip.seed, 42);
  assert.ok(ship.children.length >= 10);
  assert.ok(ship.children.length < 40);
  ship.userData.disposeProceduralShip();
});

test('same seed and profile produce the same detail layout', () => {
  const first = createProceduralShip({ THREE, seed: 1234, classId: 'scout' });
  const second = createProceduralShip({ THREE, seed: 1234, classId: 'scout' });
  const signature = ship => ship.children.map(child => [
    child.name,
    Number(child.position.x.toFixed(5)),
    Number(child.position.y.toFixed(5)),
    Number(child.position.z.toFixed(5))
  ]);
  assert.deepEqual(signature(first), signature(second));
  first.userData.disposeProceduralShip();
  second.userData.disposeProceduralShip();
});

test('unknown classes safely fall back to scout and profiles are copied', () => {
  const ship = createProceduralShip({ THREE, seed: 8, classId: 'unknown' });
  assert.equal(ship.userData.proceduralShip.classId, 'scout');
  const profiles = getProceduralShipProfiles();
  profiles.scout.length = 999;
  assert.equal(getProceduralShipProfiles().scout.length, 34);
  ship.userData.disposeProceduralShip();
});

test('rejects missing Three.js dependency', () => {
  assert.throws(() => createProceduralShip(), /Three.js/);
});

test('saved design dimensions change the generated hull geometry', () => {
  const base = createProceduralShip({ THREE, seed: 77, classId: 'scout' });
  const edited = createProceduralShip({
    THREE,
    seed: 77,
    classId: 'scout',
    design: { dimensions: { length: 52, width: 27, height: 11 } }
  });
  assert.deepEqual(base.userData.proceduralShip.dimensions, { length: 34, width: 19, height: 7 });
  assert.deepEqual(edited.userData.proceduralShip.dimensions, { length: 52, width: 27, height: 11 });
  const baseBounds = new THREE.Box3().setFromObject(base);
  const editedBounds = new THREE.Box3().setFromObject(edited);
  assert.ok(editedBounds.max.z - editedBounds.min.z > baseBounds.max.z - baseBounds.min.z);
  assert.ok(editedBounds.max.x - editedBounds.min.x > baseBounds.max.x - baseBounds.min.x);
  assert.ok(editedBounds.max.y - editedBounds.min.y > baseBounds.max.y - baseBounds.min.y);
  base.userData.disposeProceduralShip();
  edited.userData.disposeProceduralShip();
});

test('edited dimensions stay within safe geometry bounds', () => {
  const ship = createProceduralShip({
    THREE,
    seed: 12,
    classId: 'scout',
    design: { dimensions: { length: 500, width: 1, height: 80 } }
  });
  assert.deepEqual(ship.userData.proceduralShip.dimensions, { length: 100, width: 10, height: 22 });
  ship.userData.disposeProceduralShip();
});

test('hull profile selection changes the generated hull outline', () => {
  const needle = createProceduralShip({ THREE, seed: 3, classId: 'scout', design: { hullProfile: 'needle' } });
  const broad = createProceduralShip({ THREE, seed: 3, classId: 'scout', design: { hullProfile: 'broad' } });
  const needleHull = needle.getObjectByName('Procedural-Hull');
  const broadHull = broad.getObjectByName('Procedural-Hull');
  needleHull.geometry.computeBoundingBox();
  broadHull.geometry.computeBoundingBox();
  const needleWidth = needleHull.geometry.boundingBox.max.x - needleHull.geometry.boundingBox.min.x;
  const broadWidth = broadHull.geometry.boundingBox.max.x - broadHull.geometry.boundingBox.min.x;
  assert.ok(broadWidth > needleWidth);
  assert.equal(needle.userData.proceduralShip.hullProfile, 'needle');
  assert.equal(broad.userData.proceduralShip.hullProfile, 'broad');
  needle.userData.disposeProceduralShip();
  broad.userData.disposeProceduralShip();
});
