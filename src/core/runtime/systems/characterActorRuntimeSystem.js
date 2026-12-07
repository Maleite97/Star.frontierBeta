/**
 * Owns the lifecycle boundary between a selected character profile and its
 * gameplay actor. Actor construction remains injected so the Runtime does not
 * depend on Three.js or duplicate character/AI cores.
 */
export function createCharacterActorRuntimeSystem({
  manager,
  resolveActor,
  captureSession = actor => actor?.captureSession?.() ?? null,
  restoreSession = (actor, session) => actor?.restoreSession?.(session),
  onActivate = () => {},
  onDeactivate = () => {},
  onDispose = () => {},
  documentRef = globalThis.document
} = {}) {
  if (!manager || typeof manager.getActive !== 'function' ||
      typeof manager.update !== 'function' || typeof resolveActor !== 'function') {
    throw new TypeError('O Runtime de atores precisa do gerenciador e de um resolvedor de atores.');
  }

  let activeProfile = null;
  let activeActor = null;
  let initialized = false;
  let transitioning = false;

  function persistSession(profile, actor) {
    if (!profile || !actor) return null;
    const session = captureSession(actor, profile);
    if (session == null) return null;
    const current = manager.get(profile.id) || profile;
    const data = current.data && typeof current.data === 'object' ? current.data : {};
    manager.update(profile.id, { data: { ...data, session } });
    return session;
  }

  function activate(profile) {
    if (!profile || typeof profile.id !== 'string' || transitioning) return false;
    if (activeProfile?.id === profile.id && activeActor) return true;

    const nextActor = resolveActor(profile);
    if (!nextActor) return false;

    transitioning = true;
    try {
      const previousProfile = activeProfile;
      const previousActor = activeActor;
      if (previousProfile && previousActor) {
        persistSession(previousProfile, previousActor);
        onDeactivate(previousActor, previousProfile, profile);
      }

      const currentProfile = manager.get(profile.id) || profile;
      restoreSession(nextActor, currentProfile.data?.session ?? null, currentProfile);
      activeProfile = currentProfile;
      activeActor = nextActor;
      onActivate(nextActor, currentProfile, previousActor, previousProfile);
      return true;
    } finally {
      transitioning = false;
    }
  }

  function handleSelection(event) {
    const profile = event?.detail?.profile;
    if (profile && !activate(profile)) event.preventDefault?.();
  }

  function shutdown() {
    if (!initialized) return;
    persistSession(activeProfile, activeActor);
    if (activeActor && activeProfile) onDeactivate(activeActor, activeProfile, null);
    documentRef?.removeEventListener?.('starfrontier:character-selected', handleSelection);
    activeProfile = null;
    activeActor = null;
    initialized = false;
    transitioning = false;
  }

  function dispose() {
    if (!initialized) return;
    shutdown();
    onDispose();
  }

  return {
    priority: 25,
    initialize() {
      if (initialized) return false;
      initialized = true;
      documentRef?.addEventListener?.('starfrontier:character-selected', handleSelection);
      const profile = manager.getActive();
      if (profile) activate(profile);
      return Boolean(activeActor);
    },
    activate,
    getActiveProfile() {
      return activeProfile ? { ...activeProfile } : null;
    },
    getActiveActor() {
      return activeActor;
    },
    captureActiveSession() {
      return persistSession(activeProfile, activeActor);
    },
    shutdown,
    dispose
  };
}
