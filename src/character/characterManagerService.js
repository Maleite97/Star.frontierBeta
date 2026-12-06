import { state } from '../core/state.js';
import { saveState } from '../core/storage.js';
import { createCharacterManager } from './characterManager.js';
import { createPlayerManager } from './playerManager.js';

let sharedManager = null;
let sharedPlayerManager = null;

const MAX_PROFILE_ID = 'player-primary';
const MAX_PROFILE_NAME = 'Max';

function createMaxProfile() {
  return {
    id: MAX_PROFILE_ID,
    kind: 'player',
    name: MAX_PROFILE_NAME,
    data: {
      identity: 'max-character',
      coreId: 'max-character-core',
      coreType: 'character',
      runtimeRole: 'player-character',
      memoryOwnerId: 'max-character-core'
    }
  };
}

function normalizeMaxProfile(profile) {
  const current = profile && typeof profile === 'object' ? profile : createMaxProfile();
  const data = current.data && typeof current.data === 'object' && !Array.isArray(current.data)
    ? current.data
    : {};
  return {
    ...current,
    id: MAX_PROFILE_ID,
    kind: 'player',
    name: MAX_PROFILE_NAME,
    data: {
      ...data,
      identity: 'max-character',
      coreId: 'max-character-core',
      coreType: 'character',
      runtimeRole: 'player-character',
      memoryOwnerId: 'max-character-core'
    }
  };
}

function dispatchCharacterSelection(profile, previous) {
  const documentRef = globalThis.document;
  if (documentRef && typeof globalThis.CustomEvent === 'function') {
    const event = new globalThis.CustomEvent('starfrontier:character-selected', {
      detail: { profile, previous },
      cancelable: true
    });
    if (!documentRef.dispatchEvent(event)) return false;
  }

  const player = sharedPlayerManager?.getActive?.();
  if (!player) return true;

  let allowed = sharedPlayerManager.canControl(player.id, profile.id);
  if (!allowed && (player.kind === 'guest' || player.permissions?.controlAnyCharacter === true)) {
    const granted = sharedPlayerManager.attachCharacter(player.id, profile.id, { ownership: 'control' });
    allowed = Boolean(granted?.accepted) && sharedPlayerManager.canControl(player.id, profile.id);
  }
  if (!allowed) return false;

  return sharedPlayerManager.selectCharacter(player.id, profile.id).accepted;
}

function dispatchRosterChange(snapshot) {
  const documentRef = globalThis.document;
  if (!documentRef || typeof globalThis.CustomEvent !== 'function') return;
  documentRef.dispatchEvent(new globalThis.CustomEvent('starfrontier:character-roster-updated', {
    detail: { snapshot }
  }));
}

/**
 * Lazily constructed so the legacy save is loaded before the roster is hydrated.
 * Max and Alexia keep stable, independent identities in the same character roster.
 */
function ensurePlayerManager(characterManager) {
  if (sharedPlayerManager) return sharedPlayerManager;

  sharedPlayerManager = createPlayerManager({
    players: Array.isArray(state.playerProfiles) ? state.playerProfiles : [],
    hasCharacter: characterId => Boolean(characterManager.get(characterId)),
    persist(snapshot) {
      state.playerProfiles = snapshot.players;
      state.activePlayerId = snapshot.activePlayerId;
      saveState();
    }
  });

  const guest = sharedPlayerManager.openGuestSession({
    id: 'player-local',
    displayName: 'Explorador local',
    sessionId: 'local-session-' + Date.now().toString(36)
  });
  if (guest.accepted && !sharedPlayerManager.canControl('player-local', MAX_PROFILE_ID)) {
    sharedPlayerManager.attachCharacter('player-local', MAX_PROFILE_ID, { ownership: 'control' });
  }
  return sharedPlayerManager;
}

export function getPlayerManager() {
  return ensurePlayerManager(getCharacterManager());
}

export function getCharacterManager() {
  if (sharedManager) return sharedManager;

  const initialProfiles = Array.isArray(state.characterProfiles)
    ? [...state.characterProfiles]
    : [];
  let migrated = false;
  const maxIndex = initialProfiles.findIndex(profile => profile?.id === MAX_PROFILE_ID);
  if (maxIndex >= 0) {
    const previous = JSON.stringify(initialProfiles[maxIndex]);
    initialProfiles[maxIndex] = normalizeMaxProfile(initialProfiles[maxIndex]);
    migrated ||= previous !== JSON.stringify(initialProfiles[maxIndex]);
  } else {
    initialProfiles.unshift(createMaxProfile());
    migrated = true;
  }

  if (!initialProfiles.some(profile => profile?.id === 'alexia-crew')) {
    migrated = true;
    initialProfiles.push({
      id: 'alexia-crew',
      kind: 'companion',
      name: 'Alexia',
      data: {
        identity: 'alexia-ai',
        runtimeRole: 'shipboard-ai',
        appearance: { gender: 'female', clothingColor: 0x2f7188, hairColor: 0x202b35 }
      }
    });
  }

  const requestedActiveId = state.activeCharacterId;
  const activeCharacterId = initialProfiles.some(profile => profile?.id === requestedActiveId)
    ? requestedActiveId
    : MAX_PROFILE_ID;

  sharedManager = createCharacterManager({
    profiles: initialProfiles,
    activeCharacterId,
    persist(snapshot) {
      state.characterProfiles = snapshot.profiles;
      state.activeCharacterId = snapshot.activeCharacterId;
      state.character = snapshot.profiles.find(profile => profile.id === snapshot.activeCharacterId)?.name || MAX_PROFILE_NAME;
      saveState();
    },
    onActiveCharacterChange: dispatchCharacterSelection,
    onRosterChange: dispatchRosterChange
  });

  const initialSnapshot = sharedManager.snapshot();
  state.characterProfiles = initialSnapshot.profiles;
  state.activeCharacterId = initialSnapshot.activeCharacterId;
  state.character = sharedManager.getActive()?.name || MAX_PROFILE_NAME;
  if (migrated) saveState();
  ensurePlayerManager(sharedManager);
  return sharedManager;
}
