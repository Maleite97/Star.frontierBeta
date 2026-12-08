/**
 * Gerenciador independente do ciclo de vida dos personagens físicos.
 *
 * O CharacterManager continua dono dos perfis/identidades. Este módulo é dono
 * da preparação do ator, ativação, troca, persistência da sessão e shutdown.
 * A construção concreta do ator permanece injetada pelo jogo.
 */
export function createCharacterRuntimeManager({
  manager,
  resolveActor,
  prepareActor = (actor) => {
    actor?.initialize?.();
    const snapshot = actor?.core?.snapshot?.() ?? actor?.getSnapshot?.();
    return snapshot?.initialized === false ? false : true;
  },
  captureSession = actor => actor?.captureSession?.() ?? null,
  restoreSession = (actor, session) => actor?.restoreSession?.(session),
  onActivate = () => {},
  onDeactivate = () => {},
  onDispose = () => {},
  onError = () => {},
  documentRef = globalThis.document
} = {}) {
  if (!manager || typeof manager.getActive !== 'function' ||
      typeof manager.update !== 'function' || typeof resolveActor !== 'function' ||
      typeof prepareActor !== 'function') {
    throw new TypeError('O Character Runtime Manager precisa do registro de perfis e de um resolvedor/preparador de atores.');
  }

  let activeProfile = null;
  let activeActor = null;
  let initialized = false;
  let transitioning = false;
  let disposed = false;
  let lastError = null;

  function reportError(error) {
    lastError = error instanceof Error ? error : new Error(String(error));
    try { onError(lastError); } catch { /* Diagnóstico não interrompe o Runtime. */ }
    return lastError;
  }

  function persistSession(profile, actor) {
    if (!profile || !actor) return null;
    const session = captureSession(actor, profile);
    if (session == null) return null;
    const current = manager.get?.(profile.id) || profile;
    const data = current.data && typeof current.data === 'object' ? current.data : {};
    const result = manager.update(profile.id, { data: { ...data, session } });
    if (result?.accepted === false) {
      throw new Error('Não foi possível persistir a sessão do personagem ' + profile.id + '.');
    }
    return session;
  }

  const preparedActors = new Map();

  function resolveAndPrepare(profile) {
    const existing = preparedActors.get(profile.id);
    if (existing) return existing;
    const actor = resolveActor(profile);
    if (!actor) return null;
    try {
      const prepared = prepareActor(actor, profile);
      if (prepared === false) {
        actor.dispose?.();
        return null;
      }
      preparedActors.set(profile.id, actor);
    } catch (error) {
      try { actor.dispose?.(); } catch (disposeError) { reportError(disposeError); }
      throw error;
    }
    const eventType = 'starfrontier:character-actor-prepared';
    const EventCtor = documentRef?.defaultView?.CustomEvent || globalThis.CustomEvent;
    if (typeof EventCtor === 'function' && typeof documentRef?.dispatchEvent === 'function') {
      documentRef.dispatchEvent(new EventCtor(eventType, { detail: { profileId: profile.id } }));
    } else {
      documentRef?.dispatch?.(eventType, { profileId: profile.id });
    }
    return actor;
  }

  function prepareInitialActors() {
    const profiles = typeof manager.list === 'function' ? manager.list() : [];
    const byId = new Map((Array.isArray(profiles) ? profiles : [])
      .filter(profile => profile && typeof profile.id === 'string')
      .map(profile => [profile.id, profile]));
    const activeProfile = manager.getActive?.();
    if (activeProfile?.id && !byId.has(activeProfile.id)) byId.set(activeProfile.id, activeProfile);

    const initialProfiles = ['player-primary', 'alexia-crew']
      .map(profileId => byId.get(profileId))
      .filter(Boolean);
    const preparedIds = [];

    for (const profile of initialProfiles) {
      const actor = profile.id === activeProfile?.id
        ? resolveAndPrepare(profile)
        : prepareProfile(profile);
      if (!actor) {
        throw new Error('Não foi possível preparar o corpo físico de ' + profile.id + ' no nascimento coordenado.');
      }
      preparedIds.push(profile.id);
    }

    if (preparedIds.includes('player-primary') && preparedIds.includes('alexia-crew')) {
      const eventType = 'starfrontier:characters-born';
      const detail = { profileIds: preparedIds };
      const EventCtor = documentRef?.defaultView?.CustomEvent || globalThis.CustomEvent;
      if (typeof EventCtor === 'function' && typeof documentRef?.dispatchEvent === 'function') {
        documentRef.dispatchEvent(new EventCtor(eventType, { detail }));
      } else {
        documentRef?.dispatch?.(eventType, detail);
      }
    }
    return preparedIds;
  }

  function prepareProfile(profileOrId) {
    const profile = typeof profileOrId === 'string'
      ? manager.get?.(profileOrId)
      : profileOrId;
    if (!profile || typeof profile.id !== 'string' || disposed) return null;
    const existing = preparedActors.get(profile.id);
    if (existing) return existing;
    try {
      const actor = resolveAndPrepare(profile);
      if (!actor) return null;
      const currentProfile = manager.get?.(profile.id) || profile;
      restoreSession(actor, currentProfile.data?.session ?? null, currentProfile);
      return actor;
    } catch (error) {
      reportError(error);
      return null;
    }
  }

  function activate(profile) {
    if (disposed || !profile || typeof profile.id !== 'string' || transitioning) return false;
    if (activeProfile?.id === profile.id && activeActor) return true;

    transitioning = true;
    let nextActor = null;
    try {
      nextActor = resolveAndPrepare(profile);
      if (!nextActor) return false;

      const currentProfile = manager.get(profile.id) || profile;
      restoreSession(nextActor, currentProfile.data?.session ?? null, currentProfile);

      const previousProfile = activeProfile;
      const previousActor = activeActor;
      if (previousProfile && previousActor) {
        persistSession(previousProfile, previousActor);
        onDeactivate(previousActor, previousProfile, currentProfile);
      }

      onActivate(nextActor, currentProfile, previousActor, previousProfile);
      activeProfile = currentProfile;
      activeActor = nextActor;
      lastError = null;
      return true;
    } catch (error) {
      reportError(error);
      if (activeActor && activeProfile) {
        try { onActivate(activeActor, activeProfile, nextActor, profile); } catch (rollbackError) {
          reportError(new AggregateError([lastError, rollbackError], 'Falha ao ativar o personagem e restaurar o ator anterior.'));
        }
      }
      return false;
    } finally {
      transitioning = false;
    }
  }

  function handleSelection(event) {
    const profile = event?.detail?.profile;
    if (!profile) return;
    if (!activate(profile)) event.preventDefault?.();
  }

  function shutdown() {
    if (!initialized) return false;
    try {
      persistSession(activeProfile, activeActor);
      if (activeActor && activeProfile) onDeactivate(activeActor, activeProfile, null);
    } catch (error) {
      reportError(error);
    } finally {
      documentRef?.removeEventListener?.('starfrontier:character-selected', handleSelection);
      activeProfile = null;
      activeActor = null;
      initialized = false;
      transitioning = false;
    }
    return true;
  }

  return {
    priority: 25,
    initialize() {
      if (disposed) throw new Error('O Character Runtime Manager já foi descartado.');
      if (initialized) return false;
      initialized = true;
      documentRef?.addEventListener?.('starfrontier:character-selected', handleSelection);
      try {
        prepareInitialActors();
        const profile = manager.getActive();
        if (profile && !activate(profile)) {
          throw lastError || new Error('O personagem selecionado não ficou pronto para iniciar a gameplay.');
        }
        return true;
      } catch (error) {
        shutdown();
        throw error;
      }
    },
    activate,
    prepareProfile,
    getPreparedActor(profileId) {
      return preparedActors.get(String(profileId)) || null;
    },
    setPreparedActorTransform(profileId, transform = {}) {
      const actor = preparedActors.get(String(profileId));
      const position = actor?.group?.position;
      if (!position) return { accepted: false, reason: 'actor-not-prepared' };
      const next = transform.position;
      if (next && ['x', 'y', 'z'].every(axis => Number.isFinite(next[axis]))) {
        if (typeof position.set === 'function') position.set(next.x, next.y, next.z);
        else {
          position.x = next.x; position.y = next.y; position.z = next.z;
        }
      }
      if (Number.isFinite(transform.rotationY) && actor.group.rotation) {
        actor.group.rotation.y = transform.rotationY;
      }
      if (transform.movement && actor.core?.setMovement) {
        actor.core.setMovement(
          Number(transform.movement.x) || 0,
          Number(transform.movement.y) || 0
        );
      }
      return { accepted: true, actor };
    },
    updatePreparedActor(profileId, deltaSeconds, environment = {}) {
      const actor = preparedActors.get(String(profileId));
      if (!actor || typeof actor.update !== 'function') {
        return { accepted: false, reason: 'actor-not-prepared' };
      }
      actor.update(Math.max(0, Number(deltaSeconds) || 0), environment);
      return { accepted: true };
    },
    setPreparedActorMovement(profileId, x = 0, y = 0) {
      const actor = preparedActors.get(String(profileId));
      if (!actor?.core || typeof actor.core.setMovement !== 'function') {
        return { accepted: false, reason: 'actor-not-prepared' };
      }
      actor.core.setMovement(Number(x) || 0, Number(y) || 0);
      return { accepted: true };
    },
    getActiveProfile() {
      return activeProfile ? { ...activeProfile } : null;
    },
    getActiveActor() {
      return activeActor;
    },
    getSnapshot() {
      return {
        status: disposed ? 'disposed' : initialized ? (transitioning ? 'switching' : activeActor ? 'ready' : 'waiting') : 'stopped',
        activeProfileId: activeProfile?.id || null,
        actorReady: Boolean(activeActor),
        lastError: lastError?.message || null
      };
    },
    captureActiveSession() {
      return persistSession(activeProfile, activeActor);
    },
    shutdown,
    dispose() {
      if (disposed) return false;
      shutdown();
      for (const actor of preparedActors.values()) {
        try { actor?.dispose?.(); } catch (error) { reportError(error); }
      }
      preparedActors.clear();
      try { onDispose(); } catch (error) { reportError(error); }
      disposed = true;
      return true;
    }
  };
}
