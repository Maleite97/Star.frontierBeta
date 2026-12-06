export const ALEXIA_INTERACTION_BRANCH_ID = 'interaction';
export const DEFAULT_CONSOLE_INTERACTION_RADIUS = 3.5;
const finite = Number.isFinite;
const validPosition = p => Boolean(p && finite(p.x) && finite(p.y) && finite(p.z));

/**
 * Detects nearby interactable targets for the positronic interaction branch.
 * Detection and authorization are intentionally separate: being near a console
 * never grants permission to operate it.
 */
export function createPositronicInteractionProximity({
  kernel = null,
  hysteresis = 0.35,
  onTargetChange = () => {},
  onInteraction = () => {}
} = {}) {
  if (!finite(hysteresis) || hysteresis < 0) throw new RangeError('Histerese de proximidade inválida.');
  if (typeof onTargetChange !== 'function' || typeof onInteraction !== 'function') {
    throw new TypeError('Callbacks da ramificação de interação inválidos.');
  }

  let activeTargetId = null;
  let activeKernel = kernel;
  let lastSnapshot = Object.freeze({ branch: ALEXIA_INTERACTION_BRANCH_ID, target: null, nearby: [], canInteract: false });

  function distanceSquared(a, b) {
    if (activeKernel?.distanceSquared) return activeKernel.distanceSquared(a, b);
    if (!validPosition(a) || !validPosition(b)) return null;
    const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
    return dx * dx + dy * dy + dz * dz;
  }

  function update(actorPosition, candidates = [], { enabled = true } = {}) {
    if (!enabled || !validPosition(actorPosition) || !Array.isArray(candidates)) {
      activeTargetId = null;
      lastSnapshot = Object.freeze({ branch: ALEXIA_INTERACTION_BRANCH_ID, target: null, nearby: [], canInteract: false });
      onTargetChange(lastSnapshot);
      return lastSnapshot;
    }

    const nearby = [];
    for (const candidate of candidates.slice(0, 64)) {
      if (!candidate || typeof candidate.id !== 'string' || !candidate.id ||
          candidate.enabled === false || !validPosition(candidate.position)) continue;
      const interactionRadius = finite(candidate.interactionRadius) && candidate.interactionRadius >= 0
        ? candidate.interactionRadius : DEFAULT_CONSOLE_INTERACTION_RADIUS;
      const displayRadius = finite(candidate.displayRadius) && candidate.displayRadius >= interactionRadius
        ? candidate.displayRadius : interactionRadius;
      const distance2 = distanceSquared(actorPosition, candidate.position);
      if (!finite(distance2) || distance2 < 0) continue;
      const distance = Math.sqrt(distance2);
      const retained = candidate.id === activeTargetId;
      const inDisplayRange = distance <= displayRadius;
      const inInteractionRange = distance <= interactionRadius + (retained ? hysteresis : 0);
      if (!inDisplayRange && !inInteractionRange) continue;
      const authorized = typeof candidate.isAuthorized === 'function'
        ? candidate.isAuthorized() === true
        : candidate.authorized === true;
      nearby.push({
        id: candidate.id,
        name: String(candidate.name ?? candidate.id),
        distance,
        inDisplayRange,
        inInteractionRange,
        authorized,
        canInteract: inInteractionRange && authorized,
        target: candidate.target ?? null,
        activate: typeof candidate.activate === 'function' ? candidate.activate : null
      });
    }
    nearby.sort((a, b) => a.distance - b.distance);
    const selected = nearby.find(item => item.inInteractionRange) ?? nearby[0] ?? null;
    const nextId = selected?.id ?? null;
    if (nextId !== activeTargetId) {
      activeTargetId = nextId;
      onTargetChange(selected);
    }
    lastSnapshot = Object.freeze({
      branch: ALEXIA_INTERACTION_BRANCH_ID,
      target: selected,
      nearby: Object.freeze(nearby),
      canInteract: Boolean(selected?.canInteract)
    });
    return lastSnapshot;
  }

  function activate() {
    const selected = lastSnapshot.target;
    if (!selected?.canInteract || typeof selected.activate !== 'function') {
      return { ok: false, reason: 'interaction-not-authorized-or-out-of-range' };
    }
    const result = selected.activate();
    onInteraction({ branch: ALEXIA_INTERACTION_BRANCH_ID, targetId: selected.id, result });
    return { ok: true, targetId: selected.id, result };
  }

  function reset() {
    activeTargetId = null;
    lastSnapshot = Object.freeze({ branch: ALEXIA_INTERACTION_BRANCH_ID, target: null, nearby: [], canInteract: false });
    onTargetChange(lastSnapshot);
  }

  return Object.freeze({
    setKernel(nextKernel) {
      activeKernel = nextKernel && typeof nextKernel.distanceSquared === 'function' ? nextKernel : null;
      return Boolean(activeKernel);
    },
    update,
    activate,
    reset,
    getSnapshot: () => lastSnapshot
  });
}
