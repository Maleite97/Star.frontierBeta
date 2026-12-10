import test from 'node:test';
import assert from 'node:assert/strict';
import { createGroupCore, GROUP_ERROR_CODES } from './GroupCore.js';

function makeGroup() {
  return {
    isGroup: true,
    isObject3D: true,
    visible: true,
    parent: null,
    children: [],
    add(child) {
      if (child.parent?.remove) child.parent.remove(child);
      child.parent = this;
      this.children.push(child);
      return this;
    },
    attach(child) {
      return this.add(child);
    },
    remove(child) {
      this.children = this.children.filter(item => item !== child);
      if (child.parent === this) child.parent = null;
      return this;
    }
  };
}

test('registra e resolve grupos sem assumir sua criação', () => {
  const core = createGroupCore();
  const group = makeGroup();

  const result = core.register('character:max', group, { owner: 'character-runtime' });

  assert.equal(result.ok, true);
  assert.equal(core.resolve('character:max'), group);
  assert.equal(core.size, 1);
});

test('registro repetido da mesma referência é idempotente', () => {
  const core = createGroupCore();
  const group = makeGroup();

  core.register('world:earth', group);
  const repeated = core.register('world:earth', group);

  assert.equal(repeated.ok, true);
  assert.equal(repeated.registered, false);
  assert.equal(core.size, 1);
});

test('rejeita referências inválidas e IDs duplicados', () => {
  const diagnostics = [];
  const core = createGroupCore({ onDiagnostic: item => diagnostics.push(item) });

  assert.equal(core.register('invalid', {}).code, GROUP_ERROR_CODES.INVALID_GROUP);
  core.register('ship:aurora', makeGroup());
  assert.equal(core.register('ship:aurora', makeGroup()).code, GROUP_ERROR_CODES.DUPLICATE_ID);
  assert.deepEqual(diagnostics.map(item => item.code), [
    GROUP_ERROR_CODES.INVALID_GROUP,
    GROUP_ERROR_CODES.DUPLICATE_ID
  ]);
});

test('permite que um grupo seja consultado antes de estar disponível sem criar um objeto', () => {
  const core = createGroupCore();

  assert.equal(core.resolve('character:alexia'), null);
  assert.equal(core.require('character:alexia').code, GROUP_ERROR_CODES.GROUP_NOT_FOUND);
  assert.equal(core.size, 0);
});

test('anexa e destaca grupos sem assumir propriedade sobre seu ciclo de vida', () => {
  const core = createGroupCore();
  const parent = makeGroup();
  const group = makeGroup();
  core.register('world:earth', group, { owner: 'world-core' });

  assert.equal(core.attach('world:earth', parent).attached, true);
  assert.equal(group.parent, parent);
  assert.equal(core.attach('world:earth', parent).alreadyAttached, true);
  assert.equal(core.detach('world:earth').detached, true);
  assert.equal(group.parent, null);
  assert.equal(core.resolve('world:earth'), group);
});

test('impede ciclos na hierarquia', () => {
  const core = createGroupCore();
  const ancestor = makeGroup();
  const descendant = makeGroup();
  ancestor.add(descendant);
  core.register('ancestor', ancestor);

  assert.equal(core.attach('ancestor', descendant).code, GROUP_ERROR_CODES.HIERARCHY_CYCLE);
});

test('unregister remove somente o registro, sem destacar nem destruir o grupo', () => {
  const core = createGroupCore();
  const parent = makeGroup();
  const group = makeGroup();
  parent.add(group);
  core.register('ship:aurora', group);

  const result = core.unregister('ship:aurora', { expectedGroup: group });

  assert.equal(result.ok, true);
  assert.equal(core.resolve('ship:aurora'), null);
  assert.equal(group.parent, parent);
  assert.equal(parent.children.includes(group), true);
});
