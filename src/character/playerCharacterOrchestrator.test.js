import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterManager } from './characterManager.js';
import { createPlayerCharacterOrchestrator } from './playerCharacterOrchestrator.js';
import { createPlayerManager } from './playerManager.js';

function fixture() {
  const characterManager = createCharacterManager({
    profiles: [
      {
        id: 'player-primary',
        name: 'Max',
        kind: 'player',
        data: { origin: 'native', runtimeRole: 'crew-ai', coreId: 'max-character-core' }
      },
      {
        id: 'alexia-crew',
        name: 'Alexia',
        kind: 'companion',
        data: { origin: 'native', runtimeRole: 'shipboard-ai', identity: 'alexia-ai' }
      }
    ],
    activeCharacterId: 'player-primary'
  });
  return {
    characterManager,
    orchestrator: createPlayerCharacterOrchestrator({ characterManager })
  };
}

test('creates one account-owned avatar only after a verified account session', () => {
  const { characterManager, orchestrator } = fixture();
  assert.equal(orchestrator.bindAuthenticatedAccount({
    userId: 'user-42',
    sessionId: 'session-abc',
    verified: false
  }).accepted, false);
  assert.equal(characterManager.get('account-avatar:user-42'), null);

  const result = orchestrator.bindAuthenticatedAccount({
    userId: 'user-42',
    sessionId: 'session-abc',
    verified: true,
    publicProfile: { displayName: 'Mateus', locale: 'pt-BR', country: 'Brasil' },
    permissions: { controlAnyCharacter: true, manageAccount: true },
    password: 'must-not-be-retained',
    accessToken: 'must-not-be-retained'
  });

  assert.equal(result.accepted, true);
  assert.equal(result.character.id, 'account-avatar:user-42');
  assert.equal(result.character.name, 'Mateus');
  assert.equal(result.character.data.origin, 'account');
  assert.equal(result.character.data.ownerUserId, 'user-42');
  assert.equal(result.character.data.runtimeRole, 'account-avatar');
  assert.equal(result.character.data.authorizedUserProfile.displayName, 'Mateus');
  assert.equal(Object.hasOwn(result.character.data, 'password'), false);
  assert.equal(Object.hasOwn(result.character.data, 'accessToken'), false);
  assert.equal(characterManager.get('player-primary').name, 'Max');
  assert.equal(characterManager.get('alexia-crew').name, 'Alexia');
});

test('re-authentication updates the same avatar without creating duplicates', () => {
  const { characterManager, orchestrator } = fixture();
  const first = orchestrator.bindAuthenticatedAccount({
    userId: 'user-42', sessionId: 'session-one', verified: true,
    publicProfile: { displayName: 'Mateus' }
  });
  const second = orchestrator.bindAuthenticatedAccount({
    userId: 'user-42', sessionId: 'session-two', verified: true,
    publicProfile: { displayName: 'Mateus Leite' }
  });

  assert.equal(first.character.id, second.character.id);
  assert.equal(second.character.name, 'Mateus Leite');
  assert.equal(characterManager.list().filter(profile => profile.data?.ownerUserId === 'user-42').length, 1);
  assert.equal(orchestrator.getSnapshot().sessionId, 'session-two');
  assert.equal(orchestrator.authorizeControl({
    source: 'user', characterId: 'alexia-crew', command: 'move'
  }), true);
  const changedId = orchestrator.bindAuthenticatedAccount({
    userId: 'user-42', sessionId: 'session-three', verified: true,
    characterId: 'different-avatar-id'
  });
  assert.equal(changedId.accepted, false);
  assert.equal(changedId.reason, 'account-avatar-id-is-immutable');
});

test('does not let another account claim an existing account avatar ID', () => {
  const { orchestrator } = fixture();
  orchestrator.bindAuthenticatedAccount({
    userId: 'user-42', sessionId: 'session-one', verified: true
  });
  const result = orchestrator.bindAuthenticatedAccount({
    userId: 'user-99', sessionId: 'session-two', verified: true,
    characterId: 'account-avatar:user-42'
  });
  assert.equal(result.accepted, false);
  assert.equal(result.reason, 'character-owned-by-another-account');
});

test('shares only authorized public profile data with character AI and separates authority', () => {
  const { orchestrator } = fixture();
  orchestrator.bindAuthenticatedAccount({
    userId: 'user-42',
    sessionId: 'session-abc',
    verified: true,
    publicProfile: {
      displayName: 'Mateus',
      locale: 'pt-BR',
      email: 'private@example.com',
      password: 'secret',
      accessToken: 'secret'
    },
    permissions: { controlAnyCharacter: true }
  });

  const aiContext = orchestrator.getAIContext('alexia-crew');
  assert.deepEqual(aiContext.user, {
    displayName: 'Mateus',
    locale: 'pt-BR',
    country: null
  });
  assert.equal(Object.hasOwn(aiContext.user, 'email'), false);
  assert.equal(Object.hasOwn(aiContext.user, 'password'), false);
  assert.equal(orchestrator.authorizeControl({
    source: 'user', characterId: 'alexia-crew', command: 'move'
  }), true);
  assert.equal(orchestrator.authorizeControl({
    source: 'character-ai', characterId: 'alexia-crew', command: 'navigate'
  }), true);
  assert.equal(orchestrator.authorizeControl({
    source: 'character-ai', characterId: 'alexia-crew', command: 'MANAGE-PERMISSIONS'
  }), false);
  assert.equal(orchestrator.authorizeControl({
    source: 'character-ai', characterId: 'account-avatar:user-42', command: 'move'
  }), false);
});

test('clearing the account session removes account context without deleting characters', () => {
  const { characterManager, orchestrator } = fixture();
  orchestrator.bindAuthenticatedAccount({
    userId: 'user-42', sessionId: 'session-abc', verified: true
  });
  orchestrator.clearAccount();
  assert.equal(orchestrator.getSnapshot(), null);
  assert.ok(characterManager.get('account-avatar:user-42'));
});


test('vincula a conta a um Player ID separado do avatar e encerra somente a sessão', () => {
  const { characterManager } = fixture();
  const playerManager = createPlayerManager({
    hasCharacter: id => Boolean(characterManager.get(id))
  });
  const orchestrator = createPlayerCharacterOrchestrator({ characterManager, playerManager });
  const result = orchestrator.bindAuthenticatedAccount({
    userId: 'user-77',
    sessionId: 'session-77',
    verified: true,
    publicProfile: { displayName: 'Piloto' }
  });

  assert.equal(result.accepted, true);
  assert.equal(result.snapshot.playerId, 'player:user-77');
  assert.notEqual(result.snapshot.playerId, result.snapshot.characterId);
  assert.equal(playerManager.get('player:user-77').accountId, 'user-77');
  assert.deepEqual(playerManager.get('player:user-77').ownedCharacterIds, ['account-avatar:user-77']);
  assert.equal(playerManager.getActiveId(), 'player:user-77');
  assert.equal(playerManager.canControl('player:user-77', 'account-avatar:user-77'), true);

  orchestrator.clearAccount();
  assert.equal(playerManager.get('player:user-77').status, 'offline');
  assert.deepEqual(playerManager.get('player:user-77').ownedCharacterIds, ['account-avatar:user-77']);
  assert.ok(characterManager.get('account-avatar:user-77'));
});
