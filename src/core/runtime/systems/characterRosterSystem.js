export function createCharacterRosterRuntimeSystem({
  manager,
  documentRef = globalThis.document,
  onProfileChange = () => {}
} = {}) {
  if (!manager || typeof manager.getActive !== 'function' || typeof manager.select !== 'function') {
    throw new TypeError('O gerenciador de personagens não foi fornecido ao Runtime.');
  }

  let activeProfile = null;
  let initialized = false;

  function publish(profile) {
    if (!profile || typeof profile.id !== 'string') return false;
    activeProfile = profile;
    onProfileChange(profile);
    return true;
  }

  function handleSelection(event) {
    const profile = event?.detail?.profile;
    if (publish(profile)) return;
    publish(manager.getActive());
  }

  function shutdown() {
    if (!initialized) return false;
    documentRef?.removeEventListener?.('starfrontier:character-selected', handleSelection);
    initialized = false;
    activeProfile = null;
    return true;
  }

  return {
    priority: 8,
    initialize() {
      if (initialized) return false;
      initialized = true;
      publish(manager.getActive());
      documentRef?.addEventListener?.('starfrontier:character-selected', handleSelection);
      return true;
    },
    getActiveProfile() {
      return activeProfile ? { ...activeProfile } : null;
    },
    shutdown,
    dispose: shutdown
  };
}
