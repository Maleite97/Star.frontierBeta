import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterAIManager } from './characterAIManager.js';

function provider({ initialize, shutdown, processMessage, snapshot } = {}) {
  return {
    initialize: initialize || (() => ({ ok: true })),
    shutdown: shutdown || (() => {}),
    processMessage: processMessage || (message => `reply:${message}`),
    getSnapshot: snapshot || (() => ({ ready: true }))
  };
}

test('registers Max and Alexia as independent AI identities', () => {
  const manager = createCharacterAIManager();
  const maxProvider = provider();
  const alexiaProvider = provider();

  assert.equal(manager.register({
    id: 'max-character-core', name: 'Max', role: 'player-ai', provider: maxProvider
  }).accepted, true);
  assert.equal(manager.register({
    id: 'alexia-ai', name: 'Alexia', role: 'shipboard-ai', provider: alexiaProvider
  }).accepted, true);

  assert.deepEqual(manager.list().map(agent => agent.id), ['max-character-core', 'alexia-ai']);
  assert.notEqual(manager.getProvider('max-character-core'), manager.getProvider('alexia-ai'));
  assert.equal(manager.get('max-character-core').status, 'registered');
  assert.equal(manager.get('alexia-ai').status, 'registered');
});

test('rejects duplicate identities and malformed providers', () => {
  const manager = createCharacterAIManager();
  assert.equal(manager.register({ id: 'max', name: 'Max', provider: provider() }).accepted, true);
  assert.deepEqual(
    manager.register({ id: 'max', name: 'Max 2', provider: provider() }),
    { accepted: false, reason: 'duplicate-agent-id' }
  );
  assert.deepEqual(
    manager.register({ id: 'alexia', name: 'Alexia', provider: null }),
    { accepted: false, reason: 'invalid-agent' }
  );
});

test('initializes agents independently and one failure does not block the other', async () => {
  const manager = createCharacterAIManager();
  manager.register({
    id: 'max', name: 'Max',
    provider: provider({ initialize: async () => { throw new Error('max-core-failed'); } })
  });
  manager.register({ id: 'alexia', name: 'Alexia', provider: provider() });

  const results = await manager.initializeAll(agent => ({ agentId: agent.id }));
  assert.equal(results[0].accepted, false);
  assert.equal(results[1].accepted, true);
  assert.equal(manager.get('max').status, 'failed');
  assert.equal(manager.get('alexia').status, 'online');
});

test('coalesces concurrent initialization requests for the same agent', async () => {
  let calls = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const manager = createCharacterAIManager();
  manager.register({
    id: 'max', name: 'Max',
    provider: provider({ initialize: async () => { calls += 1; await gate; return { ok: true }; } })
  });

  const first = manager.initialize('max');
  const second = manager.initialize('max');
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(calls, 1);
  assert.equal(a.accepted, true);
  assert.equal(b.accepted, true);
});

test('routes messages only to an online agent provider', async () => {
  const manager = createCharacterAIManager();
  manager.register({ id: 'max', name: 'Max', provider: provider() });

  assert.deepEqual(await manager.processMessage('max', 'hello'), {
    accepted: false, reason: 'agent-offline'
  });
  await manager.initialize('max');
  assert.deepEqual(await manager.processMessage('max', 'hello'), {
    accepted: true, response: 'reply:hello'
  });
});

test('shuts down and unregisters an agent without affecting another identity', async () => {
  const manager = createCharacterAIManager();
  let maxShutdowns = 0;
  manager.register({
    id: 'max', name: 'Max',
    provider: provider({ shutdown: () => { maxShutdowns += 1; } })
  });
  manager.register({ id: 'alexia', name: 'Alexia', provider: provider() });
  await manager.initializeAll();
  assert.equal((await manager.shutdown('max')).accepted, true);
  assert.equal(manager.get('max').status, 'offline');
  assert.equal(manager.get('alexia').status, 'online');
  assert.equal(maxShutdowns, 1);
  assert.equal(manager.unregister('max').accepted, true);
  assert.equal(manager.get('alexia').status, 'online');
});

test('a failed message call does not take the agent offline', async () => {
  const manager = createCharacterAIManager();
  manager.register({
    id: 'alexia', name: 'Alexia',
    provider: provider({ processMessage: () => { throw new Error('temporary-ai-error'); } })
  });
  await manager.initialize('alexia');
  const result = await manager.processMessage('alexia', 'status');
  assert.equal(result.accepted, false);
  assert.equal(result.reason, 'message-processing-failed');
  assert.equal(manager.get('alexia').status, 'online');
});

test('observer errors never interrupt registration or lifecycle transitions', async () => {
  const manager = createCharacterAIManager({ onStatusChange: () => { throw new Error('ui-error'); } });
  assert.equal(manager.register({ id: 'max', name: 'Max', provider: provider() }).accepted, true);
  assert.equal((await manager.initialize('max')).accepted, true);
  assert.equal(manager.get('max').status, 'online');
});
