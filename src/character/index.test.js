import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterCore } from './characterCore.js';
import { createCharacterSystem } from './index.js';

test('creates a complete player actor around the supplied independent character core', () => {
  const core = createCharacterCore({ health: 82, stamina: 67 });
  const actor = createCharacterSystem({
    model: { clothingColor: 0x526879 },
    core,
    initialHeight: 8.91,
    audio: false
  });

  assert.equal(actor.core, core);
  assert.equal(actor.group, actor.model.group);
  assert.equal(actor.getSnapshot().health, 82);
  assert.equal(actor.getSnapshot().stamina, 67);
  actor.initialize();
  assert.equal(actor.core.snapshot().initialized, true);
  actor.dispose();
});
