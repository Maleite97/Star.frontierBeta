import * as THREE from 'three';

const POSITRONIC_MEMORY_BRANCHES = Object.freeze([
  'reasoning', 'perception', 'learning', 'planning', 'navigation',
  'engineering', 'communication', 'mobility', 'diagnostics', 'security', 'interaction'
]);

const LEGACY_ENTITY_IDS = Object.freeze({
  'player-primary': 'character:player',
  'alexia-crew': 'character:alexia'
});

function identityFor(profile) {
  const data = profile?.data && typeof profile.data === 'object' ? profile.data : {};
  const coreId = String(data.coreId || data.identity || `character-core:${profile.id}`);
  const coreType = data.coreType === 'positronic' || data.runtimeRole === 'shipboard-ai' || data.identity === 'alexia-ai'
    ? 'positronic'
    : 'character';
  const memoryOwnerId = String(data.memoryOwnerId || coreId);
  const memoryBranchIds = Array.isArray(data.memoryBranchIds)
    ? data.memoryBranchIds.filter(value => typeof value === 'string')
    : coreType === 'positronic' ? [...POSITRONIC_MEMORY_BRANCHES] : [];
  return {
    entityId: LEGACY_ENTITY_IDS[profile.id] || `character:${profile.id}`,
    characterProfileId: profile.id,
    coreId,
    coreType,
    memoryOwnerId,
    memoryBranchIds
  };
}

function roundedPanel(context, x, y, width, height, radius) {
  if (typeof context.roundRect === 'function') {
    context.beginPath();
    context.roundRect(x, y, width, height, radius);
    return;
  }
  context.beginPath();
  context.moveTo(x + radius, y);
  context.lineTo(x + width - radius, y);
  context.quadraticCurveTo(x + width, y, x + width, y + radius);
  context.lineTo(x + width, y + height - radius);
  context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  context.lineTo(x + radius, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - radius);
  context.lineTo(x, y + radius);
  context.quadraticCurveTo(x, y, x + radius, y);
  context.closePath();
}

function drawNameplate(context, profile, identity) {
  context.clearRect(0, 0, 512, 128);
  roundedPanel(context, 8, 8, 496, 112, 16);
  context.fillStyle = 'rgba(3, 13, 27, 0.88)';
  context.fill();
  context.lineWidth = 3;
  context.strokeStyle = identity.coreType === 'positronic'
    ? 'rgba(93, 220, 255, 0.95)'
    : 'rgba(137, 190, 220, 0.78)';
  context.stroke();

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#f0fbff';
  context.font = '700 38px Arial, sans-serif';
  context.fillText(String(profile.name || 'ENTIDADE').slice(0, 28), 256, 48, 460);

  context.fillStyle = identity.coreType === 'positronic' ? '#76e5ff' : '#a9c7d8';
  context.font = '700 19px Arial, sans-serif';
  const role = identity.coreType === 'positronic'
    ? 'IA · NÚCLEO POSITRÔNICO'
    : profile.kind === 'companion' ? 'TRIPULANTE' : 'PERSONAGEM JOGÁVEL';
  context.fillText(role, 256, 88, 460);
}

/**
 * Synchronizes character profiles with the shared EntityManager and gives each
 * physical actor a world-space nameplate. Core and memory references remain
 * metadata; this registry never merges or owns their contents.
 */
export function createCharacterIdentityRuntimeSystem({
  entityManager,
  characterManager,
  getPreparedActor,
  three = THREE,
  documentRef = globalThis.document
} = {}) {
  if (!entityManager || typeof entityManager.get !== 'function' ||
      typeof entityManager.create !== 'function' || typeof entityManager.update !== 'function' ||
      typeof characterManager?.list !== 'function' || typeof getPreparedActor !== 'function') {
    throw new TypeError('O registro de identidade precisa dos gerenciadores de entidades e personagens.');
  }

  const nameplates = new Map();
  const registeredProfiles = new Map();
  let entityBindings = null;
  let initialized = false;

  function attachNameplate(profile, actor, identity) {
    const group = actor?.group;
    if (!group || typeof group.add !== 'function' || !three?.Sprite ||
        typeof documentRef?.createElement !== 'function') return null;

    let entry = nameplates.get(profile.id);
    if (!entry) {
      const canvas = documentRef.createElement('canvas');
      canvas.width = 512;
      canvas.height = 128;
      const context = canvas.getContext?.('2d');
      if (!context) return null;
      const texture = new three.CanvasTexture(canvas);
      texture.colorSpace = three.SRGBColorSpace;
      const material = new three.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: true,
        depthWrite: false
      });
      const sprite = new three.Sprite(material);
      sprite.name = 'character-nameplate:' + profile.id;
      sprite.position.set(0, 2.15, 0);
      sprite.scale.set(2.15, 0.54, 1);
      sprite.renderOrder = 10;
      sprite.frustumCulled = false;
      group.add(sprite);
      entry = { sprite, canvas, context, texture, material, group };
      nameplates.set(profile.id, entry);
    } else if (entry.group !== group) {
      entry.group.remove(entry.sprite);
      group.add(entry.sprite);
      entry.group = group;
    }

    drawNameplate(entry.context, profile, identity);
    entry.texture.needsUpdate = true;
    entry.sprite.userData.characterProfileId = profile.id;
    entry.sprite.userData.entityId = identity.entityId;
    entry.sprite.userData.coreId = identity.coreId;
    entry.sprite.userData.coreType = identity.coreType;
    return entry.sprite;
  }

  function syncProfile(profile, activeId = characterManager.getActiveId?.()) {
    if (!profile || typeof profile.id !== 'string' || !profile.id) return null;
    const identity = identityFor(profile);
    const actor = getPreparedActor(profile.id);
    const active = activeId === profile.id;
    const existing = entityManager.get(identity.entityId);
    const previousMetadata = existing?.metadata && typeof existing.metadata === 'object'
      ? existing.metadata
      : {};
    const hasSession = Boolean(profile.data?.session && typeof profile.data.session === 'object');
    const metadata = {
      ...previousMetadata,
      runtimeBinding: Boolean(actor?.group),
      objectKind: 'THREE.Object3D',
      characterProfileId: identity.characterProfileId,
      entityId: identity.entityId,
      core: { id: identity.coreId, type: identity.coreType },
      memory: {
        ownerId: identity.memoryOwnerId,
        scope: 'private',
        branchIds: identity.memoryBranchIds
      },
      session: {
        frame: hasSession ? (profile.data.session.inWorldFrame ? 'world' : 'ship') : 'uninitialized'
      }
    };
    const tags = [
      'actor',
      profile.kind === 'companion' ? 'crew' : 'player',
      identity.coreType === 'positronic' ? 'positronic-core' : 'character-core'
    ];
    const entityData = {
      type: 'character',
      name: profile.name,
      status: active ? 'active' : 'inactive',
      tags,
      metadata
    };
    const entity = existing
      ? entityManager.update(identity.entityId, entityData)
      : entityManager.create({ id: identity.entityId, ...entityData });
    registeredProfiles.set(profile.id, identity.entityId);

    if (actor?.group) {
      entityBindings?.bindObject?.(identity.entityId, actor.group);
      actor.group.userData ||= {};

      actor.group.userData.entityId = identity.entityId;
      actor.group.userData.characterIdentity = {
        ...identity,
        name: profile.name,
        kind: profile.kind
      };
      attachNameplate(profile, actor, identity);
    } else {
      entityBindings?.unbindObject?.(identity.entityId);
    }

    const locationId = hasSession
      ? (profile.data.session.inWorldFrame ? 'planet:earth' : 'ship:exploration')
      : 'ship:exploration';
    if (entityManager.get(locationId)) {
      for (const candidate of ['planet:earth', 'ship:exploration']) {
        if (candidate !== locationId) entityManager.unrelate?.(identity.entityId, 'located-in', candidate);
      }
      const existingRelation = entityManager.relations?.getFrom?.(identity.entityId, 'located-in')
        ?.some(relation => relation.targetId === locationId);
      if (!existingRelation) entityManager.relate?.(identity.entityId, 'located-in', locationId);
    }
    return entity;
  }

  function syncAll(activeId = characterManager.getActiveId?.()) {
    const profiles = characterManager.list();
    for (const profile of profiles) syncProfile(profile, activeId);
    const liveProfileIds = new Set(profiles.map(profile => profile.id));
    for (const [profileId, entityId] of registeredProfiles) {
      if (liveProfileIds.has(profileId)) continue;
      entityBindings?.unbindObject?.(entityId);
      const entry = nameplates.get(profileId);
      if (entry) {
        entry.group.remove(entry.sprite);
        entry.texture.dispose?.();
        entry.material.dispose?.();
        nameplates.delete(profileId);
      }
      entityManager.remove?.(entityId);
      registeredProfiles.delete(profileId);
    }
    return entityManager.list?.({ type: 'character' }) ?? [];
  }

  function handleSelection(event) {
    const selectedId = event?.detail?.profile?.id;
    syncAll(selectedId || characterManager.getActiveId?.());
  }

  function handleRosterUpdate() {
    syncAll(characterManager.getActiveId?.());
  }

  function handleActorPrepared() {
    syncAll(characterManager.getActiveId?.());
  }

  return {
    priority: 28,
    initialize(context = {}) {
      if (initialized) return false;
      initialized = true;
      entityBindings = context.entityBindings || null;
      syncAll();
      documentRef?.addEventListener?.('starfrontier:character-selected', handleSelection);
      documentRef?.addEventListener?.('starfrontier:character-roster-updated', handleRosterUpdate);
      documentRef?.addEventListener?.('starfrontier:character-actor-prepared', handleActorPrepared);
      return true;
    },
    syncAll,
    syncProfile,
    getSnapshot() {
      return {
        entities: entityManager.list?.({ type: 'character' }) ?? [],
        nameplates: [...nameplates.entries()].map(([characterProfileId, entry]) => ({
          characterProfileId,
          entityId: entry.sprite.userData.entityId,
          coreId: entry.sprite.userData.coreId,
          coreType: entry.sprite.userData.coreType
        }))
      };
    },
    shutdown() {
      if (!initialized) return false;
      documentRef?.removeEventListener?.('starfrontier:character-selected', handleSelection);
      documentRef?.removeEventListener?.('starfrontier:character-roster-updated', handleRosterUpdate);
      documentRef?.removeEventListener?.('starfrontier:character-actor-prepared', handleActorPrepared);
      for (const entityId of registeredProfiles.values()) entityBindings?.unbindObject?.(entityId);
      for (const entry of nameplates.values()) {
        entry.group.remove(entry.sprite);
        entry.texture.dispose?.();
        entry.material.dispose?.();
      }
      nameplates.clear();
      registeredProfiles.clear();
      entityBindings = null;
      initialized = false;
      return true;
    },
    dispose() {
      return this.shutdown();
    }
  };
}
