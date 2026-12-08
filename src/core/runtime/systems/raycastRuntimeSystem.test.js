import test from 'node:test';
import assert from 'node:assert/strict';
import { createRaycastRuntimeSystem } from './raycastRuntimeSystem.js';

test('Raycast Runtime publica o Core e suas ramificações no contexto', () => {
  const maxGroup = {};
  const alexiaGroup = {};
  const actors = new Map([
    ['player-primary', { group: maxGroup }],
    ['alexia-crew', { group: alexiaGroup }]
  ]);
  let readyCore = null;
  let readyBranches = null;
  const system = createRaycastRuntimeSystem({
    getCharacterRuntimeManager: () => ({
      getPreparedActor: profileId => actors.get(profileId) || null
    }),
    onReady: (core, branches) => {
      readyCore = core;
      readyBranches = branches;
    }
  });
  const context = { entityBindings: { entries: () => [['planet:earth', {}]] } };

  system.initialize(context);

  assert.equal(context.raycastCore, system.service);
  assert.equal(readyCore, system.service);
  assert.equal(readyBranches, context.raycastBranches);
  assert.deepEqual(system.service.listBranches().map(branch => branch.name), [
    'characters', 'consoles', 'world'
  ]);
  assert.deepEqual(context.raycastBranches.characters.getTargets().map(target => target.id), [
    'character:player', 'character:alexia'
  ]);
  assert.deepEqual(context.raycastBranches.world.getTargets().map(target => target.id), [
    'planet:earth'
  ]);

  system.shutdown();
  system.dispose();
  assert.deepEqual(system.service.listBranches(), []);
});
