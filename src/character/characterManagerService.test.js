import test from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../core/state.js';
import { getCharacterManager, getPlayerManager } from './characterManagerService.js';

test('migra o personagem principal para Max sem perder aparência, sessão ou Alexia', () => {
  state.character = 'Explorador antigo';
  state.activeCharacterId = 'player-primary';
  state.characterProfiles = [
    {
      id: 'player-primary',
      kind: 'player',
      name: 'Explorador antigo',
      data: {
        appearance: { suitColor: 123 },
        session: { position: { x: 12, y: 3, z: -8 } },
        customProgress: { rank: 4 }
      }
    }
  ];

  const manager = getCharacterManager();
  const max = manager.get('player-primary');
  const alexia = manager.get('alexia-crew');

  assert.equal(max.name, 'Max');
  assert.equal(max.kind, 'player');
  assert.equal(max.data.identity, 'max-character');
  assert.equal(max.data.coreId, 'max-character-core');
  assert.equal(max.data.coreType, 'character');
  assert.equal(max.data.runtimeRole, 'player-character');
  assert.deepEqual(max.data.appearance, { suitColor: 123 });
  assert.deepEqual(max.data.session.position, { x: 12, y: 3, z: -8 });
  assert.deepEqual(max.data.customProgress, { rank: 4 });
  assert.equal(alexia.name, 'Alexia');
  assert.equal(alexia.data.identity, 'alexia-ai');
  assert.equal(manager.getActiveId(), 'player-primary');
  assert.equal(state.character, 'Max');

  const players = getPlayerManager();
  assert.equal(players.getActiveId(), 'player-local');
  assert.equal(players.canControl('player-local', 'player-primary'), true);
  assert.deepEqual(players.get('player-local').ownedCharacterIds, []);
  assert.notEqual(players.get('player-local').id, manager.getActiveId());

  assert.equal(manager.select('alexia-crew').accepted, true);
  assert.equal(players.get('player-local').activeCharacterId, 'alexia-crew');
  assert.equal(players.canControl('player-local', 'alexia-crew'), true);
});
