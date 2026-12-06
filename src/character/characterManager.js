const DEFAULT_PROFILE = Object.freeze({
  kind: 'player',
  name: 'Explorador',
  createdAt: null,
  updatedAt: null,
  data: {}
});

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function normalizeProfile(profile, now) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
  const id = String(profile.id || '').trim();
  const name = String(profile.name || '').trim();
  if (!id || !name) return null;
  return {
    ...DEFAULT_PROFILE,
    ...profile,
    id,
    name,
    kind: profile.kind === 'companion' ? 'companion' : 'player',
    createdAt: profile.createdAt || now,
    updatedAt: profile.updatedAt || now,
    data: profile.data && typeof profile.data === 'object' && !Array.isArray(profile.data)
      ? clone(profile.data)
      : {}
  };
}

/**
 * Persistent roster/identity registry. It deliberately does not create models,
 * cameras, controls or physics; those belong to the active gameplay runtime.
 */
export function createCharacterManager({
  profiles = [],
  activeCharacterId = null,
  persist = () => {},
  onActiveCharacterChange = () => {},
  onRosterChange = () => {},
  now = () => new Date().toISOString(),
  createId = () => `character-${Date.now().toString(36)}`
} = {}) {
  if (typeof persist !== 'function' || typeof onActiveCharacterChange !== 'function' ||
      typeof onRosterChange !== 'function') {
    throw new TypeError('Callbacks de persistência, ativação e roster precisam ser funções.');
  }

  const registry = new Map();
  for (const raw of profiles) {
    const profile = normalizeProfile(raw, now());
    if (profile && !registry.has(profile.id)) registry.set(profile.id, profile);
  }

  if (registry.size === 0) {
    const legacy = normalizeProfile({
      id: 'player-primary',
      ...DEFAULT_PROFILE,
      kind: 'player',
      name: 'Explorador'
    }, now());
    registry.set(legacy.id, legacy);
  }

  let activeId = registry.has(activeCharacterId) ? activeCharacterId : registry.keys().next().value;

  function snapshot() {
    return {
      activeCharacterId: activeId,
      profiles: [...registry.values()].map(profile => clone(profile))
    };
  }

  function commit() {
    const value = snapshot();
    persist(value);
    onRosterChange(clone(value));
    return value;
  }

  function get(id) {
    const profile = registry.get(String(id || ''));
    return profile ? clone(profile) : null;
  }

  function list() {
    return [...registry.values()].map(profile => clone(profile));
  }

  function create({ id, name, kind = 'player', data = {} } = {}) {
    const profileId = String(id || createId()).trim();
    if (!profileId || registry.has(profileId)) {
      return { accepted: false, reason: 'duplicate-or-invalid-id' };
    }
    const profile = normalizeProfile({
      id: profileId,
      name,
      kind,
      data,
      createdAt: now(),
      updatedAt: now()
    }, now());
    if (!profile) return { accepted: false, reason: 'invalid-profile' };
    registry.set(profileId, profile);
    commit();
    return { accepted: true, profile: clone(profile) };
  }

  function update(id, changes = {}) {
    const current = registry.get(String(id || ''));
    if (!current || !changes || typeof changes !== 'object' || Array.isArray(changes)) {
      return { accepted: false, reason: 'profile-not-found-or-invalid-update' };
    }
    const next = normalizeProfile({
      ...current,
      ...changes,
      id: current.id,
      createdAt: current.createdAt,
      updatedAt: now()
    }, now());
    if (!next) return { accepted: false, reason: 'invalid-profile' };
    registry.set(current.id, next);
    commit();
    return { accepted: true, profile: clone(next) };
  }

  function select(id) {
    const next = String(id || '');
    if (!registry.has(next)) return { accepted: false, reason: 'profile-not-found' };
    if (next === activeId) return { accepted: true, changed: false, profile: get(next) };
    const previous = get(activeId);
    const target = get(next);
    const activationResult = onActiveCharacterChange(target, previous);
    if (activationResult === false) {
      return { accepted: false, reason: 'activation-failed', profile: previous };
    }
    activeId = next;
    commit();
    return { accepted: true, changed: true, profile: get(next) };
  }

  function remove(id) {
    const key = String(id || '');
    if (!registry.has(key)) return { accepted: false, reason: 'profile-not-found' };
    if (registry.size <= 1) return { accepted: false, reason: 'last-character' };
    if (key === activeId) return { accepted: false, reason: 'cannot-remove-active-character' };
    registry.delete(key);
    commit();
    return { accepted: true };
  }

  function restore(snapshot = {}) {
    const restored = new Map();
    for (const raw of (Array.isArray(snapshot.profiles) ? snapshot.profiles : [])) {
      const profile = normalizeProfile(raw, now());
      if (profile && !restored.has(profile.id)) restored.set(profile.id, profile);
    }
    if (restored.size === 0) return false;
    registry.clear();
    for (const [id, profile] of restored) registry.set(id, profile);
    activeId = registry.has(snapshot.activeCharacterId)
      ? snapshot.activeCharacterId
      : registry.keys().next().value;
    onRosterChange({
      activeCharacterId: activeId,
      profiles: [...registry.values()].map(profile => clone(profile))
    });
    return true;
  }

  return Object.freeze({
    create, update, select, remove, get, list, snapshot, restore,
    getActive: () => get(activeId),
    getActiveId: () => activeId
  });
}
