const SHIP_FLEET_VERSION = 1;
const SHIP_CLASSES = new Set(['scout', 'escort', 'frigate', 'explorer']);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeOwnerId(value) {
  const id = String(value ?? '').trim();
  return id ? id.slice(0, 64) : 'local-player';
}

function createRuntimeId(ownerId, shipId) {
  return `sfship:${encodeURIComponent(ownerId)}:${encodeURIComponent(shipId)}`;
}

function createAuroraRecord(ownerId) {
  return {
    id: 'aurora-7',
    runtimeId: createRuntimeId(ownerId, 'aurora-7'),
    name: 'Aurora-7',
    classId: 'explorer',
    kind: 'historical',
    ownerId,
    captainId: ownerId,
    selectable: true,
    editable: false,
    seed: 0,
    design: { palette: 'aurora-original' },
    status: 'operational'
  };
}

function normalizeShip(ship, ownerId) {
  if (!ship || typeof ship !== 'object' || typeof ship.id !== 'string') return null;
  if (ship.ownerId !== ownerId) return null;
  const classId = SHIP_CLASSES.has(ship.classId) ? ship.classId : 'scout';
  return {
    id: ship.id.slice(0, 96),
    runtimeId: createRuntimeId(ownerId, ship.id.slice(0, 96)),
    name: String(ship.name || 'Nave sem nome').slice(0, 32),
    classId,
    kind: ship.id === 'aurora-7' ? 'historical' : 'procedural',
    ownerId,
    captainId: ownerId,
    selectable: ship.selectable !== false,
    editable: ship.id === 'aurora-7' ? ship.editable === true : true,
    seed: Number.isFinite(Number(ship.seed)) ? (Number(ship.seed) >>> 0) : 1,
    design: ship.design && typeof ship.design === 'object' ? clone(ship.design) : {},
    status: ['operational', 'damaged', 'maintenance', 'stored'].includes(ship.status)
      ? ship.status
      : 'operational'
  };
}

/**
 * Local-first ownership registry. The character who owns a ship is its captain.
 * Each character receives an independent fleet; the Aurora-7 remains selectable
 * but its original design is protected until the player explicitly unlocks it.
 */
export function createShipOwnershipManager({
  state,
  persist = () => {},
  getOwnerId = () => state?.user || 'local-player'
} = {}) {
  if (!state || typeof state !== 'object') {
    throw new TypeError('O estado do personagem é obrigatório para registrar a frota.');
  }

  function ownerId() {
    return normalizeOwnerId(getOwnerId());
  }

  function getFleet(create = true) {
    const currentOwner = ownerId();
    if (!state.shipFleets || typeof state.shipFleets !== 'object' || Array.isArray(state.shipFleets)) {
      state.shipFleets = {};
    }
    let fleet = state.shipFleets[currentOwner];
    if (!fleet && create) {
      fleet = { version: SHIP_FLEET_VERSION, selectedShipId: 'aurora-7', ships: [] };
      state.shipFleets[currentOwner] = fleet;
    }
    if (!fleet) return null;

    if (!Array.isArray(fleet.ships)) fleet.ships = [];
    const normalized = fleet.ships
      .map(ship => normalizeShip(ship, currentOwner))
      .filter(Boolean);
    if (!normalized.some(ship => ship.id === 'aurora-7')) normalized.unshift(createAuroraRecord(currentOwner));
    fleet.ships = normalized;
    fleet.version = SHIP_FLEET_VERSION;
    if (!fleet.ships.some(ship => ship.id === fleet.selectedShipId && ship.selectable)) {
      fleet.selectedShipId = 'aurora-7';
    }
    const selected = fleet.ships.find(ship => ship.id === fleet.selectedShipId);
    state.selectedShipId = fleet.selectedShipId;
    state.shipOwnerId = currentOwner;
    state.ship = selected?.name || 'Aurora-7';
    return fleet;
  }

  function commit() {
    const snapshot = getSnapshot();
    persist();
    return snapshot;
  }

  function getSnapshot() {
    const fleet = getFleet();
    return clone({
      ownerId: ownerId(),
      selectedShipId: fleet.selectedShipId,
      ships: fleet.ships,
      selectedShip: fleet.ships.find(ship => ship.id === fleet.selectedShipId) || null
    });
  }

  function selectShip(shipId) {
    const fleet = getFleet();
    const ship = fleet.ships.find(item => item.id === shipId);
    if (!ship || ship.ownerId !== ownerId() || !ship.selectable) return { ok: false, reason: 'ship-not-owned' };
    fleet.selectedShipId = ship.id;
    commit();
    return { ok: true, ship: clone(ship) };
  }

  function createShip({ name, classId = 'scout', seed = 1, select = true } = {}) {
    const fleet = getFleet();
    const safeClass = SHIP_CLASSES.has(classId) ? classId : 'scout';
    const nextNumber = fleet.ships.reduce((max, ship) => {
      const match = ship.id.match(/^owned-ship-(\d+)$/);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0) + 1;
    const ship = {
      id: 'owned-ship-' + nextNumber,
      runtimeId: createRuntimeId(ownerId(), 'owned-ship-' + nextNumber),
      name: String(name || ('Nave ' + nextNumber)).trim().slice(0, 32) || ('Nave ' + nextNumber),
      classId: safeClass,
      kind: 'procedural',
      ownerId: ownerId(),
      captainId: ownerId(),
      selectable: true,
      editable: true,
      seed: Number.isFinite(Number(seed)) ? (Number(seed) >>> 0) : nextNumber,
      design: {},
      status: 'operational'
    };
    fleet.ships.push(ship);
    if (select) fleet.selectedShipId = ship.id;
    commit();
    return { ok: true, ship: clone(ship) };
  }

  function updateShip(shipId, changes = {}) {
    const fleet = getFleet();
    const ship = fleet.ships.find(item => item.id === shipId);
    if (!ship || ship.ownerId !== ownerId()) return { ok: false, reason: 'ship-not-owned' };
    if (!ship.editable) return { ok: false, reason: 'editing-locked' };
    if (typeof changes.name === 'string') {
      const name = changes.name.trim().slice(0, 32);
      if (name) ship.name = name;
    }
    if (SHIP_CLASSES.has(changes.classId)) ship.classId = changes.classId;
    if (Number.isFinite(Number(changes.seed))) ship.seed = Number(changes.seed) >>> 0;
    if (changes.design && typeof changes.design === 'object' && !Array.isArray(changes.design)) {
      ship.design = { ...ship.design, ...clone(changes.design) };
    }
    commit();
    return { ok: true, ship: clone(ship) };
  }

  function setEditingUnlocked(shipId, unlocked) {
    const fleet = getFleet();
    const ship = fleet.ships.find(item => item.id === shipId);
    if (!ship || ship.ownerId !== ownerId()) return { ok: false, reason: 'ship-not-owned' };
    if (ship.id !== 'aurora-7') return { ok: false, reason: 'not-a-historical-ship' };
    ship.editable = Boolean(unlocked);
    commit();
    return { ok: true, editable: ship.editable };
  }

  function setShipStatus(shipId, status) {
    const allowed = new Set(['operational', 'damaged', 'maintenance', 'stored']);
    const fleet = getFleet();
    const ship = fleet.ships.find(item => item.id === shipId);
    if (!ship || ship.ownerId !== ownerId()) return { ok: false, reason: 'ship-not-owned' };
    if (!allowed.has(status)) return { ok: false, reason: 'invalid-status' };
    ship.status = status;
    commit();
    return { ok: true, status };
  }

  return Object.freeze({
    getSnapshot,
    selectShip,
    createShip,
    updateShip,
    setEditingUnlocked,
    setShipStatus
  });
}

export { SHIP_FLEET_VERSION };
