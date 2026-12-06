function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function clean(value, maxLength = 180) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function uniqueIds(values) {
  return [...new Set((Array.isArray(values) ? values : [])
    .filter(value => typeof value === 'string' && value.trim())
    .map(value => value.trim()))];
}

function normalizePermissions(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    controlAnyCharacter: source.controlAnyCharacter === true,
    manageAccount: source.manageAccount === true
  };
}

function normalizePlayer(raw, now) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = clean(raw.id);
  if (!id) return null;
  const ownedCharacterIds = uniqueIds(raw.ownedCharacterIds);
  const controllableCharacterIds = uniqueIds([
    ...ownedCharacterIds,
    ...(Array.isArray(raw.controllableCharacterIds) ? raw.controllableCharacterIds : [])
  ]);
  const activeCharacterId = clean(raw.activeCharacterId) || null;
  return {
    id,
    kind: raw.kind === 'authenticated' ? 'authenticated' : 'guest',
    accountId: clean(raw.accountId) || null,
    displayName: clean(raw.displayName, 48) || 'Explorador',
    status: raw.status === 'online' ? 'online' : 'offline',
    sessionId: clean(raw.sessionId) || null,
    ownedCharacterIds,
    controllableCharacterIds,
    activeCharacterId: activeCharacterId && controllableCharacterIds.includes(activeCharacterId)
      ? activeCharacterId
      : controllableCharacterIds[0] || null,
    permissions: normalizePermissions(raw.permissions),
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now
  };
}

/**
 * Player identity and session registry. Players own or receive permission to
 * control character profiles, but never become those characters or their actors.
 * Credentials, passwords and bearer tokens are intentionally not accepted.
 */
export function createPlayerManager({
  players = [],
  persist = () => {},
  hasCharacter = () => true,
  now = () => new Date().toISOString()
} = {}) {
  if (typeof persist !== 'function' || typeof hasCharacter !== 'function') {
    throw new TypeError('Persistência e validação de personagens precisam ser funções.');
  }

  const registry = new Map();
  for (const raw of players) {
    const player = normalizePlayer(raw, now());
    if (player && !registry.has(player.id)) {
      player.status = 'offline';
      player.sessionId = null;
      registry.set(player.id, player);
    }
  }

  // Persisted player records never restore an authenticated/local session as online.
  let activeId = null;

  function snapshot() {
    return {
      activePlayerId: activeId,
      players: [...registry.values()].map(clone)
    };
  }

  function commit() {
    const value = snapshot();
    persist(clone(value));
    return value;
  }

  function get(id) {
    const player = registry.get(clean(id));
    return player ? clone(player) : null;
  }

  function list() {
    return [...registry.values()].map(clone);
  }

  function findByAccount(accountId) {
    const normalized = clean(accountId);
    if (!normalized) return null;
    const player = [...registry.values()].find(item =>
      item.kind === 'authenticated' && item.accountId === normalized
    );
    return player ? clone(player) : null;
  }

  function createGuestPlayer({
    id = 'player-local',
    displayName = 'Explorador',
    sessionId = 'local-session'
  } = {}) {
    const playerId = clean(id);
    const session = clean(sessionId);
    if (!playerId || !session || registry.has(playerId)) {
      return { accepted: false, reason: 'duplicate-or-invalid-player' };
    }
    const player = normalizePlayer({
      id: playerId,
      kind: 'guest',
      displayName,
      status: 'online',
      sessionId: session
    }, now());
    registry.set(playerId, player);
    if (!activeId) activeId = playerId;
    commit();
    return { accepted: true, player: get(playerId) };
  }

  function openGuestSession({
    id = 'player-local',
    displayName = 'Explorador',
    sessionId = 'local-session'
  } = {}) {
    const playerId = clean(id);
    const session = clean(sessionId);
    if (!playerId || !session) return { accepted: false, reason: 'invalid-player-session' };
    const existing = registry.get(playerId);
    if (existing && existing.kind !== 'guest') {
      return { accepted: false, reason: 'player-kind-mismatch' };
    }
    const player = normalizePlayer({
      ...(existing || {}),
      id: playerId,
      kind: 'guest',
      displayName: clean(displayName, 48) || existing?.displayName || 'Explorador',
      status: 'online',
      sessionId: session
    }, now());
    registry.set(playerId, player);
    if (!activeId) activeId = playerId;
    commit();
    return { accepted: true, player: get(playerId) };
  }

  function registerAuthenticatedPlayer({
    userId,
    accountId = userId,
    sessionId,
    displayName,
    permissions,
    verified = false
  } = {}) {
    const account = clean(accountId);
    const session = clean(sessionId);
    if (verified !== true || !account || !session) {
      return { accepted: false, reason: 'verified-account-session-required' };
    }

    const id = 'player:' + account;
    const existing = registry.get(id);
    if (existing && (existing.kind !== 'authenticated' || existing.accountId !== account)) {
      return { accepted: false, reason: 'player-id-collision' };
    }
    const player = normalizePlayer({
      ...(existing || {}),
      id,
      kind: 'authenticated',
      accountId: account,
      displayName: clean(displayName, 48) || existing?.displayName || 'Explorador',
      status: 'online',
      sessionId: session,
      permissions: permissions || existing?.permissions || {}
    }, now());
    registry.set(id, player);
    activeId = id;
    commit();
    return { accepted: true, player: get(id) };
  }

  function attachCharacter(playerId, characterId, { ownership = 'control' } = {}) {
    const player = registry.get(clean(playerId));
    const character = clean(characterId);
    if (!player || !character || !hasCharacter(character)) {
      return { accepted: false, reason: 'player-or-character-not-found' };
    }
    if (ownership !== 'owned' && ownership !== 'control') {
      return { accepted: false, reason: 'invalid-character-access' };
    }

    if (ownership === 'owned') {
      const owner = [...registry.values()].find(item =>
        item.id !== player.id && item.ownedCharacterIds.includes(character)
      );
      if (owner) return { accepted: false, reason: 'character-owned-by-another-player' };
      if (!player.ownedCharacterIds.includes(character)) player.ownedCharacterIds.push(character);
    }
    if (!player.controllableCharacterIds.includes(character)) {
      player.controllableCharacterIds.push(character);
    }
    if (!player.activeCharacterId) player.activeCharacterId = character;
    player.updatedAt = now();
    commit();
    return { accepted: true, player: get(player.id) };
  }

  function revokeCharacterAccess(playerId, characterId) {
    const player = registry.get(clean(playerId));
    const character = clean(characterId);
    if (!player || !character) return { accepted: false, reason: 'player-or-character-not-found' };
    if (player.ownedCharacterIds.includes(character)) {
      return { accepted: false, reason: 'cannot-revoke-owned-character' };
    }
    player.controllableCharacterIds = player.controllableCharacterIds.filter(id => id !== character);
    if (player.activeCharacterId === character) {
      player.activeCharacterId = player.controllableCharacterIds[0] || null;
    }
    player.updatedAt = now();
    commit();
    return { accepted: true, player: get(player.id) };
  }

  function selectCharacter(playerId, characterId) {
    const player = registry.get(clean(playerId));
    const character = clean(characterId);
    if (!player || player.status !== 'online') return { accepted: false, reason: 'online-player-not-found' };
    if (!player.controllableCharacterIds.includes(character) || !hasCharacter(character)) {
      return { accepted: false, reason: 'character-control-not-authorized' };
    }
    if (player.activeCharacterId === character) {
      return { accepted: true, changed: false, player: get(player.id) };
    }
    player.activeCharacterId = character;
    player.updatedAt = now();
    commit();
    return { accepted: true, changed: true, player: get(player.id) };
  }

  function setActivePlayer(playerId) {
    const player = registry.get(clean(playerId));
    if (!player || player.status !== 'online') {
      return { accepted: false, reason: 'online-player-not-found' };
    }
    activeId = player.id;
    commit();
    return { accepted: true, player: get(activeId) };
  }

  function endSession(playerId, sessionId = null) {
    const player = registry.get(clean(playerId));
    if (!player) return { accepted: false, reason: 'player-not-found' };
    const suppliedSession = clean(sessionId);
    if (!suppliedSession) return { accepted: false, reason: 'session-id-required' };
    if (player.sessionId !== suppliedSession) {
      return { accepted: false, reason: 'session-mismatch' };
    }
    player.status = 'offline';
    player.sessionId = null;
    player.updatedAt = now();
    if (activeId === player.id) activeId = null;
    commit();
    return { accepted: true, player: get(player.id) };
  }

  function canControl(playerId, characterId) {
    const player = registry.get(clean(playerId));
    const character = clean(characterId);
    return Boolean(player && player.status === 'online' &&
      player.controllableCharacterIds.includes(character) && hasCharacter(character));
  }

  function restore(value = {}) {
    const restored = new Map();
    for (const raw of (Array.isArray(value.players) ? value.players : [])) {
      const player = normalizePlayer(raw, now());
      if (player && !restored.has(player.id)) {
        player.status = 'offline';
        player.sessionId = null;
        restored.set(player.id, player);
      }
    }
    registry.clear();
    for (const [id, player] of restored) registry.set(id, player);
    activeId = null;
    commit();
    return true;
  }

  return Object.freeze({
    createGuestPlayer,
    openGuestSession,
    registerAuthenticatedPlayer,
    attachCharacter,
    revokeCharacterAccess,
    selectCharacter,
    setActivePlayer,
    endSession,
    canControl,
    findByAccount,
    get,
    list,
    snapshot,
    restore,
    getActive: () => get(activeId),
    getActiveId: () => activeId
  });
}
