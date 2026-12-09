import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterRaycastBranch } from './characterRaycastBranch.js';

test('Character Raycast reconhece Max e Alexia pelos atores preparados', () => {
  const maxGroup = {};
  const alexiaGroup = {};
  const actors = new Map([
    ['player-primary', { group: maxGroup }],
    ['alexia-crew', { group: alexiaGroup }]
  ]);
  const branch = createCharacterRaycastBranch({
    getPreparedActor: profileId => actors.get(profileId) || null
  });

  assert.deepEqual(branch.getTargets().map(target => ({
    id: target.id,
    profileId: target.profileId,
    object: target.object
  })), [
    { id: 'character:player', profileId: 'player-primary', object: maxGroup },
    { id: 'character:alexia', profileId: 'alexia-crew', object: alexiaGroup }
  ]);
});

test('Character Raycast não cria nem atualiza atores e ignora corpo ainda não preparado', () => {
  let lookups = 0;
  const maxGroup = {};
  const branch = createCharacterRaycastBranch({
    getPreparedActor(profileId) {
      lookups += 1;
      return profileId === 'player-primary' ? { group: maxGroup } : null;
    }
  });

  const targets = branch.getTargets();
  assert.equal(lookups, 2);
  assert.equal(targets.length, 1);
  assert.equal(targets[0].id, 'character:player');
});
