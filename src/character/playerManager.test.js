import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayerManager } from './playerManager.js';

function fixture() {
  const saved = [];
  const knownCharacters = new Set(['max-character', 'alexia-crew', 'avatar-one', 'avatar-two']);
  const manager = createPlayerManager({
    hasCharacter: id => knownCharacters.has(id),
    persist: snapshot => saved.push(snapshot),
    now: () => '2026-12-02T00:00:00.000Z'
  });
  return { manager, saved };
}

test('mantém identidade do jogador separada da identidade dos personagens', () => {
  const { manager } = fixture();
  const guest = manager.createGuestPlayer({
    id: 'guest-1',
    displayName: 'Explorador local',
    sessionId: 'local-1'
  });
  assert.equal(guest.accepted, true);
  assert.equal(guest.player.id, 'guest-1');
  assert.equal(guest.player.activeCharacterId, null);

  assert.equal(manager.attachCharacter('guest-1', 'max-character', { ownership: 'control' }).accepted, true);
  const player = manager.get('guest-1');
  assert.equal(player.id, 'guest-1');
  assert.deepEqual(player.ownedCharacterIds, []);
  assert.deepEqual(player.controllableCharacterIds, ['max-character']);
  assert.equal(player.activeCharacterId, 'max-character');
});

test('exige sessão autenticada verificada e não armazena credenciais', () => {
  const { manager } = fixture();
  assert.equal(manager.registerAuthenticatedPlayer({
    userId: 'user-42',
    sessionId: 'session-1',
    verified: false
  }).reason, 'verified-account-session-required');

  const result = manager.registerAuthenticatedPlayer({
    userId: 'user-42',
    accountId: 'user-42',
    sessionId: 'session-1',
    displayName: 'Explorador',
    verified: true,
    password: 'must-not-be-stored',
    accessToken: 'must-not-be-stored'
  });
  assert.equal(result.accepted, true);
  assert.equal(result.player.id, 'player:user-42');
  assert.equal(result.player.accountId, 'user-42');
  assert.equal(result.player.permissions.controlAnyCharacter, false);
  assert.equal(Object.hasOwn(result.player, 'password'), false);
  assert.equal(Object.hasOwn(result.player, 'accessToken'), false);
});

test('permite vários personagens por jogador e impede propriedade duplicada', () => {
  const { manager } = fixture();
  manager.createGuestPlayer({ id: 'player-a', sessionId: 'session-a' });
  manager.createGuestPlayer({ id: 'player-b', sessionId: 'session-b' });
  assert.equal(manager.attachCharacter('player-a', 'avatar-one', { ownership: 'owned' }).accepted, true);
  assert.equal(manager.attachCharacter('player-a', 'avatar-two', { ownership: 'owned' }).accepted, true);
  assert.equal(manager.selectCharacter('player-a', 'avatar-two').changed, true);
  assert.equal(manager.attachCharacter('player-b', 'avatar-one', { ownership: 'owned' }).reason,
    'character-owned-by-another-player');
  assert.equal(manager.get('player-a').activeCharacterId, 'avatar-two');
  assert.deepEqual(manager.get('player-a').ownedCharacterIds, ['avatar-one', 'avatar-two']);
});

test('distingue propriedade de permissão temporária para controlar personagem', () => {
  const { manager } = fixture();
  manager.createGuestPlayer({ id: 'player-a', sessionId: 'session-a' });
  manager.createGuestPlayer({ id: 'player-b', sessionId: 'session-b' });
  manager.attachCharacter('player-a', 'avatar-one', { ownership: 'owned' });
  manager.attachCharacter('player-b', 'avatar-one', { ownership: 'control' });

  assert.equal(manager.canControl('player-b', 'avatar-one'), true);
  assert.deepEqual(manager.get('player-b').ownedCharacterIds, []);
  assert.equal(manager.revokeCharacterAccess('player-b', 'avatar-one').accepted, true);
  assert.equal(manager.canControl('player-b', 'avatar-one'), false);
  assert.equal(manager.revokeCharacterAccess('player-a', 'avatar-one').reason,
    'cannot-revoke-owned-character');
});

test('isola personagem ativo e sessão por jogador', () => {
  const { manager } = fixture();
  manager.createGuestPlayer({ id: 'player-a', sessionId: 'session-a' });
  manager.createGuestPlayer({ id: 'player-b', sessionId: 'session-b' });
  manager.attachCharacter('player-a', 'max-character', { ownership: 'control' });
  manager.attachCharacter('player-a', 'alexia-crew', { ownership: 'control' });
  manager.attachCharacter('player-b', 'avatar-one', { ownership: 'owned' });
  manager.selectCharacter('player-a', 'alexia-crew');
  manager.selectCharacter('player-b', 'avatar-one');

  assert.equal(manager.get('player-a').activeCharacterId, 'alexia-crew');
  assert.equal(manager.get('player-b').activeCharacterId, 'avatar-one');
  assert.equal(manager.setActivePlayer('player-b').accepted, true);
  assert.equal(manager.getActiveId(), 'player-b');
});

test('encerrar sessão não apaga propriedade nem progresso de personagens', () => {
  const { manager } = fixture();
  manager.createGuestPlayer({ id: 'player-a', sessionId: 'session-a' });
  manager.attachCharacter('player-a', 'avatar-one', { ownership: 'owned' });
  assert.equal(manager.endSession('player-a', 'wrong-session').accepted, false);
  const ended = manager.endSession('player-a', 'session-a');
  assert.equal(ended.accepted, true);
  assert.equal(ended.player.status, 'offline');
  assert.equal(ended.player.sessionId, null);
  assert.deepEqual(ended.player.ownedCharacterIds, ['avatar-one']);
  assert.equal(manager.canControl('player-a', 'avatar-one'), false);
});

test('reautenticação reutiliza identidade estável e restauração mantém os vínculos', () => {
  const { manager } = fixture();
  manager.registerAuthenticatedPlayer({
    userId: 'user-42', sessionId: 'session-one', verified: true, displayName: 'Primeiro'
  });
  manager.attachCharacter('player:user-42', 'avatar-one', { ownership: 'owned' });
  manager.registerAuthenticatedPlayer({
    userId: 'user-42', sessionId: 'session-two', verified: true, displayName: 'Atualizado'
  });
  assert.equal(manager.get('player:user-42').sessionId, 'session-two');
  assert.equal(manager.get('player:user-42').displayName, 'Atualizado');

  const restored = createPlayerManager({ hasCharacter: () => true });
  restored.restore(manager.snapshot());
  assert.equal(restored.get('player:user-42').activeCharacterId, 'avatar-one');
  assert.equal(restored.get('player:user-42').ownedCharacterIds[0], 'avatar-one');
  assert.equal(restored.getActiveId(), null);
  assert.equal(restored.get('player:user-42').status, 'offline');
  assert.equal(restored.get('player:user-42').sessionId, null);
});


test('retoma o jogador local sem perder seus vínculos de controle', () => {
  const { manager } = fixture();
  manager.openGuestSession({ id: 'player-local', sessionId: 'local-one' });
  manager.attachCharacter('player-local', 'max-character', { ownership: 'control' });
  const restored = createPlayerManager({ hasCharacter: () => true });
  restored.restore(manager.snapshot());
  const resumed = restored.openGuestSession({
    id: 'player-local',
    displayName: 'Explorador local',
    sessionId: 'local-two'
  });
  assert.equal(resumed.accepted, true);
  assert.equal(resumed.player.sessionId, 'local-two');
  assert.equal(resumed.player.status, 'online');
  assert.deepEqual(resumed.player.controllableCharacterIds, ['max-character']);
});
