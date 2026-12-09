import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorldActorResolver } from './gameWorld.js';

test('o mundo tolera personagem ainda não preparado e resolve o ator quando o Runtime o disponibiliza', () => {
  const ship = { id: 'aurora-7' };
  let activeCharacterGroup = null;
  const getActors = createWorldActorResolver({
    ship,
    getCharacterActor: () => activeCharacterGroup
  });

  assert.deepEqual(getActors(), { ship, character: null });

  const maxGroup = { id: 'max-physical-group' };
  activeCharacterGroup = maxGroup;
  assert.deepEqual(getActors(), { ship, character: maxGroup });

  const alexiaGroup = { id: 'alexia-physical-group' };
  activeCharacterGroup = alexiaGroup;
  assert.deepEqual(getActors(), { ship, character: alexiaGroup });
});

test('o resolvedor do personagem exige uma função e não cria corpos físicos', () => {
  assert.throws(
    () => createWorldActorResolver({ ship: {}, getCharacterActor: null }),
    /precisa ser uma função/
  );

  let creations = 0;
  const getActors = createWorldActorResolver({
    ship: {},
    getCharacterActor: () => {
      creations += 1;
      return null;
    }
  });

  assert.equal(getActors().character, null);
  assert.equal(creations, 1);
});
