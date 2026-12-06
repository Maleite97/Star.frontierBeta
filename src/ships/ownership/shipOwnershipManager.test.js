import test from 'node:test';
import assert from 'node:assert/strict';
import { createShipOwnershipManager } from './shipOwnershipManager.js';

function setup(user = 'Mateus') {
  const state = { user };
  let saves = 0;
  const manager = createShipOwnershipManager({
    state,
    persist: () => { saves += 1; }
  });
  return { state, manager, saves: () => saves };
}

test('cada personagem recebe sua frota e a Aurora-7 começa selecionável e protegida', () => {
  const { manager } = setup();
  const snapshot = manager.getSnapshot();
  assert.equal(snapshot.ownerId, 'Mateus');
  assert.equal(snapshot.selectedShipId, 'aurora-7');
  assert.equal(snapshot.selectedShip.captainId, 'Mateus');
  assert.equal(snapshot.selectedShip.kind, 'historical');
  assert.equal(snapshot.selectedShip.selectable, true);
  assert.equal(snapshot.selectedShip.editable, false);
});

test('criar uma nave registra o personagem como proprietário e capitão', () => {
  const { manager, saves } = setup();
  const result = manager.createShip({ name: 'Exploradora 01', classId: 'explorer', seed: 88 });
  assert.equal(result.ok, true);
  assert.equal(result.ship.ownerId, 'Mateus');
  assert.equal(result.ship.runtimeId, 'sfship:Mateus:owned-ship-1');
  assert.equal(result.ship.captainId, 'Mateus');
  assert.equal(result.ship.editable, true);
  assert.equal(manager.getSnapshot().selectedShipId, result.ship.id);
  assert.equal(saves(), 1);
});

test('selecionar outra nave mantém a propriedade e persiste a escolha', () => {
  const { manager, saves } = setup();
  const created = manager.createShip({ classId: 'escort' }).ship;
  const result = manager.selectShip('aurora-7');
  assert.equal(result.ok, true);
  assert.equal(manager.getSnapshot().selectedShipId, 'aurora-7');
  assert.equal(saves(), 2);
  assert.equal(created.ownerId, 'Mateus');
});

test('Aurora-7 não pode ser editada até o proprietário liberar explicitamente', () => {
  const { manager } = setup();
  assert.deepEqual(manager.updateShip('aurora-7', { name: 'Alterada' }), {
    ok: false,
    reason: 'editing-locked'
  });
  assert.equal(manager.setEditingUnlocked('aurora-7', true).editable, true);
  assert.equal(manager.updateShip('aurora-7', { name: 'Aurora-7 Refit' }).ship.name, 'Aurora-7 Refit');
});

test('naves de outro personagem não entram na frota atual', () => {
  const state = { user: 'Mateus' };
  const manager = createShipOwnershipManager({ state });
  manager.createShip({ name: 'Nave privada' });
  state.user = 'Outro';
  const otherFleet = manager.getSnapshot();
  assert.deepEqual(otherFleet.ships.map(ship => ship.id), ['aurora-7']);
  assert.equal(manager.selectShip('owned-ship-1').ok, false);
});

test('rejeita estado ausente', () => {
  assert.throws(() => createShipOwnershipManager(), /estado do personagem/);
});

test('gerar uma nave no editor salva o projeto sem confirmar a nave principal', () => {
  const { manager, saves } = setup();
  const result = manager.createShip({ classId: 'frigate', seed: 91, select: false });
  assert.equal(result.ok, true);
  assert.equal(manager.getSnapshot().selectedShipId, 'aurora-7');
  assert.ok(manager.getSnapshot().ships.some(ship => ship.id === result.ship.id));
  assert.equal(saves(), 1);
  assert.equal(manager.selectShip(result.ship.id).ok, true);
  assert.equal(manager.getSnapshot().selectedShipId, result.ship.id);
});

test('autosaved geometry belongs to one selected ship after explicit confirmation', () => {
  const { manager } = setup();
  const draft = manager.createShip({ classId: 'explorer', seed: 701, select: false }).ship;
  const edited = manager.updateShip(draft.id, {
    design: { dimensions: { length: 72, width: 41, height: 15 }, hullProfile: 'broad' }
  });
  assert.equal(edited.ok, true);
  assert.deepEqual(edited.ship.design.dimensions, { length: 72, width: 41, height: 15 });
  assert.equal(edited.ship.design.hullProfile, 'broad');
  assert.equal(manager.getSnapshot().selectedShipId, 'aurora-7');
  assert.equal(manager.selectShip(draft.id).ok, true);
  const snapshot = manager.getSnapshot();
  assert.equal(snapshot.selectedShipId, draft.id);
  assert.equal(snapshot.ships.filter(ship => ship.id === snapshot.selectedShipId).length, 1);
});
