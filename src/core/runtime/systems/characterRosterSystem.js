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

  return {
    priority: 8,
    initialize() {
      if (initialized) return;
      initialized = true;
      publish(manager.getActive());
      documentRef?.addEventListener?.('starfrontier:character-selected', handleSelection);
    },
    getActiveProfile() {
      return activeProfile ? { ...activeProfile } : null;
    },
    dispose() {
      if (!initialized) return;
      documentRef?.removeEventListener?.('starfrontier:character-selected', handleSelection);
      initialized = false;
      activeProfile = null;
    }
  };
}
